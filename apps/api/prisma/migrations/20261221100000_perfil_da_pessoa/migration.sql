-- Perfil editado pela própria pessoa: celular, função, fuso horário e foto.
-- As colunas novas de `users` ficam só com o pool de autenticação: o da aplicação continua com
-- SELECT(id, name, status), concedido coluna a coluna.
BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.users
  ADD COLUMN celular text,
  ADD COLUMN cargo text,
  ADD COLUMN fuso_horario text,
  ADD COLUMN foto_em timestamptz(6),
  ADD CONSTRAINT users_celular_check CHECK (celular ~ '^[0-9]{10,11}$'),
  ADD CONSTRAINT users_cargo_check CHECK (length(cargo) BETWEEN 1 AND 80),
  ADD CONSTRAINT users_fuso_horario_check
    CHECK (fuso_horario IN ('America/Noronha', 'America/Sao_Paulo', 'America/Manaus', 'America/Rio_Branco'));

CREATE TABLE public.user_photos (
  user_id uuid NOT NULL,
  tipo text NOT NULL,
  bytes bytea NOT NULL,
  CONSTRAINT user_photos_pkey PRIMARY KEY (user_id),
  CONSTRAINT user_photos_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT user_photos_tipo_check CHECK (tipo IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT user_photos_bytes_check CHECK (octet_length(bytes) BETWEEN 1 AND 524288)
);

ALTER TABLE public.user_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_photos FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_photos FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_photos TO plugga_auth_runtime;
CREATE POLICY rls_auth ON public.user_photos FOR ALL TO plugga_auth_runtime USING (true) WITH CHECK (true);

COMMIT;
