-- Centro de custo (PLU-362), correção da revisão independente (S2): a conta de pedido que deu entrada no estoque sai do
-- projeto, para a equipe conferir se o custo não conta duas vezes.
--
-- Por que: a regra B2 do André diz que a conta do pedido de projeto é o que conta e que o pedido de projeto deixa de dar
-- entrada no estoque (20261129140000). Os pedidos ANTIGOS de projeto que já tinham entrado no estoque podem ter o mesmo
-- material na conta (pelo vínculo da 20261129130000) e na saída do estoque para o projeto: isso NÃO está comprovado, só é
-- possível (a consulta de leitura pré-deploy em ops/centro-de-custo-contas-sem-projeto.md conta os casos). Sem atribuir
-- nada por conta própria (não dá para saber quanto da entrada foi para qual projeto), o padrão é desfazer o vínculo
-- dessas contas: ficam sem projeto, o material continua no projeto pela saída do estoque, e a equipe confere uma a uma (`plugga_security.contas_da_compra_sem_projeto()`, motivo `entrada_no_estoque`; o roteiro está em
-- ops/centro-de-custo-contas-sem-projeto.md). Cada conta desfeita ganha um item na linha do tempo, com o motivo.
--
-- Idempotente: a conta já sem projeto não é tocada, e o backfill refeito (20261129190000) nunca revincula conta de pedido com
-- entrada no estoque. Como a conta da compra é imutável no projeto, o gatilho da troca é desligado só durante o trecho
-- (só o dono da tabela pode; o pool da aplicação segue sem poder trocar o projeto dessa conta).
--
-- O dono do banco está sujeito às políticas (FORCE RLS): para gravar na linha do tempo ele ganha, só nesta migration,
-- uma política de INSERT restrita ao tipo `projeto_alterado`, removida no fim. O UPDATE da conta já é coberto pela
-- política `rls_compra_owner_update` (origem = pedido_de_compra).
--
-- Junto, `centro_de_custo_compras` passa a dizer que o pedido tem conta só quando a conta está NO PROJETO: a conta
-- desvinculada não é a que o projeto soma, e o pedido dela aparece como "ainda sem conta".
BEGIN;
SET LOCAL lock_timeout = '15s';

DO $dono$
BEGIN
  EXECUTE format($p$CREATE POLICY rls_projeto_owner_historico ON public.historico_de_lancamento FOR INSERT TO %I
    WITH CHECK (tipo = 'projeto_alterado')$p$, current_user);
END
$dono$;

-- desfazer:inicio
DO $desfazer$
DECLARE
  v_conta record;
BEGIN
  ALTER TABLE public.lancamentos DISABLE TRIGGER lancamentos_projeto_na_troca;
  FOR v_conta IN
    SELECT l.id, l.obra_id, o.nome AS projeto
      FROM public.lancamentos l
      JOIN public.obras o ON o.id = l.obra_id
     WHERE l.origem = 'pedido_de_compra' AND l.obra_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = l.pedido_de_compra_id AND m.tipo = 'entrada' AND m.origem = 'compra')
     ORDER BY l.numero
  LOOP
    UPDATE public.lancamentos SET obra_id = NULL WHERE id = v_conta.id;
    INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, dados, texto)
    VALUES (v_conta.id, 'projeto_alterado',
            jsonb_build_object('de', jsonb_build_object('id', v_conta.obra_id, 'nome', v_conta.projeto), 'para', NULL, 'motivo', 'entrada_no_estoque'),
            'O pedido desta conta deu entrada no estoque; a conta saiu do projeto para conferência.');
  END LOOP;
  ALTER TABLE public.lancamentos ENABLE TRIGGER lancamentos_projeto_na_troca;
END
$desfazer$;
-- desfazer:fim

DROP POLICY rls_projeto_owner_historico ON public.historico_de_lancamento;

-- Igual à da 20261129160000, mas a conta só vale quando é a do projeto (a desvinculada não é a que o projeto soma).
CREATE OR REPLACE FUNCTION plugga_security.centro_de_custo_compras(p_id uuid)
RETURNS TABLE(id uuid, numero integer, titulo text, etapa text, atendido_pelo_estoque boolean, faturado numeric, cotado numeric, orcado numeric, conta_numero integer, conta_cancelada boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $fn$
  SELECT p.id, p.numero, p.titulo, p.etapa::text,
         coalesce(p.origem_atendimento::text = 'estoque', false),
         p.valor_faturado, p.valor_cotado, p.valor_orcado,
         l.numero, (l.cancelado_em IS NOT NULL)
    FROM public.pedidos_de_compra p
    LEFT JOIN public.lancamentos l ON l.pedido_de_compra_id = p.id AND l.obra_id = p.obra_id
   WHERE (SELECT plugga_security.tem_tela(ARRAY['financeiro.centro-de-custo']))
     AND p.obra_id = p_id AND p.cancelado_em IS NULL
$fn$;

COMMIT;
