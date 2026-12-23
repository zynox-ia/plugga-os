-- Reabrir negócio ganho ou perdido: o histórico ganha o evento próprio.
ALTER TYPE "deal_event_kind" ADD VALUE IF NOT EXISTS 'reopened';
