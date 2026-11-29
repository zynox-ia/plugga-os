-- Notas fiscais do Financeiro (PLU-361): o cadastro das notas de entrada (receita, emitidas
-- pela empresa para um cliente do CRM) e de saída (despesa, recebidas de um fornecedor de
-- Suprimentos), com o histórico de cada uma.
--
-- - `notas_fiscais`: uma linha por nota. O número é único por empresa, tipo, modelo, série e
--   emitente (a própria empresa na entrada; o fornecedor na saída), a chave de acesso é única
--   no país, e um lançamento tem no máximo uma nota viva. O vínculo com o lançamento é uma
--   chave composta (lançamento, empresa, tipo): o banco garante mesma empresa e mesmo sentido.
-- - Nota não se apaga. Cancelar (com motivo) a deixa na lista, sem vínculo; "excluir" (só para
--   registro por engano, com motivo) marca como excluída: some da lista, fica no histórico e
--   libera o número. Cancelada e excluída não mudam mais (gatilho).
-- - `historico_de_nota_fiscal`: só de inserção; a correção guarda o antes e o depois.
-- - RLS por tela: a tela Fiscal lê as duas listas e registra; Contas a receber e Contas a pagar
--   leem o lado delas (a ficha da cobrança e da conta); a entrada também pode ser registrada
--   por quem tem Contas a receber (a ficha da cobrança cria a nota). Corrigir, cancelar e
--   excluir são da gerência do Financeiro. Sem DELETE para ninguém.
-- - Duas funções SECURITY DEFINER dão ao Fiscal o mínimo do que ele não lê: nome e cidade dos
--   clientes (`clientes_para_notas`) e os lançamentos que a nota pode acompanhar
--   (`lancamentos_para_notas`). O diretório de pessoas passa a incluir quem registrou,
--   cancelou ou excluiu uma nota, para a tela mostrar os nomes.
--
-- Trava: o índice único em `lancamentos` (necessário à chave composta) é criado sem CONCURRENTLY,
-- dentro da transação: toma SHARE na tabela, que bloqueia escrita em lançamentos (não a leitura)
-- durante a construção. O volume é pequeno e o Financeiro está desligado em produção.
-- `ADD CONSTRAINT ... FOREIGN KEY` numa tabela nova, vazia, não varre nada.
BEGIN;
-- Se o SHARE em `lancamentos` (abaixo) não vier logo, o deploy falha em vez de enfileirar as escritas atrás dele.
SET LOCAL lock_timeout = '15s';

CREATE TYPE public.nota_fiscal_modelo AS ENUM ('nfe', 'nfse', 'outra');
CREATE TYPE public.nota_fiscal_estado AS ENUM ('viva', 'cancelada', 'excluida');

CREATE UNIQUE INDEX lancamentos_id_company_id_tipo_key ON public.lancamentos (id, company_id, tipo);

CREATE TABLE public.notas_fiscais (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  tipo public.financeiro_tipo_lancamento NOT NULL,
  company_id text NOT NULL,
  modelo public.nota_fiscal_modelo NOT NULL,
  numero text NOT NULL,
  serie text,
  chave_acesso text,
  emitida_em timestamptz(6) NOT NULL,
  valor numeric(14, 2) NOT NULL,
  client_id uuid,
  fornecedor_id uuid,
  lancamento_id uuid,
  arquivo_chave text,
  arquivo_nome text,
  arquivo_tamanho integer,
  arquivo_tipo text,
  -- O que o XML de NF-e anexado diz (número, série e chave): a correção e a troca conferem contra isto.
  xml_numero text,
  xml_serie text,
  xml_chave text,
  -- O que o arquivo disse e vale conferir (um XML que não é de NF-e foi guardado sem conferência); vai ao marco de registro.
  avisos_do_registro text[] NOT NULL DEFAULT '{}',
  estado public.nota_fiscal_estado NOT NULL DEFAULT 'viva',
  cancelada_em timestamptz(6),
  cancelada_por_id uuid,
  cancelamento_motivo text,
  excluida_em timestamptz(6),
  excluida_por_id uuid,
  exclusao_motivo text,
  registrada_em timestamptz(6) NOT NULL DEFAULT now(),
  registrada_por_id uuid NOT NULL,
  atualizada_em timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT notas_fiscais_pkey PRIMARY KEY (id),
  CONSTRAINT notas_fiscais_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT notas_fiscais_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT notas_fiscais_fornecedor_id_fkey FOREIGN KEY (fornecedor_id) REFERENCES public.fornecedores(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  -- Mesma empresa e mesmo sentido do lançamento: o banco garante.
  CONSTRAINT notas_fiscais_lancamento_fkey FOREIGN KEY (lancamento_id, company_id, tipo)
    REFERENCES public.lancamentos(id, company_id, tipo) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT notas_fiscais_registrada_por_id_fkey FOREIGN KEY (registrada_por_id) REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT notas_fiscais_cancelada_por_id_fkey FOREIGN KEY (cancelada_por_id) REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT notas_fiscais_excluida_por_id_fkey FOREIGN KEY (excluida_por_id) REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT notas_fiscais_numero_valido CHECK (numero ~ '^[1-9][0-9]{0,8}$'),
  CONSTRAINT notas_fiscais_serie_valida CHECK (serie IS NULL OR serie ~ '^[A-Z0-9]{1,5}$'),
  CONSTRAINT notas_fiscais_chave_valida CHECK (chave_acesso IS NULL OR chave_acesso ~ '^[0-9]{44}$'),
  CONSTRAINT notas_fiscais_valor_positivo CHECK (valor > 0),
  -- O cliente na entrada, o fornecedor na saída, nunca os dois.
  CONSTRAINT notas_fiscais_contraparte_coerente CHECK (
    (tipo = 'entrada' AND client_id IS NOT NULL AND fornecedor_id IS NULL)
    OR (tipo = 'saida' AND fornecedor_id IS NOT NULL AND client_id IS NULL)),
  CONSTRAINT notas_fiscais_arquivo_coerente CHECK (
    (arquivo_chave IS NULL) = (arquivo_nome IS NULL)
    AND (arquivo_chave IS NULL) = (arquivo_tamanho IS NULL)
    AND (arquivo_chave IS NULL) = (arquivo_tipo IS NULL)
    AND (arquivo_chave IS NULL OR (arquivo_tamanho > 0 AND arquivo_tipo IN ('application/pdf', 'application/xml')))),
  CONSTRAINT notas_fiscais_xml_coerente CHECK (
    (xml_numero IS NULL) = (xml_chave IS NULL)
    AND (xml_numero IS NULL OR (arquivo_tipo = 'application/xml' AND xml_numero ~ '^[1-9][0-9]{0,8}$' AND xml_chave ~ '^[0-9]{44}$'))
    AND (xml_serie IS NULL OR xml_numero IS NOT NULL)),
  CONSTRAINT notas_fiscais_avisos_validos CHECK (cardinality(avisos_do_registro) <= 5),
  CONSTRAINT notas_fiscais_cancelamento_coerente CHECK (
    (estado = 'cancelada') = (cancelada_em IS NOT NULL)
    AND (cancelada_em IS NULL) = (cancelada_por_id IS NULL)
    AND (cancelada_em IS NULL) = (cancelamento_motivo IS NULL)
    AND (cancelamento_motivo IS NULL OR length(btrim(cancelamento_motivo)) BETWEEN 1 AND 500)),
  CONSTRAINT notas_fiscais_exclusao_coerente CHECK (
    (estado = 'excluida') = (excluida_em IS NOT NULL)
    AND (excluida_em IS NULL) = (excluida_por_id IS NULL)
    AND (excluida_em IS NULL) = (exclusao_motivo IS NULL)
    AND (exclusao_motivo IS NULL OR length(btrim(exclusao_motivo)) BETWEEN 1 AND 500)),
  -- A nota cancelada ou excluída sai do vínculo: o lançamento fica livre para outra.
  CONSTRAINT notas_fiscais_so_viva_vincula CHECK (estado = 'viva' OR lancamento_id IS NULL)
);

-- O número se repete só se for de outro emitente: a empresa, na entrada (já na chave); o
-- fornecedor, na saída. A cancelada segue ocupando o número (a numeração fiscal não se reaproveita);
-- só a excluída por engano o libera.
CREATE UNIQUE INDEX notas_fiscais_numero_key ON public.notas_fiscais (
  company_id, tipo, modelo, (coalesce(serie, '')), (coalesce(fornecedor_id, '00000000-0000-0000-0000-000000000000'::uuid)), numero
) WHERE estado <> 'excluida';
CREATE UNIQUE INDEX notas_fiscais_chave_acesso_key ON public.notas_fiscais (chave_acesso)
  WHERE chave_acesso IS NOT NULL AND estado <> 'excluida';
CREATE UNIQUE INDEX notas_fiscais_lancamento_viva_key ON public.notas_fiscais (lancamento_id)
  WHERE lancamento_id IS NOT NULL AND estado = 'viva';
CREATE UNIQUE INDEX notas_fiscais_arquivo_chave_key ON public.notas_fiscais (arquivo_chave) WHERE arquivo_chave IS NOT NULL;
CREATE INDEX notas_fiscais_lista_idx ON public.notas_fiscais (company_id, tipo, emitida_em DESC) WHERE estado <> 'excluida';
CREATE INDEX notas_fiscais_client_id_idx ON public.notas_fiscais (client_id);
CREATE INDEX notas_fiscais_fornecedor_id_idx ON public.notas_fiscais (fornecedor_id);

CREATE TABLE public.historico_de_nota_fiscal (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  -- A ordem de gravação: desempata o histórico de duas linhas do mesmo instante.
  seq bigint GENERATED ALWAYS AS IDENTITY,
  nota_fiscal_id uuid NOT NULL,
  tipo text NOT NULL,
  em timestamptz(6) NOT NULL DEFAULT now(),
  por_id uuid,
  -- { "campos": { "valor": { "de": "10.00", "para": "12.00" } } }; o antes e o depois, em texto.
  dados jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- O motivo, como a pessoa escreveu.
  texto text,
  CONSTRAINT historico_de_nota_fiscal_pkey PRIMARY KEY (id),
  CONSTRAINT historico_de_nota_fiscal_nota_fkey FOREIGN KEY (nota_fiscal_id) REFERENCES public.notas_fiscais(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT historico_de_nota_fiscal_por_id_fkey FOREIGN KEY (por_id) REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT historico_de_nota_fiscal_tipo_valido CHECK (tipo IN ('registrada', 'corrigida', 'arquivo_substituido', 'vinculada', 'desvinculada', 'cancelada', 'excluida'))
);
CREATE INDEX historico_de_nota_fiscal_nota_idx ON public.historico_de_nota_fiscal (nota_fiscal_id, em);
CREATE UNIQUE INDEX historico_de_nota_fiscal_registrada_key ON public.historico_de_nota_fiscal (nota_fiscal_id) WHERE tipo = 'registrada';

-- Tipo, empresa, quem registrou e quando não mudam; a nota cancelada ou excluída não muda mais.
CREATE FUNCTION public.notas_fiscais_imutaveis() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tipo <> OLD.tipo OR NEW.company_id <> OLD.company_id
    OR NEW.registrada_em <> OLD.registrada_em OR NEW.registrada_por_id <> OLD.registrada_por_id THEN
    RAISE EXCEPTION 'tipo, empresa e registro da nota fiscal não mudam' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.estado <> 'viva' THEN
    RAISE EXCEPTION 'nota fiscal cancelada ou excluída não muda mais' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER notas_fiscais_imutaveis BEFORE UPDATE ON public.notas_fiscais FOR EACH ROW EXECUTE FUNCTION public.notas_fiscais_imutaveis();

-- O marco "registrada" é gravado pelo banco, no INSERT da nota, e por mais ninguém: autor e instante são os da própria linha, e um comando
-- que insere várias notas cria um marco por nota. A função é SECURITY DEFINER (grava no histórico em nome do dono) e ninguém mais a executa.
CREATE FUNCTION public.notas_fiscais_registrar_marco() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
BEGIN
  INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, em, por_id, dados)
  VALUES (NEW.id, 'registrada', NEW.registrada_em, NEW.registrada_por_id, jsonb_build_object('avisos', to_jsonb(NEW.avisos_do_registro)));
  RETURN NULL;
END
$fn$;
REVOKE ALL ON FUNCTION public.notas_fiscais_registrar_marco() FROM PUBLIC;
CREATE TRIGGER notas_fiscais_registrar_marco AFTER INSERT ON public.notas_fiscais FOR EACH ROW EXECUTE FUNCTION public.notas_fiscais_registrar_marco();

-- RLS: mesmo regime das demais tabelas do Financeiro; sem DELETE para ninguém.
DO $tabelas$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['notas_fiscais', 'historico_de_nota_fiscal'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, plugga_runtime, plugga_auth_runtime, plugga_jobs_runtime', tabela);
    EXECUTE format('CREATE POLICY rls_helper_owner ON public.%I FOR SELECT TO %I USING (true)', tabela, current_user);
  END LOOP;
END $tabelas$;

GRANT SELECT, INSERT ON public.notas_fiscais TO plugga_runtime;
GRANT UPDATE (modelo, numero, serie, chave_acesso, emitida_em, valor, client_id, fornecedor_id, lancamento_id,
  arquivo_chave, arquivo_nome, arquivo_tamanho, arquivo_tipo, xml_numero, xml_serie, xml_chave,
  estado, cancelada_em, cancelada_por_id, cancelamento_motivo, excluida_em, excluida_por_id, exclusao_motivo, atualizada_em)
  ON public.notas_fiscais TO plugga_runtime;
GRANT SELECT, INSERT ON public.historico_de_nota_fiscal TO plugga_runtime;

CREATE POLICY rls_ler ON public.notas_fiscais FOR SELECT TO plugga_runtime USING (
  (SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal']))
  OR (tipo = 'entrada' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.receber'])))
  OR (tipo = 'saida' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.pagar']))));
CREATE POLICY rls_inserir ON public.notas_fiscais FOR INSERT TO plugga_runtime WITH CHECK (
  estado = 'viva'
  AND registrada_por_id = (SELECT plugga_security.usuario_id())
  AND ((SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal']))
    OR (tipo = 'entrada' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.receber'])))));
-- Corrigir, cancelar, excluir e trocar o arquivo: a gerência do Financeiro, com a tela Fiscal.
CREATE POLICY rls_atualizar ON public.notas_fiscais FOR UPDATE TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal'], true)))
  WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal'], true)));

-- O histórico é o da nota: lê quem lê a nota; grava quem pode gravar nela (registrar ou alterar).
CREATE POLICY rls_ler ON public.historico_de_nota_fiscal FOR SELECT TO plugga_runtime
  USING (EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.id = nota_fiscal_id));
-- Os marcos de alteração (corrigida, arquivo_substituido, vinculada, desvinculada, cancelada, excluida) são da gerência Fiscal, a mesma
-- que pode alterar a nota, e em nome dela. O marco "registrada" não é de ninguém que passe pelo pool da aplicação: nasce no gatilho
-- da nota (o dono do banco tem a única política que o admite) e o índice único parcial garante um por nota. Quem só lê uma nota
-- (Contas a pagar, Contas a receber) não grava marco nenhum.
CREATE POLICY rls_inserir ON public.historico_de_nota_fiscal FOR INSERT TO plugga_runtime
  WITH CHECK (
    tipo <> 'registrada'
    AND por_id = (SELECT plugga_security.usuario_id())
    AND EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.id = nota_fiscal_id)
    AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal'], true))
  );
DO $dono$
BEGIN
  EXECUTE format('CREATE POLICY rls_dono_registra ON public.historico_de_nota_fiscal FOR INSERT TO %I WITH CHECK (tipo = ''registrada'')', current_user);
END $dono$;

-- Nome, cidade e UF dos clientes para quem não lê `clients` (é do CRM): só o que a tela mostra, dos
-- clientes ativos ou que uma nota ou um lançamento citam (`alvos`: a conferência por id) ou, na busca, dos ativos (`so_ativos`)
-- ou de todos (a busca dentro da lista, que acha também nota de cliente inativado).
CREATE FUNCTION plugga_security.clientes_para_notas(busca text, alvos uuid[], so_ativos boolean DEFAULT true)
RETURNS TABLE(id uuid, name text, city text, state text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT c.id, c.name, c.city, c.state, c.active FROM public.clients c
  WHERE plugga_security.tem_tela(ARRAY['financeiro.fiscal', 'financeiro.receber'])
    AND (
      ($1 IS NOT NULL AND length(trim($1)) >= 2 AND (NOT $3 OR c.active)
        AND c.name ILIKE '%' || replace(replace(replace(trim($1), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      OR ($2 IS NOT NULL AND c.id = ANY($2)
        AND (c.active OR EXISTS (SELECT 1 FROM public.notas_fiscais n WHERE n.client_id = c.id)
          OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.client_id = c.id)))
    )
  ORDER BY c.name
  LIMIT 500
$fn$;
REVOKE ALL ON FUNCTION plugga_security.clientes_para_notas(text, uuid[], boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.clientes_para_notas(text, uuid[], boolean) TO plugga_runtime;

-- Os lançamentos que uma nota pode acompanhar, para quem tem a tela Fiscal (que não lê lançamentos) ou
-- a tela do lado, sempre dentro do tipo, da empresa e do cliente ou fornecedor pedidos: por id (`alvos`: os que as
-- notas citam, cancelados também, para a ficha dizer que o lançamento foi cancelado) ou, sem ids, os não cancelados
-- que casam com a busca (descrição ou número). Fora as pernas de transferência.
-- `nota_numero` é o da nota viva que já o acompanha.
CREATE FUNCTION plugga_security.lancamentos_para_notas(alvos uuid[], busca text, p_tipo public.financeiro_tipo_lancamento, p_empresa text, p_contraparte uuid)
RETURNS TABLE(id uuid, tipo public.financeiro_tipo_lancamento, numero integer, company_id text, descricao text, valor numeric, vencimento timestamptz,
  etapa public.financeiro_etapa, client_id uuid, fornecedor_id uuid, cancelado boolean, nota_numero text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.valor, l.vencimento, l.etapa, l.client_id, l.fornecedor_id,
    l.cancelado_em IS NOT NULL,
    (SELECT n.numero FROM public.notas_fiscais n WHERE n.lancamento_id = l.id AND n.estado = 'viva' LIMIT 1)
  FROM public.lancamentos l
  WHERE l.transferencia_id IS NULL
    AND ((l.tipo = 'entrada' AND plugga_security.tem_tela(ARRAY['financeiro.fiscal', 'financeiro.receber']))
      OR (l.tipo = 'saida' AND plugga_security.tem_tela(ARRAY['financeiro.fiscal', 'financeiro.pagar'])))
    AND ($3 IS NULL OR l.tipo = $3)
    AND ($4 IS NULL OR l.company_id = $4)
    AND ($5 IS NULL OR l.client_id = $5 OR l.fornecedor_id = $5)
    AND (
      ($1 IS NOT NULL AND l.id = ANY($1))
      OR ($1 IS NULL AND l.cancelado_em IS NULL
        AND ($2 IS NULL OR length(trim($2)) = 0
          OR l.descricao ILIKE '%' || replace(replace(replace(trim($2), '\', '\\'), '%', '\%'), '_', '\_') || '%'
          OR l.numero = CASE WHEN length(regexp_replace($2, '\D', '', 'g')) BETWEEN 1 AND 9 THEN regexp_replace($2, '\D', '', 'g')::integer END))
    )
  ORDER BY l.vencimento DESC, l.numero DESC
  LIMIT 500
$fn$;
REVOKE ALL ON FUNCTION plugga_security.lancamentos_para_notas(uuid[], text, public.financeiro_tipo_lancamento, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.lancamentos_para_notas(uuid[], text, public.financeiro_tipo_lancamento, text, uuid) TO plugga_runtime;

-- O diretório de pessoas: a definição de 20261127170000_diretorio_uma_vez_por_comando (os ramos antigos, idênticos), mais
-- quem registrou, cancelou ou excluiu uma nota e quem fez um marco do histórico dela, por lado: Fiscal vê as duas listas,
-- Contas a receber as entradas, Contas a pagar as saídas (Compras e Conciliação, nenhuma).
CREATE OR REPLACE FUNCTION plugga_security.diretorio_visivel() RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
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
$fn$;

COMMIT;
