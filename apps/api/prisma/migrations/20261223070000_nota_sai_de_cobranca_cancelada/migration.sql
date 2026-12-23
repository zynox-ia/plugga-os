-- A cobrança cancelada não está mais em boleto, envio nem recebimento: a nota dela pode ser cancelada, excluída ou desvinculada.
-- Só muda a condição do passo 2; o resto da função é o da 20261127240000.
CREATE OR REPLACE FUNCTION public.notas_fiscais_acompanha_a_cobranca() RETURNS trigger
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
    IF v_l.cancelado_em IS NULL AND v_l.etapa IN ('boleto_gerado', 'enviada', 'recebida', 'conciliada') THEN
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
