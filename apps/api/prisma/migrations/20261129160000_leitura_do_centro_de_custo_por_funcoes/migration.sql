-- Centro de custo (PLU-362), correção da revisão independente (S1): a leitura da tela sai das políticas de SELECT e
-- passa a funções SECURITY DEFINER de leitura.
--
-- Por que: a 20261129150000 deu à tela `financeiro.centro-de-custo` políticas de SELECT nas tabelas-base
-- (`lancamentos`, `obras`, `pedidos_de_compra`, `movimentacoes_de_estoque`, `itens_de_estoque`,
-- `categorias_financeiras`). Só que várias políticas de tabelas filhas decidem pela visibilidade da linha-mãe
-- (`EXISTS (SELECT 1 FROM lancamentos l WHERE l.id = ...)`, idem `obras` e `categorias_financeiras`), e uma
-- subconsulta de política enxerga o que a política da tabela-mãe deixa ver. Quem tinha só a tela Centro de custo
-- passava a ler E A ESCREVER em anexos, histórico, UCs, fila do OMIE e a ler documentos e marcos de obra, que
-- nunca foram dele. Voltam as políticas-base, exatamente como estavam, e a tela lê por projeções estritas.
--
-- As funções: SECURITY DEFINER (o dono lê as tabelas pela `rls_helper_owner`), search_path fixo, SQL estático (sem
-- EXECUTE), EXECUTE só do `plugga_runtime` (PUBLIC revogado), e cada uma confere a tela `financeiro.centro-de-custo`
-- dentro dela: sem a tela, ou sem sessão, não devolve linha nenhuma. Devolvem só as colunas que a tela mostra, só de
-- lançamentos com projeto (a lista e a ficha só olham `obra_id = o projeto`), e nenhuma delas escreve.
-- O contrato HTTP não muda: o repositório da F4 só troca o SQL de origem.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ voltam as políticas-base

DROP POLICY rls_ler_do_centro_de_custo ON public.lancamentos;
DROP POLICY rls_ler_do_centro_de_custo ON public.pedidos_de_compra;
DROP POLICY rls_ler_do_centro_de_custo ON public.movimentacoes_de_estoque;
DROP POLICY rls_ler_do_centro_de_custo ON public.itens_de_estoque;
DROP POLICY rls_ler_do_centro_de_custo ON public.categorias_financeiras;

-- Igual à da 20261123040000 (sem a tela do Centro de custo).
ALTER POLICY rls_ler ON public.obras USING (plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal', 'engenharia-obras.obras']));

-- ------------------------------------------------------------ a lista

-- Os projetos ativos do filtro, cada um com as somas e as contagens (cancelado fora), numa consulta só. A situação e o
-- corte do teto ficam para o serviço. Os filtros chegam prontos: `p_clientes_da_busca` e `p_tipos_da_busca` são o que
-- o servidor resolveu do termo (clientes pelo nome, tipos de obra pelo rótulo).
CREATE FUNCTION plugga_security.centro_de_custo_lista(p_empresa text, p_cliente text, p_termo text, p_clientes_da_busca text[], p_tipos_da_busca text[])
RETURNS TABLE(id uuid, nome text, empresa text, cliente_id uuid, tipo text, responsavel_id uuid, inicio_em timestamptz, orcamento numeric,
  marcos_total integer, marcos_feitos integer, recebido numeric, a_receber numeric, pago numeric, a_pagar numeric, material numeric,
  n_entradas integer, n_saidas integer, n_material integer, n_compras integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH alvo AS (
    SELECT o.id, o.company_id, o.nome, o.client_id, o.tipo::text AS tipo, o.responsavel_id, o.inicio_em, o.orcamento
      FROM public.obras o
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
       AND o.ativa
       AND (p_empresa IS NULL OR o.company_id = p_empresa)
       AND (p_cliente IS NULL OR o.client_id::text = p_cliente)
       AND (p_termo IS NULL
         OR position(p_termo IN plugga_security.sem_acento(o.nome)) > 0
         OR o.client_id::text = ANY(p_clientes_da_busca)
         OR o.tipo::text = ANY(p_tipos_da_busca)
         OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.obra_id = o.id
              AND position(p_termo IN lower((CASE WHEN l.tipo = 'saida' THEN 'cp' ELSE 'cr' END) || '-' || lpad(l.numero::text, greatest(4, length(l.numero::text)), '0'))) > 0)
         OR EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.obra_id = o.id
              AND position(p_termo IN lower('pc-' || lpad(p.numero::text, greatest(4, length(p.numero::text)), '0'))) > 0)
         OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m JOIN public.itens_de_estoque i ON i.id = m.item_id
              WHERE m.obra_id = o.id AND m.tipo = 'saida' AND position(p_termo IN lower(i.codigo)) > 0))
  ),
  lanc AS (
    SELECT l.obra_id,
           sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NOT NULL THEN coalesce(l.valor_recebido, l.valor) ELSE 0 END) AS recebido,
           sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NULL THEN l.valor ELSE 0 END) AS a_receber,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NOT NULL THEN l.valor ELSE 0 END) AS pago,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NULL THEN l.valor ELSE 0 END) AS a_pagar,
           count(*) FILTER (WHERE l.tipo = 'entrada')::integer AS n_entradas,
           count(*) FILTER (WHERE l.tipo = 'saida')::integer AS n_saidas
      FROM public.lancamentos l
     WHERE l.obra_id IN (SELECT a.id FROM alvo a) AND l.cancelado_em IS NULL
     GROUP BY l.obra_id
  ),
  mat AS (
    SELECT m.obra_id, sum(round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2)) AS material, count(*)::integer AS n_material
      FROM public.movimentacoes_de_estoque m
     WHERE m.obra_id IN (SELECT a.id FROM alvo a) AND m.tipo = 'saida'
     GROUP BY m.obra_id
  ),
  comp AS (
    SELECT p.obra_id, count(*)::integer AS n_compras
      FROM public.pedidos_de_compra p
     WHERE p.obra_id IN (SELECT a.id FROM alvo a) AND p.cancelado_em IS NULL
     GROUP BY p.obra_id
  ),
  marc AS (
    SELECT mo.obra_id, count(*)::integer AS total, count(mo.feito_em)::integer AS feitos
      FROM public.marcos_de_obra mo
     WHERE mo.obra_id IN (SELECT a.id FROM alvo a)
     GROUP BY mo.obra_id
  )
  SELECT a.id, a.nome, a.company_id, a.client_id, a.tipo, a.responsavel_id, a.inicio_em, a.orcamento,
         coalesce(marc.total, 0), coalesce(marc.feitos, 0),
         coalesce(lanc.recebido, 0), coalesce(lanc.a_receber, 0), coalesce(lanc.pago, 0), coalesce(lanc.a_pagar, 0), coalesce(mat.material, 0),
         coalesce(lanc.n_entradas, 0), coalesce(lanc.n_saidas, 0), coalesce(mat.n_material, 0), coalesce(comp.n_compras, 0)
    FROM alvo a
    LEFT JOIN lanc ON lanc.obra_id = a.id
    LEFT JOIN mat ON mat.obra_id = a.id
    LEFT JOIN comp ON comp.obra_id = a.id
    LEFT JOIN marc ON marc.obra_id = a.id
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_lista(text, text, text, text[], text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_lista(text, text, text, text[], text[]) TO plugga_runtime;

-- ------------------------------------------------------------ a ficha

-- O projeto (ativo ou não) com o cabeçalho e os marcos. Sem a tela, ou projeto que não existe: nenhuma linha.
CREATE FUNCTION plugga_security.centro_de_custo_obra(p_id uuid)
RETURNS TABLE(id uuid, nome text, empresa text, cliente_id uuid, tipo text, responsavel_id uuid, inicio_em timestamptz, orcamento numeric, marcos_total integer, marcos_feitos integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT o.id, o.nome, o.company_id, o.client_id, o.tipo::text, o.responsavel_id, o.inicio_em, o.orcamento,
         (SELECT count(*)::integer FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id),
         (SELECT count(mo.feito_em)::integer FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id)
    FROM public.obras o
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND o.id = p_id
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_obra(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_obra(uuid) TO plugga_runtime;

-- As entradas e as saídas do projeto (inclusive as canceladas, que a ficha mostra e a soma ignora), com a categoria e o
-- número do pedido de origem. Só o que a ficha mostra: nada de anexos, histórico, UCs nem fila do OMIE.
CREATE FUNCTION plugga_security.centro_de_custo_lancamentos(p_id uuid)
RETURNS TABLE(id uuid, tipo text, numero integer, descricao text, vencimento timestamptz, pago_em timestamptz, recebido_em timestamptz, cancelado_em timestamptz,
  valor numeric, valor_recebido numeric, observacao text, fornecedor_id uuid, categoria_id uuid, categoria_codigo text, categoria_nome text, categoria_natureza text, pedido_numero integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.tipo::text, l.numero, l.descricao, l.vencimento, l.pago_em, l.recebido_em, l.cancelado_em,
         l.valor, l.valor_recebido, l.observacao, l.fornecedor_id,
         c.id, c.codigo, c.nome, c.natureza::text, p.numero
    FROM public.lancamentos l
    LEFT JOIN public.categorias_financeiras c ON c.id = l.categoria_id
    LEFT JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND l.obra_id = p_id
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) TO plugga_runtime;

-- As saídas do estoque para o projeto, pelo custo médio do dia (quantidade × custo, ao centavo).
CREATE FUNCTION plugga_security.centro_de_custo_material(p_id uuid)
RETURNS TABLE(id uuid, item_codigo text, item_nome text, unidade text, quantidade numeric, custo_medio_no_momento numeric, valor numeric, data timestamptz, registrada_em timestamptz, registrada_por_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT m.id, i.codigo, i.nome, i.unidade, m.quantidade, m.custo_medio_no_momento,
         round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2), m.data, m.registrada_em, m.registrada_por_id
    FROM public.movimentacoes_de_estoque m
    JOIN public.itens_de_estoque i ON i.id = m.item_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND m.obra_id = p_id AND m.tipo = 'saida'
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_material(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_material(uuid) TO plugga_runtime;

-- Os pedidos de compra do projeto (cancelado fora) e a conta a pagar de cada um, para dizer onde está o custo.
CREATE FUNCTION plugga_security.centro_de_custo_compras(p_id uuid)
RETURNS TABLE(id uuid, numero integer, titulo text, etapa text, atendido_pelo_estoque boolean, faturado numeric, cotado numeric, orcado numeric, conta_numero integer, conta_cancelada boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT p.id, p.numero, p.titulo, p.etapa::text,
         coalesce(p.origem_atendimento::text = 'estoque', false),
         p.valor_faturado, p.valor_cotado, p.valor_orcado,
         l.numero, (l.cancelado_em IS NOT NULL)
    FROM public.pedidos_de_compra p
    LEFT JOIN public.lancamentos l ON l.pedido_de_compra_id = p.id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND p.obra_id = p_id AND p.cancelado_em IS NULL
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_compras(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_compras(uuid) TO plugga_runtime;

COMMIT;
