import {
  relatorioSalvoSchema,
  type DefinicaoDoRelatorio,
  type EspecieDeRelatorio,
  type FiltrosDoRelatorio,
  type PeriodoDoRelatorio,
  type RelatorioSalvo,
  type ResumoDoRelatorio,
} from "@plugga/shared";

/**
 * Regras puras dos relatórios e modelos da equipe do Financeiro (PLU-360, R4): como a definição vira as colunas da
 * tabela e volta, e o que mudou numa edição (os nomes dos campos, para a auditoria). Sem banco, sem Nest.
 */

/** A linha da tabela `relatorios_do_financeiro`, com as datas como o Prisma as entrega. */
export type LinhaDoRelatorioSalvo = {
  id: string;
  criadoPorId: string;
  especie: string;
  nome: string;
  modelo: string;
  filtros: unknown;
  atalho: string | null;
  de: Date | null;
  ate: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** O período como o banco o guarda: o atalho OU as duas datas (o CHECK da tabela garante que nunca os dois). */
export type ColunasDoPeriodo = { atalho: string | null; de: Date | null; ate: Date | null };

/** O dia do calendário (`AAAA-MM-DD`) como uma data à meia-noite UTC: o que a coluna `date` guarda, sem fuso. */
export const dataDoDia = (dia: string): Date => new Date(`${dia}T00:00:00.000Z`);
const diaDaData = (data: Date): string => data.toISOString().slice(0, 10);

export function periodoParaColunas(periodo: PeriodoDoRelatorio): ColunasDoPeriodo {
  return "atalho" in periodo
    ? { atalho: periodo.atalho, de: null, ate: null }
    : { atalho: null, de: dataDoDia(periodo.de), ate: dataDoDia(periodo.ate) };
}

/** O contrato aceita `atalho` ou `de`/`ate` na entrada; aqui os monta a partir das colunas (o schema do shared confere o XOR). */
const periodoDeEntrada = (linha: Pick<LinhaDoRelatorioSalvo, "atalho" | "de" | "ate">) =>
  linha.atalho !== null ? { atalho: linha.atalho } : { de: linha.de ? diaDaData(linha.de) : undefined, ate: linha.ate ? diaDaData(linha.ate) : undefined };

/**
 * A linha da tabela como o contrato a devolve, com o nome do autor. O schema do shared confere a definição de novo
 * (modelo, filtros do modelo, período): uma linha que o contrato recusa não sai da API.
 */
export function paraRelatorioSalvo(linha: LinhaDoRelatorioSalvo, nomeDoAutor: string): RelatorioSalvo {
  return relatorioSalvoSchema.parse({
    id: linha.id,
    especie: linha.especie,
    nome: linha.nome,
    modelo: linha.modelo,
    filtros: linha.filtros ?? {},
    periodo: periodoDeEntrada(linha),
    autor: { id: linha.criadoPorId, nome: nomeDoAutor },
    createdAt: linha.createdAt.toISOString(),
    updatedAt: linha.updatedAt.toISOString(),
  });
}

/** Os campos da tabela que uma definição escreve (criar e editar). O Prisma recebe os filtros como JSON. */
export function colunasDaDefinicao(definicao: DefinicaoDoRelatorio, nome: string) {
  return { nome, modelo: definicao.modelo, filtros: definicao.filtros as Record<string, unknown>, ...periodoParaColunas(definicao.periodo) };
}

/** Igualdade estrutural de dois JSON (a ordem das chaves e dos itens da lista não muda o relatório: as listas são conjuntos). */
function mesmoValor(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    const ordenar = (lista: unknown[]) => lista.map((item) => JSON.stringify(item)).sort();
    const [x, y] = [ordenar(a), ordenar(b)];
    return x.every((item, i) => item === y[i]);
  }
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const [chavesA, chavesB] = [Object.keys(a), Object.keys(b)];
    return chavesA.length === chavesB.length && chavesA.every((chave) => chave in b && mesmoValor((a as Record<string, unknown>)[chave], (b as Record<string, unknown>)[chave]));
  }
  return a === b;
}

/** O nome dos filtros que mudaram entre duas definições (só nomes de campo, nunca valores: vai para a auditoria). */
function filtrosAlterados(antes: FiltrosDoRelatorio, depois: FiltrosDoRelatorio): string[] {
  const chaves = new Set([...Object.keys(antes), ...Object.keys(depois)]);
  return [...chaves].filter((chave) => !mesmoValor((antes as Record<string, unknown>)[chave], (depois as Record<string, unknown>)[chave])).sort();
}

/**
 * Os campos que uma edição mudou, para o evento `financeiro.relatorio.updated`: `nome`, `modelo`, `periodo` e
 * `filtros.<campo>`. Só nomes de campos.
 */
export function camposAlterados(antes: RelatorioSalvo, depois: { nome: string } & DefinicaoDoRelatorio): string[] {
  const campos: string[] = [];
  if (antes.nome !== depois.nome) campos.push("nome");
  if (antes.modelo !== depois.modelo) campos.push("modelo");
  if (!mesmoValor(antes.periodo, depois.periodo)) campos.push("periodo");
  for (const filtro of filtrosAlterados(antes.filtros, depois.filtros)) campos.push(`filtros.${filtro}`);
  return campos;
}

/** O payload do evento de criação e de exclusão: a espécie e o modelo, nunca o nome nem os filtros. */
export const payloadDoRelatorio = (relatorio: { especie: EspecieDeRelatorio; modelo: string }) => ({ especie: relatorio.especie, modelo: relatorio.modelo });

/** O resumo que não pôde ser calculado: o motivo, legível, que o card daquele relatório mostra. */
export type ErroDoResumo = { erro: string };

/**
 * A porta do resumo de cada relatório da lista (PLU-360, R3a/R4): o motor dos relatórios a implementa. Recebe as
 * definições e o dia de hoje em Manaus (o atalho do período se resolve contra ele) e devolve **um resultado por
 * definição, na mesma ordem**, calculado na sessão de quem lê (o motor roda em `comContexto`). Um relatório que não
 * pode ser resumido (teto de janelas, falha do banco) devolve `{ erro }` no lugar do seu resumo, sem derrubar os outros.
 */
export interface ResumidorDeRelatorios {
  resumir(definicoes: readonly DefinicaoDoRelatorio[], hoje: string): Promise<readonly (ResumoDoRelatorio | ErroDoResumo)[]>;
}

/** O token de injeção do `ResumidorDeRelatorios`. */
export const RESUMIDOR_DE_RELATORIOS = Symbol("RESUMIDOR_DE_RELATORIOS");
