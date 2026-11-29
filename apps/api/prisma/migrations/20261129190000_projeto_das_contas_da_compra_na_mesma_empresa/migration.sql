-- Centro de custo (PLU-362), correção da revisão independente (S2): o vínculo das contas da compra antigas só se faz
-- quando o projeto é da mesma empresa da conta, e o que fica sem projeto pode ser listado.
--
-- Por que: o backfill da 20261129130000 conferia só a empresa do pedido contra a da conta, não a do projeto. Como a FK
-- composta do lançamento exige a mesma empresa do projeto, um pedido da Plugga com projeto da Waze (o `obra_id` do
-- pedido não tem essa amarra) faria o UPDATE abortar o deploy inteiro. E o teste dele rodava em `session_replication_role =
-- replica`, que desliga também as FKs, e por isso não via isso.
--
-- Este backfill repete o vínculo (idempotente, pode rodar de novo): só com o projeto da mesma empresa da conta, e nunca na
-- conta cujo pedido deu entrada no estoque (essas saem do projeto: a conta e a saída do estoque contariam duas vezes,
-- ver a 20261129200000). A conta que não pôde ser vinculada fica sem projeto e aparece em `contas_da_compra_sem_projeto()`,
-- para a equipe conferir à mão.
--
-- O UPDATE precisa do gatilho `lancamentos_projeto_na_troca` desligado: a conta da compra é imutável no projeto, e esse
-- gatilho é o que garante isso. Só ele é desligado, só dentro desta transação (a migration inteira desfaz o ENABLE se
-- falhar) e só o dono da tabela consegue: o pool da aplicação segue sem poder trocar o projeto da conta da compra. As FKs
-- ficam ligadas, de propósito.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- ------------------------------------------------------------ o que ficou sem projeto

-- As contas da compra de pedido COM projeto que estão SEM projeto, e por quê. Para a equipe do Financeiro e do Centro de custo.
--   entrada_no_estoque        o pedido deu entrada no estoque: a saída do estoque para o projeto já conta o material.
--   projeto_de_outra_empresa  o projeto do pedido é de outra empresa da conta (o vínculo não existe por FK).
--   sem_projeto               outro motivo (ex.: conta anterior ao vínculo que o backfill ainda não alcançou).
CREATE FUNCTION plugga_security.contas_da_compra_sem_projeto()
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
     AND plugga_security.tem_tela(ARRAY['financeiro.pagar', 'financeiro.centro-de-custo'])
   ORDER BY l.numero
$fn$;
REVOKE ALL ON FUNCTION plugga_security.contas_da_compra_sem_projeto() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plugga_security.contas_da_compra_sem_projeto() TO plugga_runtime;

-- ------------------------------------------------------------ o backfill refeito

-- backfill:inicio
DO $backfill$
BEGIN
  ALTER TABLE public.lancamentos DISABLE TRIGGER lancamentos_projeto_na_troca;
  UPDATE public.lancamentos l
     SET obra_id = p.obra_id
    FROM public.pedidos_de_compra p
    JOIN public.obras o ON o.id = p.obra_id
   WHERE l.pedido_de_compra_id = p.id AND l.origem = 'pedido_de_compra' AND l.obra_id IS NULL
     AND p.company_id = l.company_id AND o.company_id = l.company_id
     AND NOT EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra');
  ALTER TABLE public.lancamentos ENABLE TRIGGER lancamentos_projeto_na_troca;
END
$backfill$;
-- backfill:fim

COMMIT;
