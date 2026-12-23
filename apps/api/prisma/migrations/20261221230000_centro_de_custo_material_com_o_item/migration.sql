-- Centro de custo (Entrega 6): a aba Material mostra o item do Estoque com a categoria, o saldo e o mínimo, para devolver ao
-- estoque, pedir compra quando zerado ou abaixo do mínimo e abrir o item. A tela do Centro de custo não lê `itens_de_estoque`
-- (RLS), então esses dados saem da mesma função SECURITY DEFINER da aba: `centro_de_custo_material` passa a devolver também
-- o id do item, a categoria (texto do enum), o saldo em estoque, o reservado e o estoque mínimo.
-- Mesmos argumento, exigência da tela, linhas, ordem e grants de antes; só ganha cinco colunas no fim. O retorno muda, então é
-- DROP + CREATE (sem CASCADE: nenhuma outra função nem view depende dela).
BEGIN;
SET LOCAL lock_timeout = '15s';

DROP FUNCTION plugga_security.centro_de_custo_material(uuid);

CREATE FUNCTION plugga_security.centro_de_custo_material(p_id uuid)
RETURNS TABLE(id uuid, item_codigo text, item_nome text, unidade text, quantidade numeric, custo_medio_no_momento numeric, valor numeric, data timestamptz, registrada_em timestamptz, registrada_por_id uuid,
  item_id uuid, categoria text, em_estoque numeric, reservado numeric, estoque_minimo numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT m.id, i.codigo, i.nome, i.unidade, m.quantidade, m.custo_medio_no_momento,
         round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2), m.data, m.registrada_em, m.registrada_por_id,
         i.id, i.categoria::text, i.em_estoque, i.reservado, i.estoque_minimo
    FROM public.movimentacoes_de_estoque m
    JOIN public.itens_de_estoque i ON i.id = m.item_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND m.obra_id = p_id AND m.tipo = 'saida'
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_material(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_material(uuid) TO plugga_runtime;

COMMIT;
