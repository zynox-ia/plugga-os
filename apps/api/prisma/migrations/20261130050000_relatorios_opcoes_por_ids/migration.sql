-- Relatórios do Financeiro (PLU-360), correção da revisão: resolver os ids salvos de um relatório (projeto, conta, cliente
-- e fornecedor) para o nome e a empresa, sem depender de o item estar entre as 500 opções da lista.
--
-- Um relatório salvo guarda ids. Se um deles fica fora do lote de 500 opções (achado pela busca quando foi criado), o modal
-- de edição não o conhecia: sem nome ("1 projeto") e, pior, sem a empresa, que limpa a escolha quando a empresa do filtro
-- muda. Esta função devolve nome e empresa dos ids pedidos, no mesmo padrão da `relatorio_opcoes` (20261130010000):
-- SECURITY DEFINER, `search_path` fixo, SQL estático, EXECUTE só do `plugga_runtime` (PUBLIC revogado) e a tela
-- `financeiro.relatorios` conferida dentro (sem ela, nenhuma linha). Só entram os mesmos itens que a lista de opções
-- mostraria (com algum lançamento não cancelado), nunca um cadastro sem relação com o Financeiro. Nenhuma política nasce em
-- tabela-base e nenhuma escrita.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE FUNCTION plugga_security.relatorio_opcoes_por_ids(p_lista text, p_ids uuid[])
RETURNS TABLE(id uuid, nome text, empresa text, total integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  WITH achados AS (
    SELECT f.id, f.nome::text AS nome, NULL::text AS empresa
      FROM public.fornecedores f
     WHERE p_lista = 'fornecedores' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND f.id = ANY(p_ids)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.fornecedor_id = f.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT c.id, c.name::text, NULL::text
      FROM public.clients c
     WHERE p_lista = 'clientes' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND c.id = ANY(p_ids)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.client_id = c.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT o.id, o.nome::text, o.company_id
      FROM public.obras o
     WHERE p_lista = 'projetos' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND o.id = ANY(p_ids)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.obra_id = o.id AND l.cancelado_em IS NULL)
    UNION ALL
    SELECT cc.id, cc.nome::text, cc.company_id
      FROM public.contas_correntes cc
     WHERE p_lista = 'contas' AND (SELECT plugga_security.tem_tela(ARRAY['financeiro.relatorios']))
       AND cc.id = ANY(p_ids)
       AND EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.conta_corrente_id = cc.id AND l.cancelado_em IS NULL)
  )
  SELECT a.id, a.nome, a.empresa, (count(*) OVER ())::integer
    FROM achados a
   ORDER BY plugga_security.sem_acento(a.nome), a.id
   LIMIT 200
$fn$;
REVOKE ALL ON FUNCTION plugga_security.relatorio_opcoes_por_ids(text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.relatorio_opcoes_por_ids(text, uuid[]) TO plugga_runtime;

COMMIT;
