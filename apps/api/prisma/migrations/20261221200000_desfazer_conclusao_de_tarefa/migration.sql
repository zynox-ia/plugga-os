-- Concluir tarefa em um clique, com "Desfazer" por alguns segundos (decisão do André, 21/12/2026).
--
-- 1) A ocorrência concluída passa a aceitar UMA transição: voltar a aberta (concluida_em e concluida_por_id viram nulos), sem mexer em
--    checklist, resultado nem no tipo da conclusão (automática). Qualquer outra mudança numa concluída ou cancelada segue barrada. Quem pode
--    desfazer e por quanto tempo é regra da API (só quem concluiu ou o gerente, até 2 minutos, só no Financeiro, com auditoria).
-- 2) A tarefa do Financeiro não precisa mais pedir resultado nem evidência: o CHECK "pelo menos um" passa a valer só para os outros
--    departamentos. Nenhuma coluna nem dado é apagado.

CREATE OR REPLACE FUNCTION plugga_security.ocorrencia_so_conclui() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF (NEW.tarefa_id, NEW.dia, NEW.prazo_em, NEW.created_at) IS DISTINCT FROM (OLD.tarefa_id, OLD.dia, OLD.prazo_em, OLD.created_at) THEN
    RAISE EXCEPTION 'ocorrência concluída ou cancelada não muda';
  END IF;
  -- Reabrir: concluída (não cancelada, não automática) volta a aberta com tudo o mais igual.
  IF OLD.concluida_em IS NOT NULL AND OLD.cancelada_em IS NULL AND NOT OLD.automatica
     AND NEW.concluida_em IS NULL AND NEW.concluida_por_id IS NULL AND NEW.cancelada_em IS NULL
     AND (NEW.resultado, NEW.checklist, NEW.automatica) IS NOT DISTINCT FROM (OLD.resultado, OLD.checklist, OLD.automatica)
  THEN
    RETURN NEW;
  END IF;
  IF (OLD.concluida_em IS NOT NULL OR OLD.cancelada_em IS NOT NULL)
    AND ((NEW.concluida_em, NEW.cancelada_em, NEW.resultado, NEW.checklist, NEW.automatica)
      IS DISTINCT FROM (OLD.concluida_em, OLD.cancelada_em, OLD.resultado, OLD.checklist, OLD.automatica)
      OR (NEW.concluida_por_id IS DISTINCT FROM OLD.concluida_por_id AND NEW.concluida_por_id IS NOT NULL))
  THEN
    RAISE EXCEPTION 'ocorrência concluída ou cancelada não muda';
  END IF;
  RETURN NEW;
END
$fn$;

ALTER TABLE public.tarefas DROP CONSTRAINT tarefas_exige_algo;
ALTER TABLE public.tarefas ADD CONSTRAINT tarefas_exige_algo CHECK (departamento = 'financeiro' OR exige_evidencia OR exige_resultado);
