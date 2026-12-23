BEGIN;

-- Novos tipos: E-mail, WhatsApp e Tarefa interna, além de tarefa, ligação, reunião e visita.
ALTER TABLE public.activities DROP CONSTRAINT activities_type_check;
ALTER TABLE public.activities ADD CONSTRAINT activities_type_check
  CHECK (type IN ('task','call','meeting','visit','email','whatsapp','internal_task'));

-- Atividade sem prazo: due_at passa a ser opcional. "Atrasada" só vale com prazo (due_at < agora
-- nunca é verdadeiro para NULL). activity_rounds_schedule (due_at >= starts_at) continua valendo
-- quando há prazo.
ALTER TABLE public.activity_rounds ALTER COLUMN due_at DROP NOT NULL;

COMMIT;
