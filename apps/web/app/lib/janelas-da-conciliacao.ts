import {
  criarTarifaSchema,
  criarTarifasSchema,
  type ContaCorrente,
  type CriarTarifa,
  type CriarTarifas,
  type MovimentoDoExtrato,
  type SugestaoDaTarifa,
  type DiferencaDaCorrecao,
} from "@plugga/shared";

import { diaCurto, hojeEmManaus } from "./compras.ts";

/**
 * As janelas da Conciliação (Figma 04B Importar extrato, 04C Criar tarifa, 04E Corrigir valor e 04F Desfazer conciliação): os textos e as
 * conferências que rodam antes de a janela chamar quem grava. A regra de negócio (quem corrige, o que concilia) continua em `lib/conciliacao.ts`.
 */

const MENOS = "−";
const reais = (n: number): string => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");

/** "1480.00" ou "-1480.00" em centavos inteiros: dinheiro não passa por float nas contas. */
function emCentavos(valor: string): bigint {
  const negativo = valor.trim().startsWith("-");
  const [inteiro = "0", fracao = ""] = valor.trim().replace(/^[-+]/, "").split(".");
  const absoluto = BigInt(inteiro || "0") * 100n + BigInt((fracao + "00").slice(0, 2));
  return negativo ? -absoluto : absoluto;
}

const reaisDeCentavos = (centavos: bigint): string => {
  const absoluto = centavos < 0n ? -centavos : centavos;
  return reais(Number(absoluto / 100n) + Number(absoluto % 100n) / 100);
};

const EMPRESA_CURTA = { plugga: "Plugga", waze: "Waze" } as const;

/** "Itaú PJ · Plugga": a conta e a empresa dela (sem repetir a empresa quando o nome da conta já a traz). */
export function rotuloDaContaNaJanela(conta: Pick<ContaCorrente, "nome" | "empresa">): string {
  const curta = EMPRESA_CURTA[conta.empresa];
  const nome = conta.nome.trim();
  return nome.toLocaleLowerCase("pt-BR").includes(curta.toLocaleLowerCase("pt-BR")) ? nome : `${nome} · ${curta}`;
}

// ---------------------------------------------------------------- 04B · Importar extrato

/** O limite do extrato na API (`EXTRATO_MAX_BYTES` em `apps/api/src/financeiro/extrato-ofx.ts`): 5 MiB. */
export const EXTRATO_MAX_BYTES = 5 * 1024 * 1024;
/** O apoio da área de arrastar (Figma 04B). */
export const TEXTO_DO_EXTRATO = "Arquivo OFX até 5 MB";

/** Quantos dias faz que o extrato da conta foi lido (zero é hoje), contando no dia de Manaus, o mesmo de `hoje`. Instante que cai depois de hoje também é hoje. */
export function diasDesdeALeitura(leitura: string, hoje: string): number {
  const dias = Math.round((Date.parse(hoje) - Date.parse(hojeEmManaus(new Date(leitura)))) / 86_400_000);
  return Number.isFinite(dias) ? Math.max(0, dias) : 0;
}

/** "lido hoje", "lido há 3 dias" ou "nunca lido" (sem leitura conhecida da conta). */
export function textoDaLeitura(leitura: string | null | undefined, hoje: string): string {
  if (!leitura) return "nunca lido";
  const dias = diasDesdeALeitura(leitura, hoje);
  return dias === 0 ? "lido hoje" : `lido há ${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/** O detalhe do cartão da conta: "Plugga · lido hoje". */
export const detalheDaContaNoExtrato = (empresa: string, leitura: string | null | undefined, hoje: string): string => `${empresa} · ${textoDaLeitura(leitura, hoje)}`;

/** Só o arquivo .ofx, com conteúdo e até o limite da API. A API confere o conteúdo de novo. */
export function problemaDoArquivoDoExtrato(arquivo: { name: string; size: number } | null | undefined): string | null {
  if (!arquivo) return "Escolha o arquivo OFX.";
  if (!/\.ofx$/i.test(arquivo.name.trim())) return "Envie um arquivo .ofx, o extrato que o banco exporta.";
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.size > EXTRATO_MAX_BYTES) return "O arquivo passa de 5 MB.";
  return null;
}

/** Por que o "Importar extrato" ainda não vale, em texto; nulo quando já dá para importar. */
export function porqueNaoImporta(contaId: string, arquivo: { name: string; size: number } | null): string | null {
  if (!contaId && !arquivo) return "Escolha a conta e o arquivo OFX para importar.";
  if (!contaId) return "Escolha a conta do extrato.";
  if (!arquivo) return "Escolha o arquivo OFX para importar.";
  return null;
}

/** A conta que abre marcada: a pedida, se ainda está entre as contas; com uma conta só, ela; senão nenhuma (a pessoa escolhe). */
export function contaInicialDoExtrato(contas: readonly { id: string }[], contaInicial: string | undefined): string {
  if (contaInicial && contas.some((c) => c.id === contaInicial)) return contaInicial;
  return contas.length === 1 ? contas[0]!.id : "";
}

// ---------------------------------------------------------------- 04C · Criar tarifa

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

/** "2026-12-15" → "dez/2026". */
export function mesEAno(dia: string): string {
  const [ano, mes] = dia.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${MESES[mes - 1]}/${ano}`;
}

/**
 * A descrição que a janela sugere (e a pessoa edita): o que o extrato diz sem o "Tarifa" do começo, com a primeira letra
 * maiúscula, e o mês da linha. O texto do banco não é rebaixado, para não estragar siglas (PIX, TED). "Tarifa · pacote mensal" em 15/12/2026 vira "Pacote mensal · dez/2026".
 */
export function descricaoSugeridaDaTarifa(descricaoDoExtrato: string, dia: string): string {
  const sem = descricaoDoExtrato.trim().replace(/^tarifas?\b[\s·:\-–—]*/i, "").trim();
  const bruta = sem || "Tarifa bancária";
  const texto = `${bruta.charAt(0).toLocaleUpperCase("pt-BR")}${bruta.slice(1)} · ${mesEAno(dia)}`;
  return texto.length > 200 ? texto.slice(0, 200).trimEnd() : texto;
}

/** A faixa do movimento: o que o extrato diz, "No extrato em 15 dez" e o valor com sinal. */
export function faixaDoMovimento(movimento: Pick<MovimentoDoExtrato, "descricao" | "dia" | "valor">): { titulo: string; apoio: string; valor: string } {
  const centavos = emCentavos(movimento.valor);
  return {
    titulo: movimento.descricao.trim() || "Tarifa bancária",
    apoio: `No extrato em ${diaCurto(movimento.dia)}`,
    valor: `${centavos < 0n ? MENOS : "+"} ${reaisDeCentavos(centavos)}`,
  };
}

/** A faixa do lote: quantas linhas, o intervalo de dias delas e a soma, com sinal. */
export function faixaDoLote(movimentos: readonly Pick<MovimentoDoExtrato, "dia" | "valor">[]): { titulo: string; apoio: string; valor: string } {
  const dias = movimentos.map((m) => m.dia).sort();
  const primeiro = dias[0];
  const ultimo = dias[dias.length - 1];
  const soma = movimentos.reduce((total, m) => total + emCentavos(m.valor), 0n);
  const n = movimentos.length;
  return {
    titulo: n === 1 ? "1 tarifa no extrato" : `${n} tarifas no extrato`,
    apoio: !primeiro || !ultimo ? "No extrato" : primeiro === ultimo ? `No extrato em ${diaCurto(primeiro)}` : `No extrato de ${diaCurto(primeiro)} a ${diaCurto(ultimo)}`,
    valor: `${soma < 0n ? MENOS : "+"} ${reaisDeCentavos(soma)}`,
  };
}

export type CamposDaTarifa = { fornecedorId: string; categoriaId: string; descricao: string };
type SugestaoParaOCorpo = Pick<SugestaoDaTarifa, "categoria" | "fornecedor">;

/**
 * O corpo do `POST financeiro/conciliacao/tarifa`. A categoria de tarifas marcada na empresa vale por si (mandar outra é 400); sem ela, a
 * pessoa escolhe. O fornecedor da última tarifa da conta vem sugerido; sem ele, a pessoa escolhe. Descrição vazia: a API usa "Tarifa bancária".
 */
export function corpoDaTarifa(movimentoId: string, c: CamposDaTarifa, sugestao: SugestaoParaOCorpo): { corpo?: CriarTarifa; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  const fornecedorId = sugestao.fornecedor?.id ?? c.fornecedorId;
  if (!fornecedorId) porCampo.fornecedorId = "Escolha o fornecedor.";
  if (!sugestao.categoria && !c.categoriaId) porCampo.categoriaId = "Escolha a categoria da tarifa.";
  const descricao = c.descricao.trim();
  if (descricao.length > 200) porCampo.descricao = "Use até 200 caracteres.";
  if (Object.keys(porCampo).length) return { porCampo };
  const lido = criarTarifaSchema.safeParse({
    movimentoId,
    fornecedorId,
    ...(!sugestao.categoria && c.categoriaId ? { categoriaId: c.categoriaId } : {}),
    ...(descricao ? { descricao } : {}),
  });
  return lido.success ? { corpo: lido.data, porCampo } : { porCampo: { geral: "Confira os campos da tarifa." } };
}

/**
 * O que o lote ainda precisa da pessoa, pelas sugestões (uma por conta): o fornecedor, se alguma conta ainda não tem tarifa anterior, e a
 * categoria, se alguma empresa ainda não marcou a categoria de tarifas.
 */
export function faltaNoLoteDeTarifas(sugestoes: readonly SugestaoParaOCorpo[]): { fornecedor: boolean; categoria: boolean } {
  return { fornecedor: sugestoes.some((s) => !s.fornecedor), categoria: sugestoes.some((s) => !s.categoria) };
}

/** O corpo do `POST financeiro/conciliacao/tarifas`: o fornecedor e a categoria só vão onde faltava a sugestão. */
export function corpoDasTarifas(movimentoIds: readonly string[], c: Pick<CamposDaTarifa, "fornecedorId" | "categoriaId">, falta: { fornecedor: boolean; categoria: boolean }): { corpo?: CriarTarifas; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  if (falta.fornecedor && !c.fornecedorId) porCampo.fornecedorId = "Escolha o fornecedor.";
  if (falta.categoria && !c.categoriaId) porCampo.categoriaId = "Escolha a categoria das tarifas.";
  if (Object.keys(porCampo).length) return { porCampo };
  const lido = criarTarifasSchema.safeParse({
    movimentoIds: [...movimentoIds],
    ...(falta.fornecedor && c.fornecedorId ? { fornecedorId: c.fornecedorId } : {}),
    ...(falta.categoria && c.categoriaId ? { categoriaId: c.categoriaId } : {}),
  });
  return lido.success ? { corpo: lido.data, porCampo } : { porCampo: { geral: "Confira as tarifas." } };
}

// ---------------------------------------------------------------- 04E · Corrigir valor

/** As quatro opções prontas do Figma. O motivo que vai à API é o texto da opção; "Outro" pede o texto da pessoa. */
export const MOTIVOS_DA_CORRECAO = [
  { id: "juros", rotulo: "Juros ou multa" },
  { id: "desconto", rotulo: "Desconto" },
  { id: "errado", rotulo: "Valor errado" },
  { id: "outro", rotulo: "Outro" },
] as const;
export type MotivoDaCorrecao = (typeof MOTIVOS_DA_CORRECAO)[number]["id"];

/** O motivo para a API: o texto da opção escolhida; em "Outro", o que a pessoa escreveu (3 a 500 letras). */
export function motivoDaCorrecao(escolhido: MotivoDaCorrecao | null, outro: string): { motivo: string; problema?: undefined } | { motivo?: undefined; problema: string } {
  if (!escolhido) return { problema: "Diga por que o valor mudou." };
  if (escolhido !== "outro") return { motivo: MOTIVOS_DA_CORRECAO.find((m) => m.id === escolhido)!.rotulo };
  const texto = outro.trim();
  if (texto.length < 3) return { problema: "Escreva o motivo, com pelo menos 3 letras." };
  if (texto.length > 500) return { problema: "Use até 500 caracteres." };
  return { motivo: texto };
}

/** Há algo a receber além deste recebimento: a correção muda só ele, e o resto continua a receber. */
const temSaldoEmAberto = (saldo: string | null | undefined): boolean => !!saldo && emCentavos(saldo) > 0n;

const semSinal = (valor: string): bigint => emCentavos(valor.replace(/^-/, ""));

/**
 * O par quitado que se corrige. `esperado`: o recebimento que fecha a cobrança (nulo na saída). `abatimentoSobre`: o recebido atual
 * quando há imposto retido ou desconto que fica; o que passa dele precisa dizer se é juros ou cobrado errado.
 */
export type ParDaCorrecao = { noBanco: string; esperado?: string | null | undefined; abatimentoSobre?: string | null | undefined; jurosAcimaDe?: string | null | undefined };

/**
 * Os motivos oferecidos, só os que a API aceita. Na cobrança com saldo em aberto não há desconto nem juros: mexeriam no resto a
 * receber. Na quitada, a menos é desconto ou valor errado; a mais nunca é desconto e, com abatimento, é juros ou valor errado. Até
 * `jurosAcimaDe`, o que sobe só consome o desconto de uma correção anterior: juros não é oferecido.
 */
export function motivosDaCorrecao(saldoEmAberto?: string | null, par?: ParDaCorrecao): readonly (typeof MOTIVOS_DA_CORRECAO)[number][] {
  const so = (...ids: MotivoDaCorrecao[]) => MOTIVOS_DA_CORRECAO.filter((m) => ids.includes(m.id));
  if (temSaldoEmAberto(saldoEmAberto)) return so("errado", "outro");
  if (!par?.esperado) return MOTIVOS_DA_CORRECAO;
  if (semSinal(par.noBanco) < emCentavos(par.esperado)) return so("desconto", "errado");
  if (!par.abatimentoSobre || semSinal(par.noBanco) <= emCentavos(par.abatimentoSobre)) return so("juros", "errado", "outro");
  return par.jurosAcimaDe && semSinal(par.noBanco) <= emCentavos(par.jurosAcimaDe) ? so("errado", "outro") : so("juros", "errado");
}

/** O recebimento que entrou no lugar do corrigido, pela ficha que a correção devolve; nulo se ela não o diz. */
export function recebimentoCorrigido(ficha: { baixas?: readonly { id: string; corrigeId?: string | null; estornada: unknown }[] }, corrigido: string): string | null {
  return ficha.baixas?.find((b) => b.corrigeId === corrigido && !b.estornada)?.id ?? null;
}

/**
 * O que a API precisa saber quando o banco creditou menos do que a cobrança esperava deste recebimento (`esperado`): o desconto quita, e o
 * valor errado acerta o cobrado. "Juros ou multa" e "Outro" não explicam a falta: sem a diferença, a API recusa e a janela mostra por quê.
 * Com saldo em aberto não vai diferença: muda só o recebimento. Com imposto retido ou desconto (`abatimentoSobre`, o recebido
 * atual), o que passa dele vai como juros ou como valor cobrado errado.
 */
export function diferencaDaApi(escolhido: MotivoDaCorrecao | null, motivo: string, noBanco: string, esperado: string | null | undefined, saldoEmAberto?: string | null, abatimentoSobre?: string | null): DiferencaDaCorrecao | undefined {
  if (temSaldoEmAberto(saldoEmAberto) || !esperado) return undefined;
  if (semSinal(noBanco) >= emCentavos(esperado)) {
    if (!abatimentoSobre || semSinal(noBanco) <= emCentavos(abatimentoSobre)) return undefined;
    if (escolhido === "juros") return { tipo: "juros" };
    return escolhido === "errado" ? { tipo: "erro_de_digitacao" } : undefined;
  }
  if (escolhido === "desconto") return { tipo: "desconto", motivo };
  return escolhido === "errado" ? { tipo: "erro_de_digitacao" } : undefined;
}

/** O selo do meio: quanto muda no Plugga OS ao corrigir (o valor do banco menos o do lançamento): "+ R$ 30,00" ou "− R$ 30,00". */
export function diferencaDaCorrecao(noBanco: string, noPlugga: string): string {
  const mudanca = emCentavos(noBanco.replace(/^-/, "")) - emCentavos(noPlugga.replace(/^-/, ""));
  return `${mudanca < 0n ? MENOS : "+"} ${reaisDeCentavos(mudanca)}`;
}

/** "R$ 1.450,00" de um valor da API (sempre sem sinal: é o módulo). */
export const valorDaJanela = (valor: string): string => reaisDeCentavos(emCentavos(valor.replace(/^-/, "")));

/** O subtítulo: "Uniformes · CP-0020". Sem descrição, só o código. */
export const subtituloDaCorrecao = (descricao: string, codigo: string): string => [descricao.trim(), codigo].filter(Boolean).join(" · ");

/**
 * O aviso depois de corrigir e conciliar, na tela de trás. Se o valor mudou mas a conciliação não passou (`falha`: o que a API disse), o aviso
 * diz que o par ficou em Sugeridos para conciliar de novo.
 */
export function mensagemDaCorrecao(codigo: string, conciliado: boolean, falha?: string): string {
  if (conciliado) return `${codigo}: valor corrigido e conciliado com o extrato.`;
  const porque = falha?.trim().replace(/[.\s]+$/, "");
  return `${codigo}: valor corrigido, mas não deu para conciliar${porque ? ` (${porque})` : ""}. O par está em Sugeridos.`;
}

// ---------------------------------------------------------------- 04F · Desfazer conciliação

/** As duas linhas do texto: "Hotel Mar Verde, R$ 9.750,00." e "Os dois lados voltam a ficar sem par." Sem descrição, só o valor na primeira. */
export function linhasDoDesfazer(descricao: string, valor: string, valorCorrigido = false): { primeira: string; segunda: string } {
  return { primeira: `${[descricao.trim(), valorDaJanela(valor)].filter(Boolean).join(", ")}.`, segunda: `Os dois lados voltam a ficar sem par.${valorCorrigido ? " O valor corrigido permanece." : ""}` };
}

