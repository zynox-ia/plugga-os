-- Centro de custo (PLU-362), 3ª revisão independente (S2): o gatilho de INSERT da conta da compra também confere a EMPRESA do pedido.
--
-- Por que: o gatilho (20261129240000) comparava só o projeto (`obra_id`) da conta com o do pedido. Com `obra_id` nulo nos dois
-- (pedido de destino interno), a FK composta (obra_id, company_id) não se aplica, e o INSERT direto de uma conta Waze para um
-- pedido interno da Plugga passava: a conta nascia em outra empresa que a do pedido. A aprovação (função do banco) sempre cria a
-- conta com a empresa do pedido; o que faltava era o INSERT direto, pelo dono ou pelo pool, recusar o resto.
--
-- Agora, sob a mesma trava (FOR SHARE) que já segura a edição concorrente do pedido, o gatilho lê a empresa e o projeto do
-- pedido e exige os dois iguais aos da conta. Uma conta de outra empresa é recusada com o próprio nome; o projeto diferente
-- segue recusado como antes. A aprovação normal continua passando (empresa e projeto do pedido).
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.lancamento_do_projeto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_obra uuid;
  v_empresa text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.origem = 'pedido_de_compra' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DA_CONTA_DA_COMPRA_NAO_MUDA';
    END IF;
    IF OLD.cancelado_em IS NOT NULL OR NEW.cancelado_em IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_CANCELADO';
    END IF;
  END IF;
  -- A conta da compra nasce com a empresa e o projeto do pedido, nem a mais nem a menos (o pedido sem projeto dá conta sem projeto).
  -- O pedido é lido sob trava (FOR SHARE): uma edição concorrente do projeto espera este INSERT, e o gatilho do pedido
  -- vê a conta e a recusa; se ela veio antes, o projeto novo é o que se lê aqui.
  IF TG_OP = 'INSERT' AND NEW.origem = 'pedido_de_compra' THEN
    SELECT p.company_id, p.obra_id INTO v_empresa, v_obra FROM public.pedidos_de_compra p WHERE p.id = NEW.pedido_de_compra_id FOR SHARE;
    IF NEW.company_id IS DISTINCT FROM v_empresa THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'EMPRESA_DA_CONTA_DA_COMPRA_E_A_DO_PEDIDO',
        DETAIL = 'A conta a pagar do pedido de compra é da empresa do pedido.';
    END IF;
    IF NEW.obra_id IS DISTINCT FROM v_obra THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DA_CONTA_DA_COMPRA_E_O_DO_PEDIDO',
        DETAIL = 'A conta a pagar do pedido de compra nasce com o projeto do pedido.';
    END IF;
  END IF;
  -- A empresa do projeto não se confere aqui: é a FK composta, que recusa o projeto de outra empresa com o nome dela.
  IF NEW.obra_id IS NOT NULL AND NEW.origem <> 'pedido_de_compra'
     AND EXISTS (SELECT 1 FROM public.obras o WHERE o.id = NEW.obra_id AND NOT o.ativa) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_INATIVO';
  END IF;
  RETURN NEW;
END
$fn$;

COMMIT;
