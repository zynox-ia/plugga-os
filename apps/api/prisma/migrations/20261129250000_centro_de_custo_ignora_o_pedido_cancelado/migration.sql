-- Centro de custo (PLU-362), re-revisão independente (S3): o pedido de compra cancelado não aparece na busca nem nos nomes.
--
-- Por que: a ficha "Compras do projeto" e a contagem do card só mostram o pedido NÃO cancelado, mas
--   - a busca da lista (`centro_de_custo_lista`, 20261129160000) achava o projeto pelo código PC-xxxx de um pedido cancelado, e o
--     card aparecia sem nenhuma compra que justificasse o resultado;
--   - `nomes_do_centro_de_custo` (20261129150000) devolvia o fornecedor vencedor de pedido cancelado, que a tela nunca mostra.
-- Agora os dois caminhos de pedido exigem `cancelado_em IS NULL`. Os lançamentos cancelados ficam como estão: a ficha os mostra.
-- Mesma assinatura, retorno e grants das duas funções; só o filtro muda.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.centro_de_custo_lista(p_empresa text, p_cliente text, p_termo text, p_clientes_da_busca text[], p_tipos_da_busca text[])
RETURNS TABLE(id uuid, nome text, empresa text, cliente_id uuid, tipo text, responsavel_id uuid, inicio_em timestamptz, orcamento numeric,
  marcos_total integer, marcos_feitos integer, recebido numeric, a_receber numeric, pago numeric, a_pagar numeric, material numeric,
  n_entradas integer, n_saidas integer, n_material integer, n_compras integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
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
           sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NOT NULL THEN coalesce(l.valor_recebido, l.valor) ELSE 0 END) AS recebido,
           sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NULL THEN l.valor ELSE 0 END) AS a_receber,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NOT NULL THEN l.valor ELSE 0 END) AS pago,
           sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NULL THEN l.valor ELSE 0 END) AS a_pagar,
           count(*) FILTER (WHERE l.tipo = 'entrada')::integer AS n_entradas,
           count(*) FILTER (WHERE l.tipo = 'saida')::integer AS n_saidas
      FROM public.lancamentos l
     WHERE l.obra_id IN (SELECT a.id FROM alvo a) AND l.cancelado_em IS NULL
     GROUP BY l.obra_id
  ),
  mat AS (
    SELECT m.obra_id, sum(round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2)) AS material, count(*)::integer AS n_material
      FROM public.movimentacoes_de_estoque m
     WHERE m.obra_id IN (SELECT a.id FROM alvo a) AND m.tipo = 'saida'
     GROUP BY m.obra_id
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
$fn$;
REVOKE ALL ON FUNCTION plugga_security.centro_de_custo_lista(text, text, text, text[], text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.centro_de_custo_lista(text, text, text, text[], text[]) TO plugga_runtime;

CREATE OR REPLACE FUNCTION plugga_security.nomes_do_centro_de_custo(alvo uuid DEFAULT NULL)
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
   WHERE $1 IS NOT NULL AND p.obra_id IN (SELECT a.id FROM alvos a) AND p.cancelado_em IS NULL
$fn$;
REVOKE ALL ON FUNCTION plugga_security.nomes_do_centro_de_custo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.nomes_do_centro_de_custo(uuid) TO plugga_runtime;

COMMIT;
