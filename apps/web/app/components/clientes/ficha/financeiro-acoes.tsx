"use client";

import type { AcaoDoLancamento, ClientesDoFinanceiroResposta, Lancamento, OpcoesDoFinanceiro, TipoDeAnexo } from "@plugga/shared";
import { useEffect, useState } from "react";

import { enviar } from "../../../lib/clientes";
import { hojeEmManaus } from "../../../lib/compras";
import { RegistrarRecebimento } from "../../financeiro/acoes-do-lancamento";
import { enviarAnexo } from "../../financeiro/anexos-do-lancamento";
import { NovaCobranca } from "../../financeiro/cobranca-e-comprovantes";
import { MotivoDoCancelamento } from "../../financeiro/ficha-do-lancamento";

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

  async function agir(lancamento: Lancamento, acao: AcaoDoLancamento): Promise<boolean> {
    const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${lancamento.id}/acoes`, "POST", acao);
    if (!r.ok) {
      aoFalhar(Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem);
      return false;
    }
    aoMudar();
    return true;
  }

  if (janela.tipo === "cancelar") {
    const { lancamento } = janela;
    return <MotivoDoCancelamento codigo={lancamento.codigo} aoVoltar={aoFechar} aoConfirmar={(motivo) => agir(lancamento, { acao: "cancelar", motivo })} />;
  }
  if (!opcoes) return null;
  if (janela.tipo === "nova") {
    if (clienteDaCobranca === undefined) return null;
    return <NovaCobranca opcoes={opcoes} clienteInicial={clienteDaCobranca} aoCancelar={aoFechar} aoSalvar={() => aoMudar()} aoAbrirExistente={(id) => aoMudar(id)} />;
  }
  const { lancamento } = janela;
  return <RegistrarRecebimento l={lancamento} opcoes={opcoes} hoje={hojeEmManaus()} aoVoltar={aoFechar}
    aoAgir={(acao) => agir(lancamento, acao)}
    aoAnexar={async (tipo: TipoDeAnexo, arquivo: File) => {
      const r = await enviarAnexo(lancamento.id, tipo, arquivo);
      return r.ok ? null : (Object.values(r.erro.porCampo)[0] ?? r.erro.mensagem);
    }} />;
}
