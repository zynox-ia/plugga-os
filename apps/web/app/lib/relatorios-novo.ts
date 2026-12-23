import { fraseDaRecusa } from "./recusa-da-api.ts";
import {
  criarRelatorioSchema, obterModeloDoRelatorio, resolverPeriodo,
  type CompanyKey, type CriarRelatorio, type EspecieDeRelatorio, type ModeloDeRelatorio, type PeriodoDoRelatorio, type RelatorioSalvo, type SituacaoDoRelatorio,
} from "@plugga/shared";

import { camposDeListaVisiveis, filtrosIniciais, periodoInicial, situacoesPermitidas, type CampoDeLista, type FiltrosEmEdicao } from "./relatorios-filtros.ts";
import { atalhoDoPeriodo, diasDoPeriodo, periodoLegivel, type AtalhoDoModal, type Filtros } from "./relatorios.ts";

/**
 * Novo relatório, Novo modelo e Editar relatório (Figma 07G, 07H, 07M e 07N): o que as janelas decidem, sem React. Os tipos e os
 * textos curtos de cada um, o período por atalho, a empresa, os chips de filtro, o nome sugerido, o corpo da gravação e a tradução
 * dos erros da API para os campos da janela. Quem soma, filtra e valida o que o modelo aceita é o contrato e a API; aqui só se
 * monta o pedido e se mostra o que a API recusou.
 */

// ---------------------------------------------------------------- os 8 tipos (regra do produto, não cadastro)

export type TipoNaTela = { id: ModeloDeRelatorio; nome: string; apoio: string; subtitulo: string };

/** Os 8 tipos de fábrica na ordem do Figma (07G e 07L): o nome curto, o apoio e o subtítulo da janela. Os ids são os do contrato. */
export const TIPOS_DE_RELATORIO: readonly TipoNaTela[] = [
  { id: "categorias", nome: "Entradas e saídas", apoio: "Por grupo e categoria", subtitulo: "Entradas e saídas, por grupo e categoria" },
  { id: "comparativo", nome: "Comparativo", apoio: "Mês a mês", subtitulo: "Comparativo, mês a mês" },
  { id: "fluxo", nome: "Fluxo de caixa", apoio: "Por dia, semana ou mês", subtitulo: "Fluxo de caixa, por dia, semana ou mês" },
  { id: "abertas", nome: "Contas em aberto", apoio: "A vencer e vencidas", subtitulo: "Contas em aberto, a vencer e vencidas" },
  { id: "fornecedor", nome: "Saídas por fornecedor", apoio: "Quanto foi para cada um", subtitulo: "Saídas por fornecedor, quanto foi para cada um" },
  { id: "cliente", nome: "Entradas por cliente", apoio: "Quanto veio de cada um", subtitulo: "Entradas por cliente, quanto veio de cada um" },
  { id: "projeto", nome: "Por centro de custo", apoio: "Receita, despesa e resultado", subtitulo: "Por centro de custo, receita, despesa e resultado" },
  { id: "impostos", nome: "Impostos", apoio: "ISS, ICMS e outros", subtitulo: "Impostos, ISS, ICMS e outros" },
];

export const tipoDeRelatorio = (id: ModeloDeRelatorio): TipoNaTela => TIPOS_DE_RELATORIO.find((tipo) => tipo.id === id)!;

// ---------------------------------------------------------------- rascunho

/** O que a janela edita: o nome, o tipo, os filtros (a empresa é um deles) e o período (atalho, ou as datas quando é "Escolher"). */
export type Rascunho = { nome: string; modelo: ModeloDeRelatorio; filtros: FiltrosEmEdicao; atalho: AtalhoDoModal; de: string; ate: string };

export function rascunhoNovo(modelo: ModeloDeRelatorio, hoje: string, nome = ""): Rascunho {
  return { nome, modelo, filtros: filtrosIniciais(modelo), ...periodoInicial(modelo, hoje) };
}

/** O relatório ou modelo salvo como rascunho: o atalho guardado volta como atalho, e as datas fixas como "Escolher". */
export function rascunhoDoSalvo(salvo: Pick<RelatorioSalvo, "nome" | "modelo" | "filtros" | "periodo">, hoje: string, nome = salvo.nome): Rascunho {
  return { nome, modelo: salvo.modelo, filtros: salvo.filtros, atalho: atalhoDoPeriodo(salvo.periodo), ...diasDoPeriodo(salvo.periodo, hoje) };
}

/** O nome de uma cópia: "Fechamento (cópia)", sem passar do limite de 100 letras do contrato. */
export function nomeDaCopia(nome: string): string {
  const sufixo = " (cópia)";
  return `${nome.slice(0, 100 - sufixo.length).trimEnd()}${sufixo}`;
}

// ---------------------------------------------------------------- período

export type ChipDoPeriodo = { valor: AtalhoDoModal; rotulo: string };
/** Os cinco chips do período (Figma 07H); "Escolher" abre os dois campos de data. */
export const CHIPS_DO_PERIODO: readonly ChipDoPeriodo[] = [
  { valor: "mes", rotulo: "Este mês" },
  { valor: "anterior", rotulo: "Mês passado" },
  { valor: "trimestre", rotulo: "Trimestre" },
  { valor: "ano", rotulo: "Ano" },
  { valor: "personalizado", rotulo: "Escolher" },
];

/** O período ao trocar de chip: o atalho resolve contra hoje; "Escolher" parte dos dias que já estavam à vista. */
export function periodoAoEscolher(atalho: AtalhoDoModal, hoje: string, atual: { de: string; ate: string }): { atalho: AtalhoDoModal; de: string; ate: string } {
  if (atalho === "personalizado") return { atalho, de: atual.de, ate: atual.ate };
  return { atalho, ...resolverPeriodo({ atalho }, hoje) };
}

const nomeDoMes = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const mesPorExtenso = (dia: string) => nomeDoMes.format(new Date(`${dia}T00:00:00Z`));
const diaDoMes = (dia: string) => Number(dia.slice(8, 10));

/** O período por extenso ao lado do título: "1 a 31 de dezembro de 2026", "1 de nov a 31 de dez de 2026" ou "1 de dez de 2025 a 31 de jan de 2026". */
export function textoDoPeriodo(de: string, ate: string): string {
  if (!de || !ate) return "Escolha os dois dias";
  if (de > ate) return "O fim vem depois do início";
  const mesmoAno = de.slice(0, 4) === ate.slice(0, 4);
  if (de === ate) return `${diaDoMes(de)} de ${mesPorExtenso(de)} de ${de.slice(0, 4)}`;
  if (de.slice(0, 7) === ate.slice(0, 7)) return `${diaDoMes(de)} a ${diaDoMes(ate)} de ${mesPorExtenso(ate)} de ${ate.slice(0, 4)}`;
  if (mesmoAno) return `${diaDoMes(de)} de ${mesPorExtenso(de)} a ${diaDoMes(ate)} de ${mesPorExtenso(ate)} de ${ate.slice(0, 4)}`;
  return `${diaDoMes(de)} de ${mesPorExtenso(de)} de ${de.slice(0, 4)} a ${diaDoMes(ate)} de ${mesPorExtenso(ate)} de ${ate.slice(0, 4)}`;
}

/** O período como o contrato o guarda: o atalho, ou as duas datas quando é "Escolher". */
export const periodoDoRascunho = (r: Pick<Rascunho, "atalho" | "de" | "ate">): PeriodoDoRelatorio => (r.atalho === "personalizado" ? { de: r.de, ate: r.ate } : { atalho: r.atalho });

// ---------------------------------------------------------------- empresa

export type EscolhaDeEmpresa = "todas" | CompanyKey;
export const OPCOES_DE_EMPRESA: readonly { value: EscolhaDeEmpresa; label: string }[] = [
  { value: "todas", label: "Plugga e Waze" },
  { value: "plugga", label: "Plugga" },
  { value: "waze", label: "Waze" },
];

/** Sem empresa, ou com as duas, o relatório lê as duas. */
export const empresaDoRascunho = (filtros: Pick<Filtros, "empresa">): EscolhaDeEmpresa => (filtros.empresa?.length === 1 ? filtros.empresa[0]! : "todas");
export const filtroDeEmpresa = (escolha: EscolhaDeEmpresa): { empresa?: CompanyKey[] } => (escolha === "todas" ? {} : { empresa: [escolha] });

// ---------------------------------------------------------------- chips de filtro

/** Os filtros do passo 2, na ordem do Figma: Centro de custo, Categoria, Cliente, Fornecedor, Banco e Situação. O grupo só aparece se o salvo o traz. */
export const CHIPS_DE_FILTRO = ["projeto", "categoria", "cliente", "fornecedor", "conta", "situacao"] as const;
export type ChipDeFiltro = (typeof CHIPS_DE_FILTRO)[number] | "grupo";

export const ROTULO_DO_CHIP: Readonly<Record<ChipDeFiltro, string>> = {
  projeto: "Centro de custo", categoria: "Categoria", cliente: "Cliente", fornecedor: "Fornecedor", conta: "Banco", situacao: "Situação", grupo: "Grupo",
};

const ordemDosChips: readonly ChipDeFiltro[] = ["projeto", "grupo", "categoria", "cliente", "fornecedor", "conta", "situacao"];

const temValor = (filtros: FiltrosEmEdicao, chip: ChipDeFiltro): boolean => {
  const valor = filtros[chip];
  return Array.isArray(valor) ? valor.length > 0 : valor !== undefined && valor !== null;
};

/**
 * Os chips do tipo escolhido: `ativos` já têm valor (aparecem preenchidos, com o "x"); `disponiveis` aparecem tracejados com "+".
 * Só entram os filtros que o tipo aceita e que o lado permite (cliente só em entradas, fornecedor só em saídas). A situação só vale
 * fora da base "Pago ou recebido": nesse caso o chip fica `bloqueados`, para a janela dizer por quê.
 */
export function chipsDoTipo(modelo: ModeloDeRelatorio, filtros: FiltrosEmEdicao): { ativos: ChipDeFiltro[]; disponiveis: ChipDeFiltro[]; bloqueados: ChipDeFiltro[] } {
  const listas = new Set<string>(camposDeListaVisiveis(modelo, filtros));
  const aceitaSituacao = situacoesPermitidas(modelo, filtros).length > 0;
  const aceitaSituacaoComOutraBase = !aceitaSituacao && obterModeloDoRelatorio(modelo).campos.includes("situacao");
  const vale = (chip: ChipDeFiltro): boolean => (chip === "situacao" ? aceitaSituacao : listas.has(chip));
  const ativos = ordemDosChips.filter((chip) => temValor(filtros, chip) && vale(chip));
  const disponiveis = CHIPS_DE_FILTRO.filter((chip) => !ativos.includes(chip) && vale(chip));
  const bloqueados: ChipDeFiltro[] = aceitaSituacaoComOutraBase ? ["situacao"] : [];
  return { ativos, disponiveis, bloqueados };
}

/** "Centro de custo: 3", ou o nome quando é um só: "Categoria: Materiais". */
export function textoDoChip(chip: ChipDeFiltro, filtros: FiltrosEmEdicao, nomes: ReadonlyMap<string, string>, rotulosDeSituacao: Readonly<Record<SituacaoDoRelatorio, string>>): string {
  const rotulo = ROTULO_DO_CHIP[chip];
  if (chip === "situacao") return `${rotulo}: ${filtros.situacao ? rotulosDeSituacao[filtros.situacao] : ""}`.trimEnd();
  const lista = (filtros[chip as CampoDeLista] ?? []) as readonly string[];
  if (lista.length === 1) return `${rotulo}: ${nomes.get(lista[0]!) ?? "1"}`;
  return `${rotulo}: ${lista.length}`;
}

/** Os filtros sem o chip removido. */
export function semOChip(filtros: FiltrosEmEdicao, chip: ChipDeFiltro): FiltrosEmEdicao {
  const resto: FiltrosEmEdicao = { ...filtros };
  delete resto[chip];
  return resto;
}

// ---------------------------------------------------------------- nome sugerido

const minuscula = (texto: string) => (texto ? `${texto[0]!.toLocaleLowerCase("pt-BR")}${texto.slice(1)}` : texto);

/** "Entradas e saídas · dezembro de 2026": o nome de partida, que acompanha o período até a pessoa digitar o seu. */
export function nomeSugerido(tipo: string, de: string, ate: string): string {
  if (!de || !ate || de > ate) return tipo.slice(0, 100);
  return `${tipo} · ${minuscula(periodoLegivel(de, ate))}`.slice(0, 100);
}

// ---------------------------------------------------------------- gravação

export type Gravacao = { especie: EspecieDeRelatorio; nome: string; modelo: ModeloDeRelatorio; filtros: Filtros; periodo: PeriodoDoRelatorio };

/** Os campos da janela que um erro pode marcar. */
export type CampoDaJanela = "nome" | "modelo" | "periodo" | "tipo" | "agrupamento" | "janela" | "empresa" | "base" | ChipDeFiltro;
const CAMPOS_DA_JANELA: ReadonlySet<string> = new Set(["nome", "modelo", "periodo", "tipo", "agrupamento", "janela", "empresa", "base", ...ordemDosChips]);

/** O campo da janela de um caminho do contrato ou da API ("filtros.projeto" → projeto, "periodo.de" → periodo). */
export function campoDaJanela(caminho: string): CampoDaJanela | null {
  const [primeiro = "", segundo = ""] = caminho.split(".");
  const campo = primeiro === "filtros" ? segundo : primeiro === "periodo" || primeiro === "de" || primeiro === "ate" || primeiro === "atalho" ? "periodo" : primeiro;
  return CAMPOS_DA_JANELA.has(campo) ? (campo as CampoDaJanela) : null;
}

export type ErrosDaJanela = Partial<Record<CampoDaJanela, string>>;

/** O erro da API para a janela: o aviso de cada campo que a janela tem e, quando a falha não é de nenhum, o texto geral para o alto. */
export function errosDaApi(erro: { mensagem: string; porCampo: Record<string, string> }): { porCampo: ErrosDaJanela; geral: string | null } {
  const porCampo: ErrosDaJanela = {};
  for (const [caminho, problema] of Object.entries(erro.porCampo)) {
    const campo = campoDaJanela(caminho);
    if (campo && !porCampo[campo]) porCampo[campo] = problema;
  }
  return { porCampo, geral: Object.keys(porCampo).length ? null : fraseDaRecusa(erro) };
}

/**
 * O corpo da gravação, conferido antes de ir: o nome, as datas de "Escolher" e o resto pelo schema do contrato (o mesmo da API,
 * com a validação de cada tipo). Devolve o corpo pronto, ou o aviso de cada campo.
 */
export function corpoDaGravacao(g: Gravacao): { corpo: CriarRelatorio | null; erros: ErrosDaJanela } {
  const erros: ErrosDaJanela = {};
  if (!g.nome.trim()) erros.nome = "Informe o nome.";
  else if (g.nome.trim().length > 100) erros.nome = "Use até 100 letras.";
  const lido = criarRelatorioSchema.safeParse({ especie: g.especie, nome: g.nome, modelo: g.modelo, filtros: g.filtros, periodo: g.periodo });
  if (lido.success) return { corpo: Object.keys(erros).length ? null : lido.data, erros };
  for (const problema of lido.error.issues) {
    const campo = campoDaJanela(problema.path.map(String).join("."));
    if (campo && !erros[campo]) erros[campo] = problema.message;
  }
  if (!Object.keys(erros).length) erros.nome = lido.error.issues[0]?.message ?? "Confira os campos.";
  return { corpo: null, erros };
}

/** O corpo da edição: o contrato manda o nome e a definição inteira; a espécie não muda. */
export function corpoDaEdicao(corpo: CriarRelatorio): { nome: string; modelo: ModeloDeRelatorio; filtros: Filtros; periodo: PeriodoDoRelatorio } {
  return { nome: corpo.nome, modelo: corpo.modelo, filtros: corpo.filtros, periodo: corpo.periodo };
}

// ---------------------------------------------------------------- cartão do modelo da equipe (07L)

export type EtiquetaDoModelo = { tipo: "periodo" | "empresa" | "filtro"; texto: string };

/**
 * As etiquetas do cartão de um modelo da equipe (Figma 07L): o período padrão ("Este mês", ou os dias quando são fixos) e, ao lado, o que
 * mais o define: os centros de custo escolhidos ("3 centros de custo") ou, sem eles, a empresa ("Plugga e Waze").
 */
export function etiquetasDoModelo(modelo: Pick<RelatorioSalvo, "filtros" | "periodo">): EtiquetaDoModelo[] {
  const periodo = "atalho" in modelo.periodo
    ? CHIPS_DO_PERIODO.find((chip) => chip.valor === (modelo.periodo as { atalho: AtalhoDoModal }).atalho)?.rotulo ?? ""
    : periodoLegivel(modelo.periodo.de, modelo.periodo.ate);
  const etiquetas: EtiquetaDoModelo[] = [{ tipo: "periodo", texto: periodo }];
  const centros = modelo.filtros.projeto?.length ?? 0;
  if (centros) etiquetas.push({ tipo: "filtro", texto: centros === 1 ? "1 centro de custo" : `${centros} centros de custo` });
  else etiquetas.push({ tipo: "empresa", texto: OPCOES_DE_EMPRESA.find((opcao) => opcao.value === empresaDoRascunho(modelo.filtros))!.label });
  return etiquetas;
}

// ---------------------------------------------------------------- avisos

export const avisoDoRelatorioGerado = (nome: string): string => `Relatório “${nome}” gerado.`;
export const avisoDoRelatorioSalvo = (nome: string): string => `Relatório “${nome}” salvo.`;
export const avisoDoModeloCriado = (nome: string): string => `Modelo “${nome}” criado.`;
export const avisoDoModeloSalvo = (nome: string): string => `Modelo “${nome}” salvo.`;
export const avisoDoRelatorioEDoModelo = (nome: string): string => `Relatório “${nome}” gerado e salvo também como modelo da equipe.`;
export const avisoSoDoRelatorio = (nome: string, motivoDoModelo: string): string =>
  `Relatório “${nome}” gerado, mas o modelo não foi salvo: ${minuscula(motivoDoModelo)}`;
