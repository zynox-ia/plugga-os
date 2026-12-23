"use client";

import Link from "next/link";
import { Archive, Banknote, Building, ClipboardList, Download, Ellipsis, FileText, FolderOpen, Kanban, LayoutDashboard, MapPin, Pencil, SolarPanel, ToggleRight, User, UserRound, Users, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import type { ClientDetail, ClientDuplicateCandidate, ClientOwner } from "@plugga/shared";

import { documentoFormatado, enviar, hrefDaFicha, ROTULO_MOTIVO, ROTULO_TIPO } from "../lib/clientes";
import { permissoesNoCrm } from "../lib/negocios";
import { useSessionUser } from "../lib/use-session-user";
import { COMPONENTE_DA_ABA } from "./clientes/ficha/abas";
import estilos from "./clientes/ficha/casca-da-ficha.module.css";
import { ABAS_DA_FICHA, type AcaoDoCabecalho, type IdDaAba } from "./clientes/ficha/tipos";
import { ExportarClientePopup } from "./clientes/ficha/exportar-cliente-popup";
import { InativarClientePopup } from "./clientes/ficha/inativar-cliente-popup";
import { FecharModal, Modal } from "./modal";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/shadcn/popover";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;
const ICONE_DA_ABA: Record<IdDaAba, LucideIcon> = {
  geral: LayoutDashboard,
  perfil: Users,
  projetos: Kanban,
  propostas: FileText,
  contratos: ClipboardList,
  financeiro: Banknote,
  documentos: FolderOpen,
};

/**
 * Ficha do cliente (Figma CRM / 05A): modal por cima da lista, com endereço próprio
 * (`/clientes?cliente=<id>`). A casca (cabeçalho, faixa de 7 abas, menu Mais ações) mora aqui;
 * o conteúdo de cada aba vem de `clientes/ficha/abas.tsx`.
 */
export function FichaCliente({
  cliente: inicial,
  responsaveis,
  avisos,
  aoFechar,
}: {
  cliente: ClientDetail;
  responsaveis: ClientOwner[];
  avisos: ClientDuplicateCandidate[];
  aoFechar: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const { usuario } = useSessionUser();
  const pode = permissoesNoCrm(usuario?.acesso, "crm.clientes");
  // O projeto do cliente é o do negócio (e a conta vai nos documentos dele): quem grava é o Pipelines.
  const podeNoNegocio = permissoesNoCrm(usuario?.acesso, "crm.pipelines").editar;
  const [cliente, setCliente] = useState(inicial);
  const [aba, setAba] = useState<IdDaAba>("geral");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [inativando, setInativando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [acao, setAcao] = useState<AcaoDoCabecalho | null>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const menu = useRef<HTMLDivElement>(null);
  // O menu abre dentro do <dialog>: o elemento só existe depois da montagem.
  const guardarDialogo = useCallback((elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null), []);

  // A lista por trás é recarregada depois de cada mudança; a ficha acompanha.
  useEffect(() => setCliente(inicial), [inicial]);

  function atualizar(novo: ClientDetail) {
    setCliente(novo);
    setErro(null);
    router.refresh();
  }

  async function mudarSituacao(motivo?: string) {
    setOcupado(true);
    const ativar = !cliente.active;
    const resposta = await enviar<ClientDetail>(`/api/clientes/${cliente.id}/${ativar ? "activate" : "inactivate"}`, "POST", motivo ? { reason: motivo } : {});
    setOcupado(false);
    setInativando(false);
    if (resposta.ok) atualizar(resposta.dados);
    else setErro(resposta.erro.mensagem);
  }

  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const indiceAtual = ABAS_DA_FICHA.findIndex((item) => item.id === aba);
    const focado = botoes.current.findIndex((botao) => botao === evento.target);
    const indice = focado >= 0 ? focado : indiceAtual;
    const total = ABAS_DA_FICHA.length;
    const proximo = evento.key === "ArrowRight" ? (indice + 1) % total
      : evento.key === "ArrowLeft" ? (indice + total - 1) % total
      : evento.key === "Home" ? 0 : evento.key === "End" ? total - 1 : -1;
    if (proximo < 0) return;
    evento.preventDefault();
    trocarAba(ABAS_DA_FICHA[proximo]!.id);
    botoes.current[proximo]?.focus();
  }

  const ehPj = cliente.personType === "pj";
  const documento = documentoFormatado(cliente.personType, cliente.document);
  const local = [cliente.city, cliente.state].filter(Boolean).join(" / ");
  const identificacao = `${ehPj ? "CNPJ" : "CPF"} ${documento ?? "—"}`;
  const Conteudo = COMPONENTE_DA_ABA[aba];
  function editarPerfil() { setAba("perfil"); setEditando(true); }
  function trocarAba(nova: IdDaAba) { setAba(nova); setEditando(false); }
  const escolher = (acao: () => void) => () => { setMenuAberto(false); acao(); };

  return (
    <Modal rotulo={`Ficha de ${cliente.name}`} largura="larga" className={estilos.dialogo} aoFechar={aoFechar}>
      <header className={estilos.cabecalho} ref={guardarDialogo}>
        <div className={estilos.icone} aria-hidden="true">{ehPj ? <Building size={22} {...ICONE} /> : <UserRound size={22} {...ICONE} />}</div>
        <div className={estilos.titulo}>
          <h2>{cliente.name}</h2>
          <div className={estilos.metadados}>
            <span className={`${estilos.identificacao} ${estilos.somenteDesktop}`}>{identificacao}</span>
            <span className={`${estilos.identificacao} ${estilos.somenteMobile}`}>{ROTULO_TIPO[cliente.personType]}</span>
            {local ? <>
              <span className={estilos.separador} aria-hidden="true">·</span>
              <span className={estilos.local}><MapPin size={14} {...ICONE} />{local}</span>
            </> : null}
            {cliente.owner ? <>
              <span className={estilos.separador} aria-hidden="true">·</span>
              <span className={estilos.responsavel} title={`Responsável: ${cliente.owner.name}`}><span className={estilos.avatarMini} aria-hidden="true"><User size={12} {...ICONE} /></span><span>{cliente.owner.name}</span></span>
            </> : null}
            <span className={estilos.situacao} data-situacao={cliente.active ? "ativo" : "inativo"}><i aria-hidden="true" />{cliente.active ? "Ativo" : "Inativo"}</span>
          </div>
        </div>
        <div className={estilos.controles} data-editando={editando && aba === "perfil" ? "true" : undefined}>
          {acao ? (
            <button type="button" className={`${estilos.botao} ${estilos.botaoPrimario}`} aria-label={acao.rotulo} title={acao.desabilitado ? acao.motivo : undefined} disabled={acao.desabilitado || ocupado} onClick={acao.aoClicar}>
              <acao.icone size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.rotuloDoBotao}>{acao.rotulo}</span>
            </button>
          ) : pode.editar ? (
            <button type="button" className={estilos.botao} aria-label="Editar" disabled={ocupado} onClick={editarPerfil}>
              <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.rotuloDoBotao}>Editar</span>
            </button>
          ) : null}
          <Popover open={menuAberto} onOpenChange={setMenuAberto}>
            <PopoverTrigger asChild>
              <button type="button" className={`${estilos.botaoVidro} ${estilos.maisAcoes}`} aria-label="Mais ações do cliente" aria-haspopup="menu" aria-expanded={menuAberto} disabled={ocupado}><Ellipsis size={18} {...ICONE} /></button>
            </PopoverTrigger>
            <PopoverContent ref={menu} container={dialogo} className={estilos.menu} align="end" sideOffset={8} role="menu" aria-label="Ações do cliente"
              onOpenAutoFocus={(evento) => { evento.preventDefault(); menu.current?.querySelector<HTMLButtonElement>("button")?.focus(); }}
              onKeyDown={(evento) => {
                const itens = Array.from(evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
                const atual = itens.indexOf(document.activeElement as HTMLButtonElement);
                const proximo = evento.key === "ArrowDown" ? (atual + 1) % itens.length : evento.key === "ArrowUp" ? (atual + itens.length - 1) % itens.length : evento.key === "Home" ? 0 : evento.key === "End" ? itens.length - 1 : -1;
                if (proximo >= 0) { evento.preventDefault(); itens[proximo]?.focus(); }
                if (evento.key === "Tab") setMenuAberto(false);
              }}>
              {pode.editar ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(editarPerfil)}><Pencil size={16} {...ICONE} />Editar cliente</button> : null}
              {podeNoNegocio ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(() => setAba("projetos"))}><SolarPanel size={16} {...ICONE} />Novo projeto</button> : null}
              <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(() => setAba("propostas"))}><ClipboardList size={16} {...ICONE} />Nova proposta</button>
              <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(() => setExportando(true))}><Download size={16} {...ICONE} />Exportar dados</button>
              {pode.editar ? <>
                <span className={estilos.menuDivisor} role="separator" />
                {cliente.active
                  ? <button type="button" role="menuitem" className={`${estilos.menuItem} ${estilos.menuPerigo}`} onClick={escolher(() => setInativando(true))}><Archive size={16} {...ICONE} />Inativar cliente</button>
                  : <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(() => void mudarSituacao())}><ToggleRight size={16} {...ICONE} />Reativar cliente</button>}
              </> : null}
            </PopoverContent>
          </Popover>
          <FecharModal>{(fechar) => <button type="button" className={estilos.botaoVidro} aria-label="Fechar ficha" onClick={fechar}><X size={18} {...ICONE} /></button>}</FecharModal>
        </div>
      </header>

      <div className={estilos.abas} role="tablist" aria-label="Seções da ficha" aria-orientation="horizontal" onKeyDown={navegar}>
        <div className={estilos.seletorDeAbas} role="presentation">
          {ABAS_DA_FICHA.map((item, indice) => {
            const Icone = ICONE_DA_ABA[item.id];
            return (
              <button key={item.id} ref={(elemento) => { botoes.current[indice] = elemento; }} type="button" role="tab" id={`${id}-${item.id}`} aria-label={item.rotulo}
                aria-selected={aba === item.id} aria-controls={`${id}-painel`} tabIndex={aba === item.id ? 0 : -1} className={estilos.aba} onClick={() => trocarAba(item.id)}>
                <Icone size={16} {...ICONE} /><span className={estilos.rotuloDaAba}>{item.rotulo}</span>
              </button>
            );
          })}
        </div>
      </div>

      <section id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} className={estilos.corpo}>
        <div className={estilos.avisos}>
          {erro ? <p className={estilos.aviso} data-tom="erro" role="alert">{erro}</p> : null}
          {avisos.length > 0 ? (
            <div className={estilos.aviso} role="status">
              Cliente cadastrado. Confira se não é um destes:
              <ul>
                {avisos.map((candidato) => (
                  <li key={candidato.id}>
                    <Link href={hrefDaFicha(candidato.id)}>{candidato.name}</Link> · mesmo {candidato.matchedOn.map((m) => ROTULO_MOTIVO[m]).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <Conteudo key={aba} cliente={cliente} responsaveis={responsaveis} aoAtualizar={atualizar} aoIrParaAba={trocarAba} definirAcaoDoCabecalho={setAcao} editando={editando && aba === "perfil"} definirEditando={setEditando} />
      </section>

      {exportando ? <ExportarClientePopup cliente={cliente} aoVoltar={() => setExportando(false)} /> : null}
      {inativando ? <InativarClientePopup nome={cliente.name} ocupado={ocupado} aoConfirmar={(motivo) => void mudarSituacao(motivo)} aoVoltar={() => setInativando(false)} /> : null}
    </Modal>
  );
}
