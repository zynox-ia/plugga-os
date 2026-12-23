BEGIN;

-- Desempenho, sem mudar quem enxerga o quê: a permissão de tela passa a ser avaliada uma vez por
-- consulta, e não por linha, como deals.rls_ler já faz. Cada chamada custa uma cadeia de funções
-- SECURITY DEFINER (sessão, papéis, departamentos), cerca de 2 ms; com centenas de linhas,
-- /atividades/negocios-parados passava de 3 s e estourava o prazo de 5 s da transação.
--
-- activities: activity_target(deal_id, client_id) é "tem a tela do alvo e o alvo existe". As duas
-- colunas têm chave estrangeira, então o alvo preenchido sempre existe e sobra a tela.
ALTER POLICY rls_ler ON public.activities USING (CASE
  WHEN deal_id IS NOT NULL THEN (SELECT plugga_security.tem_tela(ARRAY['crm.pipelines']))
  WHEN client_id IS NOT NULL THEN (SELECT plugga_security.tem_tela(ARRAY['crm.clientes']))
  ELSE false END);
ALTER POLICY rls_ler ON public.pipelines USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'])));
ALTER POLICY rls_ler ON public.pipeline_stages USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'])));
ALTER POLICY rls_configurar ON public.pipelines USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'], true)));
ALTER POLICY rls_configurar ON public.pipeline_stages USING ((SELECT plugga_security.tem_tela(ARRAY['crm.pipelines'], true)));

COMMIT;
