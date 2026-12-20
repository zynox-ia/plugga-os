-- Checklist pertence somente à visita comercial. A execução continua restrita à Engenharia.
ALTER TABLE public.ordens_de_servico ADD COLUMN checklist_visita jsonb;
ALTER TABLE public.ordens_de_servico ADD CONSTRAINT checklist_visita_comercial
  CHECK (checklist_visita IS NULL OR (deal_id IS NOT NULL AND tipo = 'visita_tecnica' AND jsonb_typeof(checklist_visita) = 'object'));
