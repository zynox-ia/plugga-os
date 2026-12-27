BEGIN;
SET LOCAL lock_timeout = '5s';

-- O Prisma anterior continua lendo e criando pedidos internos. Não inferir reposição do histórico.
ALTER TABLE public.pedidos_de_compra
  ADD COLUMN reposicao_estoque boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT reposicao_destino CHECK (
    NOT reposicao_estoque OR (
      destino = 'interno' AND obra_id IS NULL AND client_id IS NULL
      AND origem_atendimento IS DISTINCT FROM 'estoque'
    )
  );

-- A conta trava o destino inclusive quando o enum físico continua 'interno'.
CREATE TRIGGER pedidos_de_compra_reposicao_com_conta BEFORE UPDATE ON public.pedidos_de_compra
  FOR EACH ROW WHEN (NEW.reposicao_estoque IS DISTINCT FROM OLD.reposicao_estoque)
  EXECUTE FUNCTION plugga_security.pedido_com_conta_nao_muda_de_destino();

CREATE FUNCTION plugga_security.proteger_destino_reposicao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF OLD.origem_atendimento IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = OLD.id) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'DESTINO_REPOSICAO_JA_DECIDIDO';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.proteger_destino_reposicao() FROM PUBLIC;
CREATE TRIGGER pedidos_de_compra_trava_reposicao BEFORE UPDATE ON public.pedidos_de_compra
  FOR EACH ROW WHEN (NEW.reposicao_estoque IS DISTINCT FROM OLD.reposicao_estoque)
  EXECUTE FUNCTION plugga_security.proteger_destino_reposicao();

COMMIT;
