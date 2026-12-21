"use client";

import type { OcorrenciaDeTarefa, Tarefa } from "@plugga/shared";
import { ArrowUpRight, Check, CircleCheck, ListTodo, User, Users, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { diaDaPessoa } from "../../../lib/fuso";
import {
  dataCurta,
  destaqueDoPrazo,
  MENSAGEM_DE_ENCERRAR,
  paraConcluir,
  proximaDaTarefa,
  resumoDaTarefa,
  SELO_DA_SITUACAO,
} from "../../../lib/tarefas-do-financeiro";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { encerrarTarefa, lerTarefa } from "../../tarefas/envios";
import { FaixaDaJanela, JanelaDeTarefa, LinhaDeDados, ListaDeDados } from "./janela-de-tarefa";
import estilos from "./detalhes-da-tarefa-modal.module.css";

type Definicao = { estado: "carregando" } | { estado: "pronta"; tarefa: Tarefa } | { estado: "falhou" };

/** O lado direito da faixa: a próxima ocorrência (ou o encerramento), com a definição da tarefa vinda da API. */
function LadoDaFaixa({ definicao, ocorrencia: o, hoje }: { definicao: Definicao; ocorrencia: OcorrenciaDeTarefa; hoje: string }) {
  if (definicao.estado === "carregando") {
    return <div className={estilos.carregando} role="status"><span className="sr-only">Carregando a próxima ocorrência</span><span className={estilos.esqueleto} aria-hidden="true" /><span className={`${estilos.esqueleto} ${estilos.esqueletoCurto}`} aria-hidden="true" /></div>;
  }
  if (definicao.estado === "falhou") return null;
  const { tarefa } = definicao;
  if (tarefa.encerrada) return <><strong>Encerrada</strong><small>{dataCurta(diaDaPessoa(tarefa.encerrada.em))}</small></>;
  const proxima = proximaDaTarefa(tarefa.proximas, o.dia, hoje);
  return proxima ? <><strong>{proxima.titulo}</strong><small>{proxima.data}</small></> : null;
}

/**
 * Detalhes da tarefa (Figma 01I, desktop 395:329637 e celular 395:331750): o prazo em destaque, a próxima ocorrência, quem é
 * o responsável e o substituto, o que a tarefa pede e o checklist. O atalho leva à tela onde o trabalho acontece; Encerrar abre o
 * pop-up de confirmação (01L, sem motivo) e Concluir entrega para a janela de concluir.
 */
export function DetalhesDaTarefaModal({ ocorrencia: o, hoje, hrefDoAtalho, aoFechar, aoConcluir, aoEncerrada }: {
  ocorrencia: OcorrenciaDeTarefa;
  hoje: string;
  hrefDoAtalho: { href: string; rotulo: string } | null;
  aoFechar: () => void;
  aoConcluir: () => void;
  aoEncerrada: () => void;
}) {
  const [definicao, setDefinicao] = useState<Definicao>({ estado: "carregando" });
  const [confirmando, setConfirmando] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setDefinicao({ estado: "carregando" });
    void lerTarefa("financeiro", o.tarefaId).then((r) => { if (vivo) setDefinicao(r.ok ? { estado: "pronta", tarefa: r.dados } : { estado: "falhou" }); });
    return () => { vivo = false; };
  }, [o.tarefaId]);

  const jaEncerrada = definicao.estado === "pronta" && definicao.tarefa.encerrada !== null;
  const podeEncerrar = o.acoesPermitidas.includes("encerrar") && !jaEncerrada;
  const podeConcluir = o.acoesPermitidas.includes("concluir");

  async function encerrar() {
    if (encerrando) return;
    setEncerrando(true); setFalha(null);
    const r = await encerrarTarefa("financeiro", o.tarefaId);
    setEncerrando(false);
    if (r.ok) { setConfirmando(false); aoEncerrada(); } else setFalha(r.erro.mensagem);
  }

  const semAcao = !hrefDoAtalho && !podeEncerrar && !podeConcluir;
  return <>
    <JanelaDeTarefa titulo={o.titulo} subtitulo={resumoDaTarefa(o)} icone={ListTodo} largura={640} selo={SELO_DA_SITUACAO[o.situacao]} aoFechar={aoFechar}
      corpo={<>
        <FaixaDaJanela rotulo="Fazer até" destaque={destaqueDoPrazo(o, hoje)} lado={<LadoDaFaixa definicao={definicao} ocorrencia={o} hoje={hoje} />} />
        <ListaDeDados>
          <LinhaDeDados icone={User} rotulo="Responsável">{o.responsavel.nome}</LinhaDeDados>
          {o.substituto ? <LinhaDeDados icone={Users} rotulo="Substituto">{o.substituto.nome}</LinhaDeDados> : null}
          <LinhaDeDados icone={CircleCheck} rotulo="Para concluir">{paraConcluir(o)}</LinhaDeDados>
          {o.instrucoes.length ? <LinhaDeDados icone={ListTodo} rotulo="Checklist">
            <ul className={estilos.itens}>{o.instrucoes.map((item, i) => {
              const feito = o.checklistFeito.includes(i);
              return <li key={i} className={estilos.item}>
                {feito ? <Check size={14} strokeWidth={1.3} absoluteStrokeWidth className={estilos.feito} aria-hidden="true" /> : <span className={estilos.ponto} aria-hidden="true" />}
                <span><span className="sr-only">{feito ? "Feito: " : "A fazer: "}</span>{item.texto}</span>
              </li>;
            })}</ul>
          </LinhaDeDados> : null}
        </ListaDeDados>
      </>}
      rodape={semAcao
        ? <button type="button" className={`${m.secundario} ${estilos.fechar}`} onClick={aoFechar}>Fechar</button>
        : <div className={`${estilos.rodape} ${podeConcluir ? "" : estilos.semConcluir}`}>
          {hrefDoAtalho ? <Link className={estilos.atalho} href={hrefDoAtalho.href}>
            <ArrowUpRight className={estilos.setaDoDesktop} size={20} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            <ArrowUpRight className={estilos.setaDoCelular} size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            {hrefDoAtalho.rotulo}
          </Link> : <span className={estilos.vazio} />}
          <div className={estilos.acoes}>
            {podeEncerrar ? <button type="button" className={estilos.encerrar} onClick={() => { setFalha(null); setConfirmando(true); }}>Encerrar</button> : null}
            {podeConcluir ? <button type="button" className={`${m.primario} ${estilos.concluir}`} onClick={aoConcluir}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Concluir</button> : null}
          </div>
        </div>} />
    {confirmando ? <PopupPadrao titulo="Encerrar esta tarefa?" mensagem={MENSAGEM_DE_ENCERRAR[o.tipo]} tom="perigo" icone={X} rotuloDoVoltar="Voltar" rotuloDaAcao={encerrando ? "Encerrando…" : "Encerrar tarefa"} iconeDaAcao={X}
      acaoDesabilitada={encerrando} aoConfirmar={() => void encerrar()} aoVoltar={() => { if (!encerrando) setConfirmando(false); }}>
      {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
    </PopupPadrao> : null}
  </>;
}
