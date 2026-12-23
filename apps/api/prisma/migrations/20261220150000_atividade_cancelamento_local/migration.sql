BEGIN;

-- Local da atividade (reunião, visita...), opcional.
ALTER TABLE public.activities
  ADD COLUMN location text CHECK (location IS NULL OR length(btrim(location)) BETWEEN 1 AND 200);

-- Cancelar encerra a rodada vigente com motivo, sem resultado: não é conclusão.
ALTER TABLE public.activity_rounds
  ADD COLUMN cancel_reason text CHECK (cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 500);

ALTER TABLE public.activity_rounds DROP CONSTRAINT activity_rounds_status_check;
ALTER TABLE public.activity_rounds ADD CONSTRAINT activity_rounds_status_check
  CHECK (status IN ('todo','doing','done','cancelled'));

ALTER TABLE public.activity_rounds DROP CONSTRAINT activity_rounds_end_reason_check;
ALTER TABLE public.activity_rounds ADD CONSTRAINT activity_rounds_end_reason_check
  CHECK (end_reason IN ('completed','revised','cancelled'));

ALTER TABLE public.activity_rounds DROP CONSTRAINT activity_rounds_completion;
ALTER TABLE public.activity_rounds ADD CONSTRAINT activity_rounds_completion CHECK (
  (status = 'done' AND end_reason = 'completed' AND ended_at IS NOT NULL AND completed_at IS NOT NULL
    AND completed_by_id IS NOT NULL AND completed_by_type IS NOT NULL AND outcome_summary IS NOT NULL
    AND cancel_reason IS NULL)
  OR (status = 'cancelled' AND end_reason = 'cancelled' AND ended_at IS NOT NULL AND cancel_reason IS NOT NULL
    AND completed_at IS NULL AND completed_by_id IS NULL AND completed_by_type IS NULL
    AND outcome_summary IS NULL AND next_activity_id IS NULL)
  OR (status IN ('todo','doing') AND (end_reason IS NULL OR end_reason = 'revised') AND completed_at IS NULL
    AND completed_by_id IS NULL AND completed_by_type IS NULL AND outcome_summary IS NULL AND next_activity_id IS NULL
    AND cancel_reason IS NULL)
);

ALTER TABLE public.activity_changes DROP CONSTRAINT activity_changes_kind_check;
ALTER TABLE public.activity_changes ADD CONSTRAINT activity_changes_kind_check
  CHECK (kind IN ('created','updated','completed','reopened','cancelled'));

COMMIT;
