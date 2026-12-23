-- Catálogo de segmentos do lead: o Perfil escolhe "Segmento / interesse principal" numa lista que a própria equipe
-- cadastra. Nasce VAZIO: sem seed e sem lista padrão no código.
--
--   - `lead_segments`: nome único sem diferenciar maiúsculas, de 1 a 150 caracteres (o mesmo limite de
--     `lead_profiles.main_interest`, que continua guardando o segmento do lead como texto, sem chave estrangeira).
--   - RLS como a dos pipelines: quem tem a tela Pipelines lê; só a gestão cadastra. Sem UPDATE nem DELETE ao runtime.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TABLE public.lead_segments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  created_by_id uuid,
  CONSTRAINT lead_segments_pkey PRIMARY KEY (id),
  CONSTRAINT lead_segments_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT lead_segments_name_valido CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 150)
);

CREATE UNIQUE INDEX lead_segments_name_sem_caixa_key ON public.lead_segments (lower(name));
CREATE INDEX lead_segments_created_by_id_idx ON public.lead_segments (created_by_id);

ALTER TABLE public.lead_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_segments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_segments FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
DO $dono$
BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.lead_segments FOR SELECT TO %I USING (true)', current_user);
END $dono$;

GRANT SELECT, INSERT ON public.lead_segments TO plugga_runtime;
CREATE POLICY rls_ler ON public.lead_segments FOR SELECT TO plugga_runtime
  USING (plugga_security.tem_tela(ARRAY['crm.pipelines']));
CREATE POLICY rls_inserir ON public.lead_segments FOR INSERT TO plugga_runtime
  WITH CHECK (plugga_security.tem_tela(ARRAY['crm.pipelines'], true));

COMMIT;
