-- Centro de custo (PLU-362), re-revisão independente (S1): `contas_da_compra_sem_projeto()` só para quem tem Contas a pagar.
--
-- Por que: a função (20261129190000) conferia `financeiro.pagar` OU `financeiro.centro-de-custo`. Quem tem só o Centro de
-- custo lê o que cada projeto custa (B1), mas não as contas a pagar em si; a lista das contas SEM projeto (número, valor,
-- cancelamento, fornecedor do pedido) é dado de Contas a pagar fora de qualquer projeto, e saía para ele. Agora exige a tela
-- Contas a pagar (`financeiro.pagar`; o admin da plataforma passa pela regra de `tem_tela`). Mesma assinatura, retorno e grants.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.contas_da_compra_sem_projeto()
RETURNS TABLE(conta_id uuid, conta_numero integer, pedido_id uuid, pedido_numero integer, empresa text, projeto_id uuid, projeto_nome text, projeto_empresa text, valor numeric, cancelada boolean, motivo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.numero, p.id, p.numero, l.company_id, o.id, o.nome, o.company_id, l.valor, l.cancelado_em IS NOT NULL,
         CASE
           WHEN EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') THEN 'entrada_no_estoque'
           WHEN o.company_id <> l.company_id THEN 'projeto_de_outra_empresa'
           ELSE 'sem_projeto'
         END
    FROM public.lancamentos l
    JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
    JOIN public.obras o ON o.id = p.obra_id
   WHERE l.origem = 'pedido_de_compra' AND l.obra_id IS NULL
     AND plugga_security.tem_tela(ARRAY['financeiro.pagar'])
   ORDER BY l.numero
$fn$;
REVOKE ALL ON FUNCTION plugga_security.contas_da_compra_sem_projeto() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.contas_da_compra_sem_projeto() TO plugga_runtime;

COMMIT;
