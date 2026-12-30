-- A leitura deste evento usa a mesma visibilidade do pedido referenciado.
CREATE POLICY rls_evento_ler_escolha_cotacao ON public.event_log
  FOR SELECT TO plugga_runtime
  USING (
    event_name = 'compras.pedido.cotacao_selecionada'
    AND entity_type = 'pedido_de_compra'
    AND EXISTS (
      SELECT 1 FROM public.pedidos_de_compra p WHERE p.id::text = entity_id
    )
  );
