-- O.S. comercial pode ter um negócio como origem, sem exigir cliente convertido.
-- Ordens existentes continuam vinculadas ao cliente e mantêm o mesmo comportamento.
ALTER TABLE public.ordens_de_servico ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE public.ordens_de_servico
  ADD COLUMN deal_id uuid,
  ADD COLUMN solar_project_id uuid,
  ADD COLUMN proposal_id uuid,
  ADD COLUMN request_id uuid,
  ADD COLUMN contato_visita text,
  ADD CONSTRAINT ordens_de_servico_deal_fkey FOREIGN KEY (deal_id) REFERENCES public.deals(id) ON DELETE RESTRICT,
  ADD CONSTRAINT ordens_de_servico_proposal_fkey FOREIGN KEY (proposal_id) REFERENCES public.lead_proposals(id) ON DELETE RESTRICT,
  ADD CONSTRAINT ordens_de_servico_alvo CHECK ((client_id IS NOT NULL) <> (deal_id IS NOT NULL)),
  ADD CONSTRAINT ordens_de_servico_visita_crm CHECK (
    (deal_id IS NULL AND solar_project_id IS NULL AND proposal_id IS NULL AND request_id IS NULL AND contato_visita IS NULL)
    OR (deal_id IS NOT NULL AND tipo = 'visita_tecnica' AND solar_project_id IS NOT NULL AND proposal_id IS NOT NULL AND request_id IS NOT NULL)
  ),
  ADD CONSTRAINT ordens_de_servico_contato_curto CHECK (contato_visita IS NULL OR length(contato_visita) <= 200);
CREATE UNIQUE INDEX ordens_de_servico_request_id_key ON public.ordens_de_servico(request_id);
CREATE INDEX ordens_de_servico_deal_id_idx ON public.ordens_de_servico(deal_id);

-- A Engenharia enxerga somente os nomes dos leads que possuem uma O.S. de visita.
CREATE FUNCTION plugga_security.leads_das_ordens(alvos uuid[]) RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT d.id, COALESCE(p.name, d.title)
  FROM public.deals d LEFT JOIN public.lead_profiles p ON p.deal_id = d.id
  WHERE d.id = ANY(alvos)
    AND plugga_security.tem_tela(ARRAY['engenharia-obras.os', 'engenharia-obras.instalacoes', 'engenharia-obras.manutencao', 'engenharia-obras.visitas'])
    AND EXISTS (SELECT 1 FROM public.ordens_de_servico o WHERE o.deal_id = d.id AND o.tipo = 'visita_tecnica')
$fn$;
REVOKE ALL ON FUNCTION plugga_security.leads_das_ordens(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.leads_das_ordens(uuid[]) TO plugga_runtime;
