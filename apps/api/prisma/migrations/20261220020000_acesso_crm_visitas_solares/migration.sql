-- A solicitação pelo CRM não concede permissão de execução ou atualização da O.S.
-- A leitura fica restrita às visitas vinculadas a negócios acessíveis no CRM.
CREATE POLICY rls_crm_ler_visita ON public.ordens_de_servico FOR SELECT TO plugga_runtime
  USING (deal_id IS NOT NULL AND tipo = 'visita_tecnica'
    AND (SELECT plugga_security.tem_tela(ARRAY['crm.pipelines']))
    AND plugga_security.negocio_existe(deal_id));

-- Os nomes são o mínimo necessário para escolher o técnico de uma solicitação.
CREATE FUNCTION plugga_security.tecnicos_para_visita_crm() RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT u.id, u.name FROM public.users u
  WHERE plugga_security.tem_tela(ARRAY['crm.pipelines'])
    AND plugga_security.agente_id() IS NULL
    AND u.status = 'active'
    AND EXISTS (SELECT 1 FROM public.user_departamentos d WHERE d.user_id = u.id
      AND d.departamento = 'engenharia-obras'
      AND d.telas && ARRAY['engenharia-obras.os', 'engenharia-obras.instalacoes', 'engenharia-obras.manutencao', 'engenharia-obras.visitas'])
  ORDER BY u.name
$fn$;
REVOKE ALL ON FUNCTION plugga_security.tecnicos_para_visita_crm() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.tecnicos_para_visita_crm() TO plugga_runtime;

CREATE POLICY rls_crm_inserir_visita ON public.ordens_de_servico FOR INSERT TO plugga_runtime
  WITH CHECK (
    (SELECT plugga_security.tem_tela(ARRAY['crm.pipelines']))
    AND (SELECT plugga_security.agente_id()) IS NULL
    AND criado_por_id = (SELECT plugga_security.usuario_id())
    AND tipo = 'visita_tecnica' AND situacao = 'agendada' AND client_id IS NULL
    AND deal_id IS NOT NULL AND request_id IS NOT NULL AND solar_project_id IS NOT NULL AND proposal_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM plugga_security.tecnicos_para_visita_crm() t WHERE t.id = ordens_de_servico.tecnico_id)
    AND EXISTS (
      SELECT 1 FROM public.deals d JOIN public.pipelines p ON p.id = d.pipeline_id
      JOIN public.lead_proposals pr ON pr.id = ordens_de_servico.proposal_id AND pr.deal_id = d.id
      WHERE d.id = ordens_de_servico.deal_id AND d.status = 'open' AND p.company_id = ordens_de_servico.company_id
        AND jsonb_typeof(d.solar_projects) = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(d.solar_projects) projeto WHERE projeto->>'id' = ordens_de_servico.solar_project_id::text)
    )
  );

CREATE POLICY rls_crm_ler_historico_visita ON public.historico_de_ordens_de_servico FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'])) AND EXISTS (
    SELECT 1 FROM public.ordens_de_servico o WHERE o.id = ordem_id AND o.deal_id IS NOT NULL AND o.tipo = 'visita_tecnica'
  ));
CREATE POLICY rls_crm_criar_historico_visita ON public.historico_de_ordens_de_servico FOR INSERT TO plugga_runtime
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'])) AND tipo = 'criada'
    AND por_id = (SELECT plugga_security.usuario_id()) AND EXISTS (
      SELECT 1 FROM public.ordens_de_servico o WHERE o.id = ordem_id AND o.deal_id IS NOT NULL
        AND o.tipo = 'visita_tecnica' AND o.criado_por_id = (SELECT plugga_security.usuario_id())
    ));

-- Vínculos da origem comercial são imutáveis depois da criação, inclusive para Engenharia.
CREATE FUNCTION plugga_security.visita_crm_vinculos_imutaveis() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF (NEW.deal_id, NEW.solar_project_id, NEW.proposal_id, NEW.request_id)
     IS DISTINCT FROM (OLD.deal_id, OLD.solar_project_id, OLD.proposal_id, OLD.request_id) THEN
    RAISE EXCEPTION 'vínculos da visita não podem ser alterados';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.visita_crm_vinculos_imutaveis() FROM PUBLIC;
CREATE TRIGGER visita_crm_vinculos_imutaveis BEFORE UPDATE ON public.ordens_de_servico
  FOR EACH ROW EXECUTE FUNCTION plugga_security.visita_crm_vinculos_imutaveis();
