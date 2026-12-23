-- Baixas da cobrança: o recebido menor que o saldo deixa de quitar em silêncio (decisão do André, 23/12/2026).
--
-- Cada recebimento, desconto ou imposto retido de uma cobrança é uma linha de `baixas_do_lancamento`. Nada se apaga: a
-- baixa errada é estornada, com motivo. O saldo em aberto é o cobrado menos as baixas não estornadas.
--
-- - Falta receber: a cobrança fica na etapa em que está, com o saldo em aberto, e aceita outras baixas.
-- - Desconto ou imposto retido: a diferença vira a sua própria baixa, com o motivo, e a cobrança é quitada.
--
-- Em `lancamentos`, `valor_recebido` passa a ser a soma dos recebimentos ativos (também na parcial) e `valor_abatido` a soma
-- dos descontos e retenções. `recebido_em` só existe quando quita e é o dia do último recebimento. Duas colunas geradas dão o
-- mesmo número a todas as telas: `saldo_em_aberto` e `valor_vigente` (o saldo do que está em aberto, o recebido do que quitou).
--
-- Retroativo: uma baixa por cobrança já recebida. Onde o recebido ficou abaixo do cobrado, nada é reaberto nem vira desconto:
-- `recebido_a_menor_legado` marca a linha. Contagem: SELECT count(*) FROM lancamentos WHERE recebido_a_menor_legado.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE TYPE public.financeiro_tipo_baixa AS ENUM ('recebimento', 'desconto', 'imposto_retido');

CREATE TABLE public.baixas_do_lancamento (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lancamento_id uuid NOT NULL,
  company_id text NOT NULL,
  -- Constante: com a chave composta, só cobrança (entrada) tem baixa, e da mesma empresa.
  lancamento_tipo public.financeiro_tipo_lancamento NOT NULL DEFAULT 'entrada',
  tipo public.financeiro_tipo_baixa NOT NULL,
  valor numeric(14,2) NOT NULL,
  -- O início do dia de Manaus.
  dia timestamptz(6) NOT NULL,
  conta_corrente_id uuid,
  motivo text,
  -- No desconto e no imposto retido, o recebimento que a pessoa registrava: estornado ele, a diferença vai junto.
  recebimento_id uuid,
  -- O recebimento corrigido que este substitui.
  corrige_id uuid,
  -- "Marcar pendente" na Conciliação, por recebimento.
  conciliacao_marcada boolean NOT NULL DEFAULT false,
  conciliada_em timestamptz(6),
  conciliada_por_id uuid,
  registrada_em timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  registrada_por_id uuid,
  estornada_em timestamptz(6),
  estornada_por_id uuid,
  estorno_motivo text,
  CONSTRAINT baixas_do_lancamento_pkey PRIMARY KEY (id),
  -- A baixa é parte da cobrança: vai com ela. A aplicação não tem DELETE em nenhuma das duas.
  CONSTRAINT baixas_do_lancamento_lancamento_fkey FOREIGN KEY (lancamento_id, company_id, lancamento_tipo)
    REFERENCES public.lancamentos(id, company_id, tipo) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT baixas_do_lancamento_conta_da_empresa_fkey FOREIGN KEY (conta_corrente_id, company_id)
    REFERENCES public.contas_correntes(id, company_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT baixas_do_lancamento_recebimento_id_fkey FOREIGN KEY (recebimento_id) REFERENCES public.baixas_do_lancamento(id),
  CONSTRAINT baixas_do_lancamento_corrige_id_fkey FOREIGN KEY (corrige_id) REFERENCES public.baixas_do_lancamento(id),
  CONSTRAINT baixas_do_lancamento_conciliada_por_id_fkey FOREIGN KEY (conciliada_por_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT baixas_do_lancamento_registrada_por_id_fkey FOREIGN KEY (registrada_por_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT baixas_do_lancamento_estornada_por_id_fkey FOREIGN KEY (estornada_por_id) REFERENCES public.users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT baixas_do_lancamento_so_de_cobranca CHECK (lancamento_tipo = 'entrada'),
  CONSTRAINT baixas_do_lancamento_valor_positivo CHECK (valor > 0),
  CONSTRAINT baixas_do_lancamento_tipo_coerente CHECK (
    (tipo = 'recebimento' AND motivo IS NULL AND recebimento_id IS NULL)
    OR (tipo <> 'recebimento' AND motivo IS NOT NULL AND length(btrim(motivo)) > 0 AND conta_corrente_id IS NULL
      AND conciliada_em IS NULL AND NOT conciliacao_marcada AND corrige_id IS NULL)),
  CONSTRAINT baixas_do_lancamento_estorno_coerente CHECK ((estornada_em IS NULL) = (estorno_motivo IS NULL)),
  -- O recebimento conferido com o banco não se estorna: a conciliação é desfeita antes.
  CONSTRAINT baixas_do_lancamento_conciliada_nao_se_estorna CHECK (estornada_em IS NULL OR conciliada_em IS NULL)
);
CREATE INDEX baixas_do_lancamento_lancamento_id_idx ON public.baixas_do_lancamento (lancamento_id, registrada_em);
CREATE INDEX baixas_do_lancamento_dia_idx ON public.baixas_do_lancamento (dia) WHERE estornada_em IS NULL;
CREATE INDEX baixas_do_lancamento_conta_corrente_id_idx ON public.baixas_do_lancamento (conta_corrente_id) WHERE conta_corrente_id IS NOT NULL AND estornada_em IS NULL;
CREATE INDEX baixas_do_lancamento_recebimento_id_idx ON public.baixas_do_lancamento (recebimento_id) WHERE recebimento_id IS NOT NULL;
CREATE INDEX baixas_do_lancamento_corrige_id_idx ON public.baixas_do_lancamento (corrige_id) WHERE corrige_id IS NOT NULL;
-- Alvos das chaves compostas da linha do extrato: a baixa é da mesma cobrança e da mesma conta.
CREATE UNIQUE INDEX baixas_do_lancamento_id_lancamento_id_key ON public.baixas_do_lancamento (id, lancamento_id);
CREATE UNIQUE INDEX baixas_do_lancamento_id_conta_corrente_id_key ON public.baixas_do_lancamento (id, conta_corrente_id);

-- ---------------------------------------------------------------- lançamentos

ALTER TABLE public.lancamentos
  ADD COLUMN valor_abatido numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN recebido_a_menor_legado boolean NOT NULL DEFAULT false;
ALTER TABLE public.lancamentos
  ADD COLUMN saldo_em_aberto numeric(14,2) GENERATED ALWAYS AS (
    CASE WHEN cancelado_em IS NOT NULL OR pago_em IS NOT NULL OR recebido_em IS NOT NULL THEN 0
         ELSE valor - COALESCE(valor_recebido, 0) - valor_abatido END) STORED,
  ADD COLUMN valor_vigente numeric(14,2) GENERATED ALWAYS AS (
    CASE WHEN cancelado_em IS NOT NULL OR pago_em IS NOT NULL THEN valor
         WHEN recebido_em IS NOT NULL THEN COALESCE(valor_recebido, valor)
         ELSE valor - COALESCE(valor_recebido, 0) - valor_abatido END) STORED;
ALTER TABLE public.lancamentos
  DROP CONSTRAINT lancamentos_recebimento_coerente,
  DROP CONSTRAINT lancamentos_nasce_liquidado,
  -- Na parcial há valor recebido sem o dia da quitação.
  ADD CONSTRAINT lancamentos_recebimento_coerente CHECK ((recebido_em IS NULL) = (recebimento_registrado_em IS NULL)
    AND (recebido_em IS NULL OR valor_recebido IS NOT NULL)),
  ADD CONSTRAINT lancamentos_abatido_coerente CHECK (valor_abatido >= 0 AND (tipo = 'entrada' OR valor_abatido = 0)),
  ADD CONSTRAINT lancamentos_legado_coerente CHECK (NOT recebido_a_menor_legado OR recebido_em IS NOT NULL),
  -- A receita da Conciliação pode ficar em aberto (parcial ou estornada); que ela nasceu com um recebimento, o gatilho confere.
  ADD CONSTRAINT lancamentos_nasce_liquidado CHECK (origem NOT IN ('tarifa_bancaria', 'conciliacao', 'transferencia')
    OR pago_em IS NOT NULL OR recebido_em IS NOT NULL OR (origem = 'conciliacao' AND tipo = 'entrada'));
CREATE INDEX lancamentos_recebido_a_menor_legado_idx ON public.lancamentos (id) WHERE recebido_a_menor_legado;

-- ---------------------------------------------------------------- linha do extrato

-- A entrada concilia por recebimento: a mesma cobrança pode ter várias linhas do extrato, até de contas diferentes.
ALTER TABLE public.movimentos_do_extrato
  ADD COLUMN baixa_id uuid,
  -- Só na saída: a conta do par é a do lançamento; na entrada é a da baixa.
  ADD COLUMN conta_do_lancamento_id uuid GENERATED ALWAYS AS (CASE WHEN baixa_id IS NULL THEN conta_corrente_id END) STORED;
ALTER TABLE public.movimentos_do_extrato
  DROP CONSTRAINT movimentos_do_extrato_lancamento_da_conta_fkey,
  ADD CONSTRAINT movimentos_do_extrato_lancamento_id_fkey FOREIGN KEY (lancamento_id) REFERENCES public.lancamentos(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT movimentos_do_extrato_lancamento_da_conta_fkey FOREIGN KEY (lancamento_id, conta_do_lancamento_id)
    REFERENCES public.lancamentos(id, conta_corrente_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT movimentos_do_extrato_baixa_da_cobranca_fkey FOREIGN KEY (baixa_id, lancamento_id)
    REFERENCES public.baixas_do_lancamento(id, lancamento_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT movimentos_do_extrato_baixa_da_conta_fkey FOREIGN KEY (baixa_id, conta_corrente_id)
    REFERENCES public.baixas_do_lancamento(id, conta_corrente_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT movimentos_do_extrato_baixa_coerente CHECK (baixa_id IS NULL OR lancamento_id IS NOT NULL);
DROP INDEX public.movimentos_do_extrato_lancamento_id_key;
CREATE UNIQUE INDEX movimentos_do_extrato_lancamento_id_key ON public.movimentos_do_extrato (lancamento_id) WHERE baixa_id IS NULL;
CREATE INDEX movimentos_do_extrato_lancamento_id_idx ON public.movimentos_do_extrato (lancamento_id);
CREATE UNIQUE INDEX movimentos_do_extrato_baixa_id_key ON public.movimentos_do_extrato (baixa_id);
GRANT UPDATE (baixa_id) ON public.movimentos_do_extrato TO plugga_runtime;

-- ---------------------------------------------------------------- retroativo

-- FORCE RLS vale também para o dono das tabelas; estes UPDATE são da migration.
ALTER TABLE public.lancamentos NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.movimentos_do_extrato NO FORCE ROW LEVEL SECURITY;
INSERT INTO public.baixas_do_lancamento (lancamento_id, company_id, tipo, valor, dia, conta_corrente_id, conciliacao_marcada,
  conciliada_em, conciliada_por_id, registrada_em, registrada_por_id)
SELECT id, company_id, 'recebimento', valor_recebido, recebido_em, conta_corrente_id, conciliacao_marcada,
  conciliado_em, conciliado_por_id, recebimento_registrado_em, recebimento_registrado_por_id
FROM public.lancamentos WHERE tipo = 'entrada' AND recebido_em IS NOT NULL;
UPDATE public.lancamentos SET recebido_a_menor_legado = true WHERE tipo = 'entrada' AND recebido_em IS NOT NULL AND valor_recebido < valor;
UPDATE public.movimentos_do_extrato m SET baixa_id = b.id FROM public.baixas_do_lancamento b WHERE b.lancamento_id = m.lancamento_id;
ALTER TABLE public.lancamentos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.movimentos_do_extrato FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- gatilhos

-- A baixa não muda: só é marcada, conciliada ou estornada (uma vez).
CREATE FUNCTION plugga_security.baixa_so_estorna() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF OLD.estornada_em IS NOT NULL AND (NEW.estornada_em, NEW.estorno_motivo) IS DISTINCT FROM (OLD.estornada_em, OLD.estorno_motivo) THEN
    RAISE EXCEPTION 'a baixa já foi estornada' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.lancamento_id, NEW.company_id, NEW.tipo, NEW.valor, NEW.dia, NEW.conta_corrente_id, NEW.motivo, NEW.recebimento_id, NEW.corrige_id, NEW.registrada_em)
    IS DISTINCT FROM (OLD.id, OLD.lancamento_id, OLD.company_id, OLD.tipo, OLD.valor, OLD.dia, OLD.conta_corrente_id, OLD.motivo, OLD.recebimento_id, OLD.corrige_id, OLD.registrada_em) THEN
    RAISE EXCEPTION 'a baixa da cobrança não muda: estorne e registre de novo' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER baixas_do_lancamento_so_estorna BEFORE UPDATE ON public.baixas_do_lancamento FOR EACH ROW EXECUTE FUNCTION plugga_security.baixa_so_estorna();

-- A cobrança que nasce recebida (Novo lançamento, Conciliação, perna da transferência) ganha a baixa na mesma instrução. Roda
-- com os privilégios de quem insere: o RLS da baixa vale também aqui.
CREATE FUNCTION public.lancamentos_nascem_com_a_baixa() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $fn$
BEGIN
  INSERT INTO public.baixas_do_lancamento (lancamento_id, company_id, tipo, valor, dia, conta_corrente_id, conciliacao_marcada,
    conciliada_em, conciliada_por_id, registrada_em, registrada_por_id)
  VALUES (NEW.id, NEW.company_id, 'recebimento', NEW.valor_recebido, NEW.recebido_em, NEW.conta_corrente_id, NEW.conciliacao_marcada,
    NEW.conciliado_em, NEW.conciliado_por_id, NEW.recebimento_registrado_em, NEW.recebimento_registrado_por_id);
  RETURN NULL;
END
$fn$;
CREATE TRIGGER lancamentos_nascem_com_a_baixa AFTER INSERT ON public.lancamentos FOR EACH ROW
  WHEN (NEW.tipo = 'entrada' AND NEW.recebido_em IS NOT NULL) EXECUTE FUNCTION public.lancamentos_nascem_com_a_baixa();

-- No fim da transação, a cobrança fecha com as baixas dela. É a última defesa: a aplicação já recusa antes, com mensagem.
CREATE FUNCTION plugga_security.cobranca_fecha_com_as_baixas() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_id uuid;
  l record;
  b record;
BEGIN
  v_id := CASE WHEN TG_TABLE_NAME = 'lancamentos' THEN NEW.id ELSE (to_jsonb(NEW) ->> 'lancamento_id')::uuid END;
  SELECT x.valor, x.valor_recebido, x.valor_abatido, x.recebido_em, x.cancelado_em, x.etapa, x.origem, x.recebido_a_menor_legado INTO l
    FROM public.lancamentos x WHERE x.id = v_id AND x.tipo = 'entrada';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(x.valor) FILTER (WHERE x.tipo = 'recebimento' AND x.estornada_em IS NULL), 0) AS recebido,
         coalesce(sum(x.valor) FILTER (WHERE x.tipo <> 'recebimento' AND x.estornada_em IS NULL), 0) AS abatido,
         count(*) AS registradas INTO b
    FROM public.baixas_do_lancamento x WHERE x.lancamento_id = v_id;
  IF coalesce(l.valor_recebido, 0) <> b.recebido OR l.valor_abatido <> b.abatido THEN
    RAISE EXCEPTION 'o recebido da cobrança não fecha com as baixas' USING ERRCODE = 'check_violation';
  END IF;
  IF (l.recebido_em IS NOT NULL) <> (l.etapa IN ('recebida', 'conciliada')) THEN
    RAISE EXCEPTION 'a etapa da cobrança não fecha com o recebimento' USING ERRCODE = 'check_violation';
  END IF;
  IF l.recebido_em IS NOT NULL AND b.recebido + b.abatido < l.valor AND NOT l.recebido_a_menor_legado THEN
    RAISE EXCEPTION 'a cobrança recebida a menor precisa do desconto ou do imposto retido' USING ERRCODE = 'check_violation';
  END IF;
  IF l.recebido_em IS NULL AND b.recebido + b.abatido >= l.valor THEN
    RAISE EXCEPTION 'a cobrança sem saldo em aberto precisa estar recebida' USING ERRCODE = 'check_violation';
  END IF;
  IF l.cancelado_em IS NOT NULL AND b.recebido + b.abatido > 0 THEN
    RAISE EXCEPTION 'a cobrança com recebimento não se cancela: estorne antes' USING ERRCODE = 'check_violation';
  END IF;
  IF l.origem = 'conciliacao' AND b.registradas = 0 THEN
    RAISE EXCEPTION 'a receita da Conciliação nasce com um recebimento' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION plugga_security.cobranca_fecha_com_as_baixas() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER lancamentos_fecham_com_as_baixas AFTER INSERT OR UPDATE OF valor, valor_recebido, valor_abatido, recebido_em, etapa, cancelado_em, recebido_a_menor_legado
  ON public.lancamentos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.tipo = 'entrada') EXECUTE FUNCTION plugga_security.cobranca_fecha_com_as_baixas();
CREATE CONSTRAINT TRIGGER baixas_fecham_com_a_cobranca AFTER INSERT OR UPDATE OF estornada_em
  ON public.baixas_do_lancamento DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION plugga_security.cobranca_fecha_com_as_baixas();

-- ---------------------------------------------------------------- acesso

-- Quem lê e escreve a cobrança: Contas a receber e a Conciliação. Estornar é da gerência (a baixa estornada só passa no WITH
-- CHECK dela). Sem DELETE para ninguém; no UPDATE, só as colunas de marcar, conciliar e estornar.
ALTER TABLE public.baixas_do_lancamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baixas_do_lancamento FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.baixas_do_lancamento FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime;
GRANT SELECT ON public.baixas_do_lancamento TO plugga_runtime;
GRANT INSERT ON public.baixas_do_lancamento TO plugga_runtime;
GRANT UPDATE (conciliacao_marcada, conciliada_em, conciliada_por_id, estornada_em, estornada_por_id, estorno_motivo) ON public.baixas_do_lancamento TO plugga_runtime;
DO $dono$ BEGIN
  EXECUTE format('CREATE POLICY rls_helper_owner ON public.baixas_do_lancamento FOR SELECT TO %I USING (true)', current_user);
END $dono$;
CREATE POLICY rls_ler ON public.baixas_do_lancamento FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'])));
CREATE POLICY rls_inserir ON public.baixas_do_lancamento FOR INSERT TO plugga_runtime
  WITH CHECK (estornada_em IS NULL AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'])));
CREATE POLICY rls_atualizar ON public.baixas_do_lancamento FOR UPDATE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'])))
  WITH CHECK ((estornada_em IS NULL AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'])))
    OR (SELECT plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'], true)));

-- ---------------------------------------------------------------- leitura por funções

-- As parcelas dos Relatórios numa base e num período, a única definição das três funções de leitura: a saída inteira; da
-- cobrança, um recebimento por linha (no dia e na conta dele) e o saldo ainda em aberto; e, em parte própria, o desconto e o
-- imposto retido, que não somam nas entradas. Sem SET nem SECURITY DEFINER para o Postgres a embutir nas três (medido com 20 mil
-- lançamentos: metade do tempo); os nomes são todos qualificados. São elas que conferem a tela: a aplicação não a executa.
CREATE FUNCTION plugga_security.relatorio_parcelas(p_base text, p_desde timestamptz, p_antes timestamptz, p_cmp_de text, p_cmp_ate text)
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
         coalesce(b.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
   WHERE p_base = 'realizado' AND b.estornada_em IS NULL AND b.dia >= p_desde AND b.dia < p_antes
  UNION ALL
  SELECT CASE b.tipo WHEN 'recebimento' THEN 'entrada' ELSE b.tipo::text END, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id,
         coalesce(b.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
   WHERE p_base = 'vencimento' AND b.estornada_em IS NULL AND l.vencimento >= p_desde AND l.vencimento < p_antes
  UNION ALL
  SELECT CASE b.tipo WHEN 'recebimento' THEN 'entrada' ELSE b.tipo::text END, l.id, l.tipo, l.numero, l.company_id, l.descricao, l.fornecedor_id, l.client_id, l.categoria_id,
         coalesce(b.conta_corrente_id, l.conta_corrente_id), l.obra_id, b.valor, l.vencimento, l.competencia, b.dia, l.origem, l.created_at
    FROM public.baixas_do_lancamento b JOIN public.lancamentos l ON l.id = b.lancamento_id
   WHERE p_base = 'competencia' AND b.estornada_em IS NULL AND l.competencia >= p_cmp_de AND l.competencia <= p_cmp_ate
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_parcelas(text, timestamptz, timestamptz, text, text) FROM PUBLIC;

-- O lado do desconto e da retenção vem próprio ('desconto', 'imposto_retido').
CREATE OR REPLACE FUNCTION plugga_security.relatorio_resultado(p_lados text[], p_empresas text[], p_base text, p_desde timestamp with time zone, p_antes timestamp with time zone, p_cmp_de text, p_cmp_ate text, p_hoje timestamp with time zone, p_situacao text, p_agrupamento text, p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[], p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean DEFAULT false, p_janela text DEFAULT NULL::text)
 RETURNS TABLE(lado text, dim_id uuid, dim_nome text, dim_chave text, cat_codigo text, cat_nome text, cat_grupo_nome text, cat_natureza text, total numeric, realizado numeric, quantidade integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH candidatas AS (
    SELECT p.*
      FROM plugga_security.relatorio_parcelas(p_base, p_desde, p_antes, p_cmp_de, p_cmp_ate) p
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
  ),
  datadas AS (
    -- O dia de referência na base (o dia de Manaus; na Competência, o primeiro do mês) e os dias de atraso contra o
    -- hoje de Manaus (zero ou negativo: a vencer).
    SELECT c.*,
           CASE p_base
             WHEN 'realizado' THEN (c.liquidado_em AT TIME ZONE 'America/Manaus')::date
             WHEN 'vencimento' THEN (c.vencimento AT TIME ZONE 'America/Manaus')::date
             ELSE CASE WHEN c.tipo = 'entrada' THEN (c.competencia || '-01')::date
                       ELSE date_trunc('month', c.vencimento AT TIME ZONE 'America/Manaus')::date END
           END AS dia_ref,
           (p_hoje AT TIME ZONE 'America/Manaus')::date - (c.vencimento AT TIME ZONE 'America/Manaus')::date AS dias_de_atraso
      FROM candidatas c
  ),
  marcadas AS (
    -- A chave do grupo no agrupamento por período (o primeiro dia da janela: o dia, a semana ISO, que começa na
    -- segunda, ou o mês) ou por faixa de atraso (D7). `date_trunc` sobre `timestamp` (sem fuso), para não depender
    -- do fuso da sessão.
    SELECT d.*,
           CASE p_agrupamento
             WHEN 'periodo' THEN to_char(
               CASE p_janela
                 WHEN 'dia' THEN d.dia_ref
                 WHEN 'semana' THEN date_trunc('week', d.dia_ref::timestamp)::date
                 WHEN 'mes' THEN date_trunc('month', d.dia_ref::timestamp)::date
               END, 'YYYY-MM-DD')
             WHEN 'atraso' THEN
               CASE WHEN d.dias_de_atraso <= 0 THEN 'a_vencer' WHEN d.dias_de_atraso <= 30 THEN 'ate_30'
                    WHEN d.dias_de_atraso <= 60 THEN 'de_31_a_60' ELSE 'mais_de_60' END
           END AS tempo_chave
      FROM datadas d
  ),
  filtradas AS (
    SELECT c.parte AS lado, c.liquidado_em, c.tempo_chave,
           CASE p_agrupamento
             WHEN 'fornecedor' THEN CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id END
             WHEN 'cliente' THEN CASE WHEN c.tipo = 'entrada' THEN c.client_id END
             WHEN 'projeto' THEN c.obra_id
           END AS dim_id,
           cat.codigo AS cat_codigo, cat.nome AS cat_nome, cat.grupo_nome AS cat_grupo_nome, cat.natureza::text AS cat_natureza,
           c.valor_base
      FROM marcadas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
     WHERE c.origem <> 'transferencia'
       AND c.tipo::text = ANY(p_lados)
       AND (cardinality(p_empresas) = 0 OR c.company_id = ANY(p_empresas))
       AND (cardinality(p_clientes) = 0 OR (c.tipo = 'entrada' AND c.client_id = ANY(p_clientes)))
       AND (cardinality(p_fornecedores) = 0 OR (c.tipo = 'saida' AND c.fornecedor_id = ANY(p_fornecedores)))
       AND (cardinality(p_projetos) = 0 OR c.obra_id = ANY(p_projetos))
       AND (cardinality(p_contas) = 0 OR c.conta_corrente_id = ANY(p_contas))
       AND (cardinality(p_grupos) = 0 OR substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') = ANY(p_grupos))
       AND (cardinality(p_categorias) = 0 OR cat.codigo = ANY(p_categorias))
       AND (p_natureza IS NULL OR cat.natureza::text = p_natureza)
       AND (NOT p_so_com_projeto OR c.obra_id IS NOT NULL)
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
  )
  SELECT f.lado, f.dim_id, coalesce(forn.nome, cli.name, obr.nome)::text, f.tempo_chave,
         f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza,
         sum(f.valor_base), sum(CASE WHEN f.liquidado_em IS NOT NULL THEN f.valor_base ELSE 0 END), count(*)::integer
    FROM filtradas f
    LEFT JOIN public.fornecedores forn ON p_agrupamento = 'fornecedor' AND forn.id = f.dim_id
    LEFT JOIN public.clients cli ON p_agrupamento = 'cliente' AND cli.id = f.dim_id
    LEFT JOIN public.obras obr ON p_agrupamento = 'projeto' AND obr.id = f.dim_id
   GROUP BY f.lado, f.dim_id, forn.nome, cli.name, obr.nome, f.tempo_chave, f.cat_codigo, f.cat_nome, f.cat_grupo_nome, f.cat_natureza
$function$
;

CREATE OR REPLACE FUNCTION plugga_security.relatorio_lancamentos(p_lados text[], p_empresas text[], p_base text, p_desde timestamp with time zone, p_antes timestamp with time zone, p_cmp_de text, p_cmp_ate text, p_hoje timestamp with time zone, p_situacao text, p_agrupamento text, p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[], p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean, p_janela text, p_chave_grupo text, p_chave_linha text, p_limite integer)
 RETURNS TABLE(id uuid, tipo text, numero integer, empresa text, descricao text, favorecido text, situacao text, dia text, vencimento text, liquidado_em text, valor numeric, total bigint, soma numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH candidatas AS (
    SELECT p.*
      FROM plugga_security.relatorio_parcelas(p_base, p_desde, p_antes, p_cmp_de, p_cmp_ate) p
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
  ),
  datadas AS (
    -- O dia de referência na base (o dia de Manaus; na Competência, o primeiro do mês) e os dias de atraso contra o
    -- hoje de Manaus (zero ou negativo: a vencer).
    SELECT c.*,
           CASE p_base
             WHEN 'realizado' THEN (c.liquidado_em AT TIME ZONE 'America/Manaus')::date
             WHEN 'vencimento' THEN (c.vencimento AT TIME ZONE 'America/Manaus')::date
             ELSE CASE WHEN c.tipo = 'entrada' THEN (c.competencia || '-01')::date
                       ELSE date_trunc('month', c.vencimento AT TIME ZONE 'America/Manaus')::date END
           END AS dia_ref,
           (p_hoje AT TIME ZONE 'America/Manaus')::date - (c.vencimento AT TIME ZONE 'America/Manaus')::date AS dias_de_atraso
      FROM candidatas c
  ),
  marcadas AS (
    -- A chave do grupo no agrupamento por período (o primeiro dia da janela: o dia, a semana ISO, que começa na
    -- segunda, ou o mês) ou por faixa de atraso (D7). `date_trunc` sobre `timestamp` (sem fuso), para não depender
    -- do fuso da sessão.
    SELECT d.*,
           CASE p_agrupamento
             WHEN 'periodo' THEN to_char(
               CASE p_janela
                 WHEN 'dia' THEN d.dia_ref
                 WHEN 'semana' THEN date_trunc('week', d.dia_ref::timestamp)::date
                 WHEN 'mes' THEN date_trunc('month', d.dia_ref::timestamp)::date
               END, 'YYYY-MM-DD')
             WHEN 'atraso' THEN
               CASE WHEN d.dias_de_atraso <= 0 THEN 'a_vencer' WHEN d.dias_de_atraso <= 30 THEN 'ate_30'
                    WHEN d.dias_de_atraso <= 60 THEN 'de_31_a_60' ELSE 'mais_de_60' END
           END AS tempo_chave
      FROM datadas d
  ),
  filtradas AS (
    SELECT c.id, c.tipo::text AS tipo, c.tempo_chave, c.numero, c.company_id, c.descricao, c.liquidado_em, c.vencimento, c.created_at,
           CASE WHEN c.tipo = 'saida' THEN forn.nome ELSE cli.name END::text AS favorecido,
           CASE WHEN c.liquidado_em IS NOT NULL THEN 'realizada' WHEN c.vencimento < p_hoje THEN 'vencida' ELSE 'aberta' END AS situacao,
           to_char(c.dia_ref, 'YYYY-MM-DD') AS dia,
           c.valor_base
      FROM marcadas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
      LEFT JOIN public.fornecedores forn ON forn.id = c.fornecedor_id
      LEFT JOIN public.clients cli ON cli.id = c.client_id
     WHERE c.origem <> 'transferencia'
       AND c.parte IN ('entrada', 'saida')
       AND c.tipo::text = ANY(p_lados)
       AND (cardinality(p_empresas) = 0 OR c.company_id = ANY(p_empresas))
       AND (cardinality(p_clientes) = 0 OR (c.tipo = 'entrada' AND c.client_id = ANY(p_clientes)))
       AND (cardinality(p_fornecedores) = 0 OR (c.tipo = 'saida' AND c.fornecedor_id = ANY(p_fornecedores)))
       AND (cardinality(p_projetos) = 0 OR c.obra_id = ANY(p_projetos))
       AND (cardinality(p_contas) = 0 OR c.conta_corrente_id = ANY(p_contas))
       AND (cardinality(p_grupos) = 0 OR substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') = ANY(p_grupos))
       AND (cardinality(p_categorias) = 0 OR cat.codigo = ANY(p_categorias))
       AND (p_natureza IS NULL OR cat.natureza::text = p_natureza)
       AND (NOT p_so_com_projeto OR c.obra_id IS NOT NULL)
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
       AND (CASE p_agrupamento
              WHEN 'fornecedor' THEN coalesce(CASE WHEN c.tipo = 'saida' THEN c.fornecedor_id::text END, 'sem')
              WHEN 'cliente' THEN coalesce(CASE WHEN c.tipo = 'entrada' THEN c.client_id::text END, 'sem')
              WHEN 'projeto' THEN coalesce(c.obra_id::text, 'sem')
              WHEN 'periodo' THEN c.tempo_chave
              WHEN 'atraso' THEN c.tempo_chave
              ELSE CASE WHEN cat.id IS NULL THEN 'sem' ELSE substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') || '|' || cat.grupo_nome END
            END) = p_chave_grupo
       AND (CASE WHEN cat.id IS NULL THEN 'sem' ELSE cat.codigo || '|' || cat.nome END) = p_chave_linha
  ),
  totais AS (
    SELECT count(*) AS total, coalesce(sum(valor_base), 0) AS soma FROM filtradas
  )
  SELECT f.id, f.tipo, f.numero, f.company_id, f.descricao, f.favorecido, f.situacao, f.dia,
         to_char(f.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD'),
         to_char(f.liquidado_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD'),
         f.valor_base, t.total, t.soma
    FROM filtradas f CROSS JOIN totais t
   ORDER BY f.dia, f.numero, f.created_at, f.id, f.liquidado_em NULLS LAST, f.valor_base
   LIMIT greatest(0, least(p_limite, 500))
$function$
;

-- A exportação ganha a coluna `parte`: o desconto e o imposto retido em linhas próprias, depois das entradas.
DROP FUNCTION plugga_security.relatorio_exportacao(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, integer);
CREATE OR REPLACE FUNCTION plugga_security.relatorio_exportacao(p_lados text[], p_empresas text[], p_base text, p_desde timestamp with time zone, p_antes timestamp with time zone, p_cmp_de text, p_cmp_ate text, p_hoje timestamp with time zone, p_situacao text, p_grupos text[], p_categorias text[], p_clientes uuid[], p_fornecedores uuid[], p_projetos uuid[], p_contas uuid[], p_natureza text, p_so_com_projeto boolean, p_so_pendentes boolean, p_limite integer)
 RETURNS TABLE(id uuid, tipo text, numero integer, empresa text, descricao text, favorecido text, situacao text, dia text, grupo_codigo text, grupo_nome text, cat_codigo text, cat_nome text, projeto text, conta text, valor numeric, total bigint, parte text, abatimentos bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH candidatas AS (
    SELECT p.*
      FROM plugga_security.relatorio_parcelas(p_base, p_desde, p_antes, p_cmp_de, p_cmp_ate) p
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
  ),
  filtradas AS (
    SELECT c.id, c.parte, c.tipo::text AS tipo, c.numero, c.company_id, c.descricao, c.created_at,
           CASE WHEN c.tipo = 'saida' THEN forn.nome ELSE cli.name END::text AS favorecido,
           CASE WHEN c.liquidado_em IS NOT NULL THEN 'realizada' WHEN c.vencimento < p_hoje THEN 'vencida' ELSE 'aberta' END AS situacao,
           CASE p_base
             WHEN 'realizado' THEN to_char(c.liquidado_em AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             WHEN 'vencimento' THEN to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD')
             ELSE CASE WHEN c.tipo = 'entrada' THEN c.competencia ELSE to_char(c.vencimento AT TIME ZONE 'America/Manaus', 'YYYY-MM') END || '-01'
           END AS dia,
           substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') AS grupo_codigo, cat.grupo_nome, cat.codigo AS cat_codigo, cat.nome AS cat_nome,
           obr.nome::text AS projeto, cc.nome::text AS conta,
           c.valor_base
      FROM candidatas c
      LEFT JOIN public.categorias_financeiras cat ON cat.id = c.categoria_id
      LEFT JOIN public.fornecedores forn ON forn.id = c.fornecedor_id
      LEFT JOIN public.clients cli ON cli.id = c.client_id
      LEFT JOIN public.obras obr ON obr.id = c.obra_id
      LEFT JOIN public.contas_correntes cc ON cc.id = c.conta_corrente_id
     WHERE c.origem <> 'transferencia'
       AND c.tipo::text = ANY(p_lados)
       AND (cardinality(p_empresas) = 0 OR c.company_id = ANY(p_empresas))
       AND (cardinality(p_clientes) = 0 OR (c.tipo = 'entrada' AND c.client_id = ANY(p_clientes)))
       AND (cardinality(p_fornecedores) = 0 OR (c.tipo = 'saida' AND c.fornecedor_id = ANY(p_fornecedores)))
       AND (cardinality(p_projetos) = 0 OR c.obra_id = ANY(p_projetos))
       AND (cardinality(p_contas) = 0 OR c.conta_corrente_id = ANY(p_contas))
       AND (cardinality(p_grupos) = 0 OR substring(cat.codigo from '^[^.]+(?:\.[^.]+)?') = ANY(p_grupos))
       AND (cardinality(p_categorias) = 0 OR cat.codigo = ANY(p_categorias))
       AND (p_natureza IS NULL OR cat.natureza::text = p_natureza)
       AND (NOT p_so_com_projeto OR c.obra_id IS NOT NULL)
       AND (NOT p_so_pendentes OR c.liquidado_em IS NULL)
       AND (p_situacao IS NULL
         OR (p_situacao = 'realizada' AND c.liquidado_em IS NOT NULL)
         OR (p_situacao = 'aberta' AND c.liquidado_em IS NULL AND c.vencimento >= p_hoje)
         OR (p_situacao = 'vencida' AND c.liquidado_em IS NULL AND c.vencimento < p_hoje))
  )
  -- O total vem de uma janela sobre as linhas já filtradas (antes do LIMIT): contado numa subconsulta ao lado, ele seria
  -- recalculado para cada linha devolvida.
  SELECT f.id, f.tipo, f.numero, f.company_id, f.descricao, f.favorecido, f.situacao, f.dia,
         f.grupo_codigo, f.grupo_nome, f.cat_codigo, f.cat_nome, f.projeto, f.conta, f.valor_base, count(*) OVER (), f.parte, count(*) FILTER (WHERE f.parte <> f.tipo) OVER ()
    FROM filtradas f
   ORDER BY f.tipo, f.parte <> f.tipo, f.parte, f.dia, f.numero, f.created_at, f.id, f.situacao, f.valor_base
   LIMIT greatest(0, least(p_limite, 20001))
$function$
;

REVOKE ALL ON FUNCTION plugga_security.relatorio_exportacao(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_exportacao(text[], text[], text, timestamptz, timestamptz, text, text, timestamptz, text, text[], text[], uuid[], uuid[], uuid[], uuid[], text, boolean, boolean, integer) TO plugga_runtime;

-- Centro de custo: o recebido inclui a parcial; a receber é o saldo.
CREATE OR REPLACE FUNCTION plugga_security.centro_de_custo_lista(p_empresa text, p_cliente text, p_termo text, p_clientes_da_busca text[], p_tipos_da_busca text[])
 RETURNS TABLE(id uuid, nome text, empresa text, cliente_id uuid, tipo text, responsavel_id uuid, inicio_em timestamp with time zone, orcamento numeric, marcos_total integer, marcos_feitos integer, recebido numeric, a_receber numeric, pago numeric, a_pagar numeric, material numeric, n_entradas integer, n_saidas integer, n_material integer, n_compras integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH alvo AS (
    SELECT o.id, o.company_id, o.nome, o.client_id, o.tipo::text AS tipo, o.responsavel_id, o.inicio_em, o.orcamento
      FROM public.obras o
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
       AND o.ativa
       AND (p_empresa IS NULL OR o.company_id = p_empresa)
       AND (p_cliente IS NULL OR o.client_id::text = p_cliente)
       AND (p_termo IS NULL
         OR position(p_termo IN plugga_security.sem_acento(o.nome)) > 0
         OR o.client_id::text = ANY(p_clientes_da_busca)
         OR o.tipo::text = ANY(p_tipos_da_busca)
         OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.obra_id = o.id
              AND position(p_termo IN lower((CASE WHEN l.tipo = 'saida' THEN 'cp' ELSE 'cr' END) || '-' || lpad(l.numero::text, greatest(4, length(l.numero::text)), '0'))) > 0)
         OR EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.obra_id = o.id AND p.cancelado_em IS NULL
              AND position(p_termo IN lower('pc-' || lpad(p.numero::text, greatest(4, length(p.numero::text)), '0'))) > 0)
         OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m JOIN public.itens_de_estoque i ON i.id = m.item_id
              WHERE m.obra_id = o.id AND m.tipo = 'saida' AND position(p_termo IN lower(i.codigo)) > 0))
  ),
  lanc AS (
    SELECT l.obra_id,
           sum(CASE WHEN l.tipo = 'entrada' THEN coalesce(l.valor_recebido, 0) ELSE 0 END) AS recebido,
           sum(CASE WHEN l.tipo = 'entrada' THEN l.saldo_em_aberto ELSE 0 END) AS a_receber,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NOT NULL THEN l.valor ELSE 0 END) AS pago,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NULL THEN l.valor ELSE 0 END) AS a_pagar,
           count(*) FILTER (WHERE l.tipo = 'entrada')::integer AS n_entradas,
           count(*) FILTER (WHERE l.tipo = 'saida')::integer AS n_saidas
      FROM public.lancamentos l
     WHERE l.obra_id IN (SELECT a.id FROM alvo a) AND l.cancelado_em IS NULL
     GROUP BY l.obra_id
  ),
  mat AS (
    SELECT l.obra_id, sum(l.valor) AS material, count(*)::integer AS n_material
      FROM plugga_security.material_liquido_dos_projetos(ARRAY(SELECT a.id FROM alvo a)) l
     GROUP BY l.obra_id
  ),
  comp AS (
    SELECT p.obra_id, count(*)::integer AS n_compras
      FROM public.pedidos_de_compra p
     WHERE p.obra_id IN (SELECT a.id FROM alvo a) AND p.cancelado_em IS NULL
     GROUP BY p.obra_id
  ),
  marc AS (
    SELECT mo.obra_id, count(*)::integer AS total, count(mo.feito_em)::integer AS feitos
      FROM public.marcos_de_obra mo
     WHERE mo.obra_id IN (SELECT a.id FROM alvo a)
     GROUP BY mo.obra_id
  )
  SELECT a.id, a.nome, a.company_id, a.client_id, a.tipo, a.responsavel_id, a.inicio_em, a.orcamento,
         coalesce(marc.total, 0), coalesce(marc.feitos, 0),
         coalesce(lanc.recebido, 0), coalesce(lanc.a_receber, 0), coalesce(lanc.pago, 0), coalesce(lanc.a_pagar, 0), coalesce(mat.material, 0),
         coalesce(lanc.n_entradas, 0), coalesce(lanc.n_saidas, 0), coalesce(mat.n_material, 0), coalesce(comp.n_compras, 0)
    FROM alvo a
    LEFT JOIN lanc ON lanc.obra_id = a.id
    LEFT JOIN mat ON mat.obra_id = a.id
    LEFT JOIN comp ON comp.obra_id = a.id
    LEFT JOIN marc ON marc.obra_id = a.id
$function$
;

DROP FUNCTION plugga_security.centro_de_custo_lancamentos(uuid);
CREATE OR REPLACE FUNCTION plugga_security.centro_de_custo_lancamentos(p_id uuid)
 RETURNS TABLE(id uuid, tipo text, numero integer, descricao text, vencimento timestamp with time zone, pago_em timestamp with time zone, recebido_em timestamp with time zone, cancelado_em timestamp with time zone, valor numeric, valor_recebido numeric, observacao text, fornecedor_id uuid, categoria_id uuid, categoria_codigo text, categoria_nome text, categoria_natureza text, pedido_numero integer, nota_id uuid, saldo_em_aberto numeric, valor_abatido numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT l.id, l.tipo::text, l.numero, l.descricao, l.vencimento, l.pago_em, l.recebido_em, l.cancelado_em,
         l.valor, l.valor_recebido, l.observacao, l.fornecedor_id,
         c.id, c.codigo, c.nome, c.natureza::text, p.numero,
         (SELECT n.id FROM public.notas_fiscais n WHERE n.lancamento_id = l.id AND n.estado = 'viva' LIMIT 1),
         l.saldo_em_aberto, l.valor_abatido
    FROM public.lancamentos l
    LEFT JOIN public.categorias_financeiras c ON c.id = l.categoria_id
    LEFT JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND l.obra_id = p_id
$function$
;

REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_lancamentos(uuid) TO plugga_runtime;

-- Diretório: também quem registrou, conciliou ou estornou uma baixa, para quem lê as baixas.
CREATE OR REPLACE FUNCTION plugga_security.diretorio_visivel()
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_eu uuid := plugga_security.usuario_id();
  v_plataforma boolean;
  v_telas text[];
  v_financeiro CONSTANT text[] := ARRAY['financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'];
  v_telas_crm CONSTANT text[] := ARRAY['crm.clientes', 'crm.pipelines', 'crm.contratos'];
  v_pipelines boolean;
  v_clientes boolean;
  v_contratos boolean;
  v_crm boolean;
  v_compras boolean;
  v_notas_entradas boolean;
  v_notas_saidas boolean;
  v_fornecedores boolean;
  v_estoque boolean;
BEGIN
  IF v_eu IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.user_platform_roles ur JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = v_eu AND r.key IN ('desenvolvedor', 'admin')),
    coalesce((SELECT array_agg(t.tela) FROM public.user_departamentos d CROSS JOIN LATERAL unnest(d.telas) t(tela)
      WHERE d.user_id = v_eu AND split_part(t.tela, '.', 1) = d.departamento), '{}'::text[])
  INTO v_plataforma, v_telas;

  IF v_plataforma THEN
    RETURN QUERY SELECT u.id FROM public.users u;
    RETURN;
  END IF;

  v_pipelines := 'crm.pipelines' = ANY(v_telas);
  v_clientes := 'crm.clientes' = ANY(v_telas);
  v_contratos := v_telas && ('{crm.contratos}'::text[] || v_financeiro);
  v_crm := v_telas && v_telas_crm;
  v_compras := v_telas && ('{suprimentos.compras}'::text[] || v_financeiro);
  -- Notas fiscais (PLU-361): Fiscal vê os autores das duas listas; Contas a receber, os das entradas; Contas a pagar, os das saídas.
  v_notas_entradas := v_telas && '{financeiro.fiscal,financeiro.receber}'::text[];
  v_notas_saidas := v_telas && '{financeiro.fiscal,financeiro.pagar}'::text[];
  v_fornecedores := 'suprimentos.fornecedores' = ANY(v_telas);
  v_estoque := 'suprimentos.estoque' = ANY(v_telas);

  RETURN QUERY
  SELECT x.id FROM (
    SELECT v_eu
    UNION SELECT d.owner_id FROM public.deals d WHERE v_pipelines
    UNION SELECT d.created_by_id FROM public.deals d WHERE v_pipelines
    UNION SELECT h.actor_id FROM public.deal_history h WHERE v_pipelines
    UNION SELECT m.user_id FROM public.pipeline_members m WHERE v_pipelines
    UNION SELECT o.owner_id FROM public.opportunities o WHERE v_pipelines
    UNION SELECT c.owner_id FROM public.clients c WHERE v_clientes
    UNION SELECT c.owner_id FROM public.contracts c WHERE v_contratos
    UNION SELECT p.user_id FROM public.user_platform_roles p JOIN public.users u ON u.id = p.user_id
      WHERE v_crm AND u.status = 'active'
    UNION SELECT d.user_id FROM public.user_departamentos d JOIN public.users u ON u.id = d.user_id
      WHERE v_crm AND u.status = 'active' AND d.departamento = 'crm'
        AND EXISTS (SELECT 1 FROM unnest(d.telas) t(tela) WHERE t.tela = ANY(v_telas_crm) AND t.tela = ANY(v_telas))
    UNION SELECT unnest(ARRAY[p.solicitante_id, p.responsavel_id, p.criado_por_id, p.estoque_decidido_por_id,
        p.selecionou_cotacao_id, p.aprovou_id, p.pagamento_registrado_por_id, p.recebimento_confirmado_por_id,
        p.cancelado_por_id]) FROM public.pedidos_de_compra p WHERE v_compras
    UNION SELECT unnest(ARRAY[e.responsavel_id, e.saiu_por_id]) FROM public.pedidos_de_compra_etapas e WHERE v_compras
    UNION SELECT c.criado_por_id FROM public.cotacoes_de_compra c WHERE v_compras
    UNION SELECT unnest(ARRAY[l.criado_por_id, l.aprovado_por_id, l.pagamento_registrado_por_id,
        l.recebimento_registrado_por_id, l.conciliado_por_id, l.cancelado_por_id]) FROM public.lancamentos l WHERE v_compras
    UNION SELECT unnest(ARRAY[b.registrada_por_id, b.conciliada_por_id, b.estornada_por_id]) FROM public.baixas_do_lancamento b
      WHERE v_telas && '{financeiro.receber,financeiro.conciliacao}'::text[]
    UNION SELECT unnest(ARRAY[n.registrada_por_id, n.cancelada_por_id, n.excluida_por_id]) FROM public.notas_fiscais n
      WHERE (n.tipo = 'entrada' AND v_notas_entradas) OR (n.tipo = 'saida' AND v_notas_saidas)
    UNION SELECT h.por_id FROM public.historico_de_nota_fiscal h JOIN public.notas_fiscais n ON n.id = h.nota_fiscal_id
      WHERE (n.tipo = 'entrada' AND v_notas_entradas) OR (n.tipo = 'saida' AND v_notas_saidas)
    UNION SELECT d.user_id FROM public.user_departamentos d JOIN public.users u ON u.id = d.user_id
      WHERE v_compras AND u.status = 'active' AND d.departamento = 'suprimentos' AND 'suprimentos.compras' = ANY(d.telas)
    UNION SELECT unnest(ARRAY[f.criado_por_id, f.atualizado_por_id]) FROM public.fornecedores f WHERE v_fornecedores
    UNION SELECT m.registrada_por_id FROM public.movimentacoes_de_estoque m WHERE v_estoque
    UNION SELECT unnest(ARRAY[r.reservada_por_id, r.encerrada_por_id]) FROM public.reservas_de_estoque r WHERE v_estoque
    UNION SELECT i.criado_por_id FROM public.itens_de_estoque i WHERE v_estoque
  ) x(id)
  WHERE x.id IS NOT NULL;
END
$function$
;

COMMIT;
