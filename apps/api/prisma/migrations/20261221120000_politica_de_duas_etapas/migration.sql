-- Política de duas etapas por grupo da equipe. Sem linha, o grupo é opcional: nada muda ao aplicar.
-- Só o pool de autenticação alcança, como as demais tabelas de login.
BEGIN;

CREATE TABLE public.politica_de_duas_etapas (
  grupo text NOT NULL,
  obrigatoria boolean NOT NULL,
  atualizada_por uuid,
  atualizada_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT politica_de_duas_etapas_pkey PRIMARY KEY (grupo),
  CONSTRAINT politica_de_duas_etapas_grupo_check CHECK (grupo IN ('administradores', 'comercial')),
  CONSTRAINT politica_de_duas_etapas_atualizada_por_fkey FOREIGN KEY (atualizada_por) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE
);

ALTER TABLE public.politica_de_duas_etapas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.politica_de_duas_etapas FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.politica_de_duas_etapas FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
GRANT SELECT, INSERT, UPDATE ON public.politica_de_duas_etapas TO plugga_auth_runtime;
CREATE POLICY rls_auth ON public.politica_de_duas_etapas FOR ALL TO plugga_auth_runtime USING (true) WITH CHECK (true);

COMMIT;
