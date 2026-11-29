-- Centro de custo (PLU-362), fatia F1: o vínculo lançamento -> projeto (a tabela `obras`; na tela, sempre "Projeto").
--
-- Regras (decisões do André de 29/11/2026, B2 e B3, e D7 do plano):
--   - `lancamentos.obra_id` é opcional. A empresa do projeto é a do lançamento: FK composta
--     (obra_id, company_id) -> obras(id, company_id), como a categoria e a conta corrente.
--   - Transferência entre contas não tem projeto (CHECK).
--   - Ao gravar ou trocar o projeto, ele precisa estar ativo. A conta nascida do pedido de compra é a exceção da
--     gravação: o pedido já tinha o projeto (Compras confere ativo e mesma empresa ao criar) e a aprovação não pode
--     falhar porque o projeto foi desativado depois.
--   - B3: o projeto se vincula, troca ou tira em qualquer etapa (inclusive já pago ou recebido), MENOS em lançamento
--     cancelado. Na conta da compra (origem `pedido_de_compra`) ele é imutável: vem do pedido.
--   - A conta da compra nasce com o projeto do pedido (`financeiro_conta_da_compra`), e as que já existem ganham o
--     projeto por um backfill único e idempotente.
--
-- `lancamentos_imutaveis` não muda: ele nunca olhou esta coluna, então o projeto já fica livre de tudo que ele
-- trava (tipo, número, empresa, origem, pedido, transferência, perna, linha do extrato). As regras do projeto ficam
-- num gatilho próprio, abaixo. A leitura (RLS) não muda aqui: a tela Centro de custo lê na F4.
-- A linha do tempo ("registro") da troca é da F5 (API).
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ a chave composta e a coluna

CREATE UNIQUE INDEX obras_id_company_id_key ON public.obras (id, company_id);

ALTER TABLE public.lancamentos ADD COLUMN obra_id uuid;

ALTER TABLE public.lancamentos
  ADD CONSTRAINT lancamentos_obra_da_empresa_fkey FOREIGN KEY (obra_id, company_id)
    REFERENCES public.obras (id, company_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT lancamentos_transferencia_sem_projeto CHECK (obra_id IS NULL OR (origem <> 'transferencia' AND transferencia_id IS NULL));

-- O resumo e o detalhe do projeto leem só o que está vivo.
CREATE INDEX lancamentos_obra_id_idx ON public.lancamentos (obra_id) WHERE obra_id IS NOT NULL AND cancelado_em IS NULL;

-- ------------------------------------------------------------ a conta da compra leva o projeto do pedido

-- Igual à da 20261124501000, com o `obra_id` do pedido na criação (o CHECK do pedido garante que só o destino
-- `obra` tem projeto). O retorno idempotente não muda: a conta que já existe é devolvida como está.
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
    left(format('PC-%s · %s', lpad(v_pedido.numero::text, 4, '0'), v_pedido.titulo), 200),
    v_pedido.valor,
    -- O início do dia de Manaus, como todo vencimento.
    (date_trunc('day', coalesce(v_pedido.prazo, v_pedido.aprovado_em) AT TIME ZONE 'America/Manaus') AT TIME ZONE 'America/Manaus'),
    'aprovada', 'pedido_de_compra', p_pedido, v_pedido.obra_id, v_usuario, v_pedido.aprovado_em, v_usuario, now()
  )
  RETURNING lancamentos.id INTO v_id;
  RETURN QUERY SELECT v_id, true, v_pedido.company_id::text;
END
$fn$;

-- ------------------------------------------------------------ o backfill único das contas que já existem

-- backfill:inicio
-- Só as contas do pedido com projeto e ainda sem ele; roda antes do gatilho abaixo (que tornaria a coluna
-- imutável nelas). Repetir não muda nada. O projeto só se vincula quando é da mesma empresa da conta
-- (`obras.company_id = l.company_id`): o `obra_id` do pedido não tem essa amarra, e a FK composta acima abortaria o
-- deploy com um dado antigo de outra empresa. Essa conta fica sem projeto.
UPDATE public.lancamentos l
   SET obra_id = p.obra_id
  FROM public.pedidos_de_compra p
  JOIN public.obras o ON o.id = p.obra_id
 WHERE l.pedido_de_compra_id = p.id AND l.origem = 'pedido_de_compra'
   AND p.obra_id IS NOT NULL AND l.obra_id IS NULL AND p.company_id = l.company_id AND o.company_id = l.company_id;
-- backfill:fim

-- ------------------------------------------------------------ as regras do projeto

-- INSERT: o projeto ativo (menos na conta da compra, que herda o do pedido). UPDATE (só quando o projeto muda):
-- a conta da compra não muda de projeto; o lançamento cancelado também não; o projeto novo tem de estar ativo.
-- SECURITY DEFINER porque quem grava (Contas a pagar, Contas a receber) não tem de ler `obras`.
CREATE FUNCTION plugga_security.lancamento_do_projeto() RETURNS trigger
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
  -- A empresa não se confere aqui: é a FK composta, que recusa o projeto de outra empresa com o nome dela.
  IF NEW.obra_id IS NOT NULL AND NEW.origem <> 'pedido_de_compra'
     AND EXISTS (SELECT 1 FROM public.obras o WHERE o.id = NEW.obra_id AND NOT o.ativa) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'PROJETO_DO_LANCAMENTO_INATIVO';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.lancamento_do_projeto() FROM PUBLIC;

CREATE TRIGGER lancamentos_projeto_na_criacao BEFORE INSERT ON public.lancamentos
  FOR EACH ROW WHEN (NEW.obra_id IS NOT NULL) EXECUTE FUNCTION plugga_security.lancamento_do_projeto();
CREATE TRIGGER lancamentos_projeto_na_troca BEFORE UPDATE ON public.lancamentos
  FOR EACH ROW WHEN (NEW.obra_id IS DISTINCT FROM OLD.obra_id) EXECUTE FUNCTION plugga_security.lancamento_do_projeto();

COMMIT;
