-- Centro de custo (PLU-362), correção da revisão independente (S2): a conta nascida do pedido de compra só nasce com o
-- projeto do pedido.
--
-- Por que: o gatilho de INSERT do projeto só olhava a linha com `obra_id` preenchido. Quem tem Contas a pagar insere
-- lançamento direto, e nada impedia uma conta de origem `pedido_de_compra` sem projeto (sumindo do centro de custo do
-- pedido) ou com outro projeto. A origem `pedido_de_compra` já é da função de aprovação na prática (a política do dono
-- a usa), mas o pool da aplicação alcançava o INSERT. Agora o gatilho dispara também nessa origem e exige que o
-- projeto da conta seja o do pedido, sem tocar na exceção: o projeto desativado depois do pedido continua valendo,
-- para a aprovação não falhar.
--
-- A UPDATE não muda (a conta da compra segue imutável no projeto), e a função de aprovação já grava `p.obra_id`.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.lancamento_do_projeto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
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
  IF TG_OP = 'INSERT' AND NEW.origem = 'pedido_de_compra'
     AND NEW.obra_id IS DISTINCT FROM (SELECT p.obra_id FROM public.pedidos_de_compra p WHERE p.id = NEW.pedido_de_compra_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DA_CONTA_DA_COMPRA_E_O_DO_PEDIDO',
      DETAIL = 'A conta a pagar do pedido de compra nasce com o projeto do pedido.';
  END IF;
  -- A empresa não se confere aqui: é a FK composta, que recusa o projeto de outra empresa com o nome dela.
  IF NEW.obra_id IS NOT NULL AND NEW.origem <> 'pedido_de_compra'
     AND EXISTS (SELECT 1 FROM public.obras o WHERE o.id = NEW.obra_id AND NOT o.ativa) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_INATIVO';
  END IF;
  RETURN NEW;
END
$fn$;

-- O de INSERT dispara também na conta da compra sem projeto (a que tem projeto já disparava).
DROP TRIGGER lancamentos_projeto_na_criacao ON public.lancamentos;
CREATE TRIGGER lancamentos_projeto_na_criacao BEFORE INSERT ON public.lancamentos
  FOR EACH ROW WHEN (NEW.obra_id IS NOT NULL OR NEW.origem = 'pedido_de_compra') EXECUTE FUNCTION plugga_security.lancamento_do_projeto();

COMMIT;
