-- Centro de custo (PLU-362), correção da revisão independente: a descrição da conta a pagar nascida do pedido de compra
-- não trunca o número do pedido a partir do 10000.
--
-- Por que: `plugga_security.financeiro_conta_da_compra` monta 'PC-xxxx · título' com `lpad(numero::text, 4, '0')`, e o
-- `lpad` CORTA o texto que passa do tamanho (lpad('10000', 4, '0') = '1000'): o pedido 10000 virava 'PC-1000'. O código do
-- pedido no resto do sistema cresce com o número (`PC-10000`); aqui passa a crescer também.
--
-- Igual à da 20261129130000 (assinatura, retorno, SECURITY DEFINER, search_path e grants), mudando só o `lpad`. As contas
-- que já existem não são reescritas: a descrição é do momento da aprovação e a numeração só chega a 5 dígitos no pedido 10000.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.financeiro_conta_da_compra(p_pedido uuid) RETURNS TABLE(id uuid, criada boolean, company_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
#variable_conflict use_column
DECLARE
  v_usuario uuid := plugga_security.usuario_id();
  v_id uuid;
  v_pedido record;
BEGIN
  IF v_usuario IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'CONTA_DA_COMPRA_SEM_SESSAO';
  END IF;
  SELECT l.id INTO v_id FROM public.lancamentos l WHERE l.pedido_de_compra_id = p_pedido;
  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT v_id, false, (SELECT l.company_id FROM public.lancamentos l WHERE l.id = v_id);
    RETURN;
  END IF;
  SELECT p.company_id, p.numero, p.titulo, p.etapa, p.cancelado_em, p.aprovado_em, p.aprovou_id, p.obra_id,
         c.fornecedor_id, c.valor + coalesce(c.valor_frete, 0) AS valor,
         (SELECT e.prazo_em FROM public.pedidos_de_compra_etapas e
           WHERE e.pedido_id = p.id AND e.etapa = 'pagamento' AND e.saiu_em IS NULL) AS prazo
    INTO v_pedido
    FROM public.pedidos_de_compra p
    JOIN public.cotacoes_de_compra c ON c.id = p.cotacao_selecionada_id
   WHERE p.id = p_pedido
   FOR UPDATE OF p;
  -- Só o pedido recém-aprovado, por quem o aprovou: é a própria aprovação que autoriza.
  IF NOT FOUND OR v_pedido.etapa <> 'pagamento' OR v_pedido.cancelado_em IS NOT NULL
     OR v_pedido.aprovado_em IS NULL OR v_pedido.aprovou_id IS DISTINCT FROM v_usuario THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'CONTA_DA_COMPRA_SO_NA_APROVACAO';
  END IF;
  INSERT INTO public.lancamentos (
    tipo, company_id, fornecedor_id, categoria_id, conta_corrente_id, descricao, valor, vencimento,
    etapa, origem, pedido_de_compra_id, obra_id, criado_por_id, aprovado_em, aprovado_por_id, updated_at
  ) VALUES (
    'saida', v_pedido.company_id, v_pedido.fornecedor_id, NULL, NULL,
    left(format('PC-%s · %s', lpad(v_pedido.numero::text, greatest(4, length(v_pedido.numero::text)), '0'), v_pedido.titulo), 200),
    v_pedido.valor,
    -- O início do dia de Manaus, como todo vencimento.
    (date_trunc('day', coalesce(v_pedido.prazo, v_pedido.aprovado_em) AT TIME ZONE 'America/Manaus') AT TIME ZONE 'America/Manaus'),
    'aprovada', 'pedido_de_compra', p_pedido, v_pedido.obra_id, v_usuario, v_pedido.aprovado_em, v_usuario, now()
  )
  RETURNING lancamentos.id INTO v_id;
  RETURN QUERY SELECT v_id, true, v_pedido.company_id::text;
END
$fn$;

REVOKE ALL ON FUNCTION plugga_security.financeiro_conta_da_compra(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.financeiro_conta_da_compra(uuid) TO plugga_runtime;

COMMIT;
