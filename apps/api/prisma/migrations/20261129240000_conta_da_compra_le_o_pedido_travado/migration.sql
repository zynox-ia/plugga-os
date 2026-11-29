-- Centro de custo (PLU-362), re-revisão independente (S2): o gatilho de INSERT da conta da compra lê o projeto do pedido sob trava.
--
-- Por que: o gatilho (20261129180000) compara o `obra_id` da conta com o do pedido lendo o pedido SEM travar a linha. Uma
-- edição concorrente do projeto do pedido podia passar entre a leitura e o commit do INSERT, deixando a conta num projeto e o
-- pedido em outro. A função de aprovação já trava o pedido (`FOR UPDATE`), mas o INSERT direto não passa por ela.
--
-- Agora o gatilho lê o pedido com `FOR SHARE`: o UPDATE do pedido (que já trava a linha) espera o INSERT terminar e, aí, o gatilho
-- do pedido (20261129170000) enxerga a conta e recusa a troca; se a edição chegou primeiro, o INSERT espera, relê o projeto novo
-- e a conta só nasce com ele. Para a função de aprovação nada muda (a trava `FOR UPDATE` dela já cobre o `FOR SHARE` do gatilho).
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.lancamento_do_projeto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_obra uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.origem = 'pedido_de_compra' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA';
    END IF;
    IF OLD.cancelado_em IS NOT NULL OR NEW.cancelado_em IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_CANCELADO';
    END IF;
  END IF;
  -- A conta da compra nasce com o projeto do pedido, nem a mais nem a menos (o pedido sem projeto dá conta sem projeto).
  -- O pedido é lido sob trava (FOR SHARE): uma edição concorrente do projeto espera este INSERT, e o gatilho do pedido
  -- vê a conta e a recusa; se ela veio antes, o projeto novo é o que se lê aqui.
  IF TG_OP = 'INSERT' AND NEW.origem = 'pedido_de_compra' THEN
    SELECT p.obra_id INTO v_obra FROM public.pedidos_de_compra p WHERE p.id = NEW.pedido_de_compra_id FOR SHARE;
    IF NEW.obra_id IS DISTINCT FROM v_obra THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DA_CONTA_DA_COMPRA_E_O_DO_PEDIDO',
        DETAIL = 'A conta a pagar do pedido de compra nasce com o projeto do pedido.';
    END IF;
  END IF;
  -- A empresa não se confere aqui: é a FK composta, que recusa o projeto de outra empresa com o nome dela.
  IF NEW.obra_id IS NOT NULL AND NEW.origem <> 'pedido_de_compra'
     AND EXISTS (SELECT 1 FROM public.obras o WHERE o.id = NEW.obra_id AND NOT o.ativa) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_INATIVO';
  END IF;
  RETURN NEW;
END
$fn$;

COMMIT;
