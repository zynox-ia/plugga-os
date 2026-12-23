-- Arquivar tira o negócio do quadro sem apagar nada: etapa, status e histórico ficam
-- como estavam, e restaurar só limpa a marca.
ALTER TABLE public.deals ADD COLUMN archived_at timestamptz;
CREATE INDEX deals_pipeline_id_archived_at_idx ON public.deals (pipeline_id, archived_at);
ALTER TYPE "deal_event_kind" ADD VALUE IF NOT EXISTS 'archived';
ALTER TYPE "deal_event_kind" ADD VALUE IF NOT EXISTS 'restored';
