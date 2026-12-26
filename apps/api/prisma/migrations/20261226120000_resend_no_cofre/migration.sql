-- Resend como provedor de e-mail, ao lado do Brevo. Só acrescenta: o Brevo continua como está.
-- A chave e o remetente moram cifrados em `segredos_do_sistema` (chave lógica `email.resend`), que a
-- política `rls_segredos` já reserva ao desenvolvedor por começar com `email.`. O envio de convite e de
-- redefinição roda no pool de autenticação, que recebe só o texto cifrado, por esta função.
BEGIN;

CREATE FUNCTION plugga_security.config_resend() RETURNS TABLE("valorCifrado" text, iv text, tag text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT s.valor_cifrado, s.iv, s.tag FROM public.segredos_do_sistema s
  WHERE s.chave = 'email.resend'
$fn$;

REVOKE ALL ON FUNCTION plugga_security.config_resend() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.config_resend() TO plugga_auth_runtime;

-- Conectar e desconectar o Resend também viram aviso de integração. A função é a de
-- 20261223060000_atividade_de_lead_arquivado_nao_avisa; só mudam os eventos e o rótulo do Resend.
CREATE OR REPLACE FUNCTION plugga_security.fatos_para_avisar(desde timestamptz, agora timestamptz)
RETURNS TABLE (tipo text, alvo text, momento timestamptz, em_aberto boolean, numero integer, titulo text, departamento text, pessoas uuid[], autor uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT 'compra_para_aprovar', p.id::text, e.entrou_em, true, p.numero, p.titulo, NULL::text, ARRAY[]::uuid[],
         (SELECT a.saiu_por_id FROM public.pedidos_de_compra_etapas a WHERE a.pedido_id = p.id AND a.saiu_em IS NOT NULL ORDER BY a.saiu_em DESC LIMIT 1)
    FROM public.pedidos_de_compra p JOIN public.pedidos_de_compra_etapas e ON e.pedido_id = p.id AND e.saiu_em IS NULL AND e.etapa = p.etapa
   WHERE p.etapa = 'aprovacao_compra' AND p.cancelado_em IS NULL
  UNION ALL
  SELECT 'conta_para_aprovar', l.id::text, l.created_at, true, l.numero, l.descricao, NULL, ARRAY[]::uuid[], l.criado_por_id
    FROM public.lancamentos l
   WHERE l.tipo = 'saida' AND l.etapa = 'aberta' AND l.cancelado_em IS NULL AND l.origem <> 'transferencia'
  UNION ALL
  SELECT 'tarefa_atrasada', o.id::text, o.prazo_em, true, NULL, t.titulo, t.departamento, array_remove(ARRAY[t.responsavel_id, t.substituto_id], NULL), NULL
    FROM public.ocorrencias_de_tarefa o JOIN public.tarefas t ON t.id = o.tarefa_id
   WHERE o.prazo_em < agora AND o.concluida_em IS NULL AND o.cancelada_em IS NULL AND t.encerrada_em IS NULL
  UNION ALL
  SELECT 'atividade_atrasada', r.id::text, r.due_at, true, NULL, a.title, 'crm', ARRAY[r.owner_id], NULL
    FROM public.activity_rounds r JOIN public.activities a ON a.id = r.activity_id AND a.current_round_number = r.number
   WHERE r.status = 'todo' AND r.ended_at IS NULL AND r.due_at < agora
     AND NOT EXISTS (SELECT 1 FROM public.deals d WHERE d.id = a.deal_id AND d.archived_at IS NOT NULL)
  UNION ALL
  SELECT 'os_atrasada', s.id::text, s.prazo + interval '32 hours', true, s.numero, s.tipo::text, NULL, array_remove(ARRAY[s.tecnico_id, s.apoio_id], NULL), NULL
    FROM public.ordens_de_servico s
   WHERE s.situacao NOT IN ('concluida', 'cancelada', 'adiada') AND s.prazo + interval '32 hours' <= agora
  UNION ALL
  SELECT 'compra_vencida', p.id::text, p.prazo_entrega_desejado + interval '32 hours', true, p.numero, p.titulo, NULL, array_remove(ARRAY[p.responsavel_id, p.solicitante_id], NULL), NULL
    FROM public.pedidos_de_compra p
   WHERE p.etapa <> 'concluido' AND p.cancelado_em IS NULL AND p.prazo_entrega_desejado + interval '32 hours' <= agora
  UNION ALL
  SELECT 'os_nova', s.id::text, s.created_at, false, s.numero, s.tipo::text, NULL, array_remove(ARRAY[s.tecnico_id, s.apoio_id], NULL), s.criado_por_id
    FROM public.ordens_de_servico s WHERE s.created_at >= desde AND s.situacao <> 'cancelada'
  UNION ALL
  -- Uma vez por técnico: remarcar o horário não avisa de novo, trocar o técnico avisa o novo.
  SELECT 'os_agendada', s.id::text, h.em, false, s.numero, s.tipo::text, NULL, array_remove(ARRAY[s.tecnico_id, s.apoio_id], NULL), h.por_id
    FROM public.ordens_de_servico s
    JOIN LATERAL (SELECT i.em, i.por_id FROM public.historico_de_ordens_de_servico i
                   WHERE i.ordem_id = s.id AND i.tipo IN ('agendada', 'remarcada') ORDER BY i.em DESC LIMIT 1) h ON true
   WHERE h.em >= desde AND s.situacao IN ('agendada', 'em_campo')
  UNION ALL
  SELECT 'os_concluida', s.id::text, s.concluida_em, false, s.numero, s.tipo::text, NULL, array_remove(ARRAY[s.criado_por_id], NULL),
         (SELECT i.por_id FROM public.historico_de_ordens_de_servico i WHERE i.ordem_id = s.id AND i.tipo IN ('termo_assinado', 'concluida') ORDER BY i.em DESC LIMIT 1)
    FROM public.ordens_de_servico s WHERE s.situacao = 'concluida' AND s.concluida_em >= desde
  UNION ALL
  SELECT CASE e.etapa WHEN 'pagamento' THEN 'compra_aprovada' ELSE 'compra_devolvida' END, p.id::text, e.entrou_em, false, p.numero, p.titulo, NULL,
         array_remove(ARRAY[p.responsavel_id, p.solicitante_id], NULL), a.saiu_por_id
    FROM public.pedidos_de_compra p
    JOIN public.pedidos_de_compra_etapas e ON e.pedido_id = p.id AND e.etapa IN ('pagamento', 'cotacoes') AND e.entrou_em >= desde
    JOIN public.pedidos_de_compra_etapas a ON a.pedido_id = p.id AND a.etapa = 'aprovacao_compra' AND a.saiu_em = e.entrou_em
   WHERE p.cancelado_em IS NULL
  UNION ALL
  -- As rotinas de todo dia só avisam quando falham de vez; as pedidas por alguém, também quando terminam.
  SELECT CASE j.status WHEN 'failed' THEN 'rotina_falhou' ELSE 'rotina_concluida' END, j.id::text, j.finished_at, false, NULL,
         COALESCE(i.name, j.job_key), NULL, ARRAY[]::uuid[], NULL
    FROM public.job_runs j LEFT JOIN public.integrations i ON i.id = j.integration_id
   WHERE j.finished_at >= desde AND j.job_key <> 'auth.reset-email'
     AND ((j.status = 'failed' AND j.attempt >= 3) OR (j.status = 'success' AND j.triggered_by NOT LIKE 'agendador:%'))
  UNION ALL
  SELECT CASE WHEN v.event_name LIKE '%.connected' THEN 'integracao_conectada' ELSE 'integracao_desconectada' END, v.id::text, v.occurred_at, false, NULL,
         CASE WHEN v.event_name LIKE 'email.brevo.%' THEN 'E-mail (Brevo)' WHEN v.event_name LIKE 'email.resend.%' THEN 'E-mail (Resend)' WHEN v.event_name LIKE 'integracao.telegram.%' THEN 'Telegram'
              WHEN v.event_name LIKE 'integracao.autentique.%' THEN 'Autentique' ELSE 'Google' END, NULL, ARRAY[]::uuid[],
         CASE WHEN v.actor_type = 'user' AND v.actor_id ~ '^[0-9a-f-]{36}$' THEN v.actor_id::uuid END
    FROM public.event_log v
   WHERE v.occurred_at >= desde
     AND v.event_name IN ('email.brevo.connected', 'email.brevo.disconnected', 'email.resend.connected', 'email.resend.disconnected', 'integracao.telegram.connected', 'integracao.telegram.disconnected',
                          'integracao.autentique.connected', 'integracao.autentique.disconnected', 'google.oauth.connected', 'google.oauth.disconnected')
$fn$;

COMMIT;
