BEGIN;
SET LOCAL lock_timeout = '5s';

-- NULL preserva os pedidos puros. No misto todas as linhas registram a decisão original.
ALTER TABLE public.itens_de_pedido
  ADD COLUMN quantidade_reservada numeric(14,3),
  ADD CONSTRAINT divisao_da_linha CHECK (quantidade_reservada BETWEEN 0 AND quantidade);

CREATE POLICY rls_atualizar ON public.itens_de_pedido FOR UPDATE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'])))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'])));

-- Na entrega mista, só a parte do fornecedor pode gerar uma entrada ou aproveitar a manual.
ALTER TABLE public.linhas_de_recebimento
  ADD COLUMN da_reserva numeric(14,3) NOT NULL DEFAULT 0,
  ADD CONSTRAINT entrega_por_origem CHECK (da_reserva >= 0 AND da_reserva + entrada + aproveitada <= quantidade);

-- O limite da entrada manual desconta a reserva uma vez, mesmo após sua baixa.
CREATE OR REPLACE FUNCTION plugga_security.pedidos_para_entrada_do_item(alvo_item uuid, alvo_pedido uuid)
RETURNS TABLE(id uuid, numero integer, titulo text, etapa text, cancelado boolean, atendido_pelo_estoque boolean, para_projeto boolean, pedida numeric, recebida numeric, unidade_em_conflito boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT p.id, p.numero, p.titulo, p.etapa::text,
    p.cancelado_em IS NOT NULL,
    p.origem_atendimento IS NOT NULL AND p.origem_atendimento::text = 'estoque',
    p.destino::text = 'obra',
    sum(ip.quantidade - COALESCE(ip.quantidade_reservada, 0)) - COALESCE((SELECT sum(l.quantidade - l.da_reserva - l.entrada - l.aproveitada)
      FROM public.linhas_de_recebimento l JOIN public.itens_de_pedido item ON item.id = l.item_do_pedido_id
      WHERE l.pedido_id = p.id AND item.item_de_estoque_id = $1), 0),
    COALESCE((SELECT sum(m.quantidade) FROM public.movimentacoes_de_estoque m
      WHERE m.pedido_id = p.id AND m.item_id = $1 AND m.tipo = 'entrada' AND m.origem = 'compra'), 0),
    bool_or(plugga_security.unidade_conflita(ip.unidade, i.unidade))
  FROM public.itens_de_pedido ip
  JOIN public.pedidos_de_compra p ON p.id = ip.pedido_id
  JOIN public.itens_de_estoque i ON i.id = ip.item_de_estoque_id
  WHERE ip.item_de_estoque_id = $1
    AND p.company_id = i.company_id
    AND ($2 IS NULL OR p.id = $2)
    AND (SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal']))
  GROUP BY p.id
  ORDER BY p.numero DESC
$fn$;

COMMIT;
