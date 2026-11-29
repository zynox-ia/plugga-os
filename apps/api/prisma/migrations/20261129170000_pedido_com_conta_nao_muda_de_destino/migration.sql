-- Centro de custo (PLU-362), correção da revisão independente (S2): o pedido de compra não muda de destino, de projeto
-- nem de empresa depois que a conta a pagar dele existe.
--
-- Por que: a conta nasce na aprovação com o projeto e a empresa do pedido e é imutável nesses dois pontos (B3). Mas o
-- pedido seguia editável na etapa de pagamento: mudar o projeto dele deixava a conta no projeto antigo, e o pedido (que o
-- Centro de custo lista em "Compras do projeto") apontando para outro. Agora o banco recusa a troca; a API recusa antes,
-- com mensagem em português (o aviso do banco é a trava para quem escreve por fora da aplicação).
--
-- Só olha o que a conta herdou: o destino, o projeto (`obra_id`) e a empresa. Título, prazo, itens, responsável e cliente
-- do destino seguem editáveis. A conta que já existe, mesmo cancelada, segura o pedido: o vínculo é histórico.
-- SECURITY DEFINER porque quem edita o pedido (Compras) não lê `lancamentos`.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE FUNCTION plugga_security.pedido_com_conta_nao_muda_de_destino() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.pedido_de_compra_id = NEW.id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'DESTINO_DO_PEDIDO_COM_CONTA',
      DETAIL = 'O destino, o projeto e a empresa do pedido não mudam depois que a conta a pagar dele existe: ela já está no centro de custo do projeto.';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.pedido_com_conta_nao_muda_de_destino() FROM PUBLIC;

CREATE TRIGGER pedidos_de_compra_destino_com_conta BEFORE UPDATE ON public.pedidos_de_compra
  FOR EACH ROW WHEN (NEW.destino IS DISTINCT FROM OLD.destino OR NEW.obra_id IS DISTINCT FROM OLD.obra_id OR NEW.company_id IS DISTINCT FROM OLD.company_id)
  EXECUTE FUNCTION plugga_security.pedido_com_conta_nao_muda_de_destino();

COMMIT;
