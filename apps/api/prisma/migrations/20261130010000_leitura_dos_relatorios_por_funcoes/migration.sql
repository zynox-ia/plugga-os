-- Relatórios do Financeiro (PLU-360), fatia R3a: o motor por dimensões lê por funções SECURITY DEFINER.
--
-- A tela `financeiro.relatorios` mostra tudo (decisão A6 do André): quem tem a tela vê as entradas e as saídas, só
-- leitura, mesmo sem Contas a pagar/receber. Pela lição do S1 do Centro de custo (a 20261129160000), a leitura NÃO
-- entra por política de SELECT nas tabelas-base: uma subconsulta de política enxerga o que a política da tabela-mãe
-- deixa ver, e as políticas das tabelas filhas (anexos, histórico, UCs, fila do OMIE) decidem pela visibilidade do
-- lançamento. Nenhuma política nasce aqui; a tela lê por projeções estritas.
--
-- As funções: SECURITY DEFINER (o dono lê as tabelas), `search_path` fixo, SQL estático (sem EXECUTE, nada
-- interpolado: a dimensão do agrupamento e a base de data são ramos de CASE e de UNION ALL), EXECUTE só do
-- `plugga_runtime` (PUBLIC revogado), e cada uma confere a tela dentro dela: sem a tela, ou sem sessão, não devolve
-- linha nenhuma. Devolvem só o que o resultado, a lista da linha e as opções mostram, e nenhuma escreve.
--
-- Regras do motor (as mesmas do plano de implementação):
--   * Cancelado e transferência ficam sempre fora (D4).
--   * O valor é o efetivamente baixado quando há baixa (na entrada, `valor_recebido`; D3), senão o da conta (D1).
--   * Realizado: `liquidado_em` no período. Vencimento: `vencimento` no período. Competência: a entrada pelo mês da
--     `competencia`, a saída (que não tem competência) pelo mês do vencimento em Manaus (Q4); o dia de referência é o
--     primeiro do mês, e o chamador passa os limites já alinhados ao mês.
--   * Situação (fora do Realizado): realizada = liquidada; vencida = não liquidada com vencimento antes de hoje
--     (`p_hoje` = o início do dia de hoje em Manaus); senão, aberta (D2). A conta ainda não aprovada entra.
--   * Os filtros em lista somam entre si (OU) e se combinam (E). Cliente só vale na entrada e fornecedor só na saída.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ índices da consulta

-- O período do Realizado e da Competência (o Vencimento já tem `lancamentos_vencimento_idx`), e as listas de
-- "categoria/conta com movimento" das opções. Parciais: só o que conta (não cancelado).
CREATE INDEX lancamentos_liquidado_em_idx ON public.lancamentos (liquidado_em) WHERE liquidado_em IS NOT NULL AND cancelado_em IS NULL;
CREATE INDEX lancamentos_competencia_idx ON public.lancamentos (competencia) WHERE tipo = 'entrada' AND competencia IS NOT NULL AND cancelado_em IS NULL;
CREATE INDEX lancamentos_categoria_id_idx ON public.lancamentos (categoria_id) WHERE categoria_id IS NOT NULL AND cancelado_em IS NULL;
CREATE INDEX lancamentos_conta_corrente_id_idx ON public.lancamentos (conta_corrente_id) WHERE conta_corrente_id IS NOT NULL AND cancelado_em IS NULL;

-- ------------------------------------------------------------ o resultado

-- Os agregados por lado, grupo (a dimensão) e categoria: um SQL só para as cinco dimensões da R3a. `dim_id` é o
-- fornecedor, o cliente ou o projeto do agrupamento (nulo = "Sem X", e sempre nulo no agrupamento por grupo do plano).
-- `realizado` é a parte já baixada do `total`; o resto está em aberto.
CREATE FUNCTION plugga_security.relatorio_resultado(
  p_lados text[], p_empresas text[], p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text,
  p_hoje timestamptz, p_situacao text, p_agrupamento text,
  p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[],
  p_natureza text, p_so_com_projeto boolean)
RETURNS TABLE(lado text, dim_id uuid, dim_nome text, cat_codigo text, cat_nome text, cat_grupo_nome text, cat_natureza text,
  total numeric, realizado numeric, quantidade integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH candidatas AS (
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'realizado' AND l.cancelado_em IS NULL
       AND l.liquidado_em >= p_desde AND l.liquidado_em < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'vencimento' AND l.cancelado_em IS NULL
       AND l.vencimento >= p_desde AND l.vencimento < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'entrada' AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'saida' AND l.vencimento >= p_desde AND l.vencimento < p_antes
  ),
  filtradas AS (
    SELECT c.tipo::text AS lado, c.liquidado_em,
           CASE p_agrupamento
             WHEN 'fornecedor' THEN CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id END
             WHEN 'cliente' THEN CASE WHEN c.tipo = 'entrada' THEN c.client_id END
             WHEN 'projeto' THEN c.obra_id
           END AS dim_id,
           cat.codigo AS cat_codigo, cat.nome AS cat_nome, cat.grupo_nome AS cat_grupo_nome, cat.natureza::text AS cat_natureza,
           CASE WHEN c.liquidado_em IS NOT NULL AND c.tipo = 'entrada' THEN coalesce(c.valor_recebido, c.valor) ELSE c.valor END AS valor_base
      FROM candidatas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
     WHERE c.origem <> 'transferencia'
       AND c.tipo::text = ANY(p_lados)
       AND (cardinality(p_empresas) = 0 OR c.company_id = ANY(p_empresas))
       AND (cardinality(p_clientes) = 0 OR (c.tipo = 'entrada' AND c.client_id = ANY(p_clientes)))
       AND (cardinality(p_fornecedores) = 0 OR (c.tipo = 'saida' AND c.fornecedor_id = ANY(p_fornecedores)))
       AND (cardinality(p_projetos) = 0 OR c.obra_id = ANY(p_projetos))
       AND (cardinality(p_contas) = 0 OR c.conta_corrente_id = ANY(p_contas))
       AND (cardinality(p_grupos) = 0 OR substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') = ANY(p_grupos))
       AND (cardinality(p_categorias) = 0 OR cat.codigo = ANY(p_categorias))
       AND (p_natureza IS NULL OR cat.natureza::text = p_natureza)
       AND (NOT p_so_com_projeto OR c.obra_id IS NOT NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
  )
  SELECT f.lado, f.dim_id, coalesce(forn.nome, cli.name, obr.nome)::text,
         f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza,
         sum(f.valor_base), sum(CASE WHEN f.liquidado_em IS NOT NULL THEN f.valor_base ELSE 0 END), count(*)::integer
    FROM filtradas f
    LEFT JOIN public.fornecedores forn ON p_agrupamento = 'fornecedor' AND forn.id = f.dim_id
    LEFT JOIN public.clients cli ON p_agrupamento = 'cliente' AND cli.id = f.dim_id
    LEFT JOIN public.obras obr ON p_agrupamento = 'projeto' AND obr.id = f.dim_id
   GROUP BY f.lado, f.dim_id, forn.nome, cli.name, obr.nome, f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_resultado(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_resultado(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean) TO plugga_runtime;

-- ------------------------------------------------------------ os lançamentos de uma linha

-- Os lançamentos que somam uma linha (até 500, `total` e `soma` são de todos). Os mesmos filtros do resultado, mais a
-- chave do grupo e a da linha que o resultado devolveu; o banco as refaz com as mesmas expressões (o servidor não as
-- interpreta): no agrupamento por grupo do plano, grupo = "2.01|Nome do grupo" (ou "sem") e linha = "código|nome"
-- (ou "sem", a categoria que falta); nos demais, grupo = o id do fornecedor, do cliente ou do projeto (ou "sem").
-- Só as colunas da lista: nada de anexos, histórico, UCs, fila do OMIE nem observação.
CREATE FUNCTION plugga_security.relatorio_lancamentos(
  p_lados text[], p_empresas text[], p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text,
  p_hoje timestamptz, p_situacao text, p_agrupamento text,
  p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[],
  p_natureza text, p_so_com_projeto boolean, p_chave_grupo text, p_chave_linha text, p_limite integer)
RETURNS TABLE(id uuid, tipo text, numero integer, empresa text, descricao text, favorecido text, situacao text,
  dia text, vencimento text, liquidado_em text, valor numeric, total bigint, soma numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH candidatas AS (
    SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'realizado' AND l.cancelado_em IS NULL
       AND l.liquidado_em >= p_desde AND l.liquidado_em < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'vencimento' AND l.cancelado_em IS NULL
       AND l.vencimento >= p_desde AND l.vencimento < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'entrada' AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
    UNION ALL
    SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'saida' AND l.vencimento >= p_desde AND l.vencimento < p_antes
  ),
  filtradas AS (
    SELECT c.id, c.tipo::text AS tipo, c.numero, c.company_id, c.descricao, c.liquidado_em, c.vencimento, c.created_at,
           CASE WHEN c.tipo = 'saida' THEN forn.nome ELSE cli.name END::text AS favorecido,
           CASE WHEN c.liquidado_em IS NOT NULL THEN 'realizada' WHEN c.vencimento < p_hoje THEN 'vencida' ELSE 'aberta' END AS situacao,
           CASE p_base
             WHEN 'realizado' THEN to_char(c.liquidado_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             WHEN 'vencimento' THEN to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             ELSE CASE WHEN c.tipo = 'entrada' THEN c.competencia ELSE to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM') END || '-01'
           END AS dia,
           CASE WHEN c.liquidado_em IS NOT NULL AND c.tipo = 'entrada' THEN coalesce(c.valor_recebido, c.valor) ELSE c.valor END AS valor_base
      FROM candidatas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
      LEFT JOIN public.fornecedores forn ON forn.id = c.fornecedor_id
      LEFT JOIN public.clients cli ON cli.id = c.client_id
     WHERE c.origem <> 'transferencia'
       AND c.tipo::text = ANY(p_lados)
       AND (cardinality(p_empresas) = 0 OR c.company_id = ANY(p_empresas))
       AND (cardinality(p_clientes) = 0 OR (c.tipo = 'entrada' AND c.client_id = ANY(p_clientes)))
       AND (cardinality(p_fornecedores) = 0 OR (c.tipo = 'saida' AND c.fornecedor_id = ANY(p_fornecedores)))
       AND (cardinality(p_projetos) = 0 OR c.obra_id = ANY(p_projetos))
       AND (cardinality(p_contas) = 0 OR c.conta_corrente_id = ANY(p_contas))
       AND (cardinality(p_grupos) = 0 OR substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') = ANY(p_grupos))
       AND (cardinality(p_categorias) = 0 OR cat.codigo = ANY(p_categorias))
       AND (p_natureza IS NULL OR cat.natureza::text = p_natureza)
       AND (NOT p_so_com_projeto OR c.obra_id IS NOT NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
       AND (CASE p_agrupamento
              WHEN 'fornecedor' THEN coalesce(CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id::text END, 'sem')
              WHEN 'cliente' THEN coalesce(CASE WHEN c.tipo = 'entrada' THEN c.client_id::text END, 'sem')
              WHEN 'projeto' THEN coalesce(c.obra_id::text, 'sem')
              ELSE CASE WHEN cat.id IS NULL THEN 'sem' ELSE substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') || '|' || cat.grupo_nome END
            END) = p_chave_grupo
       AND (CASE WHEN cat.id IS NULL THEN 'sem' ELSE cat.codigo || '|' || cat.nome END) = p_chave_linha
  ),
  totais AS (
    SELECT count(*) AS total, coalesce(sum(valor_base), 0) AS soma FROM filtradas
  )
  SELECT f.id, f.tipo, f.numero, f.company_id, f.descricao, f.favorecido, f.situacao, f.dia,
         to_char(f.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD'),
         to_char(f.liquidado_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD'),
         f.valor_base, t.total, t.soma
    FROM filtradas f CROSS JOIN totais t
   ORDER BY f.dia, f.numero, f.created_at, f.id
   LIMIT greatest(0, least(p_limite, 500))
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_lancamentos(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_lancamentos(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, text, text, integer) TO plugga_runtime;

-- ------------------------------------------------------------ as opções dos filtros

-- O plano de categorias das empresas pedidas (vazio = as duas): as ativas, e as inativas que têm movimento (para o
-- filtro poder escolher uma categoria que já foi usada). Grupo = os dois primeiros níveis do código.
CREATE FUNCTION plugga_security.relatorio_plano(p_empresas text[])
RETURNS TABLE(empresa text, codigo text, nome text, tipo text, natureza text, grupo_codigo text, grupo_nome text, ativa boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT cat.company_id, cat.codigo, cat.nome, cat.tipo::text, cat.natureza::text,
         substring(cat.codigo from '^[^.]+(?:\.[^.]+)?'), cat.grupo_nome, cat.ativa
    FROM public.categorias_financeiras cat
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
     AND (cardinality(p_empresas) = 0 OR cat.company_id = ANY(p_empresas))
     AND (cat.ativa OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.categoria_id = cat.id AND l.cancelado_em IS NULL))
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_plano(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_plano(text[]) TO plugga_runtime;

-- Uma das quatro listas dos filtros ('fornecedores', 'clientes', 'projetos' ou 'contas'): só quem tem lançamento não
-- cancelado, pelo nome (sem acento, em ordem), com a busca por trecho do nome (`p_termo` já sem acento e em minúsculas,
-- como o do Centro de custo) e o teto (até 500). `total` é quantos existem, antes do teto. Projeto e conta levam a
-- empresa e respeitam as empresas pedidas; fornecedor e cliente não são de uma empresa só.
CREATE FUNCTION plugga_security.relatorio_opcoes(p_lista text, p_empresas text[], p_termo text, p_limite integer)
RETURNS TABLE(id uuid, nome text, empresa text, total integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH achados AS (
    SELECT f.id, f.nome::text AS nome, NULL::text AS empresa
      FROM public.fornecedores f
     WHERE p_lista = 'fornecedores' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND (p_termo IS NULL OR position(p_termo IN plugga_security.sem_acento(f.nome)) > 0)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.fornecedor_id = f.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT c.id, c.name::text, NULL::text
      FROM public.clients c
     WHERE p_lista = 'clientes' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND (p_termo IS NULL OR position(p_termo IN plugga_security.sem_acento(c.name)) > 0)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.client_id = c.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT o.id, o.nome::text, o.company_id
      FROM public.obras o
     WHERE p_lista = 'projetos' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND (cardinality(p_empresas) = 0 OR o.company_id = ANY(p_empresas))
       AND (p_termo IS NULL OR position(p_termo IN plugga_security.sem_acento(o.nome)) > 0)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.obra_id = o.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT cc.id, cc.nome::text, cc.company_id
      FROM public.contas_correntes cc
     WHERE p_lista = 'contas' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND (cardinality(p_empresas) = 0 OR cc.company_id = ANY(p_empresas))
       AND (p_termo IS NULL OR position(p_termo IN plugga_security.sem_acento(cc.nome)) > 0)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.conta_corrente_id = cc.id AND l.cancelado_em IS NULL)
  )
  SELECT a.id, a.nome, a.empresa, (count(*) OVER ())::integer
    FROM achados a
   ORDER BY plugga_security.sem_acento(a.nome), a.id
   LIMIT greatest(0, least(p_limite, 500))
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_opcoes(text, text[], text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_opcoes(text, text[], text, integer) TO plugga_runtime;

COMMIT;
