-- As funções que dão o nome do cliente a quem não lê `clients` cortavam em 50 linhas também quando a tela pedia os nomes por id:
-- com mais de 50 clientes na lista, os demais ficavam sem nome (e a busca por eles não achava). E a busca por texto das listas usa os
-- mesmos 50 para filtrar, escondendo registros sem avisar. Por id não há corte (só voltam os pedidos); por texto, o teto é de proteção, e
-- quem monta uma lista de sugestões limita na própria consulta. O acesso (tela, departamento, clientes referenciados) não muda.

CREATE OR REPLACE FUNCTION plugga_security.clientes_para_compras(busca text, alvos uuid[])
 RETURNS TABLE(id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT c.id, c.name FROM public.clients c
  WHERE plugga_security.tem_tela(ARRAY['suprimentos.estoque', 'suprimentos.compras', 'financeiro.pagar', 'financeiro.receber', 'financeiro.conciliacao', 'financeiro.fiscal'])
    AND (
      ($1 IS NOT NULL AND length(trim($1)) >= 2 AND c.active AND c.name ILIKE '%' || replace(replace(replace(trim($1), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      OR ($2 IS NOT NULL AND c.id = ANY($2) AND (
        EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.client_id = c.id)
        OR EXISTS (SELECT 1 FROM public.obras o WHERE o.client_id = c.id)
        OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.client_id = c.id)))
    )
  ORDER BY c.name
  LIMIT CASE WHEN $2 IS NULL THEN 5000 END
$function$;

CREATE OR REPLACE FUNCTION plugga_security.clientes_para_engenharia(busca text, alvos uuid[])
 RETURNS TABLE(id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT c.id, c.name FROM public.clients c
  WHERE plugga_security.no_departamento('engenharia-obras')
    AND (
      ($1 IS NOT NULL AND length(trim($1)) >= 2 AND c.active AND c.name ILIKE '%' || replace(replace(replace(trim($1), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      OR ($2 IS NOT NULL AND c.id = ANY($2) AND (
        EXISTS (SELECT 1 FROM public.ordens_de_servico o WHERE o.client_id = c.id)
        OR EXISTS (SELECT 1 FROM public.usinas u WHERE u.client_id = c.id)))
    )
  ORDER BY c.name
  LIMIT CASE WHEN $2 IS NULL THEN 5000 END
$function$;

CREATE OR REPLACE FUNCTION plugga_security.clientes_para_financeiro(busca text, alvos uuid[])
 RETURNS TABLE(id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT c.id, c.name FROM public.clients c
  WHERE plugga_security.tem_tela(ARRAY['financeiro.receber', 'financeiro.conciliacao'])
    AND (
      ($1 IS NOT NULL AND length(trim($1)) >= 2 AND c.active AND c.name ILIKE '%' || replace(replace(replace(trim($1), '\', '\\'), '%', '\%'), '_', '\_') || '%')
      OR ($2 IS NOT NULL AND c.id = ANY($2) AND (c.active OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.client_id = c.id)))
    )
  ORDER BY c.name
  LIMIT CASE WHEN $2 IS NULL THEN 5000 END
$function$;
