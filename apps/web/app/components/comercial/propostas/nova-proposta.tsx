"use client";

import { ArrowLeft, ArrowRight, FileText, Save, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { criarProposta, etapaPorEstado, proximoCodigo, versaoVigente, type CidadeDaProposta, type LeadParaProposta, type Proposta } from "../../../lib/propostas";
import { aoEscolherLead, entradasDoRascunho, pendenciaDoRascunho, rascunhoDasEntradas, rascunhoInicial, type RascunhoDaProposta } from "../../../lib/propostas-rascunho";
import { calcularProposta, validarKit, type CotacaoDeFornecedor, type EntradasDaProposta } from "../../../lib/propostas-solar";
import { FecharModal, Modal } from "../../modal";
import { PopupDeConfirmacao } from "../../ui/popup-de-confirmacao";
import styles from "./nova-proposta.module.css";
import { ModalRascunhoSalvo } from "./modal-rascunho-salvo";
import { PassoContas } from "./passo-contas";
import { PassoCotacao } from "./passo-cotacao";
import { PassoDestinatario } from "./passo-destinatario";
import { PassoDimensionamento } from "./passo-dimensionamento";
import { PassoMateriais } from "./passo-materiais";
import { PassoPreco } from "./passo-preco";
import { PassoResultado } from "./passo-resultado";
import type { ItemDeEstoqueDaProposta, PropsDoPasso } from "./tipos-do-assistente";

export type Editor = { modo: "nova" } | { modo: "versao"; id: string };

type PassoId = "destinatario" | "contas" | "dimensionamento" | "materiais" | "cotacao" | "preco" | "resultado";
const PASSOS: readonly { id: PassoId; titulo: string; subtitulo: string; descricao: string }[] = [
  { id: "destinatario", titulo: "Destinatário", subtitulo: "Para quem é a proposta", descricao: "Confirme para quem é a proposta e onde o sistema será instalado." },
  { id: "contas", titulo: "Contas de energia", subtitulo: "Consumo e unidades consumidoras", descricao: "Adicione as contas de energia das unidades consumidoras do cliente." },
  { id: "dimensionamento", titulo: "Dimensionamento", subtitulo: "Potência e geração do sistema", descricao: "Confira a potência do sistema e a geração estimada." },
  { id: "materiais", titulo: "Materiais", subtitulo: "Estoque e distribuidores", descricao: "Monte a lista com itens do estoque e dos distribuidores." },
  { id: "cotacao", titulo: "Cotação", subtitulo: "Preços dos fornecedores", descricao: "Registre ou solicite cotação dos itens sem preço." },
  { id: "preco", titulo: "Preço e condições", subtitulo: "Margem e pagamento", descricao: "Defina a margem, o desconto e as condições de pagamento." },
  { id: "resultado", titulo: "Resultado", subtitulo: "Revisão e envio", descricao: "Revise os números antes de salvar o rascunho." },
];
const SALVAR = PASSOS.length;

/** As regras de "o que falta" (lib) contam seis etapas e salvar na 6; aqui são sete e salvar na 7. Estas tabelas traduzem. */
const ATE_NA_LIB = [0, 1, 2, 3, 4, 4, 5, 6] as const;
function passoDaPendencia(etapaDaLib: number, campo: string): number {
  if (campo === "cotacao") return 4;
  if (etapaDaLib === 1 && campo === "cidadeId") return 0;
  return etapaDaLib === 4 ? 5 : etapaDaLib;
}

/**
 * "Nova proposta" e "Nova versão" no PROTÓTIPO (PLU-315), no desenho do Figma 07: um modal de 1040 px com o painel escuro das sete
 * etapas à esquerda e o formulário à direita (cabeçalho, corpo que rola e rodapé com Voltar e Continuar). É modal e não página para a
 * lista ficar por baixo. Tudo em memória: salvar acrescenta a proposta à lista e nada vai à API. Fechar com alterações pede confirmação.
 */
export function NovaProposta({ editor, hoje, propostas, leads, cidades, cotacoes, estoque = [], leadIdInicial, aoCancelar, aoCriar, aoCriarVersao }: {
  editor: Editor;
  hoje: string;
  propostas: readonly Proposta[];
  leads: readonly LeadParaProposta[];
  cidades: readonly CidadeDaProposta[];
  cotacoes: readonly CotacaoDeFornecedor[];
  /** Os itens do Estoque (API real de Suprimentos) que a aba Estoque de "Adicionar material" lista. */
  estoque?: readonly ItemDeEstoqueDaProposta[];
  /** Abre já com este lead escolhido (a etapa Destinatário continua visível). */
  leadIdInicial?: string;
  aoCancelar: () => void;
  aoCriar: (proposta: Proposta) => void;
  aoCriarVersao: (id: string, entradas: EntradasDaProposta, validadeDias: number, nota: string) => void;
}) {
  const id = useId();
  const base = editor.modo === "versao" ? propostas.find((p) => p.id === editor.id) ?? null : null;
  const inicial = useRef<RascunhoDaProposta>(base
    ? rascunhoDasEntradas(versaoVigente(base).entradas, { empresa: base.empresa, leadId: base.lead.id, responsavel: base.responsavel, cidadeId: base.cidadeId, tipoDeTelhado: base.tipoDeTelhado, validadeDias: versaoVigente(base).validadeDias })
    : (() => { const lead = leadIdInicial ? leads.find((l) => l.id === leadIdInicial) : undefined; const vazio = rascunhoInicial("waze"); return lead ? aoEscolherLead(vazio, lead, cidades) : vazio; })());
  const [r, setR] = useState<RascunhoDaProposta>(inicial.current);
  const [passo, setPasso] = useState(base ? 2 : 0);
  const [tentou, setTentou] = useState(false);
  const [nota, setNota] = useState("");
  const [saindo, setSaindo] = useState(false);
  const [salva, setSalva] = useState<{ projeto: string; empresa: string; entradas: EntradasDaProposta; resultado: ReturnType<typeof calcularProposta> } | null>(null);
  const [focar, setFocar] = useState<string | null>(null);
  const corpo = useRef<HTMLDivElement>(null);

  const entradas = useMemo(() => entradasDoRascunho(r, { cidades, cotacoes }), [r, cidades, cotacoes]);
  const resultado = useMemo(() => calcularProposta(entradas), [entradas]);
  const lead = leads.find((l) => l.id === r.leadId);
  const sujo = JSON.stringify(r) !== JSON.stringify(inicial.current) || nota !== "";

  const mudar = (parcial: Partial<RascunhoDaProposta>) => setR((atual) => ({ ...atual, ...parcial }));
  const erroDoKit = validarKit(entradas.kit, resultado.potenciaKwp);
  const props: PropsDoPasso = { r, mudar, trocar: setR, leads, cidades, cotacoes, estoque, propostas, entradas, resultado, tentou, erroDoKit, travado: base !== null, hoje };

  /** Quem para o caminho até o passo `ate` (7 é salvar) vai para o passo e o campo que faltam, com o erro e o foco nele. */
  function barrar(ate: number): boolean {
    const pendencia = pendenciaDoRascunho(r, entradas, resultado, ATE_NA_LIB[Math.min(ate, SALVAR)]!);
    if (!pendencia) return false;
    setTentou(true);
    setPasso(passoDaPendencia(pendencia.etapa, pendencia.campo));
    setFocar(pendencia.campo);
    return true;
  }
  function ir(destino: number) { if (destino <= passo || !barrar(destino)) setPasso(destino); }
  // O foco cai no campo da pendência depois que o passo dele foi desenhado.
  useEffect(() => {
    if (!focar) return;
    setFocar(null);
    const alvo = corpo.current?.querySelector<HTMLElement>(`[data-campo="${focar}"] :is(input, button):not([hidden])`) ?? corpo.current?.querySelector<HTMLElement>(`[data-campo="${focar}"]`);
    alvo?.focus(); alvo?.scrollIntoView({ block: "center" });
  }, [focar, passo]);

  const ultimo = passo === SALVAR - 1;
  const pronto = pendenciaDoRascunho(r, entradas, resultado, ATE_NA_LIB[SALVAR]!) === null;
  function salvar() {
    if (barrar(SALVAR)) return;
    if (base) { aoCriarVersao(base.id, entradas, r.validadeDias, nota.trim() || "Nova versão"); return; }
    if (!lead) return;
    const cidade = cidades.find((c) => c.id === r.cidadeId);
    setSalva({ projeto: lead.projeto, empresa: r.empresa === "waze" ? "Waze Energia" : "Plugga", entradas, resultado });
    aoCriar(criarProposta({
      id: `nova-${propostas.length + 1}`, codigo: proximoCodigo(propostas), empresa: r.empresa, lead: { id: lead.id, nome: lead.nome, etapa: etapaPorEstado("rascunho") }, projeto: lead.projeto, tipoDeInstalacao: r.tipoDeInstalacao,
      cidade: cidade ? `${cidade.nome}/${cidade.uf}` : "", cidadeId: r.cidadeId, distribuidora: r.contas[0]?.distribuidora ?? cidade?.distribuidora ?? "", tipoDeTelhado: r.tipoDeTelhado, entradas, validadeDias: r.validadeDias, em: hoje, por: "Você", responsavel: r.responsavel,
    }));
  }
  const titulo = base ? `Nova versão de ${base.codigo}` : "Nova proposta";
  const fechar = () => { if (sujo) setSaindo(true); else aoCancelar(); };
  const atual = PASSOS[passo]!;
  const subtitulo = lead ? `${lead.projeto} · ${r.empresa === "waze" ? "Waze Energia" : "Plugga"}` : "Escolha o cliente";
  const botaoFechar = (classe: string) => <FecharModal>{() => <button type="button" className={`${styles.fechar} ${classe}`} onClick={fechar} aria-label="Fechar"><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>;

  return <Modal rotulo={titulo} aoFechar={fechar} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.layout}>
      <aside className={styles.painel}>
        <div className={styles.marca}>
          <span className={styles.marcaIcone} aria-hidden="true"><FileText size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <div className={styles.marcaTitulo}><h2>{titulo}</h2><p>{subtitulo}</p></div>
          {botaoFechar(`${styles.fecharDoPainel} ${styles.soMobile}`)}
        </div>
        <div className={styles.topoMobile}>
          <p className={styles.atual}>Etapa {passo + 1} de {SALVAR} <strong>{atual.titulo}</strong></p>
          <div className={styles.barras} aria-hidden="true">{PASSOS.map((p, i) => <span key={p.id} data-feita={i <= passo || undefined} />)}</div>
        </div>
        <div className={styles.espaco} />
        <ol className={styles.etapas} role="tablist" aria-label="Etapas da proposta" aria-orientation="vertical">
          {PASSOS.map((p, i) => <li key={p.id} className={styles.etapa} data-estado={i < passo ? "feita" : i === passo ? "atual" : "futura"}>
            <button type="button" role="tab" id={`${id}-${p.id}`} aria-selected={passo === i} aria-controls={`${id}-painel`} aria-label={`Etapa ${i + 1}: ${p.titulo}`} className={styles.etapaBotao} onClick={() => ir(i)}>
              <span className={styles.trilho} aria-hidden="true" />
              <span className={styles.numero} aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <span className={styles.etapaTexto}><span className={styles.etapaTitulo}>{p.titulo}</span><span className={styles.etapaSub}>{p.subtitulo}</span></span>
            </button>
          </li>)}
        </ol>
        <p className={styles.painelRodape}>Etapa {passo + 1} de {SALVAR}</p>
      </aside>

      <section className={styles.formulario} role="tabpanel" id={`${id}-painel`} aria-labelledby={`${id}-${atual.id}`}>
        <header className={styles.cabecalho}>
          <div className={styles.titulos}>
            <span className={styles.eyebrow}>Etapa {passo + 1} de {SALVAR}</span>
            <h3>{atual.titulo}</h3>
            <p className={styles.descricao}>{atual.descricao}</p>
          </div>
          {botaoFechar(styles.fecharDoFormulario!)}
        </header>
        <div ref={corpo} className={styles.corpo}>
          {atual.id === "destinatario" ? <PassoDestinatario {...props} /> : null}
          {atual.id === "contas" ? <PassoContas {...props} /> : null}
          {atual.id === "dimensionamento" ? <PassoDimensionamento {...props} /> : null}
          {atual.id === "materiais" ? <PassoMateriais {...props} /> : null}
          {atual.id === "cotacao" ? <PassoCotacao {...props} /> : null}
          {atual.id === "preco" ? <PassoPreco {...props} /> : null}
          {atual.id === "resultado" ? <PassoResultado {...props} nota={nota} aoMudarNota={setNota} versao={base !== null} /> : null}
          {tentou && !pronto && ultimo ? <p role="alert">Faltam dados para salvar. Confira o cliente, as contas, o kit e a cotação nas etapas anteriores.</p> : null}
        </div>
        <footer className={styles.rodape}>
          {passo === 0
            ? <button type="button" className={styles.textual} onClick={fechar}>Cancelar</button>
            : <button type="button" className={styles.textual} onClick={() => ir(passo - 1)}><ArrowLeft size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Voltar</button>}
          <div className={styles.rodapeDireita}>
            {ultimo
              ? <button type="button" className={styles.principal} onClick={salvar}><Save size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{base ? "Salvar versão" : "Salvar rascunho"}</button>
              : <button type="button" className={styles.principal} onClick={() => ir(passo + 1)}><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Continuar</button>}
          </div>
        </footer>
      </section>
    </div>
    {salva ? <ModalRascunhoSalvo projeto={salva.projeto} empresa={salva.empresa} entradas={salva.entradas} resultado={salva.resultado} aoVerPropostas={aoCancelar} /> : null}
    {saindo && !salva ? <PopupDeConfirmacao tom="aviso" titulo="Descartar as alterações?" mensagem="Esta proposta ainda não foi salva." rotuloDaAcao="Descartar" rotuloDoVoltar="Continuar editando" aoConfirmar={aoCancelar} aoVoltar={() => setSaindo(false)} /> : null}
  </Modal>;
}
