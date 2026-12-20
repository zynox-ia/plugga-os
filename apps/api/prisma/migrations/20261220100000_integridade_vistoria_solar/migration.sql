-- O banco valida os quatro itens também para chamadas que não passem pela API.
ALTER TABLE public.ordens_de_servico ADD CONSTRAINT checklist_visita_itens_validos CHECK (
  checklist_visita IS NULL OR COALESCE((
    jsonb_typeof(checklist_visita) = 'object'
    AND checklist_visita - ARRAY['estrutura','area','padraoEntrada','sombreamento'] = '{}'::jsonb
    AND jsonb_typeof(checklist_visita->'estrutura') = 'string' AND length(btrim(checklist_visita->>'estrutura')) BETWEEN 1 AND 500
    AND jsonb_typeof(checklist_visita->'area') = 'string' AND length(btrim(checklist_visita->>'area')) BETWEEN 1 AND 500
    AND jsonb_typeof(checklist_visita->'padraoEntrada') = 'string' AND length(btrim(checklist_visita->>'padraoEntrada')) BETWEEN 1 AND 500
    AND jsonb_typeof(checklist_visita->'sombreamento') = 'string' AND length(btrim(checklist_visita->>'sombreamento')) BETWEEN 1 AND 500
  ), false)
);

-- A Engenharia registra dados da OS, mas só a função transacional pode
-- concluí-la: assim nenhuma escrita direta pula a transição e a auditoria CRM.
CREATE FUNCTION plugga_security.conclusao_visita_so_no_fluxo() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE dono name;
BEGIN
  SELECT pg_get_userbyid(p.proowner) INTO dono FROM pg_catalog.pg_proc p
    WHERE p.oid = 'plugga_security.concluir_visita_solar(uuid,text,text,text,timestamptz)'::regprocedure;
  IF NEW.deal_id IS NOT NULL AND current_user <> dono AND (
    (NEW.situacao = 'concluida' AND OLD.situacao <> 'concluida') OR
    (NEW.resultado_visita, NEW.alteracao_visita, NEW.justificativa_visita)
      IS DISTINCT FROM (OLD.resultado_visita, OLD.alteracao_visita, OLD.justificativa_visita)
  ) THEN RAISE EXCEPTION 'A visita deve ser concluída pelo fluxo comercial' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.conclusao_visita_so_no_fluxo() FROM PUBLIC;
CREATE TRIGGER conclusao_visita_so_no_fluxo BEFORE UPDATE ON public.ordens_de_servico
  FOR EACH ROW EXECUTE FUNCTION plugga_security.conclusao_visita_so_no_fluxo();
