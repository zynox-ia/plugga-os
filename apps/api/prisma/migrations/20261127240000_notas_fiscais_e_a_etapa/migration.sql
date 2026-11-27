-- A nota fiscal e a etapa da cobrança andam juntas (PLU-361, fatia 2).
--
-- A NF da cobrança é uma nota do cadastro de Notas fiscais, vinculada ao lançamento (a ficha e a lista são o mesmo registro). A etapa
-- da cobrança acompanha o vínculo, e é o banco quem garante, por qualquer caminho (a ação "Registrar NF" da ficha, a nota registrada
-- ou corrigida na tela Fiscal):
--   - a nota viva que passa a acompanhar uma cobrança GERADA leva a cobrança a NF EMITIDA;
--   - a nota que deixa a cobrança em NF EMITIDA (corrigida para outro lançamento, ou cancelada, ou excluída) a devolve a GERADA;
--   - uma nota que sustenta uma cobrança já além da NF (boleto gerado, enviada, recebida, conciliada) não sai dela.
-- Cada mudança de etapa entra no histórico do lançamento (`nf_vinculada` e `nf_desvinculada`), com o número da nota.
--
-- O registro anterior ao cadastro de notas (as colunas `nf_*` do lançamento) é só leitura: a cobrança que já estava em NF EMITIDA por
-- esse registro não volta a GERADA quando uma nota vinculada depois sai (a NF dela segue valendo), e nada é copiado das colunas para
-- notas (emissão, valor e modelo não são comprováveis).
--
-- A função é SECURITY DEFINER porque a tela Fiscal vincula notas sem ler nem alterar lançamentos; as duas políticas de dono abaixo são as
-- únicas que a deixam escrever, e só o que ela escreve: a etapa da entrada entre GERADA e NF EMITIDA e os dois tipos de histórico.
BEGIN;
SET LOCAL lock_timeout = '15s';

DO $dono$
BEGIN
  EXECUTE format($p$CREATE POLICY rls_nota_owner_update ON public.lancamentos FOR UPDATE TO %I
    USING (tipo = 'entrada' AND etapa IN ('gerada', 'nf_emitida')) WITH CHECK (tipo = 'entrada' AND etapa IN ('gerada', 'nf_emitida'))$p$, current_user);
  EXECUTE format($p$CREATE POLICY rls_nota_owner_historico ON public.historico_de_lancamento FOR INSERT TO %I
    WITH CHECK (tipo IN ('nf_vinculada', 'nf_desvinculada'))$p$, current_user);
END $dono$;

CREATE FUNCTION public.notas_fiscais_acompanha_a_cobranca() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_etapa public.financeiro_etapa;
  v_por uuid := coalesce(plugga_security.usuario_id(), NEW.registrada_por_id);
BEGIN
  -- A nota deixa o lançamento (vínculo trocado, ou nota cancelada ou excluída).
  IF TG_OP = 'UPDATE' AND OLD.lancamento_id IS NOT NULL AND OLD.estado = 'viva'
    AND (NEW.lancamento_id IS DISTINCT FROM OLD.lancamento_id OR NEW.estado <> 'viva') THEN
    SELECT l.etapa INTO v_etapa FROM public.lancamentos l WHERE l.id = OLD.lancamento_id;
    IF v_etapa IN ('boleto_gerado', 'enviada', 'recebida', 'conciliada') THEN
      RAISE EXCEPTION 'a nota sustenta a cobrança, que já passou da NF: não sai do lançamento' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE public.lancamentos l SET etapa = 'gerada', updated_at = now()
     WHERE l.id = OLD.lancamento_id AND l.tipo = 'entrada' AND l.etapa = 'nf_emitida' AND l.cancelado_em IS NULL AND l.nf_registrada_em IS NULL;
    IF FOUND THEN
      INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, por_id, dados)
      VALUES (OLD.lancamento_id, 'nf_desvinculada', v_por,
        jsonb_build_object('notaId', OLD.id, 'numero', OLD.numero, 'motivo', CASE WHEN NEW.estado = 'cancelada' THEN 'cancelada' WHEN NEW.estado = 'excluida' THEN 'excluida' ELSE 'desvinculada' END));
    END IF;
  END IF;
  -- A nota viva passa a acompanhar um lançamento.
  IF NEW.estado = 'viva' AND NEW.lancamento_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.lancamento_id IS DISTINCT FROM NEW.lancamento_id) THEN
    UPDATE public.lancamentos l SET etapa = 'nf_emitida', updated_at = now()
     WHERE l.id = NEW.lancamento_id AND l.tipo = 'entrada' AND l.etapa = 'gerada' AND l.cancelado_em IS NULL;
    IF FOUND THEN
      INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, por_id, dados)
      VALUES (NEW.lancamento_id, 'nf_vinculada', v_por, jsonb_build_object('notaId', NEW.id, 'numero', NEW.numero));
    END IF;
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION public.notas_fiscais_acompanha_a_cobranca() FROM PUBLIC;
CREATE TRIGGER notas_fiscais_acompanha_a_cobranca AFTER INSERT OR UPDATE OF lancamento_id, estado ON public.notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.notas_fiscais_acompanha_a_cobranca();

COMMIT;
