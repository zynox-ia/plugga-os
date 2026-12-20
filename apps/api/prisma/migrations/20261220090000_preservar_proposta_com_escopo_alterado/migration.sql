-- A imutabilidade protege a proposta que precisou de revisão; uma visita que
-- confirmou o escopo não cria revisão nem impede edições posteriores normais.
CREATE OR REPLACE FUNCTION plugga_security.proposta_vistoriada_imutavel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.ordens_de_servico o WHERE o.proposal_id = OLD.id AND o.resultado_visita = 'escopo_alterado') THEN
    RAISE EXCEPTION 'Proposta preservada no histórico da vistoria' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$fn$;
