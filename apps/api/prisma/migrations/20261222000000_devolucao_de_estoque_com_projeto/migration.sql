-- Centro de custo (Entrega 6, ajustes): a devolução ao estoque abate o material do projeto, e a ficha entrega o id da nota da conta.
--
-- 1) Devolução. A entrada de estoque de origem `devolucao` passa a poder levar o projeto de onde o material volta: grava em
--    `movimentacoes_de_estoque.obra_id`, coluna que já existia (a saída para o projeto também a usa), então NÃO há mudança de tabela.
--    O material do projeto deixa de ser "uma linha por saída, a devolução não abate" e vira "uma linha por item, líquida":
--      quantidade líquida = o que saiu do estoque para o projeto − o que voltou por devolução ligada a ele;
--      valor líquido      = o valor das saídas × (quantidade líquida ÷ quantidade que saiu), ao centavo (a devolução devolve o projeto pelo
--                           mesmo custo médio pelo qual ele foi cobrado, então a devolução total zera o item e some da aba);
--      item totalmente devolvido: não volta linha (some do material, das contagens e das somas).
--    O cálculo mora numa função interna (`material_liquido_dos_projetos`, sem grant para o runtime: só as funções de leitura abaixo a
--    chamam) para a lista (somas), a ficha (linhas) e as contagens usarem a mesma regra.
-- 2) `centro_de_custo_lancamentos` passa a devolver também o id da nota fiscal VIVA ligada ao lançamento (`nota_id`), para a ficha do
--    projeto abrir a nota sem procurá-la entre as notas (quem só tem a tela Centro de custo não lê `notas_fiscais`, por RLS).
-- 3) `centro_de_custo_material` devolve também o custo médio do item agora (`custo_medio_do_item`), para a janela de devolução saber se
--    o item já teve custo.
--
-- O retorno de `centro_de_custo_material` e de `centro_de_custo_lancamentos` muda, então são DROP + CREATE (sem CASCADE: nenhuma outra
-- função nem view depende delas). `centro_de_custo_lista` mantém a assinatura e o retorno: CREATE OR REPLACE, só a conta do material muda.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- O material líquido por item e projeto. Interna: não é dada ao runtime (as funções SECURITY DEFINER abaixo a chamam como dono).
CREATE FUNCTION plugga_security.material_liquido_dos_projetos(p_obras uuid[])
RETURNS TABLE(obra_id uuid, item_id uuid, movimentacao_id uuid, quantidade numeric, custo_medio numeric, valor numeric, data timestamptz, registrada_em timestamptz, registrada_por_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH saidas AS (
    SELECT m.obra_id, m.item_id,
           sum(m.quantidade) AS q,
           sum(m.quantidade * coalesce(m.custo_medio_no_momento, 0)) AS q_vezes_custo,
           sum(round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2)) AS v,
           (array_agg(m.id ORDER BY m.data DESC, m.registrada_em DESC, m.id DESC))[1] AS movimentacao_id,
           max(m.data) AS data,
           (array_agg(m.registrada_em ORDER BY m.data DESC, m.registrada_em DESC, m.id DESC))[1] AS registrada_em,
           (array_agg(m.registrada_por_id ORDER BY m.data DESC, m.registrada_em DESC, m.id DESC))[1] AS registrada_por_id
      FROM public.movimentacoes_de_estoque m
     WHERE m.obra_id = ANY(p_obras) AND m.tipo = 'saida'
     GROUP BY m.obra_id, m.item_id
  ),
  devolvido AS (
    SELECT m.obra_id, m.item_id, sum(m.quantidade) AS q
      FROM public.movimentacoes_de_estoque m
     WHERE m.obra_id = ANY(p_obras) AND m.tipo = 'entrada' AND m.origem = 'devolucao'
     GROUP BY m.obra_id, m.item_id
  )
  SELECT s.obra_id, s.item_id, s.movimentacao_id,
         s.q - coalesce(d.q, 0),
         round(s.q_vezes_custo / s.q, 4),
         CASE WHEN d.q IS NULL THEN s.v ELSE round(s.v * (s.q - d.q) / s.q, 2) END,
         s.data, s.registrada_em, s.registrada_por_id
    FROM saidas s
    LEFT JOIN devolvido d ON d.obra_id = s.obra_id AND d.item_id = s.item_id
   WHERE s.q - coalesce(d.q, 0) > 0
$fn$;
REVOKE ALL ON FUNCTION plugga_security.material_liquido_dos_projetos(uuid[]) FROM PUBLIC;

-- A lista: só a conta do material (e a contagem de itens) muda, pela função acima.
CREATE OR REPLACE FUNCTION plugga_security.centro_de_custo_lista(p_empresa text, p_cliente text, p_termo text, p_clientes_da_busca text[], p_tipos_da_busca text[])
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
         OR EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.obra_id = o.id AND p.cancelado_em IS NULL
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
    SELECT l.obra_id, sum(l.valor) AS material, count(*)::integer AS n_material
      FROM plugga_security.material_liquido_dos_projetos(ARRAY(SELECT a.id FROM alvo a)) l
     GROUP BY l.obra_id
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

-- O material da ficha: uma linha por item, líquida, com o item do estoque e o custo médio dele agora.
DROP FUNCTION plugga_security.centro_de_custo_material(uuid);

CREATE FUNCTION plugga_security.centro_de_custo_material(p_id uuid)
RETURNS TABLE(id uuid, item_codigo text, item_nome text, unidade text, quantidade numeric, custo_medio_no_momento numeric, valor numeric, data timestamptz, registrada_em timestamptz, registrada_por_id uuid,
  item_id uuid, categoria text, em_estoque numeric, reservado numeric, estoque_minimo numeric, custo_medio_do_item numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.movimentacao_id, i.codigo, i.nome, i.unidade, l.quantidade, l.custo_medio, l.valor, l.data, l.registrada_em, l.registrada_por_id,
         i.id, i.categoria::text, i.em_estoque, i.reservado, i.estoque_minimo, i.custo_medio
    FROM plugga_security.material_liquido_dos_projetos(ARRAY[p_id]) l
    JOIN public.itens_de_estoque i ON i.id = l.item_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_material(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_material(uuid) TO plugga_runtime;

-- Os lançamentos da ficha, com o id da nota fiscal viva ligada a cada um.
DROP FUNCTION plugga_security.centro_de_custo_lancamentos(uuid);

CREATE FUNCTION plugga_security.centro_de_custo_lancamentos(p_id uuid)
RETURNS TABLE(id uuid, tipo text, numero integer, descricao text, vencimento timestamptz, pago_em timestamptz, recebido_em timestamptz, cancelado_em timestamptz,
  valor numeric, valor_recebido numeric, observacao text, fornecedor_id uuid, categoria_id uuid, categoria_codigo text, categoria_nome text, categoria_natureza text, pedido_numero integer,
  nota_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.tipo::text, l.numero, l.descricao, l.vencimento, l.pago_em, l.recebido_em, l.cancelado_em,
         l.valor, l.valor_recebido, l.observacao, l.fornecedor_id,
         c.id, c.codigo, c.nome, c.natureza::text, p.numero,
         (SELECT n.id FROM public.notas_fiscais n WHERE n.lancamento_id = l.id AND n.estado = 'viva' LIMIT 1)
    FROM public.lancamentos l
    LEFT JOIN public.categorias_financeiras c ON c.id = l.categoria_id
    LEFT JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND l.obra_id = p_id
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) TO plugga_runtime;

COMMIT;
