"use client";

import type { EmpresaDaTarefa, OpcoesDeTarefasResposta, Tarefa } from "@plugga/shared";
import { Building2, Calendar, Clock, FileText, GripVertical, History, ListTodo, Plus, Tag, User, Users, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from "react";

import {
  corpoDaNovaTarefa,
  HORARIOS_LIMITE,
  horarioLimiteDaPessoa,
  rascunhoVazio,
  recorrenciasDaTela,
  ROTULO_DA_EMPRESA_DA_TAREFA,
  type ProblemasDoRascunho,
  type RascunhoDeTarefa,
} from "../../../lib/tarefas";
import { mensagemDeErro, RECORRENCIA_NO_CAMPO, textoDaPrevia } from "../../../lib/tarefas-do-financeiro";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { criarTarefa } from "../../tarefas/envios";
import { CampoDeData } from "../../ui/campo-de-data";
import estilos from "./nova-tarefa-modal.module.css";

const SEM = "sem";
/** De segunda a sexta (feriado conta como dia útil; o contrato aceita 0 a 6, a tela oferece os dias úteis). */
const DIAS_UTEIS = [[1, "seg"], [2, "ter"], [3, "qua"], [4, "qui"], [5, "sex"]] as const;
const MAX_ITENS = 20;

type ItemDoChecklist = { chave: number; texto: string };

/** Uma opção da pergunta "Para concluir, pedir": a caixa inteira liga e desliga. */
function Interruptor({ rotulo, ligado, aoMudar, erro, desabilitado }: { rotulo: string; ligado: boolean; aoMudar: (ligado: boolean) => void; erro: boolean; desabilitado: boolean }) {
  return <button type="button" role="switch" aria-checked={ligado} className={estilos.interruptor} data-erro={erro ? "true" : undefined} disabled={desabilitado} onClick={() => aoMudar(!ligado)}>
    <span>{rotulo}</span>
    <span className={estilos.trilho} aria-hidden="true"><i /></span>
  </button>;
}

/** O checklist da tarefa: itens que viram as caixas do Concluir. Arrastar (ou ↑ ↓ na alça) muda a ordem; Enter adiciona. */
function ChecklistDaTarefa({ id, aoMudar, desabilitado }: { id: string; aoMudar: (itens: string[]) => void; desabilitado: boolean }) {
  const [itens, setItens] = useState<ItemDoChecklist[]>([]);
  const [adicionando, setAdicionando] = useState(false);
  const [texto, setTexto] = useState("");
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [focarNaAlca, setFocarNaAlca] = useState<number | null>(null);
  const proxima = useRef(0);
  const cancelou = useRef(false);
  const alcas = useRef(new Map<number, HTMLButtonElement>());

  // Mover pelo teclado reinsere a linha no DOM e o foco se perde: volta para a alça da mesma linha.
  useEffect(() => {
    if (focarNaAlca === null) return;
    alcas.current.get(focarNaAlca)?.focus();
    setFocarNaAlca(null);
  }, [focarNaAlca, itens]);

  const publicar = (proximos: ItemDoChecklist[]) => { setItens(proximos); aoMudar(proximos.map((i) => i.texto)); };
  const mover = (chave: number, para: number) => {
    const de = itens.findIndex((i) => i.chave === chave);
    if (de < 0 || para < 0 || para >= itens.length || de === para) return;
    const proximos = [...itens];
    const [item] = proximos.splice(de, 1);
    proximos.splice(para, 0, item!);
    publicar(proximos);
  };
  function adicionar() {
    const limpo = texto.trim();
    if (!limpo || itens.length >= MAX_ITENS) return false;
    publicar([...itens, { chave: proxima.current++, texto: limpo }]);
    setTexto("");
    return true;
  }
  function teclarNoNovo(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") { e.preventDefault(); adicionar(); }
    // Esc cancela só o item novo; sem o preventDefault ele fecharia a janela inteira.
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelou.current = true; setTexto(""); setAdicionando(false); }
  }
  function teclarNaAlca(e: KeyboardEvent<HTMLButtonElement>, chave: number, indice: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    mover(chave, indice + (e.key === "ArrowUp" ? -1 : 1));
    setFocarNaAlca(chave);
  }
  function soltar(e: DragEvent, destino: number) {
    e.preventDefault();
    if (arrastando !== null) mover(arrastando, destino);
    setArrastando(null); setSobre(null);
  }

  return <div role="group" aria-labelledby={`${id}-rotulo`} className={estilos.grupo}>
    <span id={`${id}-rotulo`} className={estilos.rotulo}>Checklist</span>
    <div className={estilos.checklist}>
      {itens.map((item, i) => <div key={item.chave} className={estilos.item} draggable={!desabilitado} data-sobre={sobre === item.chave && arrastando !== item.chave ? "true" : undefined} data-arrastando={arrastando === item.chave ? "true" : undefined}
        onDragStart={(e) => { setArrastando(item.chave); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", item.texto); }}
        onDragOver={(e) => { if (arrastando !== null) { e.preventDefault(); setSobre(item.chave); } }} onDragEnd={() => { setArrastando(null); setSobre(null); }} onDrop={(e) => soltar(e, i)}>
        <button type="button" ref={(el) => { if (el) alcas.current.set(item.chave, el); else alcas.current.delete(item.chave); }} className={estilos.alca} disabled={desabilitado}
          aria-label={`Mover o item ${item.texto}: use as setas para cima e para baixo`} onKeyDown={(e) => teclarNaAlca(e, item.chave, i)}><GripVertical size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
        <span className={estilos.textoDoItem}>{item.texto}</span>
        <button type="button" className={estilos.tirar} disabled={desabilitado} aria-label={`Tirar o item ${item.texto}`} onClick={() => publicar(itens.filter((x) => x.chave !== item.chave))}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
      </div>)}
      {adicionando
        ? <div className={`${estilos.item} ${estilos.itemNovo}`}>
          <Plus size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
          <input autoFocus className={estilos.entradaDoItem} type="text" autoComplete="off" maxLength={200} placeholder="Descreva o item" aria-label="Novo item do checklist" value={texto} disabled={desabilitado}
            onChange={(e) => setTexto(e.target.value)} onKeyDown={teclarNoNovo} onBlur={() => { if (!cancelou.current) adicionar(); cancelou.current = false; setAdicionando(false); }} />
        </div>
        : itens.length < MAX_ITENS
          ? <button type="button" className={estilos.adicionar} disabled={desabilitado} onClick={() => { cancelou.current = false; setAdicionando(true); }}><Plus size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Adicionar item</button>
          : null}
    </div>
  </div>;
}

/**
 * Nova tarefa (Figma 01H, desktop 395:329111 e celular 395:331261): uma vez ou recorrente, quando se repete e até que horas,
 * quem faz e quem substitui, o que a tarefa pede para ser concluída e o checklist. A validação e o corpo do envio são os de
 * `lib/tarefas.ts`; a API confere de novo.
 */
export function NovaTarefaModal({ opcoes, hoje, aoCancelar, aoCriar }: {
  opcoes: OpcoesDeTarefasResposta;
  hoje: string;
  aoCancelar: () => void;
  aoCriar: (t: Tarefa) => void;
}) {
  const id = useId();
  const [r, setR] = useState<RascunhoDeTarefa>(() => rascunhoVazio(hoje));
  const [erros, setErros] = useState<ProblemasDoRascunho>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (parcial: Partial<RascunhoDeTarefa>) => {
    setR((x) => ({ ...x, ...parcial }));
    // O erro "marque ao menos um" é dos dois interruptores: mexer em qualquer um o tira.
    setErros((e) => { const resto = { ...e }; for (const k of Object.keys(parcial)) delete resto[(k === "exigeResultado" ? "exigeEvidencia" : k) as keyof ProblemasDoRascunho]; return resto; });
  };
  const e = (campo: keyof ProblemasDoRascunho) => mensagemDeErro(erros[campo]);

  const recorrente = r.tipo === "recorrente";
  const previa = textoDaPrevia(r, hoje);
  const pessoas = opcoes.pessoas.map((p) => ({ value: p.id, label: p.nome, icone: User }));
  const substitutos = [{ value: SEM, label: "Sem substituto", icone: Users }, ...opcoes.pessoas.filter((p) => p.id !== r.responsavelId).map((p) => ({ value: p.id, label: p.nome, icone: Users }))];
  const empresas = (["plugga", "waze", "ambas"] as const).map((v) => ({ value: v, label: ROTULO_DA_EMPRESA_DA_TAREFA[v], icone: Building2 }));
  const categorias = [{ value: SEM, label: "Sem categoria", icone: Tag }, ...opcoes.categorias.map((c) => ({ value: c, label: c, icone: Tag }))];
  const horarios = HORARIOS_LIMITE.map((h) => ({ value: h, label: horarioLimiteDaPessoa(h, hoje), icone: Clock }));
  const repeticoes = recorrenciasDaTela.map((v) => ({ value: v, label: RECORRENCIA_NO_CAMPO[v], icone: History }));
  const campoDeData = recorrente ? "inicio" : "data";
  const erroDaData = e(campoDeData);

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { problemas, corpo } = corpoDaNovaTarefa(r, hoje);
    setErros(problemas); setFalha(null);
    if (!corpo) { setFalha("Confira os campos destacados."); return; }
    setEnviando(true);
    const resposta = await criarTarefa("financeiro", corpo);
    setEnviando(false);
    if (resposta.ok) { aoCriar(resposta.dados); return; }
    setErros((x) => ({ ...x, ...resposta.erro.porCampo }));
    setFalha(resposta.erro.mensagem);
  }

  return <ModalPadrao titulo="Nova tarefa" subtitulo="Aparece na Visão geral no dia certo" icone={ListTodo} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoCancelar} saidaAnimada={false} onSubmit={criar}
    rodape={<>
      <button type="button" className={m.texto} disabled={enviando} onClick={aoCancelar}>Cancelar</button>
      <button type="submit" className={`${m.primario} ${estilos.principal}`} disabled={enviando}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Criando…" : "Criar tarefa"}</button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}

      <CampoDeTexto id={`${id}-titulo`} rotulo="Nome da tarefa" icone={FileText} value={r.titulo} maxLength={90} autoComplete="off" disabled={enviando} placeholder="Ex.: Conciliar as contas do dia"
        erro={e("titulo") ?? null} onChange={(ev) => mudar({ titulo: ev.target.value })} />

      <div className={estilos.tipos} role="radiogroup" aria-label="Quando acontece">
        {([["unica", "Uma vez", "Acontece num dia só", Calendar], ["recorrente", "Recorrente", "Se repete sozinha", History]] as const).map(([valor, nome, nota, Icone]) =>
          <button key={valor} type="button" role="radio" aria-checked={r.tipo === valor} tabIndex={r.tipo === valor ? 0 : -1} className={estilos.tipo} disabled={enviando} onClick={() => mudar({ tipo: valor })}
            onKeyDown={(ev) => { if (ev.key.startsWith("Arrow")) { ev.preventDefault(); const outro = valor === "unica" ? "recorrente" : "unica"; mudar({ tipo: outro }); (ev.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tipo="${outro}"]`))?.focus(); } }} data-tipo={valor}>
            <span className={estilos.tipoIcone} aria-hidden="true"><Icone size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={estilos.tipoTexto}><strong>{nome}</strong><small>{nota}</small></span>
            <span className={estilos.radio} aria-hidden="true"><i /></span>
          </button>)}
      </div>

      <div className={estilos.quando}>
        <div className={estilos.camposDoQuando} data-colunas={recorrente ? "3" : "2"}>
          {recorrente ? <CampoDeSelecao id={`${id}-repete`} rotulo="Repete" icone={History} opcoes={repeticoes} valor={r.recorrencia} desabilitado={enviando} aoMudar={(v) => mudar({ recorrencia: v as RascunhoDeTarefa["recorrencia"] })} /> : null}
          <div className={m.campo}>
            <label htmlFor={`${id}-data`}>{recorrente ? "Começa em" : "Data"}</label>
            <div className={m.caixa} data-erro={erroDaData ? "true" : undefined}>
              <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <CampoDeData id={`${id}-data`} rotulo={recorrente ? "Começa em" : "Data"} valor={recorrente ? r.inicio : r.data} min={hoje} desabilitado={enviando}
                aoMudar={(dia) => mudar(recorrente ? { inicio: dia } : { data: dia })} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} invalido={Boolean(erroDaData)} />
            </div>
            {erroDaData ? <span className={m.erro} role="alert">{erroDaData}</span> : null}
          </div>
          <CampoDeSelecao id={`${id}-ate`} rotulo="Fazer até" icone={Clock} opcoes={horarios} valor={r.horarioLimite} desabilitado={enviando} aoMudar={(v) => mudar({ horarioLimite: v })} />
        </div>

        {recorrente && r.recorrencia === "dias_da_semana" ? <div className={m.campo}>
          <span id={`${id}-dias`} className={estilos.rotuloDoCampo}>Dias da semana</span>
          <div className={estilos.dias} role="group" aria-labelledby={`${id}-dias`}>
            {DIAS_UTEIS.map(([d, nome]) => <button key={d} type="button" className={estilos.dia} aria-pressed={r.dias.includes(d)} disabled={enviando}
              onClick={() => mudar({ dias: r.dias.includes(d) ? r.dias.filter((x) => x !== d) : [...r.dias, d] })}>{nome}</button>)}
          </div>
          {e("dias") ? <span className={m.erro} role="alert">{e("dias")}</span> : null}
        </div> : null}
        {recorrente && r.recorrencia === "mensal_dia" ? <div className={estilos.camposDoQuando} data-colunas="3">
          <CampoDeTexto id={`${id}-dia-do-mes`} rotulo="Dia do mês" icone={Calendar} inputMode="numeric" maxLength={2} autoComplete="off" value={r.diaDoMes} disabled={enviando}
            erro={e("diaDoMes") ?? null} onChange={(ev) => mudar({ diaDoMes: ev.target.value })} />
        </div> : null}

        {previa ? <p className={estilos.previa} aria-live="polite">{previa}</p> : null}
      </div>

      <div className={estilos.dupla}>
        <CampoDeSelecao id={`${id}-responsavel`} rotulo="Responsável" icone={User} opcoes={pessoas} valor={r.responsavelId} placeholder="Selecione a pessoa" desabilitado={enviando} erro={e("responsavelId") ?? null}
          aoMudar={(v) => mudar({ responsavelId: v, ...(r.substitutoId === v ? { substitutoId: "" } : {}) })} />
        <CampoDeSelecao id={`${id}-substituto`} rotulo="Substituto" icone={Users} opcoes={substitutos} valor={r.substitutoId || SEM} desabilitado={enviando} erro={e("substitutoId") ?? null}
          aoMudar={(v) => mudar({ substitutoId: v === SEM ? "" : v })} />
      </div>
      <div className={estilos.dupla}>
        <CampoDeSelecao id={`${id}-empresa`} rotulo="Empresa" icone={Building2} opcoes={empresas} valor={r.empresa} placeholder="Selecione a empresa" desabilitado={enviando} erro={e("empresa") ?? null}
          aoMudar={(v) => mudar({ empresa: v as EmpresaDaTarefa })} />
        <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} opcoes={categorias} valor={r.categoria || SEM} desabilitado={enviando || opcoes.categorias.length === 0}
          aoMudar={(v) => mudar({ categoria: v === SEM ? "" : v })} />
      </div>

      <div role="group" aria-labelledby={`${id}-pedir`} className={estilos.grupo}>
        <span id={`${id}-pedir`} className={estilos.rotulo}>Para concluir, pedir</span>
        <div className={estilos.dupla}>
          <Interruptor rotulo="Resultado" ligado={r.exigeResultado} erro={Boolean(erros.exigeEvidencia)} desabilitado={enviando} aoMudar={(ligado) => mudar({ exigeResultado: ligado })} />
          <Interruptor rotulo="Evidência" ligado={r.exigeEvidencia} erro={Boolean(erros.exigeEvidencia)} desabilitado={enviando} aoMudar={(ligado) => mudar({ exigeEvidencia: ligado })} />
        </div>
        {e("exigeEvidencia") ? <span className={m.erro} role="alert">{e("exigeEvidencia")}</span> : null}
      </div>

      <ChecklistDaTarefa id={id} desabilitado={enviando} aoMudar={(instrucoes) => mudar({ instrucoes })} />
    </div>
  </ModalPadrao>;
}
