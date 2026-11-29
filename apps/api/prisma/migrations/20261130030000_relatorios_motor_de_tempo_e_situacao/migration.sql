-- Relatórios do Financeiro (PLU-360), fatia R3b: o motor passa a agrupar por tempo (janela do período) e por situação
-- (faixa de atraso e contas pendentes).
--
-- Recria as duas funções do resultado (`relatorio_resultado` e `relatorio_lancamentos`) com o mesmo padrão da
-- 20261130010000: SECURITY DEFINER, `search_path` fixo, SQL estático (a janela, a faixa e a base de data são ramos de
-- CASE; nada interpolado), PUBLIC revogado, EXECUTE só do `plugga_runtime`, e a tela `financeiro.relatorios` conferida
-- dentro. Nenhuma política nasce em tabela-base. As funções do plano e das opções não mudam.
--
-- O que muda:
--   * `p_janela` ('dia' | 'semana' | 'mes') e o agrupamento 'periodo': o grupo é o primeiro dia da janela no calendário
--     de Manaus (`date_trunc` sobre `timestamp` sem fuso, sobre o dia de Manaus da base; a semana é a ISO e começa na
--     segunda). Na base Competência o dia de referência é o primeiro do mês (a entrada pela competência, a saída pelo
--     mês do vencimento, Q4).
--   * o agrupamento 'atraso' (D7), contra o hoje de Manaus (`p_hoje`): `a_vencer` (vence hoje ou depois), `ate_30`
--     (1 a 30 dias de atraso), `de_31_a_60` e `mais_de_60`.
--   * `p_so_pendentes`: só o que não foi liquidado (Contas em aberto e vencidas). A conta ainda não aprovada entra, e
--     a cancelada nunca (D2).
--   * o resultado devolve `dim_chave` (o início da janela, `aaaa-mm-dd`, ou a faixa), e a lista da linha refaz a mesma
--     chave para achar o grupo. `relatorio_resultado` mantém os 18 primeiros argumentos e ganha os dois novos no fim,
--     com padrão; `relatorio_lancamentos` os recebe antes das chaves.
--
-- As assinaturas mudam, então as funções antigas caem e as novas nascem com os mesmos privilégios.
BEGIN;
SET LOCAL lock_timeout = '15s';

DROP FUNCTION plugga_security.relatorio_resultado(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean);
DROP FUNCTION plugga_security.relatorio_lancamentos(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, text, text, integer);

-- O resultado: os agregados por lado, grupo da dimensão (fornecedor, cliente, projeto, janela ou faixa) e categoria.
CREATE FUNCTION plugga_security.relatorio_resultado(
  p_lados text[], p_empresas text[], p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text,
  p_hoje timestamptz, p_situacao text, p_agrupamento text,
  p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[],
  p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean DEFAULT false, p_janela text DEFAULT NULL)
RETURNS TABLE(lado text, dim_id uuid, dim_nome text, dim_chave text, cat_codigo text, cat_nome text, cat_grupo_nome text, cat_natureza text,
  total numeric, realizado numeric, quantidade integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH candidatas AS (
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'realizado' AND l.cancelado_em IS NULL
       AND l.liquidado_em >= p_desde AND l.liquidado_em < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'vencimento' AND l.cancelado_em IS NULL
       AND l.vencimento >= p_desde AND l.vencimento < p_antes
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'entrada' AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
    UNION ALL
    SELECT l.id, l.tipo, l.company_id, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
           l.valor, l.valor_recebido, l.vencimento, l.competencia, l.liquidado_em, l.origem
      FROM public.lancamentos l
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND p_base = 'competencia' AND l.cancelado_em IS NULL
       AND l.tipo = 'saida' AND l.vencimento >= p_desde AND l.vencimento < p_antes
  ),
  datadas AS (
    -- O dia de referência na base (o dia de Manaus; na Competência, o primeiro do mês) e os dias de atraso contra o
    -- hoje de Manaus (zero ou negativo: a vencer).
    SELECT c.*,
           CASE p_base
             WHEN 'realizado' THEN (c.liquidado_em AT TIME ZONE 'America/Manaus')::date
             WHEN 'vencimento' THEN (c.vencimento AT TIME ZONE 'America/Manaus')::date
             ELSE CASE WHEN c.tipo = 'entrada' THEN (c.competencia || '-01')::date
                       ELSE date_trunc('month', c.vencimento AT TIME ZONE 'America/Manaus')::date END
           END AS dia_ref,
           (p_hoje AT TIME ZONE 'America/Manaus')::date - (c.vencimento AT TIME ZONE 'America/Manaus')::date AS dias_de_atraso
      FROM candidatas c
  ),
  marcadas AS (
    -- A chave do grupo no agrupamento por período (o primeiro dia da janela: o dia, a semana ISO, que começa na
    -- segunda, ou o mês) ou por faixa de atraso (D7). `date_trunc` sobre `timestamp` (sem fuso), para não depender
    -- do fuso da sessão.
    SELECT d.*,
           CASE p_agrupamento
             WHEN 'periodo' THEN to_char(
               CASE p_janela
                 WHEN 'dia' THEN d.dia_ref
                 WHEN 'semana' THEN date_trunc('week', d.dia_ref::timestamp)::date
                 WHEN 'mes' THEN date_trunc('month', d.dia_ref::timestamp)::date
               END, 'YYYY-MM-DD')
             WHEN 'atraso' THEN
               CASE WHEN d.dias_de_atraso <= 0 THEN 'a_vencer' WHEN d.dias_de_atraso <= 30 THEN 'ate_30'
                    WHEN d.dias_de_atraso <= 60 THEN 'de_31_a_60' ELSE 'mais_de_60' END
           END AS tempo_chave
      FROM datadas d
  ),
  filtradas AS (
    SELECT c.tipo::text AS lado, c.liquidado_em, c.tempo_chave,
           CASE p_agrupamento
             WHEN 'fornecedor' THEN CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id END
             WHEN 'cliente' THEN CASE WHEN c.tipo = 'entrada' THEN c.client_id END
             WHEN 'projeto' THEN c.obra_id
           END AS dim_id,
           cat.codigo AS cat_codigo, cat.nome AS cat_nome, cat.grupo_nome AS cat_grupo_nome, cat.natureza::text AS cat_natureza,
           CASE WHEN c.liquidado_em IS NOT NULL AND c.tipo = 'entrada' THEN coalesce(c.valor_recebido, c.valor) ELSE c.valor END AS valor_base
      FROM marcadas c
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
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
  )
  SELECT f.lado, f.dim_id, coalesce(forn.nome, cli.name, obr.nome)::text, f.tempo_chave,
         f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza,
         sum(f.valor_base), sum(CASE WHEN f.liquidado_em IS NOT NULL THEN f.valor_base ELSE 0 END), count(*)::integer
    FROM filtradas f
    LEFT JOIN public.fornecedores forn ON p_agrupamento = 'fornecedor' AND forn.id = f.dim_id
    LEFT JOIN public.clients cli ON p_agrupamento = 'cliente' AND cli.id = f.dim_id
    LEFT JOIN public.obras obr ON p_agrupamento = 'projeto' AND obr.id = f.dim_id
   GROUP BY f.lado, f.dim_id, forn.nome, cli.name, obr.nome, f.tempo_chave, f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza
$fn$;

-- Os lançamentos de uma linha (até 500; `total` e `soma` são de todos), com os mesmos filtros do resultado.
CREATE FUNCTION plugga_security.relatorio_lancamentos(
  p_lados text[], p_empresas text[], p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text,
  p_hoje timestamptz, p_situacao text, p_agrupamento text,
  p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[],
  p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean, p_janela text, p_chave_grupo text, p_chave_linha text, p_limite integer)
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
  datadas AS (
    -- O dia de referência na base (o dia de Manaus; na Competência, o primeiro do mês) e os dias de atraso contra o
    -- hoje de Manaus (zero ou negativo: a vencer).
    SELECT c.*,
           CASE p_base
             WHEN 'realizado' THEN (c.liquidado_em AT TIME ZONE 'America/Manaus')::date
             WHEN 'vencimento' THEN (c.vencimento AT TIME ZONE 'America/Manaus')::date
             ELSE CASE WHEN c.tipo = 'entrada' THEN (c.competencia || '-01')::date
                       ELSE date_trunc('month', c.vencimento AT TIME ZONE 'America/Manaus')::date END
           END AS dia_ref,
           (p_hoje AT TIME ZONE 'America/Manaus')::date - (c.vencimento AT TIME ZONE 'America/Manaus')::date AS dias_de_atraso
      FROM candidatas c
  ),
  marcadas AS (
    -- A chave do grupo no agrupamento por período (o primeiro dia da janela: o dia, a semana ISO, que começa na
    -- segunda, ou o mês) ou por faixa de atraso (D7). `date_trunc` sobre `timestamp` (sem fuso), para não depender
    -- do fuso da sessão.
    SELECT d.*,
           CASE p_agrupamento
             WHEN 'periodo' THEN to_char(
               CASE p_janela
                 WHEN 'dia' THEN d.dia_ref
                 WHEN 'semana' THEN date_trunc('week', d.dia_ref::timestamp)::date
                 WHEN 'mes' THEN date_trunc('month', d.dia_ref::timestamp)::date
               END, 'YYYY-MM-DD')
             WHEN 'atraso' THEN
               CASE WHEN d.dias_de_atraso <= 0 THEN 'a_vencer' WHEN d.dias_de_atraso <= 30 THEN 'ate_30'
                    WHEN d.dias_de_atraso <= 60 THEN 'de_31_a_60' ELSE 'mais_de_60' END
           END AS tempo_chave
      FROM datadas d
  ),
  filtradas AS (
    SELECT c.id, c.tipo::text AS tipo, c.tempo_chave, c.numero, c.company_id, c.descricao, c.liquidado_em, c.vencimento, c.created_at,
           CASE WHEN c.tipo = 'saida' THEN forn.nome ELSE cli.name END::text AS favorecido,
           CASE WHEN c.liquidado_em IS NOT NULL THEN 'realizada' WHEN c.vencimento < p_hoje THEN 'vencida' ELSE 'aberta' END AS situacao,
           to_char(c.dia_ref, 'YYYY-MM-DD') AS dia,
           CASE WHEN c.liquidado_em IS NOT NULL AND c.tipo = 'entrada' THEN coalesce(c.valor_recebido, c.valor) ELSE c.valor END AS valor_base
      FROM marcadas c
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
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
       AND (CASE p_agrupamento
              WHEN 'fornecedor' THEN coalesce(CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id::text END, 'sem')
              WHEN 'cliente' THEN coalesce(CASE WHEN c.tipo = 'entrada' THEN c.client_id::text END, 'sem')
              WHEN 'projeto' THEN coalesce(c.obra_id::text, 'sem')
              WHEN 'periodo' THEN c.tempo_chave
              WHEN 'atraso' THEN c.tempo_chave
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

REVOKE ALL ON FUNCTION plugga_security.relatorio_resultado(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_resultado(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, text) TO plugga_runtime;
REVOKE ALL ON FUNCTION plugga_security.relatorio_lancamentos(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_lancamentos(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, text, text, text, integer) TO plugga_runtime;

COMMIT;
