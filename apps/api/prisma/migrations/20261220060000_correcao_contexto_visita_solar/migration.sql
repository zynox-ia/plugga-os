-- As colunas retornadas pela função também são variáveis PL/pgSQL. Priorizar
-- colunas nas consultas evita ambiguidade com o deal_id da própria OS.
DO $correcao$
DECLARE definicao text;
BEGIN
  SELECT pg_get_functiondef('plugga_security.concluir_visita_solar(uuid,text,text,text,timestamptz)'::regprocedure) INTO definicao;
  IF position('#variable_conflict use_column' IN definicao) = 0 THEN
    definicao := replace(definicao, E'\nDECLARE\n', E'\n#variable_conflict use_column\nDECLARE\n');
    IF position('#variable_conflict use_column' IN definicao) = 0 THEN RAISE EXCEPTION 'Não foi possível corrigir a função de visita'; END IF;
    EXECUTE definicao;
  END IF;
END
$correcao$;
