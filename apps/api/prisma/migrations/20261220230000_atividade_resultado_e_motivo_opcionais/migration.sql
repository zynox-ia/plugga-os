BEGIN;

-- Concluir sem escrever o resultado e cancelar sem motivo passam a valer (Figma 10G e 10H).
-- As colunas continuam recusando texto em branco: ausência é NULL.
ALTER TABLE public.activity_rounds DROP CONSTRAINT activity_rounds_completion;
ALTER TABLE public.activity_rounds ADD CONSTRAINT activity_rounds_completion CHECK (
  (status = 'done' AND end_reason = 'completed' AND ended_at IS NOT NULL AND completed_at IS NOT NULL
    AND completed_by_id IS NOT NULL AND completed_by_type IS NOT NULL AND cancel_reason IS NULL)
  OR (status = 'cancelled' AND end_reason = 'cancelled' AND ended_at IS NOT NULL
    AND completed_at IS NULL AND completed_by_id IS NULL AND completed_by_type IS NULL
    AND outcome_summary IS NULL AND next_activity_id IS NULL)
  OR (status IN ('todo','doing') AND (end_reason IS NULL OR end_reason = 'revised') AND completed_at IS NULL
    AND completed_by_id IS NULL AND completed_by_type IS NULL AND outcome_summary IS NULL AND next_activity_id IS NULL
    AND cancel_reason IS NULL)
);

COMMIT;
