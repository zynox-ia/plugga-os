"use client";

import { ArrowDown, ArrowUp, CircleAlert, Clock3, Ellipsis, GripVertical, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { CORES, NOME_DA_COR, novaChave, type Rascunho } from "../../lib/pipelines";
import { CampoDoPopup, PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import type { PropsDaSecao } from "./editor-de-pipeline";
import estilos from "./etapas-do-pipeline.module.css";

type Etapa = Rascunho["stages"][number];

const MAXIMO_DE_ETAPAS = 20;
const negocios = (n: number) => (n === 0 ? "Vazia" : n === 1 ? "1 negócio" : `${n} negócios`);

function mover<T>(lista: T[], de: number, para: number): T[] {
  const copia = [...lista];
  const [item] = copia.splice(de, 1);
  copia.splice(para, 0, item!);
  return copia;
}

/**
 * Aba Etapas do modal Configurar pipelines (Figma 02B · Etapas, desktop 271:377913, mobile 271:378066).
 * Resumo do funil com a distribuição dos negócios e a trilha numerada das etapas.
 */
export function EtapasDoPipeline({ rascunho, aoAlterar, erros, negociosPorEtapa }: PropsDaSecao & { negociosPorEtapa: Record<string, number> }) {
  const etapas = rascunho.stages;
  const [excluindo, setExcluindo] = useState<{ indice: number; destino: string } | null>(null);
  const [pega, setPega] = useState<number | null>(null);
  const [origem, setOrigem] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  const trilha = useRef<HTMLOListElement>(null);

  const quantos = (etapa: Etapa) => (etapa.id ? (negociosPorEtapa[etapa.id] ?? 0) : 0);
  const alterar = (i: number, parcial: Partial<Etapa>) => aoAlterar({ stages: etapas.map((etapa, j) => (j === i ? { ...etapa, ...parcial } : etapa)) });
  const nomeDe = (etapa: Etapa, i: number) => etapa.name.trim() || `Etapa ${i + 1}`;
  /** Destinos possíveis: etapas já gravadas que continuam no pipeline. */
  const destinosPara = (i: number) => etapas.flatMap((e, j) => (j !== i && e.id ? [{ id: e.id, nome: nomeDe(e, j) }] : []));
  const soltar = () => { setOrigem(null); setAlvo(null); setPega(null); };

  function excluir(i: number) {
    const etapa = etapas[i]!;
    if (quantos(etapa) === 0) return aoAlterar({ stages: etapas.filter((_, j) => j !== i) });
    setExcluindo({ indice: i, destino: destinosPara(i)[0]?.id ?? "" });
  }

  function confirmarExclusao() {
    if (!excluindo) return;
    const etapa = etapas[excluindo.indice];
    if (!etapa?.id || !excluindo.destino) return;
    aoAlterar({ stages: etapas.filter((_, j) => j !== excluindo.indice), stageDestinations: { ...rascunho.stageDestinations, [etapa.id]: excluindo.destino } });
    setExcluindo(null);
  }

  const distribuicao = etapas.map((etapa, i) => ({ etapa, nome: nomeDe(etapa, i), quantidade: quantos(etapa) }));
  const total = distribuicao.reduce((soma, item) => soma + item.quantidade, 0);
  const maior = distribuicao.reduce<(typeof distribuicao)[number] | null>((atual, item) => (item.quantidade > (atual?.quantidade ?? 0) ? item : atual), null);
  const vazias = distribuicao.filter((item) => item.etapa.id && item.quantidade === 0);
  const etapaExcluida = excluindo ? etapas[excluindo.indice] : undefined;

  return (
    <div className={estilos.secao}>
      <div className={estilos.resumo}>
        <div className={estilos.resumoTexto}>
          <strong>{etapas.length === 1 ? "1 etapa" : `${etapas.length} etapas`}</strong>
          <span>{total === 1 ? "1 negócio em andamento" : `${total} negócios em andamento`}</span>
        </div>
        <div className={estilos.distribuicao}>
          <div
            className={estilos.barra}
            role="img"
            aria-label={total > 0 ? `Distribuição dos negócios: ${distribuicao.map(({ nome, quantidade }) => `${nome}: ${quantidade}`).join(", ")}` : "Nenhum negócio em andamento"}
          >
            {total > 0
              ? distribuicao.filter(({ quantidade }) => quantidade > 0).map(({ etapa, nome, quantidade }) => (
                <i key={etapa.chave} title={`${nome}: ${negocios(quantidade)}`} style={{ flexGrow: quantidade, background: etapa.color }} />
              ))
              : <i className={estilos.barraVazia} />}
          </div>
          <div className={estilos.legenda} aria-hidden="true">
            <span>{maior ? `Mais negócios em ${maior.nome}` : "Nenhum negócio em andamento"}</span>
            {total > 0 && vazias.length > 0 ? <span>{vazias.length === 1 ? `${vazias[0]!.nome} ainda vazia` : `${vazias.length} etapas ainda vazias`}</span> : null}
          </div>
        </div>
        <button
          type="button"
          className={estilos.adicionar}
          disabled={etapas.length >= MAXIMO_DE_ETAPAS}
          onClick={() => aoAlterar({ stages: [...etapas, { chave: novaChave(), name: "", color: "#94A3B8", staleAfterDays: null, asksClientConversion: false }] })}
        >
          <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          Adicionar etapa
        </button>
      </div>

      {erros.stages ? (
        <p className={estilos.erro} role="alert"><CircleAlert size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> {erros.stages}</p>
      ) : null}

      <div className={estilos.trilha}>
        <span className={estilos.cabecalhoConversao} aria-hidden="true">Conversão</span>
        <ol ref={trilha} aria-label="Etapas do pipeline">
          {etapas.map((etapa, i) => {
            const nome = nomeDe(etapa, i);
            return (
              <li
                key={etapa.chave}
                className={estilos.linha}
                data-arrastando={origem === i || undefined}
                data-alvo={(alvo === i && origem !== null && origem !== i) || undefined}
                draggable={pega === i}
                onDragStart={(e) => { setOrigem(i); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (origem === null) return; e.preventDefault(); setAlvo(i); }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (origem !== null && origem !== i) aoAlterar({ stages: mover(etapas, origem, i) });
                  soltar();
                }}
                onDragEnd={soltar}
              >
                <span className={estilos.alca} title="Arraste para reordenar" aria-hidden="true" onPointerDown={() => setPega(i)} onPointerUp={() => setPega(null)}>
                  <GripVertical size={16} strokeWidth={1.3} absoluteStrokeWidth />
                </span>
                <span className={estilos.numero} aria-hidden="true">{i + 1}</span>
                <input
                  className={estilos.nome}
                  aria-label={`Nome da etapa ${i + 1}`}
                  value={etapa.name}
                  maxLength={60}
                  placeholder="Nome da etapa"
                  onChange={(e) => alterar(i, { name: e.target.value })}
                />
                <span className={estilos.meta}>
                  <span className={estilos.negocios}><span>{negocios(quantos(etapa))}</span></span>
                  <Prazo etapa={etapa} nome={nome} aoMudar={(staleAfterDays) => alterar(i, { staleAfterDays })} />
                </span>
                <label className={estilos.conversao}>
                  <input
                    type="checkbox"
                    role="switch"
                    className={estilos.interruptor}
                    aria-label="Pergunta sobre conversão em cliente"
                    checked={etapa.asksClientConversion}
                    onChange={(e) => alterar(i, { asksClientConversion: e.target.checked })}
                  />
                  <span aria-hidden="true">Conversão</span>
                </label>
                <MaisAcoes
                  nome={nome}
                  cor={etapa.color}
                  primeira={i === 0}
                  ultima={i === etapas.length - 1}
                  unica={etapas.length === 1}
                  container={() => trilha.current?.closest("dialog") ?? null}
                  aoMudarCor={(color) => alterar(i, { color })}
                  aoSubir={() => aoAlterar({ stages: mover(etapas, i, i - 1) })}
                  aoDescer={() => aoAlterar({ stages: mover(etapas, i, i + 1) })}
                  aoExcluir={() => excluir(i)}
                />
              </li>
            );
          })}
        </ol>
      </div>

      {excluindo && etapaExcluida ? (
        <PopupDeConfirmacao
          titulo={`Excluir ${nomeDe(etapaExcluida, excluindo.indice)}`}
          mensagem={`${quantos(etapaExcluida) === 1 ? "O negócio desta etapa vai" : `Os ${quantos(etapaExcluida)} negócios desta etapa vão`} para a etapa escolhida ao salvar.`}
          item={nomeDe(etapaExcluida, excluindo.indice)}
          detalheDoItem={negocios(quantos(etapaExcluida))}
          tom="perigo"
          rotuloDaAcao="Excluir e mover"
          acaoDesabilitada={!excluindo.destino}
          aoConfirmar={confirmarExclusao}
          aoVoltar={() => setExcluindo(null)}
        >
          <CampoDoPopup id="destino-da-etapa" rotulo="Etapa de destino">
            <select id="destino-da-etapa" value={excluindo.destino} onChange={(e) => setExcluindo({ ...excluindo, destino: e.target.value })}>
              {destinosPara(excluindo.indice).map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
            </select>
          </CampoDoPopup>
        </PopupDeConfirmacao>
      ) : null}
    </div>
  );
}

/** "Parado após N dias" (Figma: pílula com relógio); sem prazo mostra "Sem alerta" e o campo aparece ao clicar. */
function Prazo({ etapa, nome, aoMudar }: { etapa: Etapa; nome: string; aoMudar: (dias: number | null) => void }) {
  const [editando, setEditando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const semPrazo = etapa.staleAfterDays === null && !editando;
  const valor = etapa.staleAfterDays === null ? "" : String(etapa.staleAfterDays);
  return (
    <label className={estilos.prazo} data-sem-prazo={semPrazo || undefined} onClick={() => campo.current?.focus()}>
      <Clock3 className={estilos.prazoIcone} size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      {semPrazo ? <span className={estilos.semAlerta}>Sem alerta</span> : <span className={estilos.prazoRotulo}>Parado após</span>}
      <span className={estilos.prazoValor} data-oculto={semPrazo || undefined}>
        <input
          ref={campo}
          type="number"
          min={1}
          max={365}
          inputMode="numeric"
          aria-label={`Dias para alertar parado em ${nome}`}
          value={valor}
          style={{ width: `${Math.max(valor.length, 1) + 0.2}ch` }}
          onFocus={() => setEditando(true)}
          onBlur={() => setEditando(false)}
          onChange={(e) => aoMudar(e.target.value === "" ? null : Number(e.target.value))}
        />
        <span aria-hidden="true">dias</span>
      </span>
    </label>
  );
}

/** Plugga/Menu de ações (Figma 343:276920) com cor, ordem e exclusão da etapa. */
function MaisAcoes({
  nome, cor, primeira, ultima, unica, container, aoMudarCor, aoSubir, aoDescer, aoExcluir,
}: {
  nome: string;
  cor: string;
  primeira: boolean;
  ultima: boolean;
  unica: boolean;
  container: () => HTMLElement | null;
  aoMudarCor: (cor: string) => void;
  aoSubir: () => void;
  aoDescer: () => void;
  aoExcluir: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const escolher = (acao: () => void) => () => { setAberto(false); acao(); };
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" className={estilos.maisAcoes} aria-label={`Ações de ${nome}`}>
          <Ellipsis size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {aberto ? (
        <PopoverContent container={container()} align="end" sideOffset={6} className={estilos.menu} aria-label={`Ações de ${nome}`}>
          <div className={estilos.menuCores} role="radiogroup" aria-label={`Cor da etapa ${nome}`}>
            {CORES.map((opcao) => (
              <button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={cor.toUpperCase() === opcao}
                aria-label={NOME_DA_COR[opcao]}
                title={NOME_DA_COR[opcao]}
                className={estilos.menuCor}
                style={{ background: opcao }}
                onClick={() => aoMudarCor(opcao)}
              />
            ))}
          </div>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" className={estilos.menuItem} disabled={primeira} aria-label={`Subir ${nome}`} onClick={escolher(aoSubir)}>
            <ArrowUp size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Subir
          </button>
          <button type="button" className={estilos.menuItem} disabled={ultima} aria-label={`Descer ${nome}`} onClick={escolher(aoDescer)}>
            <ArrowDown size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Descer
          </button>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" className={`${estilos.menuItem} ${estilos.menuPerigo}`} disabled={unica} aria-label={`Excluir ${nome}`} onClick={escolher(aoExcluir)}>
            <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Excluir
          </button>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
