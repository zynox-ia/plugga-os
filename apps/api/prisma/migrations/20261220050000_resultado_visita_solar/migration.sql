ALTER TABLE public.ordens_de_servico
  ADD COLUMN resultado_visita text,
  ADD COLUMN alteracao_visita text,
  ADD COLUMN justificativa_visita text,
  ADD CONSTRAINT resultado_visita_coerente CHECK (COALESCE((
    (resultado_visita IS NULL AND alteracao_visita IS NULL AND justificativa_visita IS NULL)
    OR (deal_id IS NOT NULL AND situacao = 'concluida' AND resultado_visita = 'escopo_confirmado' AND alteracao_visita IS NULL AND justificativa_visita IS NULL)
    OR (deal_id IS NOT NULL AND situacao = 'concluida' AND resultado_visita = 'escopo_alterado' AND length(btrim(alteracao_visita)) BETWEEN 1 AND 200 AND length(btrim(justificativa_visita)) BETWEEN 1 AND 2000)
  ), false));
ALTER TABLE public.lead_proposals ADD COLUMN revisao_visita_id uuid UNIQUE REFERENCES public.ordens_de_servico(id) ON DELETE RESTRICT;

-- O dono das funções recebe somente as operações necessárias; plugga_runtime continua
-- sem permissão comercial por ser da Engenharia. As funções fixam o search_path.
DO $policies$
DECLARE papel text := current_user;
BEGIN
  EXECUTE format('CREATE POLICY rls_visita_owner_update ON public.ordens_de_servico FOR UPDATE TO %I USING (true) WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_update ON public.deals FOR UPDATE TO %I USING (true) WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.deal_history FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.lead_proposals FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.activities FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_update ON public.activities FOR UPDATE TO %I USING (true) WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.activity_rounds FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.activity_changes FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.historico_de_ordens_de_servico FOR INSERT TO %I WITH CHECK (true)', papel);
  EXECUTE format('CREATE POLICY rls_visita_owner_insert ON public.event_log FOR INSERT TO %I WITH CHECK (true)', papel);
END
$policies$;

-- A proposta usada em uma vistoria concluída permanece imutável, inclusive se era
-- rascunho. A revisão é outra proposta, ligada à OS e inicialmente em rascunho.
CREATE FUNCTION plugga_security.proposta_vistoriada_imutavel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.ordens_de_servico o WHERE o.proposal_id = OLD.id AND o.resultado_visita IS NOT NULL) THEN
    RAISE EXCEPTION 'Proposta preservada no histórico da vistoria' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.proposta_vistoriada_imutavel() FROM PUBLIC;
CREATE TRIGGER proposta_vistoriada_imutavel BEFORE UPDATE ON public.lead_proposals
  FOR EACH ROW EXECUTE FUNCTION plugga_security.proposta_vistoriada_imutavel();

-- Esta é a única operação comercial delegada à Engenharia: conclui a própria
-- visita, escolhe o destino definido pelo processo e registra a transição.
CREATE FUNCTION plugga_security.concluir_visita_solar(p_ordem uuid, p_resultado text, p_alteracao text, p_justificativa text, p_prazo timestamptz)
RETURNS TABLE(deal_id uuid, pipeline_id uuid, company_id text, from_stage_id uuid, to_stage_id uuid, transition_id uuid, revisao_id uuid, repetida boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  ordem public.ordens_de_servico%ROWTYPE;
  negocio public.deals%ROWTYPE;
  proposta public.lead_proposals%ROWTYPE;
  atividade public.activities%ROWTYPE;
  rodada public.activity_rounds%ROWTYPE;
  perfil jsonb; empresa text; destino uuid; nome_origem text; nome_destino text;
  transicao uuid; revisao uuid; posicao numeric; hash_texto text; chave uuid;
  tipo_mudanca text; instante timestamptz := statement_timestamp(); pessoa uuid := plugga_security.usuario_id();
BEGIN
  IF pessoa IS NULL OR plugga_security.agente_id() IS NOT NULL OR NOT coalesce(plugga_security.tem_tela(ARRAY['engenharia-obras.os', 'engenharia-obras.instalacoes', 'engenharia-obras.manutencao', 'engenharia-obras.visitas']), false) THEN
    RAISE EXCEPTION 'Acesso de Engenharia necessário' USING ERRCODE = '42501';
  END IF;
  IF p_resultado IS NULL OR p_resultado NOT IN ('escopo_confirmado', 'escopo_alterado') OR
     (p_resultado = 'escopo_confirmado' AND (p_alteracao IS NOT NULL OR p_justificativa IS NOT NULL)) OR
     (p_resultado = 'escopo_alterado' AND (p_alteracao IS NULL OR length(btrim(p_alteracao)) NOT BETWEEN 1 AND 200 OR p_justificativa IS NULL OR length(btrim(p_justificativa)) NOT BETWEEN 1 AND 2000)) THEN
    RAISE EXCEPTION 'Resultado de visita inválido' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO ordem FROM public.ordens_de_servico WHERE id = p_ordem AND tipo = 'visita_tecnica' AND deal_id IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Visita comercial não encontrada' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO negocio FROM public.deals WHERE id = ordem.deal_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Negócio não encontrado' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('plugga:pipeline:' || negocio.pipeline_id::text, 0));
  SELECT * INTO negocio FROM public.deals WHERE id = ordem.deal_id FOR UPDATE;
  SELECT * INTO ordem FROM public.ordens_de_servico WHERE id = p_ordem FOR UPDATE;
  IF ordem.resultado_visita IS NOT NULL THEN
    IF (ordem.resultado_visita, ordem.alteracao_visita, ordem.justificativa_visita) IS DISTINCT FROM (p_resultado, p_alteracao, p_justificativa) THEN
      RAISE EXCEPTION 'Visita já concluída com outro resultado' USING ERRCODE = '23514';
    END IF;
    RETURN QUERY SELECT negocio.id, negocio.pipeline_id, ordem.company_id, NULL::uuid, NULL::uuid, NULL::uuid,
      (SELECT p.id FROM public.lead_proposals p WHERE p.revisao_visita_id = ordem.id), true;
    RETURN;
  END IF;
  IF ordem.situacao <> 'laudo' OR ordem.checklist_visita IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.arquivos_de_ordens_de_servico a WHERE a.ordem_id = ordem.id AND a.categoria = 'foto' AND a.substituido_em IS NULL
  ) THEN RAISE EXCEPTION 'Checklist e foto são necessários para concluir a visita' USING ERRCODE = '23514'; END IF;
  SELECT p.process_profile, p.company_id INTO perfil, empresa FROM public.pipelines p WHERE p.id = negocio.pipeline_id;
  IF negocio.status <> 'open' OR empresa IS DISTINCT FROM ordem.company_id OR perfil->>'key' <> 'solar_commercial'
    OR perfil #>> '{activation,stages,visita}' IS DISTINCT FROM negocio.stage_id::text THEN
    RAISE EXCEPTION 'Negócio não está na etapa de visita' USING ERRCODE = '23514';
  END IF;
  destino := (perfil #>> CASE WHEN p_resultado = 'escopo_confirmado' THEN '{activation,stages,documentos}' ELSE '{activation,stages,proposta}' END)::uuid;
  SELECT s.name INTO nome_origem FROM public.pipeline_stages s WHERE s.id = negocio.stage_id AND s.pipeline_id = negocio.pipeline_id;
  SELECT s.name INTO nome_destino FROM public.pipeline_stages s WHERE s.id = destino AND s.pipeline_id = negocio.pipeline_id;
  IF nome_origem IS NULL OR nome_destino IS NULL THEN RAISE EXCEPTION 'Etapa do processo indisponível' USING ERRCODE = '23514'; END IF;
  SELECT * INTO proposta FROM public.lead_proposals WHERE id = ordem.proposal_id AND lead_proposals.deal_id = negocio.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proposta da visita não encontrada' USING ERRCODE = 'P0002'; END IF;
  IF p_resultado = 'escopo_alterado' AND proposta.generation_token IS NOT NULL AND proposta.generation_started_at > instante - interval '15 minutes' THEN
    RAISE EXCEPTION 'A proposta está sendo gerada; tente novamente' USING ERRCODE = '23514';
  END IF;
  IF p_resultado = 'escopo_alterado' THEN
    INSERT INTO public.lead_proposals(deal_id, template_id, content, revisao_visita_id)
      VALUES (negocio.id, proposta.template_id, proposta.content, ordem.id) RETURNING id INTO revisao;
  END IF;
  UPDATE public.ordens_de_servico SET situacao = 'concluida', concluida_em = instante, resultado_visita = p_resultado,
    alteracao_visita = p_alteracao, justificativa_visita = p_justificativa, updated_at = instante WHERE id = ordem.id;
  SELECT CASE WHEN count(*) = 0 THEN 1024 ELSE min(d.position) - 1024 END INTO posicao FROM public.deals d WHERE d.stage_id = destino;
  IF abs(posicao) > 99999999999999999999 THEN RAISE EXCEPTION 'Etapa precisa ser reorganizada antes da conclusão' USING ERRCODE = '23514'; END IF;
  UPDATE public.deals SET stage_id = destino, stage_entered_at = instante, position = posicao, updated_at = instante WHERE id = negocio.id;
  INSERT INTO public.deal_history(deal_id, kind, from_stage_id, from_stage_name, to_stage_id, to_stage_name, actor_id, occurred_at)
    VALUES (negocio.id, 'stage_changed', negocio.stage_id, nome_origem, destino, nome_destino, pessoa, instante) RETURNING id INTO transicao;
  INSERT INTO public.historico_de_ordens_de_servico(ordem_id, tipo, dados, por_id, em)
    VALUES (ordem.id, 'concluida', jsonb_build_object('resultado', p_resultado), pessoa, instante);
  -- A própria função registra os eventos, inclusive se invocada diretamente;
  -- payload fixo contém somente identificadores e o resultado, sem dados pessoais.
  INSERT INTO public.event_log(event_name, entity_type, entity_id, actor_type, actor_id, payload, occurred_at)
    VALUES
      ('engenharia.ordem.visita_concluida', 'ordem_de_servico', ordem.id::text, 'user', pessoa::text,
        jsonb_build_object('dealId', negocio.id, 'resultado', p_resultado, 'revisaoId', revisao), instante),
      ('commercial.deal.stage_changed', 'deal', negocio.id::text, 'user', pessoa::text,
        jsonb_build_object('transitionId', transicao, 'dealId', negocio.id, 'companyId', empresa, 'fromPipelineId', negocio.pipeline_id,
          'toPipelineId', negocio.pipeline_id, 'fromStageId', negocio.stage_id, 'toStageId', destino, 'actorType', 'user',
          'actorId', pessoa, 'origin', 'processo', 'occurredAt', to_char(instante AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), instante);

  -- Reabre a tarefa de proposta apenas quando a vistoria devolve o negócio.
  IF p_resultado = 'escopo_alterado' THEN
    IF p_prazo IS NULL OR p_prazo <= instante THEN RAISE EXCEPTION 'Prazo inválido' USING ERRCODE = '22023'; END IF;
    SELECT * INTO atividade FROM public.activities WHERE activities.deal_id = negocio.id AND rule_key = 'solar:proposta';
    IF NOT FOUND THEN
      hash_texto := encode(sha256(convert_to(negocio.id::text || ':solar:proposta', 'UTF8')), 'hex');
      chave := (substr(hash_texto,1,8) || '-' || substr(hash_texto,9,4) || '-4' || substr(hash_texto,14,3) || '-8' || substr(hash_texto,18,3) || '-' || substr(hash_texto,21,12))::uuid;
      INSERT INTO public.activities(deal_id, type, title, origin, rule_key, created_by_type, created_by_id, creation_request_id, creation_hash, created_at)
        VALUES (negocio.id, 'task', 'ELABORAR E ENVIAR COTAÇÕES / PROPOSTAS', 'process', 'solar:proposta', 'user', pessoa, chave, hash_texto, instante) RETURNING * INTO atividade;
      INSERT INTO public.activity_rounds(activity_id, number, owner_id, starts_at, due_at, opened_at, opened_by_type, opened_by_id, source_transition_id)
        VALUES (atividade.id, 1, negocio.owner_id, instante, p_prazo, instante, 'user', pessoa, transicao) RETURNING * INTO rodada;
      tipo_mudanca := 'created';
    ELSE
      SELECT * INTO rodada FROM public.activity_rounds WHERE activity_id = atividade.id AND number = atividade.current_round_number;
      IF rodada.ended_at IS NOT NULL THEN
        INSERT INTO public.activity_rounds(activity_id, number, owner_id, starts_at, due_at, opened_at, opened_by_type, opened_by_id, source_transition_id)
          VALUES (atividade.id, atividade.current_round_number + 1, negocio.owner_id, instante, p_prazo, instante, 'user', pessoa, transicao) RETURNING * INTO rodada;
        UPDATE public.activities SET current_round_number = rodada.number WHERE id = atividade.id RETURNING * INTO atividade;
        tipo_mudanca := 'reopened';
      END IF;
    END IF;
    IF tipo_mudanca IS NOT NULL THEN
      INSERT INTO public.activity_changes(activity_id, version, kind, actor_type, actor_id, occurred_at, snapshot)
        VALUES (atividade.id, atividade.version, tipo_mudanca, 'user', pessoa, instante, jsonb_build_object(
          'id', atividade.id, 'version', atividade.version, 'target', jsonb_build_object('kind','deal','dealId',negocio.id),
          'type', atividade.type, 'title', atividade.title, 'notes', atividade.notes, 'priority', atividade.priority,
          'origin', atividade.origin, 'ruleKey', atividade.rule_key,
          'createdAt', to_char(atividade.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'createdBy', jsonb_build_object('type', atividade.created_by_type, 'id', atividade.created_by_id),
          'currentRound', jsonb_build_object('id', rodada.id, 'number', rodada.number, 'status', rodada.status, 'ownerId', rodada.owner_id,
            'startsAt', to_char(rodada.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'dueAt', to_char(rodada.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'openedAt', to_char(rodada.opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'openedBy', jsonb_build_object('type', rodada.opened_by_type, 'id', rodada.opened_by_id),
            'endedAt', NULL, 'endReason', NULL, 'completedAt', NULL, 'completedBy', NULL, 'outcome', NULL, 'nextActivityId', NULL)));
    END IF;
  END IF;
  RETURN QUERY SELECT negocio.id, negocio.pipeline_id, empresa, negocio.stage_id, destino, transicao, revisao, false;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.concluir_visita_solar(uuid,text,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.concluir_visita_solar(uuid,text,text,text,timestamptz) TO plugga_runtime;
