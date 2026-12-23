-- Grupos de categorias viram cadastro próprio (Configurações do Financeiro 08J): por empresa e tipo, com ordem na tela,
-- grupo vazio, renomear e excluir só o vazio. O código continua o prefixo de dois níveis ("2.01") e nenhum código muda.
--
-- `categorias_financeiras.grupo_nome` continua (é o que relatórios, exportações e centro de custo leem) e acompanha o
-- nome do grupo. O gatilho preenche `grupo_id` de toda categoria nova, venha de onde vier.
--
-- Só a gerência do Financeiro grava. Nenhum grupo é criado por aqui além dos que as categorias existentes já formam.
BEGIN;

CREATE TABLE public.grupos_de_categorias (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  tipo public.financeiro_tipo_categoria NOT NULL,
  codigo text NOT NULL,
  nome text NOT NULL,
  ordem integer NOT NULL DEFAULT 0,
  created_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT grupos_de_categorias_pkey PRIMARY KEY (id),
  CONSTRAINT grupos_de_categorias_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
-- O nome entra na chave porque o plano antigo pode ter o mesmo prefixo com nomes (ou tipos) diferentes: nada se funde.
CREATE UNIQUE INDEX grupos_de_categorias_company_id_tipo_codigo_nome_key ON public.grupos_de_categorias (company_id, tipo, codigo, nome);

ALTER TABLE public.categorias_financeiras ADD COLUMN grupo_id uuid;

-- As categorias existentes formam os grupos, na ordem do código. A migração roda como dona das tabelas, que sob
-- FORCE só lê: a trava sai só dentro desta transação, para preencher `grupo_id`.
INSERT INTO public.grupos_de_categorias (company_id, tipo, codigo, nome, ordem)
SELECT company_id, tipo, codigo, grupo_nome,
  row_number() OVER (PARTITION BY company_id, tipo ORDER BY string_to_array(codigo, '.')::int[], grupo_nome)
FROM (SELECT DISTINCT company_id, tipo, split_part(codigo, '.', 1) || '.' || split_part(codigo, '.', 2) AS codigo, grupo_nome
      FROM public.categorias_financeiras) existentes;

ALTER TABLE public.categorias_financeiras NO FORCE ROW LEVEL SECURITY;
UPDATE public.categorias_financeiras c SET grupo_id = g.id
FROM public.grupos_de_categorias g
WHERE g.company_id = c.company_id AND g.tipo = c.tipo AND g.nome = c.grupo_nome
  AND g.codigo = split_part(c.codigo, '.', 1) || '.' || split_part(c.codigo, '.', 2);
ALTER TABLE public.categorias_financeiras FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categorias_financeiras ADD CONSTRAINT categorias_financeiras_grupo_id_fkey
  FOREIGN KEY (grupo_id) REFERENCES public.grupos_de_categorias(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX categorias_financeiras_grupo_id_idx ON public.categorias_financeiras (grupo_id);

-- Categoria nova entra no grupo do prefixo, tipo e nome; sem ele, o grupo nasce no fim da ordem. Roda com os
-- privilégios de quem insere (o RLS de gerência vale também aqui).
CREATE FUNCTION public.categoria_entra_no_grupo() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $fn$
DECLARE prefixo text := split_part(NEW.codigo, '.', 1) || '.' || split_part(NEW.codigo, '.', 2);
BEGIN
  IF NEW.grupo_id IS NULL THEN
    INSERT INTO public.grupos_de_categorias (company_id, tipo, codigo, nome, ordem)
    SELECT NEW.company_id, NEW.tipo, prefixo, NEW.grupo_nome,
      COALESCE((SELECT max(ordem) FROM public.grupos_de_categorias WHERE company_id = NEW.company_id AND tipo = NEW.tipo), 0) + 1
    ON CONFLICT (company_id, tipo, codigo, nome) DO NOTHING;
    SELECT id INTO NEW.grupo_id FROM public.grupos_de_categorias
      WHERE company_id = NEW.company_id AND tipo = NEW.tipo AND codigo = prefixo AND nome = NEW.grupo_nome;
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER categorias_financeiras_grupo BEFORE INSERT ON public.categorias_financeiras
  FOR EACH ROW EXECUTE FUNCTION public.categoria_entra_no_grupo();

ALTER TABLE public.grupos_de_categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grupos_de_categorias FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.grupos_de_categorias FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
DO $dona$
BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.grupos_de_categorias FOR SELECT TO %I USING (true)', current_user);
END $dona$;

GRANT SELECT, DELETE ON public.grupos_de_categorias TO plugga_runtime;
GRANT INSERT (company_id, tipo, codigo, nome, ordem, created_at, updated_at) ON public.grupos_de_categorias TO plugga_runtime;
GRANT UPDATE (nome, ordem, updated_at) ON public.grupos_de_categorias TO plugga_runtime;

CREATE POLICY rls_ler ON public.grupos_de_categorias FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'])));
CREATE POLICY rls_gerencia_inserir ON public.grupos_de_categorias FOR INSERT TO plugga_runtime
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'], true)));
CREATE POLICY rls_gerencia_atualizar ON public.grupos_de_categorias FOR UPDATE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'], true)));
CREATE POLICY rls_gerencia_excluir ON public.grupos_de_categorias FOR DELETE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'], true)));

COMMIT;
