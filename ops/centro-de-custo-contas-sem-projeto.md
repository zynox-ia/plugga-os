# Centro de custo: contas da compra sem projeto (PLU-362)

Uma conta a pagar que nasceu de um pedido de compra **de projeto** normalmente herda o projeto do pedido e conta no
centro de custo dele. Na virada do vínculo (migrations `20261129130000`, `…190000` e `…200000`) algumas contas
antigas **ficam sem projeto de propósito**, para a equipe conferir. Esta nota diz como contar os casos **antes do deploy**,
como listá-los depois e como resolver à mão. Nada aqui é rotina da aplicação: a conta da compra é imutável no projeto,
então a correção é do dono do banco, com backup antes e com a decisão do Financeiro.

## Por que ficam sem projeto

| Motivo | O que aconteceu | O que o projeto mostra hoje |
|---|---|---|
| `entrada_no_estoque` | O pedido antigo de projeto deu **entrada no estoque**; a conta saiu do projeto para conferência. Se o mesmo material também está nas saídas do estoque para o projeto, conta e saída somariam duas vezes; **isso não está comprovado**, só se confirma conferindo caso a caso (a consulta pré-deploy abaixo conta os casos). | O material, pela saída do estoque. A conta **não** soma. |
| `projeto_de_outra_empresa` | O pedido é de uma empresa e o projeto dele, de outra (o pedido não tinha amarra de empresa). A conta, que tem, não pode ir para esse projeto. | Nada da conta. |
| `sem_projeto` | Outro motivo: conta que o vínculo ainda não alcançou. | Nada da conta. |

O pedido continua no projeto (aparece em "Compras do projeto" como "ainda sem conta"); só a conta saiu. As contas
desfeitas por `entrada_no_estoque` têm um item na linha do tempo ("Projeto retirado: …", com o texto "O pedido desta conta
deu entrada no estoque; a conta saiu do projeto para conferência.").

## Antes do deploy: a consulta de leitura (contagem e lista)

Serve para saber **quantos casos** o deploy vai produzir, antes de aplicar as migrations. É **só de leitura** e só roda na
produção com a autorização do André, no momento do deploy; esta nota não executa nada. Se as duas contagens derem **zero**,
nada muda e o deploy segue. Se der mais que zero, o André decide **antes** de aplicar.

Ela usa só colunas que já existem antes das migrations do Centro de custo (a coluna `lancamentos.obra_id` ainda não existe),
e roda numa transação somente leitura:

```sql
BEGIN READ ONLY;

-- 1. Contagem. Dois grupos que o deploy trata:
--    (a) contas de pedido de projeto cujo pedido deu entrada por compra no estoque (a conta SAIRÁ do projeto, motivo entrada_no_estoque);
--    (b) contas de pedido cujo projeto é de OUTRA empresa da conta (a conta FICA sem projeto, motivo projeto_de_outra_empresa).
SELECT
  count(*) FILTER (WHERE entrada_no_estoque)                                   AS a_com_entrada_no_estoque,
  count(*) FILTER (WHERE entrada_no_estoque AND saida_do_mesmo_item_para_o_projeto) AS a_com_entrada_e_saida_do_mesmo_item_para_o_projeto,
  count(*) FILTER (WHERE projeto_de_outra_empresa AND NOT entrada_no_estoque)  AS b_projeto_de_outra_empresa
FROM (
  SELECT
    EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m
             WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') AS entrada_no_estoque,
    EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m
              JOIN public.movimentacoes_de_estoque s ON s.item_id = m.item_id AND s.tipo = 'saida' AND s.obra_id = p.obra_id
             WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') AS saida_do_mesmo_item_para_o_projeto,
    o.company_id <> l.company_id AS projeto_de_outra_empresa
  FROM public.lancamentos l
  JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
  JOIN public.obras o ON o.id = p.obra_id
  WHERE l.origem = 'pedido_de_compra' AND p.destino = 'obra'
) x;

-- 2. A lista, uma linha por conta, para a equipe conferir (só as que o deploy vai tratar).
SELECT l.numero AS conta, p.numero AS pedido, l.company_id AS empresa_da_conta, o.nome AS projeto, o.company_id AS empresa_do_projeto,
       l.valor, l.cancelado_em IS NOT NULL AS cancelada,
       EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') AS entrada_no_estoque,
       o.company_id <> l.company_id AS projeto_de_outra_empresa
  FROM public.lancamentos l
  JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
  JOIN public.obras o ON o.id = p.obra_id
 WHERE l.origem = 'pedido_de_compra' AND p.destino = 'obra'
   AND (o.company_id <> l.company_id
        OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra'))
 ORDER BY l.numero;

ROLLBACK;
```

Como ler: `a_com_entrada_no_estoque` é quantas contas sairão do projeto; `a_com_entrada_e_saida_do_mesmo_item_para_o_projeto` é o
subconjunto em que o mesmo item do pedido também saiu do estoque para o mesmo projeto (onde a dupla contagem é plausível);
`b_projeto_de_outra_empresa` é quantas ficarão sem projeto por empresa diferente (o backfill não as liga).

## Como listar (depois do deploy)

Pela aplicação (sessão de quem tem a tela **Contas a pagar**; quem tem só o Centro de custo não lê esta lista, porque ela mostra
conta fora de qualquer projeto), a função devolve uma linha por conta:

```sql
SELECT * FROM plugga_security.contas_da_compra_sem_projeto();
```

Pelo `psql` do dono do banco (sem sessão a função não devolve nada, porque confere a tela), a mesma lista:

```sql
SELECT l.numero AS conta, p.numero AS pedido, l.company_id AS empresa, o.nome AS projeto, o.company_id AS empresa_do_projeto, l.valor,
       l.cancelado_em IS NOT NULL AS cancelada,
       CASE WHEN EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m WHERE m.pedido_id = p.id AND m.tipo = 'entrada' AND m.origem = 'compra') THEN 'entrada_no_estoque'
            WHEN o.company_id <> l.company_id THEN 'projeto_de_outra_empresa' ELSE 'sem_projeto' END AS motivo
  FROM public.lancamentos l
  JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
  JOIN public.obras o ON o.id = p.obra_id
 WHERE l.origem = 'pedido_de_compra' AND l.obra_id IS NULL
 ORDER BY l.numero;
```

## Como resolver uma conta

1. **`entrada_no_estoque`**: confira se o que o projeto recebeu do estoque cobre o que a conta pagou. Se a saída do estoque já
   representa o material, deixe como está (é o normal). Vincular a conta de volta só se a equipe decidir que ela deve contar
   no projeto: se o material desse pedido já está nas saídas do estoque do projeto, passa a contar duas vezes. Decida
   com o Financeiro antes.
2. **`projeto_de_outra_empresa`**: descubra o projeto certo **da empresa da conta** e vincule a conta a ele; se o pedido
   também está errado, corrija o `obra_id` do pedido.

### Como vincular: UMA transação, com o par conferido e o motivo registrado

Quando a conta **e** o pedido mudam, as duas trocas vão **numa transação só**: se uma falhar, nenhuma vale. O roteiro, no
`psql` do dono do banco, com backup antes, é este (troque os valores entre `<…>`):

```sql
BEGIN;
SET LOCAL lock_timeout = '15s';

-- 1. Trava o par e CONFERE antes de mudar qualquer coisa. Tem de voltar EXATAMENTE 1 linha, com
--    conta_sem_projeto = true, empresa_da_conta = empresa_do_projeto e o pedido sendo o da conta.
--    Qualquer coisa diferente: ROLLBACK e investigue.
SELECT l.id AS conta, p.id AS pedido, l.company_id AS empresa_da_conta, o.company_id AS empresa_do_projeto,
       l.obra_id IS NULL AS conta_sem_projeto, p.obra_id AS projeto_atual_do_pedido
  FROM public.lancamentos l
  JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
  JOIN public.obras o ON o.id = '<id do projeto, da mesma empresa da conta>'
 WHERE l.id = '<id da conta>' AND p.id = '<id do pedido>' AND l.origem = 'pedido_de_compra'
   FOR UPDATE OF l, p;

-- 2. Libera, só nesta transação, o que a aplicação nunca permite: os dois gatilhos de imutabilidade e o INSERT do dono
--    na linha do tempo (o dono também está sujeito às políticas).
ALTER TABLE public.lancamentos DISABLE TRIGGER lancamentos_projeto_na_troca;
ALTER TABLE public.pedidos_de_compra DISABLE TRIGGER pedidos_de_compra_destino_com_conta;
CREATE POLICY rls_projeto_owner_historico ON public.historico_de_lancamento FOR INSERT TO CURRENT_USER
  WITH CHECK (tipo = 'projeto_alterado');

-- 3. As trocas (omita a do pedido se só a conta precisa mudar).
UPDATE public.pedidos_de_compra SET destino = 'obra', obra_id = '<id do projeto>' WHERE id = '<id do pedido>';
UPDATE public.lancamentos SET obra_id = '<id do projeto>' WHERE id = '<id da conta>' AND origem = 'pedido_de_compra' AND obra_id IS NULL;

-- 4. O motivo, na linha do tempo da conta (quem decidiu e por quê, em texto claro).
INSERT INTO public.historico_de_lancamento (lancamento_id, tipo, dados, texto)
VALUES ('<id da conta>', 'projeto_alterado',
        jsonb_build_object('de', NULL, 'para', jsonb_build_object('id', '<id do projeto>', 'nome', '<nome do projeto>'), 'motivo', 'correcao_manual'),
        '<motivo: ex. "Vinculada ao projeto X por decisão do Financeiro em dd/mm/aaaa: o pedido era do projeto certo, da mesma empresa">');

-- 5. Desfaz a liberação (tudo ainda dentro da transação).
DROP POLICY rls_projeto_owner_historico ON public.historico_de_lancamento;
ALTER TABLE public.lancamentos ENABLE TRIGGER lancamentos_projeto_na_troca;
ALTER TABLE public.pedidos_de_compra ENABLE TRIGGER pedidos_de_compra_destino_com_conta;

-- 6. VERIFICAÇÃO ANTES DO COMMIT. Os três resultados abaixo têm de estar certos; se algum não estiver, ROLLBACK.
--    (a) os dois gatilhos de volta, ligados ('O'):
SELECT tgname, tgenabled FROM pg_trigger
 WHERE tgname IN ('lancamentos_projeto_na_troca', 'pedidos_de_compra_destino_com_conta');           -- 2 linhas, ambas 'O'
--    (b) o par coerente: a conta e o pedido no mesmo projeto, e o projeto da empresa da conta -> par_coerente = true
SELECT l.obra_id = p.obra_id AND o.company_id = l.company_id AS par_coerente
  FROM public.lancamentos l JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id JOIN public.obras o ON o.id = l.obra_id
 WHERE l.id = '<id da conta>';
--    (c) o motivo gravado, uma vez, e a política temporária removida:
SELECT count(*) AS itens_do_motivo FROM public.historico_de_lancamento WHERE lancamento_id = '<id da conta>' AND tipo = 'projeto_alterado' AND texto IS NOT NULL;
SELECT count(*) AS politica_restante FROM pg_policies WHERE policyname = 'rls_projeto_owner_historico';   -- 0

COMMIT;   -- só se a verificação do passo 6 estiver certa; senão, ROLLBACK;
```

Se só a conta precisa mudar (o pedido já está no projeto certo), é o mesmo roteiro sem a troca do pedido no passo 3; o
gatilho do pedido pode ficar ligado (omita a linha do `DISABLE`/`ENABLE` dele).

Depois do `COMMIT`, confira de novo, fora da transação:
`SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN ('lancamentos_projeto_na_troca', 'pedidos_de_compra_destino_com_conta')`
(os dois `O`) e a ficha da conta no Financeiro (a linha do tempo mostra "Projeto vinculado: …").
