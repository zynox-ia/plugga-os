-- Notificações da pessoa: as escolhas por canal, os avisos do sino e a leitura do que há para avisar.
-- Como o perfil, só o pool de autenticação alcança as tabelas: ele já conhece as pessoas e o acesso delas.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE public.preferencias_de_notificacao (
  user_id uuid NOT NULL,
  categoria text NOT NULL,
  sistema boolean NOT NULL,
  email boolean NOT NULL,
  atualizada_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT preferencias_de_notificacao_pkey PRIMARY KEY (user_id, categoria),
  CONSTRAINT preferencias_de_notificacao_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT preferencias_de_notificacao_categoria_check CHECK (categoria IN ('aprovacoes', 'tarefas', 'ordens_de_servico', 'compras', 'integracoes'))
);

CREATE TABLE public.notificacoes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  -- O fato avisado: a mesma chave nunca avisa a mesma pessoa duas vezes.
  chave text NOT NULL,
  categoria text NOT NULL,
  titulo text NOT NULL,
  texto text NOT NULL,
  link text NOT NULL,
  ocorrida_em timestamptz(6) NOT NULL,
  criada_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  no_sistema boolean NOT NULL,
  lida_em timestamptz(6),
  -- Nulo quando a pessoa não quer por e-mail. "dispensado": leu ou o assunto se resolveu antes do envio.
  email_estado text,
  email_tentativas integer NOT NULL DEFAULT 0,
  email_em timestamptz(6),
  CONSTRAINT notificacoes_pkey PRIMARY KEY (id),
  CONSTRAINT notificacoes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT notificacoes_categoria_check CHECK (categoria IN ('aprovacoes', 'tarefas', 'ordens_de_servico', 'compras', 'integracoes')),
  CONSTRAINT notificacoes_link_check CHECK (link LIKE '/%'),
  CONSTRAINT notificacoes_email_estado_check CHECK (email_estado IN ('pendente', 'enviando', 'enviado', 'falhou', 'dispensado', 'sem_canal'))
);
CREATE UNIQUE INDEX notificacoes_user_id_chave_key ON public.notificacoes (user_id, chave);
CREATE INDEX notificacoes_user_id_criada_em_idx ON public.notificacoes (user_id, criada_em DESC);
CREATE INDEX notificacoes_email_na_fila_idx ON public.notificacoes (user_id) WHERE email_estado IN ('pendente', 'enviando');

ALTER TABLE public.preferencias_de_notificacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preferencias_de_notificacao FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notificacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notificacoes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.preferencias_de_notificacao, public.notificacoes FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
GRANT SELECT, INSERT, UPDATE ON public.preferencias_de_notificacao TO plugga_auth_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notificacoes TO plugga_auth_runtime;
CREATE POLICY rls_auth ON public.preferencias_de_notificacao FOR ALL TO plugga_auth_runtime USING (true) WITH CHECK (true);
CREATE POLICY rls_auth ON public.notificacoes FOR ALL TO plugga_auth_runtime USING (true) WITH CHECK (true);

-- O que há para avisar agora. O pool de autenticação não lê tabela de negócio: esta função devolve só
-- o mínimo de cada fato (código, título, quem está envolvido), sem cliente, valor nem documento.
-- `em_aberto`: situação que dura (vem sempre, enquanto durar); os demais são acontecimentos desde `desde`.
-- Prazo por dia vence no fim do dia de Manaus e o aviso sai às 8h do dia seguinte.
CREATE FUNCTION plugga_security.fatos_para_avisar(desde timestamptz, agora timestamptz)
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
         CASE WHEN v.event_name LIKE 'email.brevo.%' THEN 'E-mail (Brevo)' WHEN v.event_name LIKE 'integracao.telegram.%' THEN 'Telegram'
              WHEN v.event_name LIKE 'integracao.autentique.%' THEN 'Autentique' ELSE 'Google' END, NULL, ARRAY[]::uuid[],
         CASE WHEN v.actor_type = 'user' AND v.actor_id ~ '^[0-9a-f-]{36}$' THEN v.actor_id::uuid END
    FROM public.event_log v
   WHERE v.occurred_at >= desde
     AND v.event_name IN ('email.brevo.connected', 'email.brevo.disconnected', 'integracao.telegram.connected', 'integracao.telegram.disconnected',
                          'integracao.autentique.connected', 'integracao.autentique.disconnected', 'google.oauth.connected', 'google.oauth.disconnected')
$fn$;
REVOKE ALL ON FUNCTION plugga_security.fatos_para_avisar(timestamptz, timestamptz) FROM PUBLIC, plugga_runtime, plugga_jobs_runtime;
GRANT EXECUTE ON FUNCTION plugga_security.fatos_para_avisar(timestamptz, timestamptz) TO plugga_auth_runtime;

COMMIT;
