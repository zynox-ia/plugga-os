-- Equipe do Figma: nível de leitura por departamento, permissões por recurso e o que a lista mostra
-- (último acesso, navegador, desde quando e por quem a conta está inativa).
-- O valor novo do enum não pode ser usado na mesma transação em que nasce, e aqui não é.
BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TYPE public.nivel_de_departamento ADD VALUE IF NOT EXISTS 'leitura' BEFORE 'membro';

ALTER TABLE public.user_departamentos
  ADD COLUMN permissoes jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT user_departamentos_permissoes_check CHECK (jsonb_typeof(permissoes) = 'object');

-- Como o perfil, estas colunas de `users` ficam só com o pool de autenticação.
ALTER TABLE public.users
  ADD COLUMN ultimo_acesso_em timestamptz(6),
  ADD COLUMN ultimo_navegador text,
  ADD COLUMN inativado_em timestamptz(6),
  ADD COLUMN inativado_por text;

UPDATE public.users u
   SET ultimo_acesso_em = s.last_used_at, ultimo_navegador = s.user_agent
  FROM (SELECT DISTINCT ON (user_id) user_id, last_used_at, user_agent FROM public.sessions ORDER BY user_id, last_used_at DESC) s
 WHERE s.user_id = u.id;

COMMIT;
