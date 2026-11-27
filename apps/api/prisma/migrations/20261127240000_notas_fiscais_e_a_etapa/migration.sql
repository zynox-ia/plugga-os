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

-- Serialização (PLU-361): o gatilho TRAVA a(s) cobrança(s) em ordem crescente de id (a nota já está travada por quem a altera, e a
-- identidade fiscal já foi pega antes: a ordem única das travas está em notas-fiscais.rules) e só depois confere o estado: a cobrança
-- cancelada não recebe nota, e a que passou da NF não perde a nota que a sustenta, mesmo que o cancelamento ou o boleto tenham
-- chegado no meio do caminho. O UPDATE da etapa tem de afetar exatamente uma linha, ou o erro desfaz tudo.
DO $dono$
BEGIN
  -- Travar a cobrança (FOR UPDATE) exige que a política de UPDATE do dono a enxergue em qualquer etapa e de qualquer tipo; o que o dono
  -- pode ESCREVER continua só a etapa da entrada entre gerada e nf_emitida (o WITH CHECK), e a função só escreve com a etapa conferida.
  EXECUTE format($p$CREATE POLICY rls_nota_owner_update ON public.lancamentos FOR UPDATE TO %I
    USING (true) WITH CHECK (tipo = 'entrada' AND etapa IN ('gerada', 'nf_emitida'))$p$, current_user);
  EXECUTE format($p$CREATE POLICY rls_nota_owner_historico ON public.historico_de_lancamento FOR INSERT TO %I
    WITH CHECK (tipo IN ('nf_vinculada', 'nf_desvinculada'))$p$, current_user);
END $dono$;

CREATE FUNCTION public.notas_fiscais_acompanha_a_cobranca() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_por uuid := coalesce(plugga_security.usuario_id(), NEW.registrada_por_id);
  v_saindo uuid;
  v_entrando uuid;
  v_id uuid;
  v_l record;
  v_linhas integer;
BEGIN
  v_saindo := CASE WHEN TG_OP = 'UPDATE' AND OLD.estado = 'viva' AND OLD.lancamento_id IS NOT NULL
      AND (NEW.lancamento_id IS DISTINCT FROM OLD.lancamento_id OR NEW.estado <> 'viva') THEN OLD.lancamento_id END;
  v_entrando := CASE WHEN NEW.estado = 'viva' AND NEW.lancamento_id IS NOT NULL
      AND (TG_OP = 'INSERT' OR OLD.lancamento_id IS DISTINCT FROM NEW.lancamento_id) THEN NEW.lancamento_id END;

  -- 1. Trava as cobranças envolvidas, em ordem crescente de id (duas notas trocando de cobrança em sentidos opostos não se cruzam).
  FOR v_id IN SELECT DISTINCT x FROM unnest(ARRAY[v_saindo, v_entrando]) AS x WHERE x IS NOT NULL ORDER BY x LOOP
    PERFORM 1 FROM public.lancamentos l WHERE l.id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'a cobrança da nota não foi encontrada para ser travada' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  -- 2. A nota deixa a cobrança (vínculo trocado, ou nota cancelada ou excluída): o estado é o de AGORA, sob a trava.
  IF v_saindo IS NOT NULL THEN
    SELECT l.etapa, l.tipo, l.cancelado_em, l.nf_registrada_em INTO v_l FROM public.lancamentos l WHERE l.id = v_saindo;
    IF v_l.etapa IN ('boleto_gerado', 'enviada', 'recebida', 'conciliada') THEN
      RAISE EXCEPTION 'a nota sustenta a cobrança, que já passou da NF: não sai do lançamento' USING ERRCODE = 'check_violation';
    END IF;
    IF v_l.tipo = 'entrada' AND v_l.etapa = 'nf_emitida' AND v_l.cancelado_em IS NULL AND v_l.nf_registrada_em IS NULL THEN
      UPDATE public.lancamentos l SET etapa = 'gerada', updated_at = now() WHERE l.id = v_saindo;
      GET DIAGNOSTICS v_linhas = ROW_COUNT;
      IF v_linhas <> 1 THEN
        RAISE EXCEPTION 'a etapa da cobrança não pôde ser devolvida a gerada' USING ERRCODE = 'check_violation';
      END IF;
      INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, por_id, dados)
      VALUES (v_saindo, 'nf_desvinculada', v_por,
        jsonb_build_object('notaId', OLD.id, 'numero', OLD.numero, 'motivo', CASE WHEN NEW.estado = 'cancelada' THEN 'cancelada' WHEN NEW.estado = 'excluida' THEN 'excluida' ELSE 'desvinculada' END));
    END IF;
  END IF;

  -- 3. A nota viva passa a acompanhar uma cobrança: cancelada não recebe nota; gerada vai a NF emitida (o legado e as outras etapas ficam).
  IF v_entrando IS NOT NULL THEN
    SELECT l.etapa, l.tipo, l.cancelado_em INTO v_l FROM public.lancamentos l WHERE l.id = v_entrando;
    IF v_l.cancelado_em IS NOT NULL THEN
      RAISE EXCEPTION 'um lançamento cancelado não recebe nota fiscal' USING ERRCODE = 'check_violation';
    END IF;
    IF v_l.tipo = 'entrada' AND v_l.etapa = 'gerada' THEN
      UPDATE public.lancamentos l SET etapa = 'nf_emitida', updated_at = now() WHERE l.id = v_entrando;
      GET DIAGNOSTICS v_linhas = ROW_COUNT;
      IF v_linhas <> 1 THEN
        RAISE EXCEPTION 'a etapa da cobrança não pôde avançar a NF emitida' USING ERRCODE = 'check_violation';
      END IF;
      INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, por_id, dados)
      VALUES (v_entrando, 'nf_vinculada', v_por, jsonb_build_object('notaId', NEW.id, 'numero', NEW.numero));
    END IF;
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION public.notas_fiscais_acompanha_a_cobranca() FROM PUBLIC;
CREATE TRIGGER notas_fiscais_acompanha_a_cobranca AFTER INSERT OR UPDATE OF lancamento_id, estado ON public.notas_fiscais
  FOR EACH ROW EXECUTE FUNCTION public.notas_fiscais_acompanha_a_cobranca();

COMMIT;
