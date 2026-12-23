"use client";

import type { CreateActivityRequest, PipelinePerson } from "@plugga/shared";
import { Target } from "lucide-react";
import { useEffect, useState } from "react";

import type { DadosAgendamento } from "../../lib/agendamento-atividade";
import { buscarClientesParaNegocio, type ErroDoFormulario } from "../../lib/clientes";
import { useSessionUser } from "../../lib/use-session-user";
import { AgendamentoAtividadeModal } from "../pipelines/agendamento-atividade-form";
import { CampoDeMenu } from "../suprimentos/menu-com-busca";
import { alvoDaOpcao, opcoesDeAlvoNaBusca } from "./agenda-de-atividades";
import type { NegocioDaAgenda } from "./atividades-view";

const semRascunho = () => {};

/** "Nova tarefa" da agenda: o formulário da ficha do lead, com a escolha do lead ou cliente antes dos campos. */
export function NovaTarefaDaAgenda({ negocios, clientes, clientesInativos, pode, pessoas, ownerId, salvando, erro, aoCriar, aoFechar }: {
  negocios: Record<string, NegocioDaAgenda>; clientes: Record<string, string>; clientesInativos: string[]; pode: { deal: boolean; client: boolean };
  pessoas: { deal: PipelinePerson[]; client: PipelinePerson[] }; ownerId: string; salvando: boolean; erro: ErroDoFormulario | null;
  aoCriar: (dados: Omit<CreateActivityRequest, keyof DadosAgendamento> & DadosAgendamento) => Promise<boolean>; aoFechar: () => void;
}) {
  const [alvo, setAlvo] = useState("");
  const [faltaAlvo, setFaltaAlvo] = useState(false);
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<{ termo: string; itens: { id: string; name: string }[] } | null>(null);
  const [escolhida, setEscolhida] = useState<ReturnType<typeof opcoesDeAlvoNaBusca>[number]>();
  const { usuario } = useSessionUser();
  const busca = termo.trim();
  const procurando = pode.client && busca.length >= 2;
  useEffect(() => {
    if (!procurando) return;
    let vivo = true;
    const espera = setTimeout(() => {
      void buscarClientesParaNegocio(busca, usuario?.acesso).then((itens) => { if (vivo) setAchados({ termo: busca, itens }); });
    }, 250);
    return () => { vivo = false; clearTimeout(espera); };
  }, [busca, procurando, usuario?.acesso]);
  const opcoes = opcoesDeAlvoNaBusca(negocios, busca, clientes, clientesInativos, achados?.itens ?? null, pode);
  // O escolhido continua na lista (e no gatilho) depois que a busca é limpa.
  if (!busca && escolhida && !opcoes.some((opcao) => opcao.value === escolhida.value)) opcoes.push(escolhida);
  return <AgendamentoAtividadeModal pessoas={pessoas[alvo.startsWith("client:") || !pode.deal ? "client" : "deal"]} ownerId={ownerId} salvando={salvando} erro={erro} aoAlterarRascunho={semRascunho} aoFechar={aoFechar}
    antes={<CampoDeMenu label="Lead ou cliente" icon={<Target size={16} aria-hidden="true" />} options={opcoes} value={alvo} disabled={salvando} sempreComBusca
      aoBuscar={setTermo} buscando={procurando && achados?.termo !== busca}
      error={faltaAlvo ? "Escolha o lead ou o cliente." : undefined} onChange={(valor) => { setEscolhida(opcoes.find((opcao) => opcao.value === valor)); setTermo(""); setAlvo(valor); setFaltaAlvo(false); }} />}
    validarAntes={() => { setFaltaAlvo(!alvo); return !!alvo; }}
    aoSalvar={async (dados, requestId) => {
      const target = alvoDaOpcao(alvo);
      return !!target && await aoCriar({ ...dados, requestId, target });
    }} />;
}
