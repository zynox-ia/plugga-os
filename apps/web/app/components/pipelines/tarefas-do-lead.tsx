"use client";

import type { Activity, ActivityStatus, PipelinePerson } from "@plugga/shared";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, Clock, History, Kanban, ListTodo, Mail, MapPin, Pencil, Phone, Play, Plus, RotateCcw, Users, User, Ellipsis, type LucideIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { alteracoesDoAgendamento } from "../../lib/agendamento-atividade";
import { responsaveisDaAtividade } from "../../lib/negocios";
import { useSessionUser } from "../../lib/use-session-user";
import { AgendamentoAtividadeModal, TIPOS_ATIVIDADE } from "./agendamento-atividade-form";
import { AtendimentoInicialModal } from "./atendimento-inicial-modal";
import { IconeWhatsapp } from "./icone-whatsapp";
import { ConcluirAtividadeModal } from "./concluir-atividade-modal";
import { HistoricoAtividadeModal } from "./historico-atividade-modal";
import { prazoDaTarefa, tomDoPrazo } from "./tarefas-formato";
import type { ControleAtividadesDoNegocio } from "./use-atividades-do-negocio";
import estilos from "./tarefas-do-lead.module.css";

const COLUNAS = [
  { id: "todo", nome: "A fazer" },
  { id: "doing", nome: "Em andamento" },
  { id: "done", nome: "Concluído" },
] as const;
type Janela = { tipo: "nova" } | { tipo: "editar" | "concluir" | "historico"; atividade: Activity };

export function TarefasDoLead({ negocioId, nomeLead, controle, responsaveis, responsavelInicial, aoAlterarRascunho, pode }: {
  pode: { criar: boolean; editar: boolean };
  negocioId: string; nomeLead: string; controle: ControleAtividadesDoNegocio; responsaveis: PipelinePerson[]; responsavelInicial: string;
  aoAlterarRascunho: (alterado: boolean) => void;
}) {
  const [janela, setJanela] = useState<Janela | null>(null);
  const [mensagem, setMensagem] = useState("");
  const { usuario } = useSessionUser();
  const [alvo, setAlvo] = useState<ActivityStatus | null>(null);
  const arrastando = useRef<Activity | null>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const focoPendente = useRef<string | null>(null);
  const prefixo = useId();
  const bloqueado = controle.salvando || controle.carregando;
  // Sem prazo vai para o fim da coluna.
  const ordenadas = [...controle.atividades].sort((a, b) => (a.currentRound.dueAt ?? "\uffff").localeCompare(b.currentRound.dueAt ?? "\uffff") || a.id.localeCompare(b.id));
  useLayoutEffect(() => {
    if (janela || !focoPendente.current) return;
    quadro.current?.querySelector<HTMLElement>(`[data-atividade-id="${focoPendente.current}"]`)?.focus({ preventScroll: true });
    focoPendente.current = null;
  }, [controle.atividades, janela]);
  const escolhiveis = responsaveisDaAtividade(usuario?.acesso, "deal", responsaveis, usuario?.id, janela?.tipo === "editar" ? janela.atividade.currentRound.ownerId : undefined);
  const donoInicial = escolhiveis.some((pessoa) => pessoa.id === responsavelInicial) ? responsavelInicial : usuario?.id ?? "";
  function fecharJanela() {
    if (janela && "atividade" in janela) focoPendente.current = janela.atividade.id;
    // Fechar depois de um erro (um conflito de versão, por exemplo) descarta o rascunho: o quadro volta aos dados atuais.
    if (controle.erro) { controle.limparErro(); controle.recarregar(); }
    setJanela(null);
  }
  function abrir(proxima: Janela) { controle.limparErro(); setJanela(proxima); }
  async function mover(atividade: Activity, destino: ActivityStatus) {
    if (!pode.editar || bloqueado || destino === "cancelled" || atividade.currentRound.status === destino || atividade.currentRound.status === "done") return;
    if (destino === "done") { abrir({ tipo: "concluir", atividade }); return; }
    focoPendente.current = atividade.id;
    if (await controle.atualizar(atividade, { status: destino })) setMensagem(`Tarefa ${atividade.title} movida para ${COLUNAS.find((coluna) => coluna.id === destino)?.nome}.`);
    else focoPendente.current = null;
  }
  const vazio = !controle.carregando && !controle.atividades.length && !controle.erro;
  const botaoNova = !pode.criar ? null : (
    <button type="button" className={estilos.novaTarefa} disabled={bloqueado} onClick={() => abrir({ tipo: "nova" })}>
      <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Nova tarefa
    </button>
  );
  return <div className={estilos.tarefas}>
    <p id={`${prefixo}-ajuda`} className={estilos.somenteLeitor}>{pode.editar ? "Arraste entre colunas ou use Alt e as setas com o cartão em foco. Para concluir, registre o resultado." : ""}</p>
    <span className={estilos.somenteLeitor} role="status">{mensagem}</span>
    {vazio ? <div className={estilos.vazio}>
      <span className={estilos.iconeDoVazio} aria-hidden="true"><ListTodo size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <div className={estilos.textosDoVazio}><h3>Nenhuma tarefa cadastrada</h3>{pode.criar ? <p>Agende uma atividade para acompanhar os próximos passos.</p> : null}</div>
      {botaoNova}
    </div> : <>
      <header className={estilos.cabecalho}>
        <div className={estilos.titulos}><h3>Tarefas do lead</h3><p>Atividades e prazos em Manaus.</p></div>
        {botaoNova}
      </header>
      {controle.erro && !janela ? <p className={estilos.aviso} role="alert">{controle.erro.mensagem}</p> : null}
      {/* Na recarga o quadro fica à vista, bloqueado, até os dados novos chegarem. */}
      {controle.carregando && !controle.atividades.length ? <p className={estilos.somenteLeitor} role="status">Carregando tarefas</p> : <div ref={quadro} className={estilos.quadro} aria-label="Tarefas do negócio">
        {COLUNAS.map((coluna) => {
          const atividades = ordenadas.filter((atividade) => atividade.currentRound.status === coluna.id);
          return <section key={coluna.id} data-estado={coluna.id} className={`${estilos.coluna}${alvo === coluna.id ? ` ${estilos.colunaAlvo}` : ""}`} aria-labelledby={`${prefixo}-${coluna.id}`}
            onDragOver={(evento) => { if (arrastando.current && !bloqueado) { evento.preventDefault(); setAlvo(coluna.id); } }}
            onDragLeave={(evento) => { if (!(evento.relatedTarget instanceof Node) || !evento.currentTarget.contains(evento.relatedTarget)) setAlvo(null); }}
            onDrop={(evento) => { evento.preventDefault(); const atividade = arrastando.current; arrastando.current = null; setAlvo(null); if (atividade) void mover(atividade, coluna.id); }}>
            <header className={estilos.topoDaColuna}>
              <Kanban size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <h3 id={`${prefixo}-${coluna.id}`}>{coluna.nome}</h3>
              <span className={estilos.quantidade} aria-label={`${atividades.length} tarefas`}>{String(atividades.length).padStart(2, "0")}</span>
            </header>
            {atividades.length ? <div className={estilos.lista}>{atividades.map((atividade) => <CartaoAtividade key={atividade.id} atividade={atividade} podeEditar={pode.editar} bloqueado={bloqueado} descricaoId={`${prefixo}-ajuda`}
              responsavel={responsaveis.find((pessoa) => pessoa.id === atividade.currentRound.ownerId)}
              aoIniciarArrasto={() => { arrastando.current = atividade; }} aoTerminarArrasto={() => { arrastando.current = null; setAlvo(null); }}
              aoMoverTeclado={(direcao) => {
                const indice = COLUNAS.findIndex((item) => item.id === atividade.currentRound.status);
                void mover(atividade, COLUNAS[Math.max(0, Math.min(2, indice + direcao))]!.id);
              }}
              aoAlternarAndamento={() => void mover(atividade, atividade.currentRound.status === "todo" ? "doing" : "todo")}
              aoEditar={() => abrir({ tipo: "editar", atividade })} aoConcluir={() => abrir({ tipo: "concluir", atividade })} aoHistorico={() => abrir({ tipo: "historico", atividade })} />)}</div> : null}
          </section>;
        })}
      </div>}
    </>}
    {janela ? createPortal(<>
      {janela.tipo === "nova" || janela.tipo === "editar" ? <AgendamentoAtividadeModal key={janela.tipo === "nova" ? "nova" : janela.atividade.id} atividade={janela.tipo === "editar" ? janela.atividade : undefined} pessoas={escolhiveis} ownerId={donoInicial} salvando={controle.salvando} erro={controle.erro} aoAlterarRascunho={aoAlterarRascunho} aoFechar={fecharJanela} aoSalvar={async (dados, requestId) => {
        const patch = janela.tipo === "editar" ? alteracoesDoAgendamento(janela.atividade, dados) : null;
        if (patch && !Object.keys(patch).length) { setMensagem("Nenhuma alteração para salvar."); return true; }
        const salva = janela.tipo === "editar" ? await controle.atualizar(janela.atividade, patch!) : await controle.criar({ ...dados, requestId, target: { kind: "deal", dealId: negocioId } });
        if (salva) setMensagem(janela.tipo === "editar" ? "Tarefa atualizada." : "Tarefa criada.");
        return !!salva;
      }} /> : null}
      {janela.tipo === "concluir" && janela.atividade.origin === "process" && janela.atividade.ruleKey === "solar:atendimento" ? <AtendimentoInicialModal atividade={janela.atividade} negocioId={negocioId} nomeLead={nomeLead} salvando={controle.salvando} erro={controle.erro} aoAlterarRascunho={aoAlterarRascunho} aoFechar={fecharJanela} aoConcluir={async (dados) => {
        const concluida = await controle.concluir(janela.atividade, dados); if (concluida) setMensagem("Tarefa concluída."); return !!concluida;
      }} /> : janela.tipo === "concluir" ? <ConcluirAtividadeModal atividade={janela.atividade} pessoas={responsaveis} podeCriar={pode.criar} salvando={controle.salvando} erro={controle.erro} aoAlterarRascunho={aoAlterarRascunho} aoFechar={fecharJanela} aoConcluir={async (dados) => {
        const concluida = await controle.concluir(janela.atividade, dados); if (concluida) setMensagem("Tarefa concluída."); return !!concluida;
      }} /> : null}
      {janela.tipo === "historico" ? <HistoricoAtividadeModal atividade={janela.atividade} pessoas={responsaveis} aoFechar={() => setJanela(null)} /> : null}
    </>, document.body) : null}
  </div>;
}

const ICONE_DO_TIPO: Record<string, LucideIcon> = { task: ListTodo, internal_task: ListTodo, call: Phone, meeting: Users, visit: MapPin, whatsapp: IconeWhatsapp, email: Mail };

/** Cartão de atividade (Figma 208:53291): tipo e rodada, concluir e menu, título, nota ou resultado, responsável e prazo. */
function CartaoAtividade({ atividade, podeEditar, bloqueado, descricaoId, responsavel, aoIniciarArrasto, aoTerminarArrasto, aoMoverTeclado, aoAlternarAndamento, aoEditar, aoConcluir, aoHistorico }: {
  atividade: Activity; podeEditar: boolean; bloqueado: boolean; descricaoId: string; responsavel?: PipelinePerson;
  aoIniciarArrasto: () => void; aoTerminarArrasto: () => void; aoMoverTeclado: (direcao: 1 | -1) => void;
  aoAlternarAndamento: () => void; aoEditar: () => void; aoConcluir: () => void; aoHistorico: () => void;
}) {
  const rodada = atividade.currentRound;
  const concluida = rodada.status === "done";
  const Icone = ICONE_DO_TIPO[atividade.type] ?? ListTodo;
  const prazo = rodada.dueAt as string | null;
  const tom = tomDoPrazo(rodada.status, prazo, Date.now());
  const texto = rodada.outcome?.summary ?? atividade.notes;
  const [menuAberto, setMenuAberto] = useState(false);
  const [recipiente, setRecipiente] = useState<HTMLElement | null>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const escolher = (acao: () => void) => () => { setMenuAberto(false); acao(); };
  const rotuloDoMenu = `Ações de ${atividade.title}`;

  return <article data-atividade-id={atividade.id} data-estado={rodada.status} className={estilos.cartao}
    aria-label={`Tarefa ${atividade.title}`} tabIndex={0} aria-describedby={descricaoId}
    draggable={podeEditar && !bloqueado && !concluida}
    onDragStart={(evento) => { if ((evento.target as HTMLElement).closest("button")) { evento.preventDefault(); return; } aoIniciarArrasto(); evento.dataTransfer.setData("text/plain", atividade.id); }}
    onDragEnd={aoTerminarArrasto}
    onKeyDown={(evento) => {
      if (!evento.altKey || !["ArrowLeft", "ArrowRight"].includes(evento.key)) return;
      evento.preventDefault(); evento.stopPropagation();
      aoMoverTeclado(evento.key === "ArrowRight" ? 1 : -1);
    }}>
    <div className={estilos.topo}>
      <span className={estilos.iconeDoTipo} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <span className={estilos.tipo}>{TIPOS_ATIVIDADE[atividade.type]} · Rodada {rodada.number}</span>
      {podeEditar && !concluida ? <button type="button" className={estilos.concluir} disabled={bloqueado} onClick={aoConcluir} aria-label={`Concluir ${atividade.title}`} title="Concluir"><Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
      <PopoverPrimitive.Root open={menuAberto} onOpenChange={(aberto) => { if (aberto) setRecipiente(gatilho.current?.closest("dialog") ?? null); setMenuAberto(aberto); }}>
        <PopoverPrimitive.Trigger asChild>
          <button ref={gatilho} type="button" className={estilos.mais} disabled={bloqueado} aria-label={rotuloDoMenu} aria-haspopup="menu"><Ellipsis size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal container={recipiente}>
          <PopoverPrimitive.Content className={estilos.menu} align="end" sideOffset={6} collisionPadding={8} role="menu" aria-label={rotuloDoMenu}>
            {podeEditar && !concluida ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(aoAlternarAndamento)}>
              {rodada.status === "todo" ? <Play size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <RotateCcw size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
              {rodada.status === "todo" ? "Iniciar" : "Voltar a fazer"}</button> : null}
            {podeEditar && !concluida ? <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(aoEditar)}><Pencil size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Editar</button> : null}
            <button type="button" role="menuitem" className={estilos.menuItem} onClick={escolher(aoHistorico)}><History size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Ver histórico</button>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </div>
    <h4 className={estilos.titulo}>{atividade.title}</h4>
    {texto ? <p className={`${estilos.nota}${rodada.outcome ? ` ${estilos.resultado}` : ""}`}><Check size={12} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{texto}</span></p> : null}
    <footer className={estilos.rodape}>
      <span className={estilos.pessoa}>
        {responsavel ? <><span className={estilos.avatar} aria-hidden="true"><User size={12} strokeWidth={1.2} absoluteStrokeWidth /></span><span>{responsavel.name.split(/\s+/)[0]}</span></> : <span>Responsável indisponível</span>}
      </span>
      {prazo ? <time className={estilos.prazo} data-tom={tom} dateTime={prazo}>
        <Clock size={12} strokeWidth={1.2} absoluteStrokeWidth aria-hidden="true" />{tom === "atrasado" ? "Atrasada · " : ""}{prazoDaTarefa(prazo)}
      </time> : null}
    </footer>
  </article>;
}
