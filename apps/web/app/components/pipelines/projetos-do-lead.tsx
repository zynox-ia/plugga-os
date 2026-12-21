"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { Activity, CircleAlert, Eye, House, Kanban, LayoutDashboard, Pencil, Plus, SolarPanel, Zap, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { formatarData, formatarNumero } from "../../lib/format";
import {
  listarProjetosSolaresDoLead,
  salvarProjetoSolarDoLead,
  ROTULO_TELHADO_SOLAR,
    type RascunhoProjetoSolar,
} from "../../lib/projetos-solares-lead";
import { nomeDoProjeto } from "./propostas-projetos-contrato";
import { NovoProjetoSolarModal } from "./novo-projeto-solar-modal";
import { QualificacaoSolarModal } from "./qualificacao-solar-modal";
import { VisualizarProjetoSolarModal } from "./visualizar-projeto-solar-modal";
import styles from "./projetos-do-lead.module.css";

const FORMATO_MOEDA = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 });
const FORMATO_MOEDA_CENTAVOS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** R$ 312.000 (sem centavos quando o valor é inteiro, como no Figma). */
function moeda(valor: string | number) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return "—";
  return (Number.isInteger(numero) ? FORMATO_MOEDA : FORMATO_MOEDA_CENTAVOS).format(numero).replace(/\u00a0/g, " ");
}
/** R$ 312 mil, R$ 1,2 mi: o total dos indicadores. */
function valorCompacto(valor: number) {
  if (valor >= 1_000_000) return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(valor / 1_000_000)} mi`;
  if (valor >= 1_000) return `R$ ${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(valor / 1_000)} mil`;
  return moeda(valor);
}

function Dado({ icone: Icone, rotulo, valor }: { icone: LucideIcon; rotulo: string; valor: string }) {
  return <div className={styles.dado}><Icone size={14} aria-hidden="true" /><div className={styles.dadoTexto}><span>{rotulo}</span><strong>{valor}</strong></div></div>;
}

type Props = {
  negocioId: string;
  /** Versão do lead lida pela tela; projetos salvos sobre versão antiga são recusados. */
  versao: number | undefined;
  naQualificacao: boolean;
  /** Projeto salvo mudou o lead (versão ou etapa): o modal recarrega o negócio. */
  aoSalvarProjeto: (avancou: boolean) => void;
  ativo: boolean;
  semProcessoSolar?: boolean;
  aoRascunho: (valor: boolean) => void;
  aoOcupar: (valor: boolean) => void;
  aoAtualizar?: () => void;
};

type Modal =
  | { tipo: "novo" }
  | { tipo: "editar"; projeto: LeadSolarProject }
  | { tipo: "ver"; projeto: LeadSolarProject };

export function ProjetosDoLead({ negocioId, versao, naQualificacao, aoSalvarProjeto, ativo, aoRascunho, aoOcupar, aoAtualizar, semProcessoSolar = false }: Props) {
  const [projetos, setProjetos] = useState<LeadSolarProject[]>([]);
  // A API de projetos só existe em pipeline do processo Solar: nos demais a aba é o vazio do Figma, sem leitura.
  const [carregado, setCarregado] = useState(semProcessoSolar);
  const [tentativa, setTentativa] = useState(0);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [erroModal, setErroModal] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [sucesso, setSucesso] = useState("");
  const [modal, setModal] = useState<Modal | null>(null);
  const [rascunhoModal, setRascunhoModal] = useState(false);

  useEffect(() => { aoRascunho(rascunhoModal); return () => aoRascunho(false); }, [rascunhoModal, aoRascunho]);
  useEffect(() => { aoOcupar(ocupado); return () => aoOcupar(false); }, [ocupado, aoOcupar]);

  useEffect(() => {
    if (!ativo || carregado) return;
    const controller = new AbortController();
    setErroLista(null);
    void listarProjetosSolaresDoLead(negocioId, controller.signal).then((lista) => {
      if (!controller.signal.aborted) { setProjetos(lista); setCarregado(true); }
    }).catch((erro: unknown) => {
      if (controller.signal.aborted) return;
      setErroLista(erro instanceof Error ? erro.message : "Não foi possível carregar os projetos.");
    });
    return () => controller.abort();
  }, [ativo, carregado, negocioId, tentativa]);

  const guardar = useCallback((projeto: LeadSolarProject) => {
    setProjetos((atuais) => [projeto, ...atuais.filter((item) => item.id !== projeto.id)]);
  }, []);

  const salvar = useCallback(async (rascunho: RascunhoProjetoSolar) => {
    if (!modal || modal.tipo === "ver") return false;
    setOcupado(true); setErroModal(null); setSucesso("");
    try {
      if (versao === undefined) throw new Error("Recarregue o lead antes de salvar o projeto.");
      const { project, advancedToProposal } = await salvarProjetoSolarDoLead(negocioId, modal.tipo === "editar" ? modal.projeto.id : null, rascunho, versao);
      guardar(project);
      setSucesso(advancedToProposal
        ? "Qualificação concluída: o lead avançou para Cotações/Proposta."
        : modal.tipo === "editar" ? "Projeto atualizado." : "Projeto criado.");
      if (rascunho.energyBillDocumentIds.length) aoAtualizar?.();
      aoSalvarProjeto(advancedToProposal);
      return true;
    } catch (erro) {
      setErroModal(erro instanceof Error ? erro.message : "Não foi possível salvar o projeto.");
      return false;
    } finally {
      setOcupado(false);
    }
  }, [aoAtualizar, aoSalvarProjeto, guardar, modal, negocioId, versao]);

  function fecharModal() {
    if (ocupado) return;
    setModal(null);
    setErroModal(null);
  }

  const potenciaTotal = projetos.reduce((soma, projeto) => soma + Number(projeto.estimatedPowerKwp ?? 0), 0);
  const consumoTotal = projetos.reduce((soma, projeto) => soma + Number(projeto.averageConsumptionKwh), 0);
  const beneficiariasTotal = projetos.reduce((soma, projeto) => soma + projeto.beneficiaryUcs.length, 0);
  const investimentoTotal = projetos.reduce((soma, projeto) => soma + Number(projeto.estimatedInvestment ?? 0), 0);
  const botaoNovo = <button type="button" className={styles.botaoPrimario} disabled={!carregado || ocupado} onClick={() => { setErroModal(null); setModal({ tipo: "novo" }); }}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo projeto</button>;
  return <div className={styles.projetos}>
    {carregado && projetos.length ? <div className={styles.cabecalho}>
      <div className={styles.cabecalhoTexto}><h3>Projetos Solar</h3><p>{projetos.length} {projetos.length === 1 ? "projeto" : "projetos"} · ficam só nesta ficha, fora do Kanban.</p></div>
      {botaoNovo}
    </div> : null}
    {erroLista ? <div role="alert" className={styles.aviso}><p>{erroLista}</p><button type="button" className={styles.botaoSecundario} onClick={() => { setCarregado(false); setTentativa((valor) => valor + 1); }}>Tentar novamente</button></div> : null}
    {sucesso ? <p role="status" className={styles.soLeitor}>{sucesso}</p> : null}
    {!carregado && !erroLista ? <p className={styles.soLeitor} role="status">Carregando projetos</p> : null}
    {carregado && !projetos.length ? <div className={styles.vazio}>
      <span className={styles.vazioIcone} aria-hidden="true"><Kanban size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <div className={styles.vazioTexto}><h4>Nenhum projeto cadastrado</h4><p>Crie um projeto para registrar os dados técnicos deste lead.</p></div>
      {botaoNovo}
    </div> : null}
    {projetos.length ? <>
      <dl className={styles.indicadores} aria-label="Totais dos projetos">
        <div className={styles.indicador}><dt>Potência estimada</dt><dd>{potenciaTotal ? `${formatarNumero(potenciaTotal)} kWp` : "A definir"}</dd></div>
        <div className={styles.indicador}><dt>Consumo médio</dt><dd>{consumoTotal ? `${formatarNumero(consumoTotal)} kWh/mês` : "A definir"}</dd></div>
        <div className={styles.indicador}><dt>UCs beneficiárias</dt><dd>{beneficiariasTotal}</dd></div>
        <div className={styles.indicador}><dt>Investimento estimado</dt><dd>{investimentoTotal ? valorCompacto(investimentoTotal) : "A definir"}</dd></div>
      </dl>
      <div className={styles.lista} role="list" aria-label="Projetos Solar do lead">
        {projetos.map((projeto) => {
          const titulo = nomeDoProjeto(projeto);
          const contas = projeto.energyBillDocumentIds.length;
          const beneficiarias = projeto.beneficiaryUcs.length;
          return <article key={projeto.id} className={styles.cartao} role="listitem" aria-label={titulo}>
            <div className={styles.topo}>
              <span className={styles.iconeProjeto} aria-hidden="true"><SolarPanel size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <div className={styles.identidade}>
                <h4 className={styles.titulo} title={titulo}>{titulo}</h4>
                <span className={styles.criado}>Criado em {formatarData(projeto.createdAt)}</span>
              </div>
              <div className={styles.dados}>
                <Dado icone={Activity} rotulo="Consumo" valor={`${formatarNumero(projeto.averageConsumptionKwh)} kWh`} />
                <span className={styles.divisoria} aria-hidden="true" />
                <Dado icone={House} rotulo="Telhado" valor={projeto.roofType ? ROTULO_TELHADO_SOLAR[projeto.roofType] : "A definir"} />
                <span className={styles.divisoria} aria-hidden="true" />
                <Dado icone={LayoutDashboard} rotulo="Área" valor={projeto.availableAreaM2 ? `${formatarNumero(projeto.availableAreaM2)} m²` : "A definir"} />
                <span className={styles.divisoria} aria-hidden="true" />
                <Dado icone={Zap} rotulo="Potência" valor={projeto.estimatedPowerKwp ? `${formatarNumero(projeto.estimatedPowerKwp)} kWp` : "A definir"} />
              </div>
            </div>
            <div className={styles.rodape}>
              <div className={styles.resumo}>
                {projeto.estimatedInvestment ? <span className={styles.valor}>{moeda(projeto.estimatedInvestment)}</span> : <span className={`${styles.valor} ${styles.semValor}`}>Investimento a definir</span>}
                <div className={styles.unidades}>
                  {beneficiarias ? <span>{beneficiarias} {beneficiarias === 1 ? "UC beneficiária" : "UCs beneficiárias"}</span> : null}
                  {contas ? <span>{contas} {contas === 1 ? "conta anexada" : "contas anexadas"}</span> : <span className={styles.pendencia}><CircleAlert size={12} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Sem conta de energia</span>}
                </div>
              </div>
              <div className={styles.acoes}>
                <button type="button" className={styles.botaoIcone} aria-label={`Visualizar ${titulo}`} disabled={ocupado} onClick={() => { setErroModal(null); setModal({ tipo: "ver", projeto }); }}><Eye size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
                <button type="button" className={styles.botaoIcone} aria-label={`Editar ${titulo}`} disabled={ocupado} onClick={() => { setErroModal(null); setModal({ tipo: "editar", projeto }); }}><Pencil size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>
              </div>
            </div>
          </article>;
        })}
      </div>
    </> : null}
    {modal?.tipo === "novo" && naQualificacao ? <QualificacaoSolarModal negocioId={negocioId} salvando={ocupado} erro={erroModal} aoSalvar={salvar} aoAlterarRascunho={setRascunhoModal} aoFechar={fecharModal} /> : modal?.tipo === "novo" || modal?.tipo === "editar" ? <NovoProjetoSolarModal
      key={modal.tipo === "editar" ? modal.projeto.id : "novo"}
      negocioId={negocioId}
      projeto={modal.tipo === "editar" ? modal.projeto : undefined}
      salvando={ocupado}
      erro={erroModal}
      aoSalvar={salvar}
      aoAlterarRascunho={setRascunhoModal}
      aoFechar={fecharModal}
      naQualificacao={naQualificacao}
    /> : null}
    {modal?.tipo === "ver" ? <VisualizarProjetoSolarModal
      projeto={modal.projeto}
      aoFechar={fecharModal}
      aoEditar={() => { setErroModal(null); setModal({ tipo: "editar", projeto: modal.projeto }); }}
    /> : null}
  </div>;
}
