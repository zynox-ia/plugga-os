-- Meta da previsão (item 28 do CRM): a meta do trimestre deixa de ser uma constante no código e passa a ser da
-- empresa, definida por quem gere o CRM. Uma linha por empresa; sem linha, a meta ainda não foi definida.
--
--   - RLS como a dos pipelines: quem tem a tela Pipelines lê; só a gestão grava (plugga_security.tem_tela com gestão).
--   - A API ainda confere que a gestão é da empresa da meta (pipelines.rules.podeCriarEm).
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE public.forecast_goals (
  company_id text NOT NULL,
  quarterly_goal numeric(14,2) NOT NULL,
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_by_id uuid,
  CONSTRAINT forecast_goals_pkey PRIMARY KEY (company_id),
  CONSTRAINT forecast_goals_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT forecast_goals_updated_by_id_fkey FOREIGN KEY (updated_by_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT forecast_goals_meta_positiva CHECK (quarterly_goal > 0)
);
CREATE INDEX forecast_goals_updated_by_id_idx ON public.forecast_goals (updated_by_id);

ALTER TABLE public.forecast_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecast_goals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.forecast_goals FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
DO $dono$
BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.forecast_goals FOR SELECT TO %I USING (true)', current_user);
END $dono$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.forecast_goals TO plugga_runtime;
CREATE POLICY rls_ler ON public.forecast_goals FOR SELECT TO plugga_runtime
  USING (plugga_security.tem_tela(ARRAY['crm.pipelines']));
CREATE POLICY rls_configurar ON public.forecast_goals TO plugga_runtime
  USING (plugga_security.tem_tela(ARRAY['crm.pipelines'], true))
  WITH CHECK (plugga_security.tem_tela(ARRAY['crm.pipelines'], true));

COMMIT;
