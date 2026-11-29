-- Centro de custo (PLU-362), fatia F4: a leitura da tela `financeiro.centro-de-custo` (API de leitura).
--
-- Decisão B1 do André (29/11/2026): quem tem a tela vê as entradas e as saídas do projeto, mesmo sem Contas a
-- pagar/receber. A leitura vai por políticas de SELECT próprias da tela, que só liberam o que tem projeto, e por
-- uma função para os nomes. Nada de escrita: nenhuma política de INSERT/UPDATE/DELETE muda.
--
--   - `lancamentos`: só os com `obra_id` (os sem projeto continuam só de Contas a pagar/receber).
--   - `obras`: a tela entra na política que já libera o Financeiro (a lista de projetos é a da tabela).
--   - `pedidos_de_compra`: só os com `obra_id`. `movimentacoes_de_estoque`: só as saídas para um projeto.
--   - `itens_de_estoque`: só os itens que já saíram para algum projeto. `categorias_financeiras`: só as dos
--     lançamentos com projeto (o grupo da saída vem da natureza da categoria).
--   - Os nomes (cliente, responsável, quem registrou a saída, fornecedor, fornecedor do pedido) vêm de uma função
--     SECURITY DEFINER, porque a tela não lê `clients`, `users`, `fornecedores` nem `cotacoes_de_compra`: devolve
--     só o mínimo (id e nome), só dos projetos e só para quem tem a tela.
--
-- Nenhuma política nova aponta para uma tabela cuja política aponte de volta (o Postgres recusa o ciclo): as
-- políticas novas só olham a própria linha, e `itens_de_estoque` e `categorias_financeiras` olham tabelas cujas
-- políticas não olham para elas.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ o que o projeto lê

CREATE POLICY rls_ler_do_centro_de_custo ON public.lancamentos FOR SELECT TO plugga_runtime
  USING (obra_id IS NOT NULL AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo'])));

ALTER POLICY rls_ler ON public.obras USING (plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal', 'financeiro.centro-de-custo', 'engenharia-obras.obras']));

CREATE POLICY rls_ler_do_centro_de_custo ON public.pedidos_de_compra FOR SELECT TO plugga_runtime
  USING (obra_id IS NOT NULL AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo'])));

CREATE POLICY rls_ler_do_centro_de_custo ON public.movimentacoes_de_estoque FOR SELECT TO plugga_runtime
  USING (obra_id IS NOT NULL AND tipo = 'saida' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo'])));

CREATE POLICY rls_ler_do_centro_de_custo ON public.itens_de_estoque FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
    AND EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.item_id = itens_de_estoque.id AND m.obra_id IS NOT NULL AND m.tipo = 'saida'));

CREATE POLICY rls_ler_do_centro_de_custo ON public.categorias_financeiras FOR SELECT TO plugga_runtime
  USING ((SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
    AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.categoria_id = categorias_financeiras.id AND l.obra_id IS NOT NULL));

-- A lista e a ficha filtram por projeto e por situação, e a busca olha o código das saídas e dos pedidos.
CREATE INDEX movimentacoes_de_estoque_obra_id_idx ON public.movimentacoes_de_estoque (obra_id) WHERE obra_id IS NOT NULL;
CREATE INDEX pedidos_de_compra_obra_id_idx ON public.pedidos_de_compra (obra_id) WHERE obra_id IS NOT NULL;

-- ------------------------------------------------------------ os nomes

-- "Sem acento e em minúsculas": a busca do servidor, como a do protótipo (cobre os acentos do português).
CREATE FUNCTION plugga_security.sem_acento(texto text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT lower(translate($1, 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn'))
$fn$;

-- Os nomes que a tela mostra, sem dar leitura de `clients`, `users`, `fornecedores` e `cotacoes_de_compra`.
--   - Sem projeto (a lista): os clientes e os responsáveis dos projetos ativos.
--   - Com projeto (a ficha): o cliente e o responsável dele, quem registrou as saídas do estoque, os fornecedores
--     das contas e, por pedido de compra, o fornecedor da cotação vencedora (`fornecedor_do_pedido`, id = o pedido).
-- Sem a tela, não devolve nada.
CREATE FUNCTION plugga_security.nomes_do_centro_de_custo(alvo uuid DEFAULT NULL)
RETURNS TABLE(tipo text, id uuid, nome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH alvos AS (
    SELECT o.id, o.client_id, o.responsavel_id
      FROM public.obras o
     WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
       AND CASE WHEN $1 IS NULL THEN o.ativa ELSE o.id = $1 END
  )
  SELECT 'cliente'::text, c.id, c.name::text FROM public.clients c WHERE c.id IN (SELECT a.client_id FROM alvos a)
  UNION ALL
  SELECT 'pessoa'::text, u.id, u.name::text FROM public.users u
   WHERE u.id IN (SELECT a.responsavel_id FROM alvos a)
      OR ($1 IS NOT NULL AND u.id IN (
           SELECT m.registrada_por_id FROM public.movimentacoes_de_estoque m
            WHERE m.obra_id IN (SELECT a.id FROM alvos a) AND m.tipo = 'saida' AND m.registrada_por_id IS NOT NULL))
  UNION ALL
  SELECT 'fornecedor'::text, f.id, f.nome::text FROM public.fornecedores f
   WHERE $1 IS NOT NULL AND f.id IN (
           SELECT l.fornecedor_id FROM public.lancamentos l WHERE l.obra_id IN (SELECT a.id FROM alvos a) AND l.fornecedor_id IS NOT NULL)
  UNION ALL
  SELECT 'fornecedor_do_pedido'::text, p.id, f.nome::text
    FROM public.pedidos_de_compra p
    JOIN public.cotacoes_de_compra c ON c.id = p.cotacao_selecionada_id
    JOIN public.fornecedores f ON f.id = c.fornecedor_id
   WHERE $1 IS NOT NULL AND p.obra_id IN (SELECT a.id FROM alvos a)
$fn$;
REVOKE ALL ON FUNCTION plugga_security.nomes_do_centro_de_custo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.nomes_do_centro_de_custo(uuid) TO plugga_runtime;

COMMIT;
