BEGIN;

-- Título, código sequencial (CT-0001), valor e periodicidade do contrato.
ALTER TABLE public.contracts ADD COLUMN title text CHECK (title IS NULL OR length(btrim(title)) BETWEEN 1 AND 200);
ALTER TABLE public.contracts ADD COLUMN code text;
ALTER TABLE public.contracts ADD COLUMN value numeric(14,2) CHECK (value IS NULL OR value >= 0);
ALTER TABLE public.contracts ADD COLUMN value_period text CHECK (value_period IN ('unico','mensal','anual'));

CREATE SEQUENCE public.contracts_code_seq;

-- Pelo menos 4 dígitos; passa a ter mais quando a sequência exigir (lpad sozinho truncaria).
CREATE FUNCTION public.next_contract_code() RETURNS text LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog, public AS $$
DECLARE numero bigint := nextval('public.contracts_code_seq');
BEGIN
  RETURN 'CT-' || lpad(numero::text, greatest(4, length(numero::text)), '0');
END $$;

-- Contratos existentes recebem o código na ordem em que foram criados.
WITH ordenados AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS numero FROM public.contracts
)
UPDATE public.contracts c SET code = 'CT-' || lpad(o.numero::text, greatest(4, length(o.numero::text)), '0')
FROM ordenados o WHERE o.id = c.id;

SELECT setval('public.contracts_code_seq', greatest((SELECT count(*) FROM public.contracts), 1), (SELECT count(*) FROM public.contracts) > 0);

ALTER TABLE public.contracts ALTER COLUMN code SET DEFAULT public.next_contract_code();
ALTER TABLE public.contracts ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX contracts_code_key ON public.contracts (code);
ALTER SEQUENCE public.contracts_code_seq OWNED BY public.contracts.code;

GRANT USAGE ON SEQUENCE public.contracts_code_seq TO plugga_runtime;
GRANT EXECUTE ON FUNCTION public.next_contract_code() TO plugga_runtime;

COMMIT;
