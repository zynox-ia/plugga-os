"use client";

import { alcancaDepartamento, type CompanyKey, type Lancamento, type OpcoesDeCompraResposta, type PedidoDeCompra } from "@plugga/shared";
import { useEffect, useRef, useState } from "react";

import { enviar } from "../../../lib/clientes";
import type { NotaFiscal } from "../../../lib/notas-fiscais";
import { lerLancamento } from "../lancamentos/acoes-da-receita";
import { NovoPedido } from "../../compras/novo-pedido";
import { AdicionarNotaJanela } from "../notas-fiscais/adicionar-nota-janela";
import { CancelarNotaPopup } from "../notas-fiscais/cancelar-nota-popup";
import { DetalhesDaNotaJanela } from "../notas-fiscais/detalhes-da-nota-janela";
import { VincularLancamentoJanela } from "../notas-fiscais/vincular-lancamento-janela";
import { salvarArquivo } from "../../../lib/notas-fiscais-arquivos";
import { useSessionUser } from "../../../lib/use-session-user";
import { NovoLancamento } from "../novo-lancamento/novo-lancamento";
import { useOpcoesDoFinanceiro } from "../use-opcoes-do-financeiro";
import type { AvisoDaAba } from "./aba-de-contas";
import { nomeDoArquivoBaixado } from "./detalhes-do-projeto";

/**
 * Acha a nota fiscal de um lançamento. A conta a pagar (saída) traz o `notaId` da nota viva na ficha do projeto (nulo sem nota); a cobrança
 * (entrada) traz o `notaId` na ficha do lançamento, que também diz se a nota é de antes do cadastro de Notas fiscais. Devolve o id da nota,
 * ou o motivo de não haver.
 */
export async function acharNotaDoLancamento(lancamentoId: string, lado: "entrada" | "saida", notaDaConta: string | null): Promise<{ ok: true; notaId: string } | { ok: false; mensagem: string }> {
  if (lado === "entrada") {
    const r = await lerLancamento(lancamentoId);
    if (!r.ok) return { ok: false, mensagem: r.erro.mensagem };
    const nf = r.dados.nf;
    if (nf?.notaId) return { ok: true, notaId: nf.notaId };
    return { ok: false, mensagem: nf?.legado ? "A nota desta cobrança é de antes do cadastro de Notas fiscais e não tem registro para abrir." : "Esta cobrança ainda não tem nota fiscal." };
  }
  return notaDaConta ? { ok: true, notaId: notaDaConta } : { ok: false, mensagem: "Esta conta ainda não tem nota fiscal vinculada." };
}

/** Baixa o comprovante atual do lançamento (`GET /financeiro/lancamentos/:id/anexos/:anexoId`). Devolve o problema em texto, ou nulo. */
export async function baixarComprovanteDoLancamento(lancamentoId: string): Promise<string | null> {
  const r = await lerLancamento(lancamentoId);
  if (!r.ok) return r.erro.mensagem;
  const comprovante = r.dados.comprovanteAtual;
  if (!comprovante) return "Este lançamento não tem comprovante anexado.";
  try {
    const resposta = await fetch(`/api/financeiro/lancamentos/${lancamentoId}/anexos/${comprovante.id}`);
    if (!resposta.ok) return "Não foi possível baixar o comprovante. Tente de novo.";
    salvarArquivo(await resposta.blob(), nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), "comprovante"));
    return null;
  } catch {
    return "Sem conexão com o servidor. Tente de novo.";
  }
}

type SubJanelaDaNota = null | { tipo: "editar" | "cancelar" | "vincular"; nota: NotaFiscal };

/**
 * "Ver nota fiscal": acha a nota da conta e abre a mesma janela de Detalhes da nota do módulo Notas fiscais, com Editar, Cancelar e Vincular
 * levando às janelas de lá. Depois de gravar, avisa e fecha tudo.
 */
export function JanelaDaNotaDaConta({ lancamentoId, lado, notaDaConta, aoFechar, aoConcluido, aoAvisar }: {
  lancamentoId: string;
  lado: "entrada" | "saida";
  /** O id da nota viva da conta a pagar, que a ficha do projeto traz (nulo sem nota); a cobrança o lê da ficha do lançamento. */
  notaDaConta: string | null;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
  aoAvisar: (aviso: AvisoDaAba) => void;
}) {
  const [notaId, setNotaId] = useState<string | null>(null);
  const [sub, setSub] = useState<SubJanelaDaNota>(null);
  const fechou = useRef(false);

  useEffect(() => {
    let vivo = true;
    void acharNotaDoLancamento(lancamentoId, lado, notaDaConta).then((r) => {
      if (!vivo || fechou.current) return;
      if (r.ok) { setNotaId(r.notaId); return; }
      fechou.current = true;
      aoAvisar({ texto: r.mensagem, tom: "erro" });
      aoFechar();
    });
    return () => { vivo = false; };
  }, [lancamentoId]);

  if (!notaId) return null;
  const concluiu = (mensagem: string) => { setSub(null); aoConcluido(mensagem); };
  return <>
    <DetalhesDaNotaJanela notaId={notaId} aoFechar={aoFechar} aoEditar={(nota) => setSub({ tipo: "editar", nota })} aoCancelar={(nota) => setSub({ tipo: "cancelar", nota })} aoVincular={(nota) => setSub({ tipo: "vincular", nota })} />
    {sub?.tipo === "editar" ? <AdicionarNotaJanela nota={sub.nota} aoFechar={() => setSub(null)} aoConcluido={concluiu} /> : null}
    {sub?.tipo === "cancelar" ? <CancelarNotaPopup nota={sub.nota} aoFechar={() => setSub(null)} aoConcluido={concluiu} /> : null}
    {sub?.tipo === "vincular" ? <VincularLancamentoJanela nota={sub.nota} aoFechar={() => setSub(null)} aoConcluido={concluiu} /> : null}
  </>;
}

/**
 * "Editar" do pedido de compra: o mesmo formulário do módulo Compras (Novo pedido, já preenchido), com o pedido e as opções lidos pelas
 * rotas de lá. Depois de salvar, avisa e fecha.
 */
export function JanelaDeEdicaoDoPedido({ pedidoId, aoFechar, aoConcluido, aoAvisar }: {
  pedidoId: string;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
  aoAvisar: (aviso: AvisoDaAba) => void;
}) {
  const [dados, setDados] = useState<{ pedido: PedidoDeCompra; opcoes: OpcoesDeCompraResposta } | null>(null);
  const fechou = useRef(false);

  useEffect(() => {
    let vivo = true;
    void Promise.all([
      enviar<PedidoDeCompra>(`/api/suprimentos/compras/pedidos/${pedidoId}`, "GET"),
      enviar<OpcoesDeCompraResposta>("/api/suprimentos/compras/opcoes", "GET"),
    ]).then(([pedido, opcoes]) => {
      if (!vivo || fechou.current) return;
      if (pedido.ok && opcoes.ok) { setDados({ pedido: pedido.dados, opcoes: opcoes.dados }); return; }
      fechou.current = true;
      aoAvisar({ texto: (!pedido.ok ? pedido.erro.mensagem : !opcoes.ok ? opcoes.erro.mensagem : "") || "Não foi possível abrir o pedido para editar.", tom: "erro" });
      aoFechar();
    });
    return () => { vivo = false; };
  }, [pedidoId]);

  if (!dados) return null;
  return <NovoPedido opcoes={dados.opcoes} pedido={dados.pedido} aoCancelar={aoFechar} aoSalvar={(p) => aoConcluido(`Pedido ${p.titulo} atualizado.`)} />;
}

/**
 * "Novo lançamento" da janela do projeto: a mesma janela de Lançamentos, já com o centro de custo e a empresa do projeto escolhidos.
 * As opções do Financeiro são lidas quando ela abre; sem elas a janela não abre e a pessoa é avisada.
 */
export function JanelaDeNovoLancamentoDoProjeto({ projeto, podeDespesa, podeReceita, aoFechar, aoConcluido, aoAbrirExistente, aoAvisar }: {
  projeto: { id: string; empresa: CompanyKey };
  podeDespesa: boolean;
  podeReceita: boolean;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
  aoAbrirExistente: (lancamentoId: string) => void;
  aoAvisar: (aviso: AvisoDaAba) => void;
}) {
  const { usuario } = useSessionUser();
  const { leitura } = useOpcoesDoFinanceiro();
  const erro = leitura.tipo === "erro";
  const avisou = useRef(false);
  useEffect(() => {
    if (!erro || avisou.current) return;
    avisou.current = true;
    aoAvisar({ texto: "Não foi possível carregar as categorias e as contas. Tente de novo em instantes.", tom: "erro" });
    aoFechar();
  }, [erro]);

  if (leitura.tipo !== "pronto" || !usuario) return null;
  const gerente = usuario.acesso.plataforma !== null || alcancaDepartamento(usuario.acesso, "financeiro", "gerente");
  return <NovoLancamento opcoes={leitura.opcoes} usuario={{ id: usuario.id, nome: usuario.name }} permissao={{ gerente, recebe: podeReceita }} podeDespesa={podeDespesa} podeReceita={podeReceita}
    projetoInicial={projeto} aoCancelar={aoFechar} aoCriar={(l: Lancamento) => aoConcluido(`${l.codigo} criado neste projeto.`)} aoAbrirExistente={aoAbrirExistente} />;
}
