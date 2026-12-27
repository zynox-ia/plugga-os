BEGIN;
SET LOCAL lock_timeout = '5s';

-- A versão antiga continua inserindo pedidos sem esta marca. Nenhuma baixa retroativa.
ALTER TABLE public.pedidos_de_compra ADD COLUMN baixa_confirmada_em timestamptz(6);

-- A retirada precisa serializar com a conta, inclusive para quem só opera Compras.
-- Não expõe banco, valor ou anexos, nem confere acesso direto ao lançamento.
CREATE FUNCTION plugga_security.compra_quitada_para_retirada(alvo uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT l.cancelado_em IS NULL AND l.etapa IN ('paga', 'conciliada') AND l.pago_em IS NOT NULL
    FROM public.pedidos_de_compra p
    JOIN public.lancamentos l ON l.pedido_de_compra_id = p.id AND l.company_id = p.company_id
    WHERE p.id = alvo AND p.etapa = 'retirada' AND p.cancelado_em IS NULL
      AND l.tipo = 'saida' AND l.origem = 'pedido_de_compra'
      AND (SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras']))
    FOR UPDATE OF l
$$;
REVOKE ALL ON FUNCTION plugga_security.compra_quitada_para_retirada(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.compra_quitada_para_retirada(uuid) TO plugga_runtime;
COMMIT;
