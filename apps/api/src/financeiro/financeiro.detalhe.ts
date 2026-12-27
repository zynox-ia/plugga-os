import { rotulosDaBaixa, type EventoDoLancamento, type TipoDeAnexo, type TipoDeBaixa } from "@plugga/shared";

import { diaEmManaus } from "../compras/dias-uteis";

/**
 * Montagem pura do que a ficha mostra (PLU-337): o nome padronizado do comprovante
 * e a linha do tempo, a partir dos marcos do lançamento e do histórico gravado.
 */

/** "1742.18" → "R$ 1.742,18". */
export function emReais(valor: string): string {
  const [inteiro = "0", centavos = "00"] = valor.split(".");
  const milhares = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${milhares},${centavos.padEnd(2, "0").slice(0, 2)}`;
}

/** Sem barra, dois-pontos e o que o sistema de arquivos não aceita no nome do .zip. */
const limpar = (texto: string) => texto.replace(/[\\/:*?"<>|\r\n]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);

const EXTENSAO: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** "aaaa-mm-dd · código · favorecido · valor.pdf", com o dia do pagamento ou do recebimento. */
export function nomePadronizadoDoComprovante(d: { dia: Date; codigo: string; favorecido: string; valor: string; mime: string }): string {
  return `${diaEmManaus(d.dia)} · ${d.codigo} · ${limpar(d.favorecido)} · ${emReais(d.valor)}.${EXTENSAO[d.mime] ?? "pdf"}`;
}

type Pessoa = { id: string; name: string } | null;
const pessoa = (u: Pessoa) => (u ? { id: u.id, nome: u.name } : null);

export type BaixaDaLinhaDoTempo = {
  id: string;
  tipo: TipoDeBaixa;
  valor: { toFixed(n: number): string };
  motivo: string | null;
  recebimentoId: string | null;
  corrigeId: string | null;
  registradaEm: Date;
  registradaPor: Pessoa;
  estornadaEm: Date | null;
  estornadaPor: Pessoa;
  estornoMotivo: string | null;
};

export type MarcosDoLancamento = {
  tipo: "saida" | "entrada";
  createdAt: Date;
  criadoPor: Pessoa;
  aprovadoEm: Date | null;
  aprovadoPor: Pessoa;
  nfRegistradaEm: Date | null;
  nfNumero: string | null;
  nfRegistradaPor: Pessoa;
  boletoRegistradoEm: Date | null;
  boletoRegistradoPor: Pessoa;
  enviadoEm: Date | null;
  envioCanal: string | null;
  enviadoPor: Pessoa;
  pagamentoRegistradoEm: Date | null;
  pagamentoRegistradoPor: Pessoa;
  baixas: BaixaDaLinhaDoTempo[];
  conciliadoEm: Date | null;
  conciliadoPor: Pessoa;
  canceladoEm: Date | null;
  canceladoPor: Pessoa;
  cancelamentoMotivo: string | null;
};

export type ItemDoHistorico = { tipo: string; em: Date; por: Pessoa; dados: unknown; texto: string | null };

const NOME_DO_ANEXO: Record<TipoDeAnexo, string> = { comprovante: "Comprovante", nf: "NF", boleto: "Boleto", documento: "Documento" };

/** O resumo de um item gravado no histórico, pelo tipo e pelos dados estruturados. */
function resumoDoHistorico(h: ItemDoHistorico): { tipo: EventoDoLancamento["tipo"]; resumo: string } | null {
  const d = (h.dados ?? {}) as Record<string, unknown>;
  switch (h.tipo) {
    case "editado":
      return { tipo: "editado", resumo: "Lançamento editado" };
    case "projeto_alterado": {
      const de = (d.de as { nome?: string } | null) ?? null;
      const para = (d.para as { nome?: string } | null) ?? null;
      return {
        tipo: "projeto_alterado",
        resumo: de && para ? `Projeto alterado de ${de.nome ?? "outro projeto"} para ${para.nome ?? "outro projeto"}`
          : para ? `Projeto vinculado: ${para.nome ?? "projeto"}`
          : `Projeto retirado: ${de?.nome ?? "projeto"}`,
      };
    }
    case "pagamento_estornado":
      return { tipo: "pagamento_estornado", resumo: `Pagamento de ${emReais(String(d.valor))} estornado` };
    case "valor_corrigido":
      return { tipo: "valor_corrigido", resumo: `Valor corrigido de ${emReais(String(d.de))} para ${emReais(String(d.para))}` };
    case "cobranca_registrada":
      return { tipo: "cobranca_registrada", resumo: `Cobrança por ${String(d.canal ?? "contato")}` };
    case "anexo_enviado":
      return { tipo: "anexo_enviado", resumo: `${NOME_DO_ANEXO[d.anexo as TipoDeAnexo] ?? "Anexo"} anexado` };
    case "conciliado":
      // O marco "Conciliado com o extrato" vem das colunas; no histórico, só o desfazer (o motivo vai no texto).
      return d.acao === "desfeito" ? { tipo: "conciliado", resumo: "Conciliação desfeita" } : null;
    // A NF é uma nota do cadastro (PLU-361): o gatilho do banco registra o vínculo e a saída dele no histórico da cobrança.
    case "nf_vinculada":
      return { tipo: "nf_registrada", resumo: `NF nº ${String(d.numero ?? "")} registrada` };
    case "nf_desvinculada":
      return { tipo: "nf_desvinculada", resumo: `NF nº ${String(d.numero ?? "")} ${d.motivo === "cancelada" ? "cancelada" : d.motivo === "excluida" ? "excluída" : "desvinculada da cobrança"}` };
    case "anexo_substituido":
      return { tipo: "anexo_substituido", resumo: `${NOME_DO_ANEXO[d.anexo as TipoDeAnexo] ?? "Anexo"} substituído; o anterior segue no histórico` };
    // Os itens antigos do OMIE (integração extinta em 24/11/2026) e os desconhecidos não aparecem.
    default:
      return null;
  }
}

/** Marcos e histórico juntos, do mais recente ao mais antigo, até 200. */
export function linhaDoTempo(l: MarcosDoLancamento, historico: ItemDoHistorico[], pagadores = new Map<string, Pessoa>()): EventoDoLancamento[] {
  const itens: (EventoDoLancamento & { quando: number })[] = [];
  const marco = (tipo: EventoDoLancamento["tipo"], em: Date | null, por: Pessoa, resumo: string, texto: string | null = null) => {
    if (em) itens.push({ tipo, em: em.toISOString(), por: pessoa(por), resumo, texto, quando: em.getTime() });
  };
  marco("criado", l.createdAt, l.criadoPor, l.tipo === "saida" ? "Conta a pagar criada" : "Cobrança gerada");
  marco("aprovado", l.aprovadoEm, l.aprovadoPor, "Aprovada");
  // O registro anterior ao cadastro de notas (só leitura); as notas novas entram pelo histórico.
  marco("nf_registrada", l.nfRegistradaEm, l.nfRegistradaPor, `NF ${l.nfNumero ?? ""} registrada (registro anterior ao cadastro de notas)`.replace("  ", " "));
  marco("boleto_registrado", l.boletoRegistradoEm, l.boletoRegistradoPor, "Boleto gerado");
  marco("enviado", l.enviadoEm, l.enviadoPor, `Enviada ao cliente por ${l.envioCanal ?? "contato"}`);
  marco("pago", l.pagamentoRegistradoEm, l.pagamentoRegistradoPor, "Pagamento registrado");
  // A correção de um recebimento já conta "de X para Y" no histórico: o par estornado e refeito não repete.
  const corrigidas = new Set(l.baixas.map((b) => b.corrigeId));
  const estornadas = new Set(l.baixas.filter((b) => b.estornadaEm).map((b) => b.id));
  for (const b of l.baixas) {
    const valor = emReais(b.valor.toFixed(2));
    if (b.tipo !== "recebimento") marco(b.tipo, b.registradaEm, b.registradaPor, `${rotulosDaBaixa[b.tipo]} de ${valor}`, b.motivo);
    else if (!b.corrigeId) marco("recebido", b.registradaEm, b.registradaPor, `Recebido ${valor}`);
    // A diferença sai junto do recebimento dela: um item só.
    const junto = b.recebimentoId !== null && estornadas.has(b.recebimentoId);
    if (!corrigidas.has(b.id) && !junto) marco("baixa_estornada", b.estornadaEm, b.estornadaPor, `${rotulosDaBaixa[b.tipo]} de ${valor} estornado`, b.estornoMotivo);
  }
  marco("conciliado", l.conciliadoEm, l.conciliadoPor, "Conciliado com o extrato");
  marco("cancelado", l.canceladoEm, l.canceladoPor, "Cancelado", l.cancelamentoMotivo);
  for (const h of historico) {
    const r = resumoDoHistorico(h);
    if (r) itens.push({ ...r, em: h.em.toISOString(), por: pessoa(h.por), texto: h.texto, quando: h.em.getTime() });
    if (h.tipo === "pagamento_estornado") {
      const d = h.dados as { pagamentoRegistradoEm?: string; pagamentoRegistradoPorId?: string };
      if (d?.pagamentoRegistradoEm) marco("pago", new Date(d.pagamentoRegistradoEm), pagadores.get(d.pagamentoRegistradoPorId ?? "") ?? null, "Pagamento registrado");
    }
  }
  return itens.sort((a, b) => b.quando - a.quando).slice(0, 200).map((e) => ({ tipo: e.tipo, em: e.em, por: e.por, resumo: e.resumo, texto: e.texto }));
}
