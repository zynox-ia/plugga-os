-- Centro de custo (PLU-362), re-revisão independente (S2): o pedido que já deu entrada no estoque não vira pedido de projeto.
--
-- Por que: o Estoque aceita entrada manual (origem compra) ligada a um pedido INTERNO ou de cliente que ainda não tem conta
-- a pagar. Se Compras trocava depois o destino desse pedido para um projeto, a aprovação criava a conta com o projeto do
-- pedido e a saída do mesmo material para o projeto contava de novo: o custo do projeto somava duas vezes. O gatilho de
-- destino do pedido (20261129170000) só olhava se a conta existia.
--
-- Agora, mudar o destino para projeto (`destino = 'obra'`) é recusado quando já há entrada por compra ligada ao pedido, com o
-- código PEDIDO_COM_ENTRADA_NAO_VIRA_PROJETO (a API o traduz para o 409 em português).
--
-- Concorrência: as duas pontas se enxergam sob trava da linha do pedido. O UPDATE do pedido já trava a linha antes do gatilho;
-- o gatilho da entrada (20261129140000) passa a ler o destino com `FOR SHARE`, que espera o UPDATE em curso e, depois dele,
-- relê o destino novo. Assim, ou a entrada entra e a troca é recusada, ou a troca entra e a entrada é recusada: nunca as duas.
-- Só o que o gatilho do pedido recusa muda; o que vale para a conta (destino, projeto e empresa fixos com conta) continua igual.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.pedido_com_conta_nao_muda_de_destino() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.pedido_de_compra_id = NEW.id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'DESTINO_DO_PEDIDO_COM_CONTA',
      DETAIL = 'O destino, o projeto e a empresa do pedido não mudam depois que a conta a pagar dele existe: ela já está no centro de custo do projeto.';
  END IF;
  -- O pedido que já deu entrada no estoque não vira pedido de projeto: o material já saiu do estoque para o projeto.
  IF NEW.destino = 'obra' AND OLD.destino IS DISTINCT FROM 'obra'
     AND EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = NEW.id AND m.tipo = 'entrada' AND m.origem = 'compra') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PEDIDO_COM_ENTRADA_NAO_VIRA_PROJETO',
      DETAIL = 'O pedido já deu entrada no estoque: a saída do material para o projeto e a conta a pagar dele contariam duas vezes.';
  END IF;
  RETURN NEW;
END
$fn$;

-- A entrada por compra em pedido de projeto continua recusada; agora com a linha do pedido travada para ler o destino.
CREATE OR REPLACE FUNCTION plugga_security.entrada_em_pedido_de_projeto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_destino public.compras_destino;
BEGIN
  IF NEW.tipo = 'entrada' AND NEW.origem = 'compra' AND NEW.pedido_id IS NOT NULL THEN
    SELECT p.destino INTO v_destino FROM public.pedidos_de_compra p WHERE p.id = NEW.pedido_id FOR SHARE;
    IF v_destino = 'obra' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ENTRADA_EM_PEDIDO_DE_PROJETO',
        DETAIL = 'Pedido de projeto não dá entrada no estoque: a conta a pagar dele já conta no centro de custo do projeto.';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;

COMMIT;
