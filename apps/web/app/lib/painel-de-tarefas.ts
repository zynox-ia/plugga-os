import { colunaDoQuadroDeTarefas, diaDaSemanaDe, somarDias, type ColunaDoQuadroDeTarefas, type OcorrenciaDeTarefa } from "@plugga/shared";
import { hrefDoAtalhoDeLancamentos } from "./lancamentos-tela.ts";
import { diaPorExtenso, prazoPorExtenso } from "./visao-geral-do-financeiro.ts";

/**
 * Regras de apresentação da tela de Tarefas do Financeiro (Figma 01E a 01G): próxima tarefa e contagem, equipe de hoje, a linha do tempo
 * por pessoa, as quatro colunas do quadro e a seleção. Funções puras; o relógio entra como parâmetro.
 */

const NOMES_DA_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;
const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;

/** "Segunda, 21 de dezembro". */
export function tituloDoDia(dia: string): string {
  const nome = NOMES_DA_SEMANA[diaDaSemanaDe(dia)]!;
  return `${nome.charAt(0).toLocaleUpperCase("pt-BR")}${nome.slice(1)}, ${diaPorExtenso(dia)}`;
}

/** "9 para fazer · 2 concluídas". */
export function resumoDoDia(paraFazer: number, concluidas: number): string {
  return `${paraFazer} para fazer · ${concluidas} ${concluidas === 1 ? "concluída" : "concluídas"}`;
}

export const ehConcluida = (o: Pick<OcorrenciaDeTarefa, "situacao">): boolean => o.situacao === "concluida";
export const quadroDe = (o: Pick<OcorrenciaDeTarefa, "situacao" | "checklistFeito">): ColunaDoQuadroDeTarefas => colunaDoQuadroDeTarefas(o);

// ---------------------------------------------------------------- próxima tarefa

/** O que vem agora: a pendente de hoje de prazo mais cedo que ainda não passou; sem nenhuma, a de prazo mais cedo entre as de hoje. */
export function proximaTarefa<T extends Pick<OcorrenciaDeTarefa, "dia" | "situacao" | "prazoEm">>(itens: readonly T[], hoje: string, agora: Date): T | null {
  const doDia = itens.filter((o) => o.dia === hoje && o.situacao !== "concluida").sort((a, b) => Date.parse(a.prazoEm) - Date.parse(b.prazoEm));
  return doDia.find((o) => Date.parse(o.prazoEm) >= agora.getTime()) ?? doDia[0] ?? null;
}

/** "2h10", "45 min", "agora" ou, passado o prazo, "atrasada". */
export function contagemRegressiva(prazoEm: string, agora: Date): string {
  const minutos = Math.floor((Date.parse(prazoEm) - agora.getTime()) / 60_000);
  if (minutos < 0) return "atrasada";
  if (minutos === 0) return "agora";
  if (minutos < 60) return `${minutos} min`;
  return `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, "0")}`;
}

/** O quanto da janela (do início do dia de trabalho até o prazo) já passou, de 0 a 1, para o anel da contagem. */
export function fracaoQuePassou(prazoEm: string, agora: Date, inicioDaJanela: Date): number {
  const total = Date.parse(prazoEm) - inicioDaJanela.getTime();
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, (agora.getTime() - inicioDaJanela.getTime()) / total));
}

// ---------------------------------------------------------------- equipe de hoje

export type PessoaDaEquipe = { id: string; nome: string; feitas: number; total: number };

/** Por pessoa (a que deu nome à ocorrência): quantas das de hoje estão feitas. Só entram as pessoas com tarefa hoje, na ordem da lista de pessoas. */
export function equipeDeHoje(itens: readonly Pick<OcorrenciaDeTarefa, "dia" | "situacao" | "responsavel">[], hoje: string, pessoas: readonly { id: string; nome: string }[]): PessoaDaEquipe[] {
  const deHoje = itens.filter((o) => o.dia === hoje);
  const nomes = new Map<string, string>([...pessoas.map((p) => [p.id, p.nome] as const), ...deHoje.map((o) => [o.responsavel.id, o.responsavel.nome] as const)]);
  const ordem = [...pessoas.map((p) => p.id), ...deHoje.map((o) => o.responsavel.id)].filter((id, i, todos) => todos.indexOf(id) === i);
  return ordem
    .map((id) => ({ id, nome: nomes.get(id)!, feitas: deHoje.filter((o) => o.responsavel.id === id && o.situacao === "concluida").length, total: deHoje.filter((o) => o.responsavel.id === id).length }))
    .filter((p) => p.total > 0);
}

// ---------------------------------------------------------------- faixa de dias

export type DiaDaFaixa = { dia: string; semana: string; numero: string; quantidade: number; pontos: number };

/** Segunda a sexta da semana de `dia` (sábado e domingo entram só se tiverem tarefa), com os pontos de quantidade de cada dia. */
export function faixaDaSemana(dia: string, itens: readonly Pick<OcorrenciaDeTarefa, "dia">[]): DiaDaFaixa[] {
  const recuo = (diaDaSemanaDe(dia) + 6) % 7;
  const segunda = somarDias(dia, -recuo);
  const dias = [0, 1, 2, 3, 4, 5, 6].map((n) => somarDias(segunda, n));
  return dias
    .map((d) => ({ dia: d, quantidade: itens.filter((o) => o.dia === d).length }))
    .filter((d, i) => i < 5 || d.quantidade > 0)
    .map((d) => ({ dia: d.dia, semana: SEMANA_CURTA[diaDaSemanaDe(d.dia)]!, numero: String(Number(d.dia.slice(8, 10))), quantidade: d.quantidade, pontos: d.quantidade === 0 ? 0 : Math.min(4, Math.ceil(d.quantidade / 3)) }));
}

// ---------------------------------------------------------------- linha do tempo

/** A escala fixa da linha do tempo: do começo ao fim do expediente, com marcas de 2 em 2 horas. Tarefa fora dela fica encostada na borda. */
export const ESCALA_DO_DIA = { inicio: 6, fim: 20, marcas: [6, 8, 10, 12, 14, 16, 18, 20] as readonly number[] } as const;

/** "14:30" → 14,5. */
export const horaEmDecimal = (relogio: string): number => Number(relogio.slice(0, 2)) + Number(relogio.slice(3, 5)) / 60;

export type GrupoNaLinha = { ids: string[]; esquerda: number; hora: number };

/**
 * Os cartões da linha de uma pessoa: cada tarefa começa na hora dela (presa às bordas da escala fixa) e a linha nunca cresce na vertical.
 * As que se sobrepõem (ou ficam coladas, a menos de `folga`) viram um grupo só, que mostra a hora da primeira.
 */
export function agruparNaLinha(
  cartoes: readonly { id: string; hora: number }[],
  { largura, larguraDoCartao, folga }: { largura: number; larguraDoCartao: number; folga: number },
): GrupoNaLinha[] {
  const horasNaEscala = ESCALA_DO_DIA.fim - ESCALA_DO_DIA.inicio;
  const maximo = Math.max(0, largura - larguraDoCartao);
  const grupos: GrupoNaLinha[] = [];
  for (const c of [...cartoes].sort((x, y) => x.hora - y.hora || x.id.localeCompare(y.id))) {
    const esquerda = Math.min(Math.max(((c.hora - ESCALA_DO_DIA.inicio) / horasNaEscala) * largura, 0), maximo);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && esquerda < ultimo.esquerda + larguraDoCartao + folga) ultimo.ids.push(c.id);
    else grupos.push({ ids: [c.id], esquerda, hora: c.hora });
  }
  return grupos;
}

// ---------------------------------------------------------------- quadro e seleção

/** Quantos itens do checklist aparecem marcados: concluir é um clique, então a concluída mostra todos, sem registrar quem marcou cada um. */
export const itensFeitos = (o: Pick<OcorrenciaDeTarefa, "situacao" | "checklistFeito" | "instrucoes">): number =>
  o.situacao === "concluida" ? o.instrucoes.length : o.checklistFeito.length;

/** As ocorrências em cada uma das quatro colunas, na ordem em que a coluna mostra (prazo mais cedo primeiro; concluídas pela conclusão, a mais recente primeiro). */
export function colunasDoQuadro<T extends Pick<OcorrenciaDeTarefa, "situacao" | "checklistFeito" | "prazoEm" | "conclusao">>(itens: readonly T[]): Record<ColunaDoQuadroDeTarefas, T[]> {
  const colunas: Record<ColunaDoQuadroDeTarefas, T[]> = { atrasadas: [], a_fazer: [], em_andamento: [], concluidas: [] };
  for (const o of itens) colunas[quadroDe(o)].push(o);
  const porPrazo = (a: T, b: T) => Date.parse(a.prazoEm) - Date.parse(b.prazoEm);
  const porConclusao = (a: T, b: T) => Date.parse(b.conclusao?.em ?? b.prazoEm) - Date.parse(a.conclusao?.em ?? a.prazoEm);
  colunas.atrasadas.sort(porPrazo);
  colunas.a_fazer.sort(porPrazo);
  colunas.em_andamento.sort(porPrazo);
  colunas.concluidas.sort(porConclusao);
  return colunas;
}

export const rotuloDaSelecao = (n: number): string => `${n} ${n === 1 ? "selecionada" : "selecionadas"}`;

/** Marca ou desmarca um id na seleção (sem repetir). */
export const alternarNaSelecao = (selecionadas: readonly string[], id: string): string[] => (selecionadas.includes(id) ? selecionadas.filter((x) => x !== id) : [...selecionadas, id]);

/** Os itens do checklist depois de marcar ou desmarcar um (índices, em ordem). */
export const alternarItemDoChecklist = (feitos: readonly number[], indice: number): number[] => (feitos.includes(indice) ? feitos.filter((i) => i !== indice) : [...feitos, indice].sort((a, b) => a - b));

// ---------------------------------------------------------------- chip do card

/** O texto do chip do card: "12 em aberto · R$ 69.685", "7 para conferir" ou, sem número, o texto do atalho. Nulo sem atalho. */
export function textoDoVinculo(
  o: Pick<OcorrenciaDeTarefa, "atalho" | "vinculo" | "situacao">,
  rotuloDoAtalho: string | null,
  reais: (valor: string) => string,
): string | null {
  if (!o.atalho) return null;
  const v = o.situacao === "concluida" ? null : o.vinculo;
  if (!v || v.quantidade === null) return rotuloDoAtalho;
  if (o.atalho === "conciliacao") return v.quantidade === 0 ? "Nada para conferir" : `${v.quantidade} para conferir`;
  const base = v.quantidade === 0 ? "Nada em aberto" : `${v.quantidade} em aberto`;
  return v.valor && v.quantidade > 0 ? `${base} · ${reais(v.valor)}` : base;
}

/** "há 4 dias" para o selo da atrasada. */
export const seloDaAtrasada = (dia: string, hoje: string): string => prazoPorExtenso(dia, hoje);

// ---------------------------------------------------------------- atalho do card

/**
 * O atalho do card: o link e o rótulo. O de Lançamentos abre o mesmo recorte que o chip conta (o que está em aberto da empresa da tarefa; as
 * duas empresas, sem filtro), para o número do chip e o total da lista serem o mesmo.
 */
export function atalhoDaTarefa<T extends { href: string; rotulo: string }>(o: Pick<OcorrenciaDeTarefa, "atalho" | "empresa">, atalhos: Readonly<Record<string, T>>): T | null {
  const base = o.atalho ? atalhos[o.atalho] ?? null : null;
  if (!base) return null;
  return o.atalho === "lancamentos" ? { ...base, href: hrefDoAtalhoDeLancamentos(o.empresa) } : base;
}
