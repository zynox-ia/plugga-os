-- Relatórios e modelos da equipe do Financeiro (PLU-360), fatia R4.
--
-- Decisão A1 do André (29/11/2026): relatórios e modelos são da EQUIPE. Quem tem a tela `financeiro.relatorios` vê e
-- usa todos, com o nome de quem criou; só o autor ou a gerência do Financeiro edita ou apaga. Os valores não ficam
-- guardados: o relatório guarda só a definição (modelo, filtros, período) e é recalculado ao abrir.
--
--   - `relatorios_do_financeiro`: uma linha por relatório ou modelo. Sem `company_id` (a empresa é um filtro da
--     definição, em lista; vazia = as duas) e sem tabelas filhas. O período é um atalho ("mês passado" se recalcula
--     a cada uso, decisão A2) OU duas datas fixas, nunca os dois (CHECK).
--   - RLS: SELECT e INSERT exigem a tela (o INSERT, ainda, o autor = a própria sessão); UPDATE e DELETE exigem a tela E
--     (ser o autor OU a gerência, o mesmo `tem_tela(..., true)` do cadastro de categorias). O banco é quem decide,
--     não só o controlador.
--   - Gatilho: o autor, a espécie, o id e a criação não mudam; `updated_at` ("Gerado em" na tela) é do banco.
--   - Função SECURITY DEFINER `nomes_dos_autores_de_relatorios`: o Financeiro não lê `users`; devolve só id e nome de
--     quem criou algum relatório, e só para quem tem a tela (molde `nomes_do_centro_de_custo`).
--
-- Tabela nova, sem tocar em nenhuma tabela-base: nenhuma política nova em `lancamentos`.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE public.relatorios_do_financeiro (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  criado_por_id uuid NOT NULL,
  -- `relatorio` (da equipe, valores sempre atuais) ou `modelo` (ponto de partida do seletor, "Modelos da equipe").
  especie text NOT NULL,
  nome text NOT NULL,
  modelo text NOT NULL,
  -- Só os filtros do modelo, validados pelo contrato (`filtrosDoRelatorioSchema`): listas de ids e códigos, nunca nomes.
  filtros jsonb NOT NULL DEFAULT '{}'::jsonb,
  atalho text,
  de date,
  ate date,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT relatorios_do_financeiro_pkey PRIMARY KEY (id),
  CONSTRAINT relatorios_do_financeiro_criado_por_id_fkey FOREIGN KEY (criado_por_id) REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT relatorios_do_financeiro_especie_valida CHECK (especie IN ('relatorio', 'modelo')),
  CONSTRAINT relatorios_do_financeiro_nome_valido CHECK (char_length(btrim(nome)) BETWEEN 1 AND 100),
  CONSTRAINT relatorios_do_financeiro_modelo_valido CHECK (modelo IN ('categorias', 'impostos', 'fornecedor', 'cliente', 'projeto', 'fluxo', 'abertas', 'comparativo')),
  CONSTRAINT relatorios_do_financeiro_filtros_objeto CHECK (jsonb_typeof(filtros) = 'object'),
  -- Um atalho OU as duas datas (de 2000 a 2100, o fim não antes do início): nunca os dois, nunca nenhum.
  CONSTRAINT relatorios_do_financeiro_periodo_valido CHECK (
    (atalho IS NOT NULL AND atalho IN ('mes', 'anterior', 'trimestre', 'ano') AND de IS NULL AND ate IS NULL)
    OR (atalho IS NULL AND de IS NOT NULL AND ate IS NOT NULL AND de <= ate AND de >= DATE '2000-01-01' AND ate <= DATE '2100-12-31'))
);

-- A lista: os mais recentes de cada espécie.
CREATE INDEX relatorios_do_financeiro_lista_idx ON public.relatorios_do_financeiro (especie, updated_at DESC);
CREATE INDEX relatorios_do_financeiro_criado_por_id_idx ON public.relatorios_do_financeiro (criado_por_id);

-- O autor, a espécie, o id e a criação não mudam; `updated_at` é do banco ("Gerado em" na tela).
CREATE FUNCTION public.relatorios_do_financeiro_imutaveis() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NEW.id <> OLD.id OR NEW.criado_por_id <> OLD.criado_por_id OR NEW.especie <> OLD.especie OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'o autor, a espécie e a criação do relatório não mudam' USING ERRCODE = 'check_violation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$fn$;
CREATE TRIGGER relatorios_do_financeiro_imutaveis BEFORE UPDATE ON public.relatorios_do_financeiro
  FOR EACH ROW EXECUTE FUNCTION public.relatorios_do_financeiro_imutaveis();

-- RLS: mesmo regime das demais tabelas do Financeiro.
ALTER TABLE public.relatorios_do_financeiro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relatorios_do_financeiro FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.relatorios_do_financeiro FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
DO $dono$
BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.relatorios_do_financeiro FOR SELECT TO %I USING (true)', current_user);
END $dono$;

GRANT SELECT, INSERT, DELETE ON public.relatorios_do_financeiro TO plugga_runtime;
-- Edita-se a definição; o autor, a espécie e a criação ficam de fora (e o gatilho confere).
GRANT UPDATE (nome, modelo, filtros, atalho, de, ate, updated_at) ON public.relatorios_do_financeiro TO plugga_runtime;

CREATE POLICY rls_ler ON public.relatorios_do_financeiro FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios'])));
CREATE POLICY rls_inserir ON public.relatorios_do_financeiro FOR INSERT TO plugga_runtime
  WITH CHECK (criado_por_id = (SELECT plugga_security.usuario_id())
    AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios'])));
-- Editar e apagar: a tela E (o autor OU a gerência do Financeiro).
CREATE POLICY rls_atualizar ON public.relatorios_do_financeiro FOR UPDATE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
    AND (criado_por_id = (SELECT plugga_security.usuario_id()) OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios'], true))))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
    AND (criado_por_id = (SELECT plugga_security.usuario_id()) OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios'], true))));
CREATE POLICY rls_apagar ON public.relatorios_do_financeiro FOR DELETE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
    AND (criado_por_id = (SELECT plugga_security.usuario_id()) OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios'], true))));

-- O nome de quem criou, para quem não lê `users`: só id e nome, só de quem criou algum relatório (`alvos`), e só para
-- quem tem a tela. Sem a tela, não devolve nada.
CREATE FUNCTION plugga_security.nomes_dos_autores_de_relatorios(alvos uuid[])
RETURNS TABLE(id uuid, nome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT u.id, u.name::text
    FROM public.users u
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
     AND $1 IS NOT NULL
     AND u.id = ANY($1)
     AND EXISTS (SELECT 1 FROM public.relatorios_do_financeiro r WHERE r.criado_por_id = u.id)
$fn$;
REVOKE ALL ON FUNCTION plugga_security.nomes_dos_autores_de_relatorios(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.nomes_dos_autores_de_relatorios(uuid[]) TO plugga_runtime;

COMMIT;
