-- Empresa (Plugga/Waze) do contrato: opcional, sem preenchimento retroativo.
-- Contrato antigo fica sem empresa e não entra quando a lista é filtrada por empresa.
ALTER TABLE public.contracts ADD COLUMN company_id text REFERENCES public.companies(id) ON DELETE RESTRICT;
CREATE INDEX contracts_company_id_idx ON public.contracts (company_id);
