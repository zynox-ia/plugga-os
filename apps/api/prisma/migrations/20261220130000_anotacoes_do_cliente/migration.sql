-- Anotações do cliente (item 55 do CRM): registro próprio, com autor e data, no lugar de escrever tudo no campo
-- único de observações (`clients.notes`), onde as anotações se sobrescreviam e perdiam o autor. O campo `notes`
-- continua existindo, como a observação geral do cadastro.
--
--   - `client_notes`: uma linha por anotação. Só se cria e se lê: não há edição nem exclusão (o histórico de quem
--     escreveu o quê não muda). O texto tem de 1 a 2.000 caracteres (o mesmo limite de `notes`).
--   - RLS: ler e criar exigem a tela Clientes (`plugga_security.cliente`, o mesmo regime de `client_contacts`); criar
--     exige ainda que o autor seja a própria sessão. Sem UPDATE nem DELETE concedidos ao runtime; apagar o cliente
--     leva as anotações (ON DELETE CASCADE, feito pelo dono do esquema, não pelo runtime).
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE public.client_notes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  author_id uuid,
  body text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT client_notes_pkey PRIMARY KEY (id),
  CONSTRAINT client_notes_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT client_notes_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT client_notes_body_valido CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000)
);

-- A lista da ficha: as mais recentes primeiro.
CREATE INDEX client_notes_client_id_created_at_idx ON public.client_notes (client_id, created_at DESC);
CREATE INDEX client_notes_author_id_idx ON public.client_notes (author_id);

ALTER TABLE public.client_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_notes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_notes FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
DO $dono$
BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.client_notes FOR SELECT TO %I USING (true)', current_user);
END $dono$;

GRANT SELECT, INSERT ON public.client_notes TO plugga_runtime;
CREATE POLICY rls_ler ON public.client_notes FOR SELECT TO plugga_runtime
  USING (plugga_security.cliente(client_id));
CREATE POLICY rls_inserir ON public.client_notes FOR INSERT TO plugga_runtime
  WITH CHECK (author_id = (SELECT plugga_security.usuario_id()) AND plugga_security.cliente(client_id, true));

COMMIT;
