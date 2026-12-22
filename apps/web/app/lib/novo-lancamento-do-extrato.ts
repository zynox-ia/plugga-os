import type { CompanyKey, ContaCorrente, CriarLancamentoDoExtrato, MovimentoDoExtrato } from "@plugga/shared";

import { opcoesDeCriacao, valorDaLinhaParaDigitar, type AcessoDaCriacao, type TipoDaCriacao } from "./conciliacao.ts";
import type { CamposDoNovoLancamento, TipoDoNovoLancamento } from "./novo-lancamento.ts";

/**
 * Novo lançamento pela linha do extrato (Figma 04D): a janela Novo lançamento inteira, já preenchida com os dados do banco, que
 * ficam travados com cadeado (valor, dia, status, empresa e banco). O resto é livre. As regras de quem cria o quê e de cada campo
 * são as da criação guiada da Conciliação (`lib/conciliacao.ts`); aqui ficam só as funções puras da janela.
 */

/**
 * Pagamento de despesa exige comprovante (regra do André), mas o Figma 04D mostra o comprovante opcional na janela da linha: a própria
 * linha do banco prova o pagamento. Enquanto o André não decide, é opcional. Para exigir, troque para `true`: a janela passa a pedir
 * o arquivo antes de criar, nos dois tipos (despesa e receita).
 */
export const COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO = false;

export const debitoDaLinha = (linha: Pick<MovimentoDoExtrato, "valor">): boolean => linha.valor.trim().startsWith("-");

/** O que a janela cria: a despesa (débito) ou a receita (crédito) da linha. A transferência é outro corpo, mas a mesma janela. */
export const tipoDaLinha = (linha: Pick<MovimentoDoExtrato, "valor">): TipoDoNovoLancamento => (debitoDaLinha(linha) ? "saida" : "entrada");

/** As contas ativas da mesma empresa da conta da linha, menos ela: o outro lado de uma transferência. */
export const outrasContasDaEmpresa = (contas: readonly ContaCorrente[], conta: Pick<ContaCorrente, "id" | "empresa">): ContaCorrente[] =>
  contas.filter((c) => c.ativa && c.empresa === conta.empresa && c.id !== conta.id);

export const ROTULO_DO_TIPO_DA_LINHA: Record<TipoDaCriacao, { nome: string; nota: string }> = {
  despesa: { nome: "Despesa", nota: "Conta a pagar" },
  receita: { nome: "Receita", nota: "Cobrança de cliente" },
  transferencia: { nome: "Transferência", nota: "Entre contas da empresa" },
};

/** Os tipos que a pessoa pode criar desta linha, na ordem dos cartões: o do sentido da linha e, se couber, a transferência. */
export function tiposDaJanelaDoExtrato(linha: Pick<MovimentoDoExtrato, "valor">, acesso: AcessoDaCriacao, outrasContas: number): TipoDaCriacao[] {
  return opcoesDeCriacao(linha, acesso, outrasContas);
}

/** Os dados do banco que a janela mostra travados. */
export type DadosTravadosDoExtrato = {
  valor: string;
  /** O dia da linha, "2026-12-14". */
  dia: string;
  /** "14/12/2026". */
  diaNaTela: string;
  rotuloDoDia: "Pago em" | "Recebido em";
  status: "pago" | "recebido";
  rotuloDoStatus: "Pago" | "Recebido";
  empresa: CompanyKey;
  contaId: string;
  contaNome: string;
};

export function dadosTravadosDoExtrato(linha: Pick<MovimentoDoExtrato, "valor" | "dia">, conta: Pick<ContaCorrente, "id" | "empresa" | "nome">): DadosTravadosDoExtrato {
  const debito = debitoDaLinha(linha);
  return {
    valor: valorDaLinhaParaDigitar(linha),
    dia: linha.dia,
    diaNaTela: `${linha.dia.slice(8, 10)}/${linha.dia.slice(5, 7)}/${linha.dia.slice(0, 4)}`,
    rotuloDoDia: debito ? "Pago em" : "Recebido em",
    status: debito ? "pago" : "recebido",
    rotuloDoStatus: debito ? "Pago" : "Recebido",
    empresa: conta.empresa,
    contaId: conta.id,
    contaNome: conta.nome,
  };
}

/**
 * Os campos da janela quando abre: os travados já vêm do banco (a conta fixa a empresa e o banco), a descrição é a da linha (a pessoa
 * ajusta) e a competência da receita é o mês do crédito. O responsável padrão é quem cria, como na criação normal.
 */
export function camposIniciaisDoExtrato(linha: Pick<MovimentoDoExtrato, "valor" | "dia" | "descricao">, conta: Pick<ContaCorrente, "id" | "empresa">, responsavelId: string): CamposDoNovoLancamento {
  return {
    tipo: tipoDaLinha(linha), status: "pago", valor: valorDaLinhaParaDigitar(linha), vencimento: linha.dia, empresa: conta.empresa,
    fornecedorId: "", forma: "", clientId: "", competencia: linha.dia.slice(0, 7), ucIds: [],
    descricao: linha.descricao.trim().slice(0, 200), responsavelId, categoriaId: "", projetoId: "", contaCorrenteId: conta.id, observacao: "",
  };
}

/**
 * O corpo do `POST financeiro/conciliacao/lancamento`. O valor e o dia são os da linha (travados): o corpo não leva `valor` e sempre
 * concilia. Responsável, centro de custo e observação só vão se preenchidos.
 */
export function corpoDoLancamentoDoExtrato(
  c: CamposDoNovoLancamento, linha: Pick<MovimentoDoExtrato, "id" | "valor">, extras: { temComprovante: boolean },
): { corpo?: CriarLancamentoDoExtrato; porCampo: Record<string, string> } {
  const porCampo: Record<string, string> = {};
  const despesa = tipoDaLinha(linha) === "saida";
  const descricao = c.descricao.trim();
  if (!descricao) porCampo.descricao = "informe a descrição.";
  else if (descricao.length > 200) porCampo.descricao = "use até 200 caracteres.";
  const observacao = c.observacao.trim();
  if (observacao.length > 2000) porCampo.observacao = "use até 2.000 caracteres.";
  if (despesa) {
    if (!c.fornecedorId) porCampo.fornecedorId = "escolha o fornecedor.";
  } else {
    if (!c.clientId) porCampo.clientId = "escolha o cliente.";
    if (!c.categoriaId) porCampo.categoriaId = "escolha a categoria de receita.";
  }
  if (COMPROVANTE_OBRIGATORIO_NA_LINHA_DO_EXTRATO && !extras.temComprovante) porCampo.arquivo = "anexe o comprovante.";
  if (Object.keys(porCampo).length) return { porCampo };
  const comum = {
    movimentoId: linha.id, descricao, conciliar: true as const,
    ...(c.responsavelId ? { responsavelId: c.responsavelId } : {}),
    ...(c.projetoId ? { projetoId: c.projetoId } : {}),
    ...(observacao ? { observacao } : {}),
  };
  const corpo: CriarLancamentoDoExtrato = despesa
    ? { tipo: "saida", ...comum, fornecedorId: c.fornecedorId, ...(c.categoriaId ? { categoriaId: c.categoriaId } : {}), ...(c.forma ? { forma: c.forma } : {}) }
    : { tipo: "entrada", ...comum, clienteId: c.clientId, categoriaId: c.categoriaId, ...(c.competencia ? { competencia: c.competencia } : {}) };
  return { corpo, porCampo };
}

/** O que o cadeado diz (dica para leitor de tela) nos campos que vêm do banco. */
export const MOTIVO_DO_CAMPO_TRAVADO = "Vem do extrato e não muda.";

/** "Para a conta" no débito (o dinheiro foi para lá) e "Da conta" no crédito (veio de lá). */
export const rotuloDaOutraConta = (linha: Pick<MovimentoDoExtrato, "valor">): string => (debitoDaLinha(linha) ? "Para a conta" : "Da conta");

const ELIPSE = "…";

function cortar(texto: string, limite: number): string {
  return texto.length <= limite ? texto : `${texto.slice(0, Math.max(1, limite - 1)).trimEnd()}${ELIPSE}`;
}

/**
 * O subtítulo da janela. Desktop: "Do extrato do Itaú PJ · Débito · Posto Ponta Negra"; celular: "Do extrato · Posto Ponta Negra". A
 * descrição da linha é texto do banco, às vezes longo: ela cede (com reticências) para o subtítulo caber em uma linha.
 */
export function subtituloDoExtrato(p: { banco: string; debito: boolean; descricao: string; celular?: boolean }): string {
  const descricao = p.descricao.trim().replace(/\s+/g, " ");
  const inicio = p.celular ? "Do extrato" : `Do extrato do ${p.banco} · ${p.debito ? "Débito" : "Crédito"}`;
  if (!descricao) return inicio;
  const limite = p.celular ? 34 : 70;
  const sobra = Math.max(12, limite - inicio.length - 3);
  return `${inicio} · ${cortar(descricao, sobra)}`;
}

/** Depois de criar: o aviso para a tela. O comprovante é enviado à parte; se falhar, o lançamento fica e a mensagem diz o que fazer. */
export function mensagemDaCriacaoDoExtrato(codigo: string, depois: { conciliado: boolean; comprovante: "sem" | "anexado" | { falhou: string } }): string {
  const feito = depois.conciliado ? `${codigo} criado e conciliado` : `${codigo} criado, mas a linha do extrato não foi conciliada`;
  if (depois.comprovante === "sem") return `${feito}.`;
  if (depois.comprovante === "anexado") return `${feito}, com o comprovante anexado.`;
  const motivo = depois.comprovante.falhou.trim().replace(/[.\s]+$/, "");
  return `${feito}, mas o comprovante não foi anexado${motivo ? `: ${motivo.charAt(0).toLocaleLowerCase("pt-BR")}${motivo.slice(1)}` : ""}. Anexe-o na ficha do lançamento.`;
}

/** Os erros da API pelo nome dos campos da janela (a API fala `clienteId`; a janela, `clientId`). */
export function errosDaJanelaDoExtrato(porCampo: Record<string, string>): Record<string, string> {
  const { clienteId, ...resto } = porCampo;
  return clienteId ? { ...resto, clientId: clienteId } : resto;
}

/** Os campos da janela que mostram erro embaixo. Um erro da API em outro campo (o valor, travado) vai na mensagem do alto. */
const CAMPOS_COM_ERRO_NA_JANELA = new Set(["descricao", "responsavelId", "categoriaId", "projetoId", "forma", "observacao", "fornecedorId", "clientId", "competencia", "outraContaId", "arquivo"]);

/**
 * O texto do aviso do alto quando a API recusa. Se há campo destacado, manda conferir; senão vale a mensagem da API (por exemplo, o
 * valor diferente do da linha, que não tem campo para editar). Quando a recusa traz o lançamento que já existe (409: a cobrança do
 * mês ou a linha já usada), a mensagem da API vale sempre: é ela que diz qual é e acompanha o "Abrir".
 */
export function mensagemDaFalhaDoExtrato(erro: { mensagem: string; porCampo: Record<string, string> }, mensagemDaApi: string | undefined, existente = false): string {
  if (existente && mensagemDaApi) return mensagemDaApi;
  const destacados = Object.keys(errosDaJanelaDoExtrato(erro.porCampo)).some((campo) => CAMPOS_COM_ERRO_NA_JANELA.has(campo));
  return destacados ? "Confira os campos destacados." : (mensagemDaApi ?? erro.mensagem);
}

/** A largura útil do número no campo Valor do desktop (167 px de caixa menos borda, respiros, "R$" e cadeado). */
const LARGURA_DO_NUMERO_PX = 85;
const LARGURA_EM_EM: Record<string, number> = { "1": 0.5, ".": 0.28, ",": 0.31 };

/**
 * O tamanho do número do valor travado: 18 px no Figma ("218,60" ocupa 75 px dos 85 úteis), menor quando o valor é maior para não
 * cortar ("1.234,50" a 15 px). Medido na fonte de números (Zalando Sans Expanded, peso 500): o dígito 1 é estreito, os outros 0,87 em.
 */
export function tamanhoDoValorTravado(valor: string): number {
  const em = [...valor].reduce((soma, c) => soma + (LARGURA_EM_EM[c] ?? 0.87), 0);
  return Math.max(10, Math.min(18, Math.floor(LARGURA_DO_NUMERO_PX / Math.max(em, 0.1))));
}
