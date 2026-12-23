"use client";

import { alcancaDepartamento, type AcaoDoLancamento, type Lancamento, type TipoDeAnexo } from "@plugga/shared";
import { useEffect, useRef, useState } from "react";

import { tituloDaDespesa } from "../../../lib/janelas-do-lancamento";
import { useSessionUser } from "../../../lib/use-session-user";
import type { BaixaDoComprovante } from "../../../lib/anexo-do-lancamento";
import { executarAcao, enviarAnexo, lerLancamento } from "../lancamentos/acoes-da-receita";
import { AnexosDoLancamentoJanela } from "../lancamentos/anexos-do-lancamento-janela";
import { EditarLancamento } from "../lancamentos/editar-lancamento";
import { JanelaDoLancamento } from "../lancamentos/janela-do-lancamento";
import { RegistrarPagamento } from "../lancamentos/registrar-pagamento";
import { useOpcoesDoFinanceiro } from "../use-opcoes-do-financeiro";
import type { AvisoDaAba } from "./aba-de-contas";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

export type ModoDaJanelaDoLancamento = "detalhes" | "pagamento" | "editar" | "anexos";

const primeiraFalha = (erro: { mensagem: string; porCampo: Record<string, string> }): string => Object.values(erro.porCampo)[0] ?? erro.mensagem;

/**
 * Uma janela de Lançamentos aberta a partir do Centro de custo: Ver detalhes (a mesma da despesa e da receita), Registrar pagamento, Editar e
 * Anexar arquivo. Lê o lançamento e as opções do Financeiro pelas mesmas rotas de Lançamentos e monta as peças de lá, sem copiar nada.
 * Depois de gravar, `aoConcluido(mensagem)` avisa a janela do projeto, que recarrega e fecha esta.
 */
export function JanelaDeLancamentoDoProjeto({ id, modo: modoPedido, aoFechar, aoConcluido, aoAtualizou, aoAvisar }: {
  id: string;
  modo: ModoDaJanelaDoLancamento;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
  /** Gravou sem concluir (os detalhes ficam abertos): só recarrega o projeto. */
  aoAtualizou: () => void;
  aoAvisar: (aviso: AvisoDaAba) => void;
}) {
  const { usuario } = useSessionUser();
  const { leitura } = useOpcoesDoFinanceiro();
  const [l, setL] = useState<Lancamento | null>(null);
  const [modo, setModo] = useState<ModoDaJanelaDoLancamento>(modoPedido);
  const fechou = useRef(false);

  useEffect(() => {
    let vivo = true;
    void lerLancamento(id).then((r) => {
      if (!vivo || fechou.current) return;
      if (!r.ok) { fechou.current = true; aoAvisar({ texto: primeiraFalha(r.erro), tom: "erro" }); aoFechar(); return; }
      const pedido = modoPedido;
      // O que a pessoa pediu e a conta ainda não permite vira os detalhes, com a razão.
      if (pedido === "pagamento" && !r.dados.acoesPermitidas.includes("registrar_pagamento")) {
        setModo("detalhes");
        aoAvisar({ texto: r.dados.cancelado ? "Esta conta foi cancelada." : r.dados.etapa === "aberta" ? "Esta conta ainda precisa ser aprovada antes do pagamento. Abra os detalhes para aprovar." : "Esta conta não pode receber pagamento agora.", tom: "erro" });
      } else if (pedido === "editar" && !r.dados.podeEditar) {
        setModo("detalhes");
        aoAvisar({ texto: "Este lançamento não pode ser editado agora.", tom: "erro" });
      }
      setL(r.dados);
    });
    return () => { vivo = false; };
    // A janela abre uma vez por lançamento: o aviso e o fechamento da tela de cima não entram na dependência.
  }, [id]);

  const semOpcoes = modo === "editar" && leitura.tipo === "erro";
  useEffect(() => {
    if (!semOpcoes || fechou.current) return;
    fechou.current = true;
    aoAvisar({ texto: "Não foi possível carregar as categorias e as contas para editar. Tente de novo.", tom: "erro" });
    aoFechar();
  }, [semOpcoes]);

  if (!l) return null;
  const opcoes = leitura.tipo === "pronto" ? leitura.opcoes : null;
  const gerente = usuario ? usuario.acesso.plataforma !== null || alcancaDepartamento(usuario.acesso, "financeiro", "gerente") : false;

  async function anexar(tipo: TipoDeAnexo, arquivo: File, baixa?: BaixaDoComprovante): Promise<string | null> {
    const r = await enviarAnexo(l!.id, tipo, arquivo, baixa);
    if (!r.ok) return primeiraFalha(r.erro);
    setL(r.dados); aoAtualizou();
    return null;
  }

  async function executar(acao: AcaoDoLancamento): Promise<string | null> {
    const r = await executarAcao(l!.id, acao);
    if (!r.ok) return fraseDaRecusa(r.erro);
    setL(r.dados);
    return null;
  }

  if (modo === "detalhes") return <JanelaDoLancamento lancamento={l} opcoes={opcoes} gerente={gerente} aoFechar={aoFechar} aoAtualizar={aoAtualizou} />;
  if (modo === "anexos") return <AnexosDoLancamentoJanela lancamento={l} titulo={tituloDaDespesa(l)} aoEnviar={anexar} aoFechar={aoFechar} />;

  // Pagamento e edição precisam das opções (bancos, categorias); enquanto elas chegam, a janela não abre.
  if (leitura.tipo === "lendo") return null;
  if (modo === "pagamento") {
    return <RegistrarPagamento lancamento={l} opcoes={opcoes} aoAnexar={anexar} aoExecutar={executar} aoPago={() => aoConcluido(`Pagamento de ${l.codigo} registrado.`)} aoCancelar={aoFechar} />;
  }
  if (!opcoes) return null;
  return <EditarLancamento lancamento={l} opcoes={opcoes} gerente={gerente} aoCancelar={aoFechar} aoGravouParte={() => aoAtualizou()} aoSalvo={(novo) => aoConcluido(`${novo.codigo} atualizado.`)} />;
}
