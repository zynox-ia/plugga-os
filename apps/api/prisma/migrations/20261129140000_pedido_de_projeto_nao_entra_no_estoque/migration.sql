-- Centro de custo (PLU-362), regra do André de 29/11/2026: pedido de compra com destino projeto (`destino = 'obra'`)
-- não dá entrada no estoque.
--
-- A conta a pagar do pedido já herda o projeto e é ela que conta no centro de custo. Se o material passasse pelo
-- estoque e depois saísse para o mesmo projeto, contaria duas vezes. A sobra volta ao estoque por entrada manual,
-- sem ligar a entrada ao pedido (origem devolução, saldo inicial ou outra).
--
-- Duas peças:
--   1. `pedidos_para_entrada_do_item` passa a dizer se o pedido é de projeto (`para_projeto`), para a escolha da
--      entrada por compra no Estoque não oferecer o pedido e a aplicação recusar com a mensagem certa.
--   2. Gatilho em `movimentacoes_de_estoque`: entrada de origem compra ligada a pedido de projeto é recusada no
--      banco, seja pelo recebimento de Compras, seja pelo registro manual do Estoque.
--
-- Não altera dados: as entradas já gravadas ficam como estão (o gatilho só olha inserções novas).
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ a escolha da entrada por compra

DROP FUNCTION plugga_security.pedidos_para_entrada_do_item(uuid, uuid);

CREATE FUNCTION plugga_security.pedidos_para_entrada_do_item(alvo_item uuid, alvo_pedido uuid)
RETURNS TABLE(id uuid, numero integer, titulo text, etapa text, cancelado boolean, atendido_pelo_estoque boolean, para_projeto boolean, pedida numeric, recebida numeric, unidade_em_conflito boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT p.id, p.numero, p.titulo, p.etapa::text,
    p.cancelado_em IS NOT NULL,
    p.origem_atendimento IS NOT NULL AND p.origem_atendimento::text = 'estoque',
    p.destino::text = 'obra',
    sum(ip.quantidade),
    COALESCE((SELECT sum(m.quantidade) FROM public.movimentacoes_de_estoque m
      WHERE m.pedido_id = p.id AND m.item_id = $1 AND m.tipo = 'entrada' AND m.origem = 'compra'), 0),
    bool_or(plugga_security.unidade_conflita(ip.unidade, i.unidade))
  FROM public.itens_de_pedido ip
  JOIN public.pedidos_de_compra p ON p.id = ip.pedido_id
  JOIN public.itens_de_estoque i ON i.id = ip.item_de_estoque_id
  WHERE ip.item_de_estoque_id = $1
    AND p.company_id = i.company_id
    AND ($2 IS NULL OR p.id = $2)
    AND plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'])
  GROUP BY p.id
  ORDER BY p.numero DESC
$fn$;
REVOKE ALL ON FUNCTION plugga_security.pedidos_para_entrada_do_item(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.pedidos_para_entrada_do_item(uuid, uuid) TO plugga_runtime;

-- ------------------------------------------------------------ a trava no banco

-- SECURITY DEFINER: quem só tem a tela de Estoque não lê `pedidos_de_compra`, e a regra vale para todo mundo.
CREATE FUNCTION plugga_security.entrada_em_pedido_de_projeto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF NEW.tipo = 'entrada' AND NEW.origem = 'compra' AND NEW.pedido_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.id = NEW.pedido_id AND p.destino = 'obra') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ENTRADA_EM_PEDIDO_DE_PROJETO',
      DETAIL = 'Pedido de projeto não dá entrada no estoque: a conta a pagar dele já conta no centro de custo do projeto.';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.entrada_em_pedido_de_projeto() FROM PUBLIC;

CREATE TRIGGER movimentacoes_de_estoque_pedido_de_projeto
  BEFORE INSERT ON public.movimentacoes_de_estoque
  FOR EACH ROW EXECUTE FUNCTION plugga_security.entrada_em_pedido_de_projeto();

COMMIT;
