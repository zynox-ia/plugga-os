-- Código da proposta por negócio: PROP-{número do negócio, 4 dígitos}-{ordem da proposta no negócio, 2 dígitos}.
-- O banco numera na inserção porque a proposta nasce em dois lugares: no Plugga OS e na função que conclui a
-- visita técnica com escopo alterado.
BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.lead_proposals ADD COLUMN code text NOT NULL DEFAULT '';

CREATE FUNCTION plugga_security.codigo_da_proposta(negocio integer, ordem integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT 'PROP-' || lpad(negocio::text, greatest(4, length(negocio::text)), '0') || '-' || lpad(ordem::text, greatest(2, length(ordem::text)), '0')
$fn$;

-- Propostas que já existem: numeradas pela ordem de criação dentro de cada negócio. A trava de proposta
-- vistoriada e o RLS forçado saem só durante o preenchimento.
ALTER TABLE public.lead_proposals DISABLE TRIGGER proposta_vistoriada_imutavel;
ALTER TABLE public.lead_proposals NO FORCE ROW LEVEL SECURITY;

WITH ordenadas AS (
  SELECT p.id, d.number AS negocio, row_number() OVER (PARTITION BY p.deal_id ORDER BY p.created_at, p.number)::integer AS ordem
  FROM public.lead_proposals p JOIN public.deals d ON d.id = p.deal_id
)
UPDATE public.lead_proposals p SET code = plugga_security.codigo_da_proposta(o.negocio, o.ordem)
FROM ordenadas o WHERE o.id = p.id;

ALTER TABLE public.lead_proposals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.lead_proposals ENABLE TRIGGER proposta_vistoriada_imutavel;

CREATE UNIQUE INDEX lead_proposals_code_key ON public.lead_proposals (code);

-- A ordem vem do maior código já usado no negócio; a trava evita que duas propostas criadas ao mesmo tempo
-- peguem o mesmo número.
CREATE FUNCTION plugga_security.numerar_proposta() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
  numero_do_negocio integer;
  ordem integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('plugga:proposta:' || NEW.deal_id::text, 0));
  SELECT d.number INTO numero_do_negocio FROM public.deals d WHERE d.id = NEW.deal_id;
  IF numero_do_negocio IS NULL THEN
    RAISE EXCEPTION 'Negócio não encontrado' USING ERRCODE = '23503';
  END IF;
  SELECT coalesce(max(substring(p.code from '([0-9]+)$')::integer), 0) + 1 INTO ordem
    FROM public.lead_proposals p WHERE p.deal_id = NEW.deal_id;
  NEW.code := plugga_security.codigo_da_proposta(numero_do_negocio, ordem);
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.numerar_proposta() FROM PUBLIC;

CREATE TRIGGER numerar_proposta BEFORE INSERT ON public.lead_proposals
  FOR EACH ROW EXECUTE FUNCTION plugga_security.numerar_proposta();

COMMIT;
