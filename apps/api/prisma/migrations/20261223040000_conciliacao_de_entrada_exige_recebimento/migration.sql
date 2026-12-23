-- Correções da revisão das baixas (20261223020000).
--
-- 1. A linha do extrato conciliada com cobrança exige o recebimento ativo dela: sem ele, a cobrança ficava "conciliada" sem
--    baixa e desfazer falhava. A aplicação recusa antes, com mensagem; isto é a última defesa.
-- 2. O desconto e o imposto retido ficam, nos Relatórios, na conta do recebimento a que estão ligados (antes, na do
--    lançamento, que muda quando um recebimento antigo é corrigido).
-- 3. A leitura da configuração dos tipos de ordem pergunta o departamento uma vez por consulta.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- No fim da transação, relendo a linha como ficou.
CREATE FUNCTION plugga_security.conciliacao_de_entrada_tem_recebimento() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.movimentos_do_extrato m
      JOIN public.lancamentos l ON l.id = m.lancamento_id AND l.tipo = 'entrada'
     WHERE m.id = NEW.id AND NOT EXISTS (SELECT 1 FROM public.baixas_do_lancamento b
       WHERE b.id = m.baixa_id AND b.lancamento_id = m.lancamento_id AND b.tipo = 'recebimento' AND b.estornada_em IS NULL)) THEN
    RAISE EXCEPTION 'a linha do extrato conciliada com cobrança precisa de um recebimento ativo dela' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.conciliacao_de_entrada_tem_recebimento() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER movimentos_de_entrada_tem_recebimento AFTER INSERT OR UPDATE OF lancamento_id, baixa_id
  ON public.movimentos_do_extrato DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.lancamento_id IS NOT NULL)
  EXECUTE FUNCTION plugga_security.conciliacao_de_entrada_tem_recebimento();

-- O outro lado: o recebimento ligado a uma linha do extrato não se estorna.
CREATE FUNCTION plugga_security.recebimento_no_extrato_fica_ativo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.movimentos_do_extrato m
      JOIN public.baixas_do_lancamento b ON b.id = m.baixa_id AND b.estornada_em IS NOT NULL
     WHERE m.baixa_id = NEW.id) THEN
    RAISE EXCEPTION 'a linha do extrato conciliada com cobrança precisa de um recebimento ativo dela' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.recebimento_no_extrato_fica_ativo() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER baixas_no_extrato_ficam_ativas AFTER UPDATE OF estornada_em
  ON public.baixas_do_lancamento DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.estornada_em IS NOT NULL)
  EXECUTE FUNCTION plugga_security.recebimento_no_extrato_fica_ativo();

-- A mesma função de antes (dono, grants e a falta de SET/SECURITY DEFINER mantidos), com a conta do recebimento ligado.
CREATE OR REPLACE FUNCTION plugga_security.relatorio_parcelas(p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text)
RETURNS TABLE(parte text, id uuid, tipo public.financeiro_tipo_lancamento, numero integer, company_id text, descricao text, fornecedor_id uuid, client_id uuid,
  categoria_id uuid, conta_corrente_id uuid, obra_id uuid, valor_base numeric, vencimento timestamptz, competencia text, liquidado_em timestamptz,
  origem public.financeiro_origem, created_at timestamptz)
LANGUAGE sql STABLE
AS $fn$
  SELECT l.tipo::text, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
         l.valor_vigente, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
    FROM public.lancamentos l
   WHERE p_base = 'realizado' AND l.cancelado_em IS NULL AND l.tipo = 'saida' AND l.liquidado_em >= p_desde AND l.liquidado_em < p_antes
  UNION ALL
  SELECT l.tipo::text, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
         l.valor_vigente, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
    FROM public.lancamentos l
   WHERE p_base = 'vencimento' AND l.cancelado_em IS NULL AND (l.tipo = 'saida' OR l.liquidado_em IS NULL) AND l.vencimento >= p_desde AND l.vencimento < p_antes
  UNION ALL
  SELECT l.tipo::text, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
         l.valor_vigente, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
    FROM public.lancamentos l
   WHERE p_base = 'competencia' AND l.cancelado_em IS NULL AND l.tipo = 'entrada' AND l.liquidado_em IS NULL AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
  UNION ALL
  SELECT l.tipo::text, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id, l.conta_corrente_id, l.obra_id,
         l.valor_vigente, l.vencimento, l.competencia, l.liquidado_em, l.origem, l.created_at
    FROM public.lancamentos l
   WHERE p_base = 'competencia' AND l.cancelado_em IS NULL AND l.tipo = 'saida' AND l.vencimento >= p_desde AND l.vencimento < p_antes
  UNION ALL
  SELECT CASE b.tipo WHEN 'recebimento' THEN 'entrada' ELSE b.tipo::text END, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id,
         coalesce(b.conta_corrente_id, r.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
      LEFT JOIN public.baixas_do_lancamento r ON r.id = b.recebimento_id
   WHERE p_base = 'realizado' AND b.estornada_em IS NULL AND b.dia >= p_desde AND b.dia < p_antes
  UNION ALL
  SELECT CASE b.tipo WHEN 'recebimento' THEN 'entrada' ELSE b.tipo::text END, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id,
         coalesce(b.conta_corrente_id, r.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
      LEFT JOIN public.baixas_do_lancamento r ON r.id = b.recebimento_id
   WHERE p_base = 'vencimento' AND b.estornada_em IS NULL AND l.vencimento >= p_desde AND l.vencimento < p_antes
  UNION ALL
  SELECT CASE b.tipo WHEN 'recebimento' THEN 'entrada' ELSE b.tipo::text END, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id,
         coalesce(b.conta_corrente_id, r.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
      LEFT JOIN public.baixas_do_lancamento r ON r.id = b.recebimento_id
   WHERE p_base = 'competencia' AND b.estornada_em IS NULL AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
$fn$;

ALTER POLICY rls_ler ON public.configuracoes_de_tipo_de_ordem
  USING ((SELECT plugga_security.no_departamento('engenharia-obras'::text)));

COMMIT;
