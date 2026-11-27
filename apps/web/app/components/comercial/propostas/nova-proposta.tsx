"use client";

import { ArrowLeft, ArrowRight, Check, Package, Ruler, Sun, TrendingUp, UserRound, X, Wallet, Zap, type LucideIcon } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { criarProposta, formatarReais, proximoCodigo, versaoVigente, type CidadeDaProposta, type ClienteParaProposta, type Proposta } from "../../../lib/propostas";
import { entradasDoRascunho, rascunhoDasEntradas, rascunhoInicial, type RascunhoDaProposta } from "../../../lib/propostas-rascunho";
import { calcularProposta, type CotacaoDeFornecedor, type EntradasDaProposta } from "../../../lib/propostas-solar";
import estilosFicha from "../../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../../modal";
import detalhes from "../../pipelines/detalhes-do-lead-modal.module.css";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { Alert, Button, TextareaField } from "../../ui";
import { EtapaCliente, EtapaConsumo, type PropsDaEtapa } from "./etapa-cliente";
import { EtapaDimensionamento } from "./etapa-dimensionamento";
import { EtapaKit } from "./etapa-kit";
import { EtapaPreco } from "./etapa-preco";
import styles from "./nova-proposta.module.css";
import { potenciaLegivel } from "./partes";
import { ResultadoParaOCliente } from "./resultado-para-o-cliente";

export type Editor = { modo: "nova" } | { modo: "versao"; id: string };

type EtapaId = "cliente" | "consumo" | "dimensionamento" | "kit" | "preco" | "resultado";
const ETAPAS: readonly { id: EtapaId; titulo: string; curto: string; icone: LucideIcon }[] = [
  { id: "cliente", titulo: "Cliente e projeto", curto: "Cliente", icone: UserRound },
  { id: "consumo", titulo: "Consumo", curto: "Consumo", icone: Zap },
  { id: "dimensionamento", titulo: "Dimensionamento", curto: "Sistema", icone: Ruler },
  { id: "kit", titulo: "Kit e cotação", curto: "Kit", icone: Package },
  { id: "preco", titulo: "Preço e condições", curto: "Preço", icone: Wallet },
  { id: "resultado", titulo: "Resultado", curto: "Resultado", icone: TrendingUp },
];

/**
 * "Nova proposta" e "Nova versão" no PROTÓTIPO (PLU-315): um modal largo, no padrão das fichas
 * (cabeçalho fixo com as ações, abas das etapas), em seis etapas que se calculam na hora. É modal
 * e não página para a lista ficar por baixo, com o foco devolvido ao botão que abriu; as ações
 * (Voltar, Continuar, Salvar) ficam no cabeçalho, sem rodapé. Tudo em memória: salvar acrescenta a
 * proposta à lista e nada vai à API. Fechar com alterações pede confirmação.
 */
export function NovaProposta({ editor, hoje, propostas, clientes, cidades, cotacoes, aoCancelar, aoCriar, aoCriarVersao }: {
  editor: Editor;
  hoje: string;
  propostas: readonly Proposta[];
  clientes: readonly ClienteParaProposta[];
  cidades: readonly CidadeDaProposta[];
  cotacoes: readonly CotacaoDeFornecedor[];
  aoCancelar: () => void;
  aoCriar: (proposta: Proposta) => void;
  aoCriarVersao: (id: string, entradas: EntradasDaProposta, validadeDias: number, nota: string) => void;
}) {
  const id = useId();
  const base = editor.modo === "versao" ? propostas.find((p) => p.id === editor.id) ?? null : null;
  const inicial = useRef<RascunhoDaProposta>(base
    ? rascunhoDasEntradas(versaoVigente(base).entradas, { empresa: base.empresa, clienteId: base.cliente.id, projetoId: base.projetoId, cidadeId: base.cidadeId, distribuidora: base.distribuidora, tipoDeTelhado: base.tipoDeTelhado, validadeDias: versaoVigente(base).validadeDias })
    : rascunhoInicial("waze"));
  const [r, setR] = useState<RascunhoDaProposta>(inicial.current);
  const [etapa, setEtapa] = useState(base ? 2 : 0);
  const [tentou, setTentou] = useState(false);
  const [nota, setNota] = useState("");
  const [saindo, setSaindo] = useState(false);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);

  const entradas = useMemo(() => entradasDoRascunho(r, { cidades, cotacoes }), [r, cidades, cotacoes]);
  const resultado = useMemo(() => calcularProposta(entradas), [entradas]);
  const cliente = clientes.find((c) => c.id === r.clienteId);
  const projeto = cliente?.projetos.find((p) => p.id === r.projetoId);
  const sujo = JSON.stringify(r) !== JSON.stringify(inicial.current) || nota !== "";

  const mudar = (parcial: Partial<RascunhoDaProposta>) => setR((atual) => ({ ...atual, ...parcial }));
  const props: PropsDaEtapa = { r, mudar, trocar: setR, clientes, cidades, tentou };

  /** A primeira etapa, até `ate`, que ainda pede algo; nulo se está tudo no lugar. */
  function primeiraPendente(ate: number): number | null {
    if (ate > 0 && !(r.clienteId && r.projetoId)) return 0;
    if (ate > 1 && !(resultado.consumoMedioKwh > 0 && r.tarifa > 0 && r.cidadeId)) return 1;
    return null;
  }
  function ir(destino: number) {
    const pendente = primeiraPendente(destino);
    if (pendente !== null) { setTentou(true); setEtapa(pendente); return; }
    setEtapa(destino);
  }
  const ultima = etapa === ETAPAS.length - 1;
  const pronto = primeiraPendente(ETAPAS.length) === null && entradas.kit.modulos > 0 && Boolean(entradas.cotacaoVencedoraId);
  function salvar() {
    if (!pronto) { setTentou(true); setEtapa(primeiraPendente(ETAPAS.length) ?? (entradas.kit.modulos > 0 ? 3 : 2)); return; }
    if (base) { aoCriarVersao(base.id, entradas, r.validadeDias, nota.trim() || "Nova versão"); return; }
    if (!cliente || !projeto) return;
    const cidade = cidades.find((c) => c.id === r.cidadeId);
    aoCriar(criarProposta({
      id: `nova-${propostas.length + 1}`, codigo: proximoCodigo(propostas), empresa: r.empresa, cliente: { id: cliente.id, nome: cliente.nome }, projeto: projeto.nome, projetoId: projeto.id,
      cidade: cidade ? `${cidade.nome}/${cidade.uf}` : "", cidadeId: r.cidadeId, distribuidora: r.distribuidora, tipoDeTelhado: r.tipoDeTelhado, entradas, validadeDias: r.validadeDias, em: hoje, por: "Você",
    }));
  }
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const j = evento.key === "ArrowRight" ? (etapa + 1) % ETAPAS.length : evento.key === "ArrowLeft" ? (etapa - 1 + ETAPAS.length) % ETAPAS.length : evento.key === "Home" ? 0 : evento.key === "End" ? ETAPAS.length - 1 : null;
    if (j === null) return;
    evento.preventDefault(); ir(j); botoes.current[j]?.focus();
  }
  const titulo = base ? `Nova versão de ${base.codigo}` : "Nova proposta";
  const fechar = () => { if (sujo) setSaindo(true); else aoCancelar(); };

  return <Modal rotulo={titulo} aoFechar={fechar} largura="larga" saidaAnimada={false} className={`${detalhes.modal} ${styles.modal}`}>
    <div className={detalhes.layout}>
      <header className={`${detalhes.cabecalhoLead} plg-parte`}>
        <div className={detalhes.identidadeCabecalho}>
          <div className={detalhes.leadCardLinhaSuperior}>
            <div className={detalhes.iconeLead} aria-hidden="true"><Sun size={20} /></div>
            <div className={detalhes.identidadeLead}>
              <h2 className={detalhes.leadCardTitulo}>{titulo}</h2>
              <div className={detalhes.metadadosCabecalho}>
                {cliente && projeto ? <><span>{cliente.nome}</span><span aria-hidden="true">·</span><span>{projeto.nome}</span><span aria-hidden="true">·</span></> : <><span>Escolha o cliente e o projeto</span><span aria-hidden="true">·</span></>}
                <span className={styles.resumoVivo} aria-live="polite">{potenciaLegivel(resultado.potenciaKwp)} · {formatarReais(resultado.preco.valor, true)}</span>
              </div>
            </div>
          </div>
        </div>
        <div className={detalhes.controlesCabecalho}>
          {etapa > 0 ? <Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />} onClick={() => ir(etapa - 1)}>Voltar</Button> : null}
          {ultima
            ? <Button size="sm" icon={<Check size={14} />} onClick={salvar}>{base ? "Salvar versão" : "Salvar proposta"}</Button>
            : <Button size="sm" icon={<ArrowRight size={14} />} onClick={() => ir(etapa + 1)}>Continuar</Button>}
          <FecharModal>{() => <button type="button" className={`${detalhes.botaoFechar} plg-pressiona`} onClick={fechar} aria-label="Fechar"><X size={18} aria-hidden="true" /></button>}</FecharModal>
        </div>
      </header>
      <div className={detalhes.painelPrincipal}>
        <div className={`${detalhes.navegacao} plg-parte`} role="tablist" aria-label="Etapas da proposta" aria-orientation="horizontal" onKeyDown={navegar}>
          {ETAPAS.map((e, i) => <div key={e.id}>
            <button ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${e.id}`} aria-selected={etapa === i} aria-controls={`${id}-painel`} aria-label={`Etapa ${i + 1}: ${e.titulo}`}
              tabIndex={etapa === i ? 0 : -1} className={`${detalhes.abaBotao} ${styles.aba}`} onClick={() => ir(i)}>
              <e.icone size={15} aria-hidden="true" />
              <span><span className={estilosFicha.abaLonga}>{e.titulo}</span><span className={estilosFicha.abaCurta} aria-hidden="true">{e.curto}</span></span>
            </button>
          </div>)}
        </div>
        <section id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${ETAPAS[etapa]!.id}`} className={`${detalhes.conteudo} ${estilosFicha.painel} ${styles.painel} plg-parte`}>
          {saindo ? <div className={styles.saida} role="alertdialog" aria-label="Descartar as alterações?">
            <Alert tone="warning" title="Descartar as alterações?">Esta proposta ainda não foi salva.</Alert>
            <div className={styles.saidaAcoes}>
              <Button variant="secondary" size="sm" onClick={() => setSaindo(false)} autoFocus>Continuar editando</Button>
              <Button variant="secondary" size="sm" className={styles.descartar} onClick={aoCancelar}>Descartar</Button>
            </div>
          </div> : null}
          {etapa === 0 ? <EtapaCliente {...props} travado={base !== null} /> : null}
          {etapa === 1 ? <EtapaConsumo {...props} /> : null}
          {etapa === 2 ? <EtapaDimensionamento {...props} entradas={entradas} resultado={resultado} /> : null}
          {etapa === 3 ? <EtapaKit {...props} entradas={entradas} resultado={resultado} /> : null}
          {etapa === 4 ? <EtapaPreco {...props} entradas={entradas} resultado={resultado} hoje={hoje} /> : null}
          {etapa === 5 ? <div className={visao.resumo}>
            <section className={visao.secao} aria-labelledby="etapa-resultado"><h3 id="etapa-resultado">Resultado para o cliente</h3><ResultadoParaOCliente entradas={entradas} resultado={resultado} /></section>
            {base ? <section className={visao.secao} aria-labelledby="etapa-nota"><h3 id="etapa-nota">O que mudou nesta versão</h3>
              <TextareaField aria-label="O que mudou nesta versão" rows={2} maxLength={200} placeholder="Ex.: cliente pediu mais geração" value={nota} onChange={(e) => setNota(e.target.value)} /></section> : null}
            {tentou && !pronto ? <Alert tone="danger" title="Faltam dados para salvar">Confira o cliente, o consumo, os módulos e a cotação nas etapas anteriores.</Alert> : null}
          </div> : null}
        </section>
      </div>
    </div>
  </Modal>;
}
