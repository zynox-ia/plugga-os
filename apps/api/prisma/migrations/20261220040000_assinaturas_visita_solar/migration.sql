ALTER TABLE public.ordens_de_servico
  ADD COLUMN assinatura_tecnico_id uuid REFERENCES public.arquivos_de_ordens_de_servico(id) ON DELETE RESTRICT,
  ADD COLUMN assinatura_representante_id uuid REFERENCES public.arquivos_de_ordens_de_servico(id) ON DELETE RESTRICT;

CREATE FUNCTION plugga_security.validar_assinaturas_visita() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE arquivo uuid;
BEGIN
  IF (NEW.assinatura_tecnico_id IS NOT NULL OR NEW.assinatura_representante_id IS NOT NULL) AND NEW.deal_id IS NULL THEN
    RAISE EXCEPTION 'Assinaturas pertencem somente a visitas comerciais' USING ERRCODE = '23514';
  END IF;
  IF NEW.assinatura_tecnico_id IS NOT NULL AND NEW.assinatura_tecnico_id = NEW.assinatura_representante_id THEN
    RAISE EXCEPTION 'Cada assinatura deve ter seu próprio arquivo' USING ERRCODE = '23514';
  END IF;
  FOREACH arquivo IN ARRAY ARRAY[NEW.assinatura_tecnico_id, NEW.assinatura_representante_id] LOOP
    IF arquivo IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.arquivos_de_ordens_de_servico a
      WHERE a.id = arquivo AND a.ordem_id = NEW.id AND a.categoria = 'assinatura' AND a.substituido_em IS NULL
    ) THEN RAISE EXCEPTION 'Assinatura não pertence à visita' USING ERRCODE = '23514'; END IF;
  END LOOP;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.validar_assinaturas_visita() FROM PUBLIC;
CREATE TRIGGER validar_assinaturas_visita BEFORE INSERT OR UPDATE OF assinatura_tecnico_id, assinatura_representante_id
  ON public.ordens_de_servico FOR EACH ROW EXECUTE FUNCTION plugga_security.validar_assinaturas_visita();
