"use client";

import type { Fornecedor, HistoricoDeCotacoesResposta, DesempenhoDoFornecedor, DadosDePagamentoRevelados, RevelarDadosDePagamento } from "@plugga/shared";
import { Banknote, CircleCheck, CreditCard, Ellipsis, LayoutDashboard, MapPin, MessageCircle, Pencil, User, X, type LucideIcon } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { avisoDeCopia, linksDoTelefone, nomeDoFornecedor } from "../../../lib/fornecedores";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import { FecharModal, Modal } from "../../modal";
import { AbaCotacoes } from "./aba-cotacoes";
import { AbaPagamento } from "./aba-pagamento";
import { AbaVisaoGeral } from "./aba-visao-geral";
import estilos from "./janela-detalhes.module.css";
import { itensDoMenuDaFicha, rotuloDaCategoria } from "./pecas";

export type DadosDaFicha = { fornecedor: Fornecedor; desempenho: DesempenhoDoFornecedor | null; cotacoes: HistoricoDeCotacoesResposta | null };

type Aba = "geral" | "cotacoes" | "pagamento";

const ABAS: { id: Aba; titulo: string; icone: LucideIcon }[] = [
  { id: "geral", titulo: "Visão geral", icone: LayoutDashboard },
  { id: "cotacoes", titulo: "Cotações", icone: Banknote },
  { id: "pagamento", titulo: "Pagamento", icone: CreditCard },
];

/** Os detalhes do fornecedor (Figma 02G a 02I): cabeçalho em degradê e três abas. */
export function JanelaDetalhes({ dados, ano, podeAbrirCompras, ocupado, erro, aoFechar, aoEditar, aoMudarSituacao }: {
  dados: DadosDaFicha;
  ano: string;
  podeAbrirCompras: boolean;
  /** Uma ação da tela (abrir a edição, reativar) em andamento. */
  ocupado: boolean;
  erro: string | null;
  aoFechar: () => void;
  aoEditar: () => void;
  aoMudarSituacao: () => void;
}) {
  const id = useId();
  const f = dados.fornecedor;
  const nome = nomeDoFornecedor(f);
  const [aba, setAba] = useState<Aba>("geral");
  const [aviso, setAviso] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const Categoria = ICONE_DA_CATEGORIA[f.categoria];
  const whatsapp = f.ativo ? linksDoTelefone(f.telefone)?.whatsapp : undefined;
  const local = [f.cidade, f.uf].filter(Boolean).join(", ");

  async function copiar(texto: string, rotulo: string) {
    try { await navigator.clipboard.writeText(texto); setFalha(null); setAviso(avisoDeCopia(rotulo)); }
    catch { setAviso(null); setFalha(`Não foi possível copiar: ${rotulo}. Selecione e copie à mão.`); }
  }

  /** O completo vem de uma rota própria, que grava quem pediu e por quê. */
  async function revelar(corpo: RevelarDadosDePagamento): Promise<DadosDePagamentoRevelados | null> {
    const r = await enviar<DadosDePagamentoRevelados>(`/api/suprimentos/fornecedores/${f.id}/dados-de-pagamento/revelar`, "POST", corpo);
    if (r.ok) { setFalha(null); return r.dados; }
    setAviso(null); setFalha(`Não foi possível abrir os dados de pagamento: ${r.erro.mensagem}`);
    return null;
  }

  function navegar(e: KeyboardEvent<HTMLDivElement>) {
    const i = ABAS.findIndex((a) => a.id === aba);
    const j = e.key === "ArrowRight" ? (i + 1) % ABAS.length : e.key === "ArrowLeft" ? (i - 1 + ABAS.length) % ABAS.length : e.key === "Home" ? 0 : e.key === "End" ? ABAS.length - 1 : null;
    if (j === null) return;
    e.preventDefault();
    setAba(ABAS[j]!.id);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-aba="${ABAS[j]!.id}"]`)?.focus();
  }

  const mensagemDeErro = falha ?? erro;

  return <Modal rotulo={`Fornecedor ${nome}`} aoFechar={aoFechar} largura="larga" className={estilos.dialogo}>
    <div className={estilos.janela} ref={(el) => setDialogo(el?.closest("dialog") ?? null)}>
      <header className={estilos.cabecalho}>
        <span className={estilos.marca} aria-hidden="true"><Categoria size={24} {...ICONE} /></span>
        <div className={estilos.identidade}>
          <p className={estilos.categoriaNoTopo}>{rotuloDaCategoria(f.categoria)}</p>
          <h2>{nome}</h2>
          <ul>
            <li className={estilos.categoria}><Categoria size={14} {...ICONE} />{rotuloDaCategoria(f.categoria)}</li>
            {local ? <li><MapPin size={14} {...ICONE} />{local}</li> : null}
            {f.contatoNome ? <li><User size={14} {...ICONE} />{f.contatoNome}</li> : null}
            <li className={estilos.situacao} data-ativo={f.ativo ? "true" : undefined}>{f.ativo ? "Ativo" : "Inativo"}</li>
          </ul>
        </div>
        <div className={estilos.controles}>
          {whatsapp ? <a className={estilos.whatsapp} href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><MessageCircle size={16} {...ICONE} /><span>WhatsApp</span></a> : null}
          <button type="button" className={estilos.editar} disabled={ocupado} onClick={aoEditar} aria-label="Editar fornecedor"><Pencil size={16} {...ICONE} /><span>Editar</span></button>
          <MenuDeAcoes rotulo={`Ações de ${nome}`} container={dialogo}
            itens={itensDoMenuDaFicha(f, { aoCopiarEmail: () => void copiar(f.email!, "E-mail"), aoMudarSituacao })}
            gatilho={<button type="button" className={estilos.botaoDoTopo} aria-label={`Mais ações de ${nome}`}><Ellipsis size={18} {...ICONE} /></button>} />
          <FecharModal>{(fechar) => <button type="button" className={estilos.botaoDoTopo} onClick={fechar} aria-label="Fechar"><X size={18} {...ICONE} /></button>}</FecharModal>
        </div>
      </header>
      <div className={estilos.abas} role="tablist" aria-label="Seções do fornecedor" onKeyDown={navegar}>
        {ABAS.map((a) => <button key={a.id} type="button" role="tab" data-aba={a.id} id={`${id}-${a.id}`} aria-controls={`${id}-painel`} aria-selected={aba === a.id} aria-label={a.titulo} title={a.titulo} tabIndex={aba === a.id ? 0 : -1} onClick={() => setAba(a.id)}>
          <a.icone size={16} {...ICONE} /><span>{a.titulo}</span>
        </button>)}
      </div>
      <div className={estilos.corpo} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} aria-busy={ocupado}>
        {mensagemDeErro ? <p role="alert" className={`${m.aviso} ${m.avisoErro}`}>{mensagemDeErro}</p> : null}
        {aviso ? <p role="status" className={m.aviso}><CircleCheck size={16} {...ICONE} />{aviso}</p> : null}
        {aba === "geral" ? <AbaVisaoGeral fornecedor={f} desempenho={dados.desempenho} ano={ano} /> : null}
        {aba === "cotacoes" ? <AbaCotacoes historico={dados.cotacoes} podeAbrirCompras={podeAbrirCompras} /> : null}
        {aba === "pagamento" ? <AbaPagamento fornecedor={f} aoRevelar={(motivo, campo) => revelar({ motivo, campo })} aoCopiar={(t, r) => void copiar(t, r)} /> : null}
      </div>
    </div>
  </Modal>;
}
