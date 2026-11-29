-- Relatórios do Financeiro (PLU-360), fatia R5: a leitura dos lançamentos para a exportação (Excel e CSV).
--
-- Uma função nova, no mesmo padrão das do motor (20261130010000): SECURITY DEFINER (o dono lê as tabelas),
-- `search_path` fixo, SQL estático (a base de data é ramo de UNION ALL; nada interpolado), EXECUTE só do
-- `plugga_runtime` (PUBLIC revogado), e a tela `financeiro.relatorios` conferida dentro: sem a tela ou sem sessão não
-- devolve linha nenhuma. Nenhuma política nasce em tabela-base (lição do S1 do Centro de custo) e nenhuma escrita.
--
-- Devolve todos os lançamentos do relatório (os mesmos filtros do resultado, sem a chave da linha), uma linha por
-- lançamento, com só as colunas da planilha: código (tipo e número), data na base, descrição, empresa, grupo,
-- categoria, favorecido, projeto, conta, situação e valor (o baixado, quando há baixa; D3). `p_limite` corta a lista
-- (até 20.001, para o servidor saber que passou do teto) e `total` é quantos existem, antes do corte.
--
-- A função do resultado e a da lista da linha não mudam aqui.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE FUNCTION plugga_security.relatorio_exportacao(
  p_lados text[], p_empresas text[], p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text,
  p_hoje timestamptz, p_situacao text,
  p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[],
  p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean, p_limite integer)
RETURNS TABLE(id uuid, tipo text, numero integer, empresa text, descricao text, favorecido text, situacao text, dia text,
  grupo_codigo text, grupo_nome text, cat_codigo text, cat_nome text, projeto text, conta text, valor numeric, total bigint)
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
    SELECT c.id, c.tipo::text AS tipo, c.numero, c.company_id, c.descricao, c.created_at,
           CASE WHEN c.tipo = 'saida' THEN forn.nome ELSE cli.name END::text AS favorecido,
           CASE WHEN c.liquidado_em IS NOT NULL THEN 'realizada' WHEN c.vencimento < p_hoje THEN 'vencida' ELSE 'aberta' END AS situacao,
           CASE p_base
             WHEN 'realizado' THEN to_char(c.liquidado_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             WHEN 'vencimento' THEN to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             ELSE CASE WHEN c.tipo = 'entrada' THEN c.competencia ELSE to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM') END || '-01'
           END AS dia,
           substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') AS grupo_codigo, cat.grupo_nome, cat.codigo AS cat_codigo, cat.nome AS cat_nome,
           obr.nome::text AS projeto, cc.nome::text AS conta,
           CASE WHEN c.liquidado_em IS NOT NULL AND c.tipo = 'entrada' THEN coalesce(c.valor_recebido, c.valor) ELSE c.valor END AS valor_base
      FROM candidatas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
      LEFT JOIN public.fornecedores forn ON forn.id = c.fornecedor_id
      LEFT JOIN public.clients cli ON cli.id = c.client_id
      LEFT JOIN public.obras obr ON obr.id = c.obra_id
      LEFT JOIN public.contas_correntes cc ON cc.id = c.conta_corrente_id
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
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
  )
  -- O total vem de uma janela sobre as linhas já filtradas (antes do LIMIT): contado numa subconsulta ao lado, ele seria
  -- recalculado para cada linha devolvida.
  SELECT f.id, f.tipo, f.numero, f.company_id, f.descricao, f.favorecido, f.situacao, f.dia,
         f.grupo_codigo, f.grupo_nome, f.cat_codigo, f.cat_nome, f.projeto, f.conta, f.valor_base, count(*) OVER ()
    FROM filtradas f
   ORDER BY f.tipo, f.dia, f.numero, f.created_at, f.id
   LIMIT greatest(0, least(p_limite, 20001))
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_exportacao(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_exportacao(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, integer) TO plugga_runtime;

COMMIT;
