-- O último acesso acompanha a sessão (login e cada renovação) e sobrevive a ela.
-- SKIP LOCKED: quem desativa trava `users` antes de `sessions`; esperar aqui, na ordem inversa,
-- daria deadlock. Perder uma marca de horário nessa janela não faz falta.
CREATE FUNCTION plugga_security.marcar_ultimo_acesso() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  UPDATE public.users SET ultimo_acesso_em = NEW.last_used_at, ultimo_navegador = NEW.user_agent
   WHERE id = (SELECT id FROM public.users WHERE id = NEW.user_id FOR NO KEY UPDATE SKIP LOCKED);
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION plugga_security.marcar_ultimo_acesso() FROM PUBLIC;

CREATE TRIGGER sessions_ultimo_acesso AFTER INSERT OR UPDATE OF last_used_at ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION plugga_security.marcar_ultimo_acesso();
