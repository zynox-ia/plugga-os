import { Prisma } from "@prisma/client";
import type { ValorDoEstoque } from "@plugga/shared";

import { diaEmManaus, fimDoDiaEmManaus } from "../compras/dias-uteis";

const DIA_MS = 86_400_000;

/**
 * O valor do estoque nas últimas 8 semanas, só de leitura. Parte do valor de
 * hoje (em estoque × custo médio dos itens ativos) e desfaz o efeito de cada
 * movimentação posterior ao dia: o livro guarda o saldo depois e o custo médio
 * de antes; na entrada, o custo de depois é a média ponderada com o da entrada.
 * Reserva e liberação não mudam o valor.
 */
export async function historicoDoValor(tx: Prisma.TransactionClient, empresa: string | null, agora: Date): Promise<ValorDoEstoque> {
  const pontos = Array.from({ length: 9 }, (_, i) => diaEmManaus(new Date(agora.getTime() - (8 - i) * 7 * DIA_MS)));
  const depoisDoPrimeiro = fimDoDiaEmManaus(pontos[0]!);
  const daEmpresa = empresa ? Prisma.sql`AND i.company_id = ${empresa}` : Prisma.empty;
  const [hoje, dias, maiores] = await Promise.all([
    tx.$queryRaw<{ valor: Prisma.Decimal }[]>`
      SELECT coalesce(sum(round(i.em_estoque * coalesce(i.custo_medio, 0), 2)), 0) AS valor
        FROM public.itens_de_estoque i WHERE i.ativo ${daEmpresa}`,
    tx.$queryRaw<{ dia: string; mudanca: Prisma.Decimal; entrou: Prisma.Decimal; saiu: Prisma.Decimal }[]>`
      WITH m AS (
        SELECT to_char(mv.data AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD') AS dia, mv.tipo::text AS tipo, mv.quantidade AS q,
               mv.custo_unitario AS entrada, mv.custo_medio_no_momento AS antes, mv.saldo_depois AS depois,
               mv.saldo_depois - CASE WHEN mv.tipo::text = 'saida' THEN -mv.quantidade ELSE mv.quantidade END AS saldo_antes
          FROM public.movimentacoes_de_estoque mv JOIN public.itens_de_estoque i ON i.id = mv.item_id
         WHERE i.ativo AND mv.tipo::text IN ('entrada', 'saida', 'ajuste') AND mv.data > ${depoisDoPrimeiro} ${daEmpresa}
      )
      SELECT dia,
             sum(depois * coalesce(CASE WHEN tipo <> 'entrada' THEN antes
                                        WHEN saldo_antes <= 0 OR antes IS NULL THEN entrada
                                        ELSE round((saldo_antes * antes + q * entrada) / (saldo_antes + q), 4) END, 0)
                 - saldo_antes * coalesce(antes, 0)) AS mudanca,
             coalesce(sum(q * entrada) FILTER (WHERE tipo = 'entrada'), 0) AS entrou,
             coalesce(sum(q * antes) FILTER (WHERE tipo = 'saida'), 0) AS saiu
        FROM m GROUP BY dia`,
    tx.$queryRaw<{ dia: string; nome: string; unidade: string; quantidade: Prisma.Decimal }[]>`
      SELECT to_char(mv.data AT TIME ZONE 'America/Manaus', 'YYYY-MM-DD') AS dia, i.nome, i.unidade, mv.quantidade
        FROM public.movimentacoes_de_estoque mv JOIN public.itens_de_estoque i ON i.id = mv.item_id
       WHERE i.ativo AND mv.tipo::text = 'entrada' AND mv.data > ${depoisDoPrimeiro} ${daEmpresa}
       ORDER BY mv.quantidade * coalesce(mv.custo_unitario, 0) DESC, mv.registrada_em DESC LIMIT 1`,
  ]);
  const zero = new Prisma.Decimal(0);
  const atual = new Prisma.Decimal(hoje[0]?.valor ?? 0);
  const somar = (campo: "entrou" | "saiu") => dias.reduce((soma, d) => soma.add(d[campo]), zero).toFixed(2);
  return {
    pontos: pontos.map((dia) => ({ dia, valor: dias.filter((d) => d.dia > dia).reduce((valor, d) => valor.sub(d.mudanca), atual).toFixed(2) })),
    entrou: somar("entrou"),
    saiu: somar("saiu"),
    maiorEntrada: maiores[0] ? { dia: maiores[0].dia, nome: maiores[0].nome, unidade: maiores[0].unidade, quantidade: maiores[0].quantidade.toFixed(3) } : null,
  };
}
