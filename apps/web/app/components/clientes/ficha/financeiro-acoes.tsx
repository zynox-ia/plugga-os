"use client";

import type { ClientesDoFinanceiroResposta, Lancamento, OpcoesDoFinanceiro } from "@plugga/shared";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { executarAcao } from "../../financeiro/lancamentos/acoes-da-receita";
import { RegistrarRecebimento } from "../../financeiro/lancamentos/registrar-recebimento";
import { NovoLancamento } from "../../financeiro/novo-lancamento/novo-lancamento";
import { PopupPadrao } from "../base/popup-padrao";

/** Diálogo do Financeiro aberto a partir da ficha do cliente (as regras e permissões são as da API). */
export type JanelaDoFinanceiro =
  | { tipo: "nova" }
  | { tipo: "receber"; lancamento: Lancamento }
  | { tipo: "cancelar"; lancamento: Lancamento };

type Cliente = ClientesDoFinanceiroResposta["itens"][number];

/**
 * "Nova cobrança", "Marcar como paga" e "Excluir cobrança" da aba Financeiro. O Figma não desenha os formulários:
 * são os do módulo Financeiro (criar cobrança, registrar recebimento e cancelar com motivo).
 * `aoMudar` recarrega a lista; `aoFalhar` leva a mensagem para a aba, com o diálogo já fechado.
 */
export function AcoesDoFinanceiro({ janela, cliente, aoFechar, aoMudar, aoFalhar }: {
  janela: JanelaDoFinanceiro;
  cliente: { id: string; name: string };
  aoFechar: () => void;
  /** `abrir`: id da cobrança já existente que a pessoa pediu para ver. */
  aoMudar: (abrir?: string) => void;
  aoFalhar: (mensagem: string) => void;
}) {
  const [opcoes, setOpcoes] = useState<OpcoesDoFinanceiro | null>(null);
  const [clienteDaCobranca, setClienteDaCobranca] = useState<Cliente | null | undefined>(undefined);
  const precisaDeOpcoes = janela.tipo !== "cancelar";

  useEffect(() => {
    if (!precisaDeOpcoes) return;
    const controle = new AbortController();
    void enviar<OpcoesDoFinanceiro>("/api/financeiro/opcoes", "GET", undefined, controle.signal).then((r) => {
      if (controle.signal.aborted) return;
      if (r.ok) setOpcoes(r.dados);
      else aoFalhar(r.erro.mensagem);
    });
    return () => controle.abort();
  }, [precisaDeOpcoes, aoFalhar]);

  // "Nova cobrança" já abre com o cliente da ficha (e as UCs dele).
  useEffect(() => {
    if (janela.tipo !== "nova") return;
    const controle = new AbortController();
    void enviar<ClientesDoFinanceiroResposta>(`/api/financeiro/clientes?${new URLSearchParams({ busca: cliente.name.slice(0, 120) })}`, "GET", undefined, controle.signal).then((r) => {
      if (!controle.signal.aborted) setClienteDaCobranca(r.ok ? (r.dados.itens.find((c) => c.id === cliente.id) ?? null) : null);
    });
    return () => controle.abort();
  }, [janela.tipo, cliente.id, cliente.name]);

  const [cancelando, setCancelando] = useState(false);

  // Cancelar a receita não pede motivo (a API guarda um texto padrão).
  async function cancelar(lancamento: Lancamento) {
    setCancelando(true);
    const r = await executarAcao(lancamento.id, { acao: "cancelar" });
    setCancelando(false);
    if (!r.ok) { aoFalhar(Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem); return; }
    aoMudar();
  }

  if (janela.tipo === "cancelar") {
    const { lancamento } = janela;
    return <PopupPadrao titulo="Cancelar esta receita?" mensagem={`${lancamento.codigo} sai da lista de cobranças deste cliente. O que já foi feito fica guardado.`} tom="perigo" icone={X} rotuloDoVoltar="Voltar"
      rotuloDaAcao={cancelando ? "Cancelando…" : "Cancelar receita"} iconeDaAcao={X} acaoDesabilitada={cancelando} aoVoltar={() => { if (!cancelando) aoFechar(); }} aoConfirmar={() => void cancelar(lancamento)} />;
  }
  if (!opcoes) return null;
  if (janela.tipo === "nova") {
    if (clienteDaCobranca === undefined) return null;
    // A janela Novo lançamento já em Receita, com o cliente da ficha (e as UCs dele).
    return <NovoLancamento opcoes={opcoes} usuario={{ id: "", nome: "" }} permissao={{ gerente: false, recebe: true }} podeDespesa={false} podeReceita clienteInicial={clienteDaCobranca}
      aoCancelar={aoFechar} aoCriar={() => aoMudar()} aoAbrirExistente={(id) => aoMudar(id)} />;
  }
  const { lancamento } = janela;
  return <RegistrarRecebimento lancamento={lancamento} opcoes={opcoes} aoVoltar={aoFechar} aoConcluir={() => aoMudar()} aoConflito={() => aoMudar()} />;
}
