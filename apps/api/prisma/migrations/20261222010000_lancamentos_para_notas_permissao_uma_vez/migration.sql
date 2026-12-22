-- Notas fiscais: `lancamentos_para_notas` chamava `tem_tela` de novo para cada lançamento. Medido: 3,6 mil lançamentos levavam
-- 14,5 s, acima do limite de 5 s da transação, e a janela de adicionar nota deixaria de abrir. Dentro de `(SELECT ...)` a permissão
-- é avaliada uma vez por consulta (8 ms no mesmo volume). Mesma assinatura, mesmas regras, filtros e ordem; os grants continuam.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.lancamentos_para_notas(alvos uuid[], busca text, p_tipo public.financeiro_tipo_lancamento, p_empresa text, p_contraparte uuid)
RETURNS TABLE(id uuid, tipo public.financeiro_tipo_lancamento, numero integer, company_id text, descricao text, valor numeric, vencimento timestamptz,
  etapa public.financeiro_etapa, client_id uuid, fornecedor_id uuid, cancelado boolean, nota_numero text, categoria text, liquidado_em timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.tipo, l.numero, l.company_id, l.descricao, l.valor, l.vencimento, l.etapa, l.client_id, l.fornecedor_id,
    l.cancelado_em IS NOT NULL,
    (SELECT n.numero FROM public.notas_fiscais n WHERE n.lancamento_id = l.id AND n.estado = 'viva' LIMIT 1),
    (SELECT c.nome FROM public.categorias_financeiras c WHERE c.id = l.categoria_id),
    l.liquidado_em
  FROM public.lancamentos l
  WHERE l.transferencia_id IS NULL
    AND ((l.tipo = 'entrada' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal', 'financeiro.receber'])))
      OR (l.tipo = 'saida' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.fiscal', 'financeiro.pagar']))))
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

COMMIT;
