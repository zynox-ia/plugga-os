BEGIN;

-- Quem só vê Compras pode continuar lendo o registro do próprio pedido
-- enquanto não for superado pelo Financeiro. Não expor dados nem anexos do Financeiro por esta via.
CREATE FUNCTION plugga_security.registro_da_compra_visivel(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.pedidos_de_compra p
    LEFT JOIN public.lancamentos l ON l.pedido_de_compra_id = p.id AND l.company_id = p.company_id
      AND l.tipo = 'saida' AND l.origem = 'pedido_de_compra'
    LEFT JOIN public.comprovantes_de_pagamento c ON c.pedido_id = p.id AND c.substituido_em IS NULL
    LEFT JOIN public.anexos_de_lancamento a ON a.lancamento_id = l.id AND a.tipo = 'comprovante' AND a.substituido_em IS NULL
    WHERE p.id = alvo AND p.pagamento_registrado_em IS NOT NULL
      AND (SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras', 'financeiro.pagar']))
      AND l.cancelado_em IS NULL
      AND (
        (p.baixa_confirmada_em IS NOT NULL AND l.etapa IN ('paga', 'conciliada') AND l.pago_em IS NOT NULL
          AND p.pagamento_registrado_em = l.pagamento_registrado_em
          AND p.pagamento_registrado_por_id IS NOT DISTINCT FROM l.pagamento_registrado_por_id
          AND p.forma_pagamento::text = l.forma::text
          AND (c.id IS NULL OR c.arquivo_chave = a.arquivo_chave))
        OR
        -- O registro anterior à integração não comprova quitação no Financeiro.
        (p.baixa_confirmada_em IS NULL
          AND (l.id IS NULL OR l.etapa IN ('aberta', 'aprovada') OR (l.etapa IN ('paga', 'conciliada') AND a.id IS NULL))
          AND NOT EXISTS (
            SELECT 1 FROM public.historico_de_lancamento h
            WHERE h.lancamento_id = l.id AND h.tipo = 'pagamento_estornado'
          ))
      )
  )
$$;
REVOKE ALL ON FUNCTION plugga_security.registro_da_compra_visivel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.registro_da_compra_visivel(uuid) TO plugga_runtime;

COMMIT;
