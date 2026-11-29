import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey, NaturezaDeCategoria, SituacaoDoRelatorio, TipoDeCategoria, TipoDeLancamento } from "@plugga/shared";
import { companyKeys, LIMITE_DAS_OPCOES_DO_RELATORIO, LIMITE_DOS_LANCAMENTOS_DO_RELATORIO, PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS } from "@plugga/shared";

import { PrismaService } from "../prisma/prisma.service";
import type { CategoriaDoCadastro, LancamentoDoMotor, LinhaDoMotor, OpcaoDoMotor, ParametrosDoMotor } from "./relatorios.rules";

/**
 * A leitura do motor dos Relatórios (PLU-360, R3a). Só SELECT, na transação de quem pede (`comContexto`), e só por
 * funções SECURITY DEFINER de leitura (`plugga_security.relatorio_*`): a tela `financeiro.relatorios` não tem política
 * de SELECT em tabela nenhuma (as políticas das tabelas filhas decidem pela visibilidade da linha-mãe, e abri-la ali
 * daria à tela leitura e escrita em anexos, histórico, UCs e fila do OMIE; é o S1 do Centro de custo). Cada função
 * confere a tela dentro dela e devolve só a projeção do relatório; sem a tela, as linhas voltam vazias.
 *
 * Nada do usuário vira SQL: tudo vai por parâmetro (`= ANY(...)` nas listas), e a dimensão do agrupamento e a base de
 * data são ramos fixos dentro das funções.
 */

type Cliente = Prisma.TransactionClient;
export type ListaDeOpcoes = "fornecedores" | "clientes" | "projetos" | "contas";

/** O que o card mostra quando o banco recusa o resumo de um relatório (o motivo técnico fica no log). */
export const ERRO_DO_BANCO_NO_RESUMO = "Não foi possível calcular o resumo deste relatório agora. Abra o relatório para ver o detalhe.";

/** As empresas do Plugga OS: o relatório só fala das duas; uma linha de outro identificador (de um banco compartilhado) não entra. */
const daEmpresaConhecida = <T extends { empresa: string | null }>(linhas: readonly T[]): T[] =>
  linhas.filter((l) => l.empresa === null || (companyKeys as readonly string[]).includes(l.empresa));

const decimal = (valor: Prisma.Decimal | string | number | null): Prisma.Decimal => new Prisma.Decimal(valor ?? 0);

/** Os 20 primeiros argumentos das funções do resultado e da lista da linha: os mesmos, na mesma ordem (a janela é nula fora do agrupamento por período). */
function argumentos(p: ParametrosDoMotor): Prisma.Sql {
  return Prisma.sql`${[...p.lados]}::text[], ${[...p.empresas]}::text[], ${p.base}::text, ${p.desde}::timestamptz, ${p.antes}::timestamptz,
    ${p.mesDe}::text, ${p.mesAte}::text, ${p.inicioDeHoje}::timestamptz, ${p.situacao}::text, ${p.agrupamento}::text,
    ${[...p.grupos]}::text[], ${[...p.categorias]}::text[], ${[...p.clientes]}::uuid[], ${[...p.fornecedores]}::uuid[], ${[...p.projetos]}::uuid[], ${[...p.contas]}::uuid[],
    ${p.natureza}::text, ${p.soComProjeto}::boolean, ${p.soPendentes}::boolean, ${p.janela}::text`;
}

/** Os agregados por lado, grupo da dimensão e categoria. */
export async function somasDoMotor(tx: Cliente, p: ParametrosDoMotor): Promise<LinhaDoMotor[]> {
  if (p.vazio || p.lados.length === 0) return [];
  const linhas = await tx.$queryRaw<
    { lado: TipoDeLancamento; dimId: string | null; dimNome: string | null; dimChave: string | null; catCodigo: string | null; catNome: string | null; catGrupoNome: string | null; catNatureza: NaturezaDeCategoria | null;
      total: Prisma.Decimal; realizado: Prisma.Decimal; quantidade: number }[]
  >`
    SELECT lado, dim_id AS "dimId", dim_nome AS "dimNome", dim_chave AS "dimChave", cat_codigo AS "catCodigo", cat_nome AS "catNome", cat_grupo_nome AS "catGrupoNome",
           cat_natureza AS "catNatureza", total, realizado, quantidade
      FROM plugga_security.relatorio_resultado(${argumentos(p)})`;
  return linhas.map((l) => ({ ...l, total: decimal(l.total), realizado: decimal(l.realizado) }));
}

/** O plano de categorias das empresas pedidas (as ativas e as inativas com movimento). */
export async function cadastroDoPlano(tx: Cliente, empresas: readonly CompanyKey[]): Promise<CategoriaDoCadastro[]> {
  const linhas = await tx.$queryRaw<{ empresa: CompanyKey; codigo: string; nome: string; tipo: TipoDeCategoria; natureza: NaturezaDeCategoria; grupoCodigo: string; grupoNome: string; ativa: boolean }[]>`
    SELECT empresa, codigo, nome, tipo, natureza, grupo_codigo AS "grupoCodigo", grupo_nome AS "grupoNome", ativa
      FROM plugga_security.relatorio_plano(${[...empresas]}::text[])`;
  return daEmpresaConhecida(linhas);
}

/** Os lançamentos de uma linha (até 500) com o total e a soma de todos. */
export async function lancamentosDoMotor(tx: Cliente, p: ParametrosDoMotor, chaveDoGrupo: string, chaveDaLinha: string): Promise<LancamentoDoMotor[]> {
  if (p.vazio || p.lados.length === 0) return [];
  const linhas = await tx.$queryRaw<
    { id: string; tipo: TipoDeLancamento; numero: number; empresa: CompanyKey; descricao: string; favorecido: string | null; situacao: SituacaoDoRelatorio;
      dia: string; vencimento: string; liquidadoEm: string | null; valor: Prisma.Decimal; total: bigint; soma: Prisma.Decimal }[]
  >`
    SELECT id, tipo, numero, empresa, descricao, favorecido, situacao, dia, vencimento, liquidado_em AS "liquidadoEm", valor, total, soma
      FROM plugga_security.relatorio_lancamentos(${argumentos(p)}, ${chaveDoGrupo}::text, ${chaveDaLinha}::text, ${LIMITE_DOS_LANCAMENTOS_DO_RELATORIO}::integer)`;
  return linhas.map((l) => ({ ...l, valor: decimal(l.valor), total: Number(l.total), soma: decimal(l.soma) }));
}

/** Uma lista dos filtros: só quem tem movimento, pelo nome, com a busca e o teto de 500. */
export async function opcoesDaLista(tx: Cliente, lista: ListaDeOpcoes, empresas: readonly CompanyKey[], termo: string | null): Promise<OpcaoDoMotor[]> {
  const linhas = await tx.$queryRaw<OpcaoDoMotor[]>`
    SELECT id, nome, empresa, total
      FROM plugga_security.relatorio_opcoes(${lista}::text, ${[...empresas]}::text[], ${termo}::text, ${LIMITE_DAS_OPCOES_DO_RELATORIO}::integer)`;
  return daEmpresaConhecida(linhas);
}

/** Os itens de um conjunto de ids (nome e empresa), só os que a lista de opções mostraria; sem o teto de 500. */
export async function opcoesPorIds(tx: Cliente, lista: ListaDeOpcoes, ids: readonly string[]): Promise<OpcaoDoMotor[]> {
  const linhas = await tx.$queryRaw<OpcaoDoMotor[]>`
    SELECT id, nome, empresa, total
      FROM plugga_security.relatorio_opcoes_por_ids(${lista}::text, ${[...ids]}::uuid[])`;
  return daEmpresaConhecida(linhas);
}

/** Quantos lotes de resumos correm juntos (cada um na sua conexão do pool). */
export const LOTES_SIMULTANEOS = 3;
/** Quantos resumos da lista cada transação carrega: a folga até o tempo limite dela vale até ~500 ms por resumo. */
export const RESUMOS_POR_TRANSACAO = 10;

@Injectable()
export class PrismaRelatoriosRepository {
  private readonly log = new Logger(PrismaRelatoriosRepository.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** O relatório: os agregados e o plano de categorias, na mesma transação (um retrato só). */
  resultado(p: ParametrosDoMotor): Promise<{ linhas: LinhaDoMotor[]; cadastro: CategoriaDoCadastro[] }> {
    return this.prisma.comContexto(async (tx) => ({ linhas: await somasDoMotor(tx, p), cadastro: await cadastroDoPlano(tx, p.empresas) }));
  }

  /**
   * Só os agregados de vários relatórios (o resumo dos cards da lista), na ordem das definições. Vão em lotes de
   * `RESUMOS_POR_TRANSACAO`, cada lote numa transação curta: 200 resumos numa transação só estouravam o tempo limite dela
   * (5 s) a partir de ~20 mil lançamentos (medido: 200 resumos = 4,6 s com 20 mil). Dentro de um lote, cada um roda num
   * SAVEPOINT: se o banco recusar um deles, a transação desfaz só aquele e segue com os outros (sem o savepoint, o Postgres
   * abortaria a transação inteira).
   */
  async somasDeVarios(ps: readonly ParametrosDoMotor[], prazoTotalMs = PRAZO_TOTAL_DO_RESUMO_DA_LISTA_MS): Promise<(LinhaDoMotor[] | { erro: string })[]> {
    const lotes: (readonly ParametrosDoMotor[])[] = [];
    for (let inicio = 0; inicio < ps.length; inicio += RESUMOS_POR_TRANSACAO) lotes.push(ps.slice(inicio, inicio + RESUMOS_POR_TRANSACAO));
    const somas: (LinhaDoMotor[] | { erro: string })[][] = lotes.map(() => []);
    // Os lotes são independentes: até `LOTES_SIMULTANEOS` correm juntos, cada um na própria conexão. Dentro de uma transação
    // externa (que `comContexto` reaproveita) eles correm um de cada vez, porque uma transação só atende uma consulta por vez.
    const simultaneos = this.prisma.dentroDeTransacao() ? 1 : LOTES_SIMULTANEOS;
    let proximo = 0;
    // O prazo é da lista toda, e não de cada lote: cabe no tempo máximo da leitura da web. O lote que perde a transação, a conexão
    // ou o prazo vira erro só nos cards dele; os outros lotes seguem.
    const limite = Date.now() + prazoTotalMs;
    await Promise.all(Array.from({ length: Math.min(simultaneos, lotes.length) }, async () => {
      while (proximo < lotes.length) {
        const i = proximo++;
        const lote = lotes[i]!;
        const restante = limite - Date.now();
        if (restante <= 0) {
          somas[i] = lote.map(() => ({ erro: ERRO_DO_BANCO_NO_RESUMO }));
          continue;
        }
        try {
          // O prazo da transação do lote é o que resta do prazo da lista (o padrão do Prisma é 5 s; um lote leva ~1 s). Dentro de
          // uma transação externa as opções pertencem a ela.
          somas[i] = await this.prisma.comContexto((tx) => this.somasDoLote(tx, lote), simultaneos > 1 ? { timeout: restante } : undefined);
        } catch (erro) {
          this.log.warn(`um lote de ${lote.length} resumos falhou no banco: ${erro instanceof Error ? erro.name : "erro"}`);
          somas[i] = lote.map(() => ({ erro: ERRO_DO_BANCO_NO_RESUMO }));
        }
      }
    }));
    return somas.flat();
  }

  private async somasDoLote(tx: Cliente, lote: readonly ParametrosDoMotor[]): Promise<(LinhaDoMotor[] | { erro: string })[]> {
    const somas: (LinhaDoMotor[] | { erro: string })[] = [];
    for (const p of lote) {
      await tx.$executeRaw`SAVEPOINT resumo_do_relatorio`;
      try {
        somas.push(await somasDoMotor(tx, p));
        await tx.$executeRaw`RELEASE SAVEPOINT resumo_do_relatorio`;
      } catch (erro) {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT resumo_do_relatorio`;
        await tx.$executeRaw`RELEASE SAVEPOINT resumo_do_relatorio`;
        this.log.warn(`o resumo de um relatório falhou no banco: ${erro instanceof Error ? erro.name : "erro"}`);
        somas.push({ erro: ERRO_DO_BANCO_NO_RESUMO });
      }
    }
    return somas;
  }

  lancamentos(p: ParametrosDoMotor, chaveDoGrupo: string, chaveDaLinha: string): Promise<LancamentoDoMotor[]> {
    return this.prisma.comContexto((tx) => lancamentosDoMotor(tx, p, chaveDoGrupo, chaveDaLinha));
  }

  /** Os itens dos ids pedidos, nas quatro listas, sem o plano: o modal de edição os conhece pelo nome e pela empresa. */
  opcoesDosIds(ids: readonly string[]): Promise<{ fornecedores: OpcaoDoMotor[]; clientes: OpcaoDoMotor[]; projetos: OpcaoDoMotor[]; contas: OpcaoDoMotor[] }> {
    return this.prisma.comContexto(async (tx) => ({
      fornecedores: await opcoesPorIds(tx, "fornecedores", ids),
      clientes: await opcoesPorIds(tx, "clientes", ids),
      projetos: await opcoesPorIds(tx, "projetos", ids),
      contas: await opcoesPorIds(tx, "contas", ids),
    }));
  }

  opcoes(empresas: readonly CompanyKey[], termo: string | null): Promise<{ plano: CategoriaDoCadastro[]; fornecedores: OpcaoDoMotor[]; clientes: OpcaoDoMotor[]; projetos: OpcaoDoMotor[]; contas: OpcaoDoMotor[] }> {
    return this.prisma.comContexto(async (tx) => ({
      plano: await cadastroDoPlano(tx, empresas),
      fornecedores: await opcoesDaLista(tx, "fornecedores", empresas, termo),
      clientes: await opcoesDaLista(tx, "clientes", empresas, termo),
      projetos: await opcoesDaLista(tx, "projetos", empresas, termo),
      contas: await opcoesDaLista(tx, "contas", empresas, termo),
    }));
  }
}
