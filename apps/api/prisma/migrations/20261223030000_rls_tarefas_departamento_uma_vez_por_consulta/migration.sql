-- Desempenho, sem mudar quem enxerga ou altera o quê: a permissão por departamento das Tarefas passa a ser avaliada uma
-- vez por consulta, não por linha. no_departamento(departamento) era chamada em cada linha de `tarefas`, e de novo na
-- subconsulta de cada ocorrência: cada contagem do Dashboard levava de 0,7 a 1 s.
--
-- A expressão nova é a própria no_departamento() aberta em duas partes que não dependem da linha:
--   plataforma()  OU  o departamento está entre os que a pessoa tem com alguma tela.
-- (SELECT no_departamento(departamento)) não serviria: correlacionada com a coluna, segue rodando por linha.
--
-- Só as três políticas de `tarefas`: ocorrências e evidências herdam delas pelo EXISTS. As funções e as políticas das
-- outras tabelas que usam no_departamento() continuam como estão; quem mudar a regra muda as duas funções.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE FUNCTION plugga_security.departamentos_da_pessoa() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT ARRAY(
    SELECT d.departamento FROM public.user_departamentos d
    WHERE d.user_id = plugga_security.usuario_id() AND cardinality(d.telas) > 0
  )
$fn$;
REVOKE ALL ON FUNCTION plugga_security.departamentos_da_pessoa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.departamentos_da_pessoa() TO plugga_runtime;

ALTER POLICY rls_ler ON public.tarefas
  USING ((SELECT plugga_security.plataforma()) OR departamento = ANY ((SELECT plugga_security.departamentos_da_pessoa())::text[]));
ALTER POLICY rls_inserir ON public.tarefas
  WITH CHECK (((SELECT plugga_security.plataforma()) OR departamento = ANY ((SELECT plugga_security.departamentos_da_pessoa())::text[]))
    AND criado_por_id = plugga_security.usuario_id());
ALTER POLICY rls_atualizar ON public.tarefas
  USING ((SELECT plugga_security.plataforma()) OR departamento = ANY ((SELECT plugga_security.departamentos_da_pessoa())::text[]))
  WITH CHECK ((SELECT plugga_security.plataforma()) OR departamento = ANY ((SELECT plugga_security.departamentos_da_pessoa())::text[]));

COMMIT;
