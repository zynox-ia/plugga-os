-- Notas fiscais: `lancamentos_para_notas` passa a devolver também a categoria do lançamento (nome) e a data em que ele foi
-- liquidado (pago ou recebido). Quem só tem a tela Fiscal não lê `lancamentos` nem `categorias_financeiras` (RLS): a ficha da
-- nota e a janela "Vincular lançamento" precisavam dessas duas informações, que agora saem da mesma função SECURITY DEFINER.
-- As regras de acesso, os filtros e a ordem são os de antes; só ganha duas colunas. O retorno muda, então é DROP + CREATE.
BEGIN;
SET LOCAL lock_timeout = '15s';

DROP FUNCTION plugga_security.lancamentos_para_notas(uuid[], text, public.financeiro_tipo_lancamento, text, uuid);

CREATE FUNCTION plugga_security.lancamentos_para_notas(alvos uuid[], busca text, p_tipo public.financeiro_tipo_lancamento, p_empresa text, p_contraparte uuid)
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

COMMIT;
