-- Encerrar contrato guarda quando e por quê: o motivo é obrigatório e aparece na ficha do contrato.
ALTER TABLE public.contracts ADD COLUMN closed_at timestamptz;
ALTER TABLE public.contracts ADD COLUMN close_reason text;
