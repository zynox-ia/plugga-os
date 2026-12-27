BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.reservas_de_estoque ADD COLUMN quantidade_inicial numeric(14,3)
  CHECK (quantidade_inicial >= quantidade);

CREATE TABLE public.notas_do_pedido (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.pedidos_de_compra ON DELETE CASCADE ON UPDATE CASCADE,
  valor numeric(14,2) NOT NULL CHECK (valor > 0),
  arquivo_chave text UNIQUE, arquivo_nome text, arquivo_tipo text, arquivo_tamanho integer, sha256 text,
  UNIQUE (pedido_id, id), UNIQUE (pedido_id, sha256),
  CHECK (num_nonnulls(arquivo_chave, arquivo_nome, arquivo_tipo, arquivo_tamanho, sha256) IN (0,5)),
  CHECK (arquivo_tamanho BETWEEN 1 AND 26214400)
);

CREATE TABLE public.recebimentos_do_pedido (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.pedidos_de_compra ON DELETE CASCADE ON UPDATE CASCADE,
  operacao_id uuid NOT NULL, conteudo text NOT NULL,
  registrado_por_id uuid REFERENCES public.users ON DELETE SET NULL ON UPDATE CASCADE,
  registrado_em timestamptz(6) NOT NULL, recebido_em date NOT NULL,
  nota_id uuid, observacao text, divergente boolean NOT NULL DEFAULT false,
  UNIQUE (pedido_id, id), UNIQUE (pedido_id, operacao_id),
  FOREIGN KEY (pedido_id, nota_id) REFERENCES public.notas_do_pedido(pedido_id, id) ON UPDATE CASCADE
);
CREATE INDEX recebimentos_do_pedido_nota_id_idx ON public.recebimentos_do_pedido(nota_id);

CREATE UNIQUE INDEX itens_de_pedido_pedido_id_id_key ON public.itens_de_pedido(pedido_id, id);
CREATE TABLE public.linhas_de_recebimento (
  pedido_id uuid NOT NULL, recebimento_id uuid NOT NULL, item_do_pedido_id uuid NOT NULL,
  quantidade numeric(14,3) NOT NULL CHECK (quantidade > 0),
  entrada numeric(14,3) NOT NULL DEFAULT 0 CHECK (entrada >= 0),
  aproveitada numeric(14,3) NOT NULL DEFAULT 0 CHECK (aproveitada >= 0),
  movimento_id uuid REFERENCES public.movimentacoes_de_estoque ON DELETE SET NULL ON UPDATE CASCADE,
  CHECK (entrada + aproveitada <= quantidade),
  PRIMARY KEY (recebimento_id, item_do_pedido_id),
  FOREIGN KEY (pedido_id, recebimento_id) REFERENCES public.recebimentos_do_pedido(pedido_id, id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (pedido_id, item_do_pedido_id) REFERENCES public.itens_de_pedido(pedido_id, id) ON UPDATE CASCADE
);
CREATE INDEX linhas_de_recebimento_pedido_id_item_do_pedido_id_idx ON public.linhas_de_recebimento(pedido_id, item_do_pedido_id);

DO $rls$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['notas_do_pedido','recebimentos_do_pedido','linhas_de_recebimento'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO plugga_runtime', tabela);
    EXECUTE format($p$CREATE POLICY rls_ler ON public.%I FOR SELECT TO plugga_runtime
      USING ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras','financeiro.pagar','financeiro.receber','financeiro.conciliacao','financeiro.fiscal'])))$p$, tabela);
    EXECUTE format($p$CREATE POLICY rls_inserir ON public.%I FOR INSERT TO plugga_runtime
      WITH CHECK ((SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras'])))$p$, tabela);
  END LOOP;
END $rls$;

-- O comprador precisa comparar o total das notas sem acesso aos dados da baixa.
CREATE FUNCTION plugga_security.total_das_notas_confere(alvo uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.valor = (SELECT sum(n.valor) FROM public.notas_do_pedido n WHERE n.pedido_id = alvo) FROM public.lancamentos l JOIN public.pedidos_de_compra p
    ON p.id = l.pedido_de_compra_id AND p.company_id = l.company_id
  WHERE p.id = alvo AND p.etapa = 'retirada' AND p.cancelado_em IS NULL
    AND l.tipo = 'saida' AND l.origem = 'pedido_de_compra' AND l.etapa IN ('paga','conciliada') AND l.cancelado_em IS NULL
    AND (SELECT plugga_security.tem_tela(ARRAY['suprimentos.compras']))
  FOR UPDATE OF l
$fn$;
REVOKE ALL ON FUNCTION plugga_security.total_das_notas_confere(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.total_das_notas_confere(uuid) TO plugga_runtime;

-- Mesmo contrato. Do limite de entrada sai o que já foi entregue fora do estoque.
CREATE OR REPLACE FUNCTION plugga_security.pedidos_para_entrada_do_item(alvo_item uuid, alvo_pedido uuid)
RETURNS TABLE(id uuid, numero integer, titulo text, etapa text, cancelado boolean, atendido_pelo_estoque boolean, para_projeto boolean, pedida numeric, recebida numeric, unidade_em_conflito boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT p.id, p.numero, p.titulo, p.etapa::text,
    p.cancelado_em IS NOT NULL,
    p.origem_atendimento IS NOT NULL AND p.origem_atendimento::text = 'estoque',
    p.destino::text = 'obra',
    sum(ip.quantidade) - COALESCE((SELECT sum(l.quantidade - l.entrada - l.aproveitada)
      FROM public.linhas_de_recebimento l JOIN public.itens_de_pedido item ON item.id = l.item_do_pedido_id
      WHERE l.pedido_id = p.id AND item.item_de_estoque_id = $1), 0),
    COALESCE((SELECT sum(m.quantidade) FROM public.movimentacoes_de_estoque m
      WHERE m.pedido_id = p.id AND m.item_id = $1 AND m.tipo = 'entrada' AND m.origem = 'compra'), 0),
    bool_or(plugga_security.unidade_conflita(ip.unidade, i.unidade))
  FROM public.itens_de_pedido ip
  JOIN public.pedidos_de_compra p ON p.id = ip.pedido_id
  JOIN public.itens_de_estoque i ON i.id = ip.item_de_estoque_id
  WHERE ip.item_de_estoque_id = $1
    AND p.company_id = i.company_id
    AND ($2 IS NULL OR p.id = $2)
    AND (SELECT plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal']))
  GROUP BY p.id
  ORDER BY p.numero DESC
$fn$;

COMMIT;
