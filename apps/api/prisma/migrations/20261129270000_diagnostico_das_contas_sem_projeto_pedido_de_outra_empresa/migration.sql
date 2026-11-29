-- Centro de custo (PLU-362), 3ª revisão independente (S2 ops): `contas_da_compra_sem_projeto()` distingue o pedido de OUTRA empresa.
--
-- Por que: o backfill (20261129190000) só liga a conta ao projeto quando o pedido, o projeto e a conta são da MESMA empresa
-- (`p.company_id = l.company_id AND o.company_id = l.company_id`). A conta cujo PEDIDO é de outra empresa também ficava sem projeto,
-- mas a função só separava `projeto_de_outra_empresa` (a empresa do projeto contra a da conta) e jogava o resto em `sem_projeto`.
-- Quem confere à mão precisa ver o trio conta/pedido/projeto: agora o motivo `pedido_de_outra_empresa` aparece à parte.
-- Ordem dos motivos: entrada_no_estoque, pedido_de_outra_empresa, projeto_de_outra_empresa, sem_projeto.
-- Mesma assinatura, retorno, grants e exigência da tela Contas a pagar (`financeiro.pagar`).
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION plugga_security.contas_da_compra_sem_projeto()
RETURNS TABLE(conta_id uuid, conta_numero integer, pedido_id uuid, pedido_numero integer, empresa text, projeto_id uuid, projeto_nome text, projeto_empresa text, valor numeric, cancelada boolean, motivo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT l.id, l.numero, p.id, p.numero, l.company_id, o.id, o.nome, o.company_id, l.valor, l.cancelado_em IS NOT NULL,
         CASE
           WHEN EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') THEN 'entrada_no_estoque'
           WHEN p.company_id <> l.company_id THEN 'pedido_de_outra_empresa'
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
