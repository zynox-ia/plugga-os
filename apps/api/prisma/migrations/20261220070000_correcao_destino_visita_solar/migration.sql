-- O operador de caminho JSONB recebe um vetor de texto, inclusive no CASE.
DO $correcao$
DECLARE definicao text; antiga text; nova text;
BEGIN
  SELECT pg_get_functiondef('plugga_security.concluir_visita_solar(uuid,text,text,text,timestamptz)'::regprocedure) INTO definicao;
  antiga := $antiga$perfil #>> CASE WHEN p_resultado = 'escopo_confirmado' THEN '{activation,stages,documentos}' ELSE '{activation,stages,proposta}' END$antiga$;
  nova := $nova$perfil #>> (CASE WHEN p_resultado = 'escopo_confirmado' THEN ARRAY['activation','stages','documentos'] ELSE ARRAY['activation','stages','proposta'] END)$nova$;
  IF position(antiga IN definicao) = 0 THEN RAISE EXCEPTION 'Não foi possível corrigir o destino da visita'; END IF;
  EXECUTE replace(definicao, antiga, nova);
END
$correcao$;
