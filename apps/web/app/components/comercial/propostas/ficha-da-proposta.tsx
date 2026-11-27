"use client";

import { Check, Download, FileText, GitBranch, History, LayoutGrid, UserRound, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { descricaoDaCondicao, diaLegivel, formatarReais, ROTULO_DO_ESTADO, versaoVigente, type Proposta } from "../../../lib/propostas";
import { calcularProposta, formatarDecimal, somarDias } from "../../../lib/propostas-solar";
import estilosFicha from "../../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../../modal";
import detalhes from "../../pipelines/detalhes-do-lead-modal.module.css";
import visao from "../../pipelines/resumo-do-lead.module.css";
import { EmpresaComPonto } from "../../suprimentos/empresa";
import { Badge, Button } from "../../ui";
import { imprimirFolha } from "./imprimir-folha";
import { potenciaLegivel, quandoDaAcao, SeloDoEstado, TOM_DO_ESTADO } from "./partes";
import { PreviaDaProposta } from "./previa-da-proposta";
import styles from "./propostas.module.css";
import { ResultadoParaOCliente } from "./resultado-para-o-cliente";

type Aba = "resumo" | "versoes" | "previa";

/**
 * A ficha da proposta em modal, no padrão das fichas do sistema (lançamento, Centro de custo):
 * cabeçalho e abas fixos, e as ações no cabeçalho, sem rodapé. Resumo (o que o cliente vai ler,
 * a próxima ação e o histórico de estado), Versões (a vigente marcada) e a Prévia da folha A4.
 * "Baixar PDF" imprime a folha; só "Marcar como enviada" muda o estado (em memória).
 */
export function FichaDaProposta({ proposta: p, hoje, aoFechar, aoEnviar, aoCriarVersao }: {
  proposta: Proposta;
  hoje: string;
  aoFechar: () => void;
  aoEnviar: () => void;
  aoCriarVersao: () => void;
}) {
  const id = useId();
  const [aba, setAba] = useState<Aba>("resumo");
  const [imprimir, setImprimir] = useState(false);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const folha = useRef<HTMLDivElement>(null);
  const versao = versaoVigente(p);
  const resultado = useMemo(() => calcularProposta(versao.entradas), [versao]);
  const acao = quandoDaAcao(p, hoje);
  const abas: { id: Aba; titulo: string; conta?: number; icone: LucideIcon }[] = [
    { id: "resumo", titulo: "Resumo", icone: LayoutGrid },
    { id: "versoes", titulo: "Versões", conta: p.versoes.length, icone: GitBranch },
    { id: "previa", titulo: "Prévia da proposta", icone: FileText },
  ];
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const i = abas.findIndex((a) => a.id === aba);
    const j = evento.key === "ArrowRight" ? (i + 1) % abas.length : evento.key === "ArrowLeft" ? (i - 1 + abas.length) % abas.length : evento.key === "Home" ? 0 : evento.key === "End" ? abas.length - 1 : null;
    if (j === null) return;
    evento.preventDefault(); setAba(abas[j]!.id); botoes.current[j]?.focus();
  }
  // "Baixar PDF" fora da prévia abre a prévia primeiro; a folha só existe nela.
  useEffect(() => {
    if (!imprimir || aba !== "previa" || !folha.current) return;
    setImprimir(false);
    imprimirFolha(folha.current);
  }, [imprimir, aba]);

  return <Modal rotulo={`Proposta ${p.codigo}: ${p.projeto}`} aoFechar={aoFechar} largura="larga" className={detalhes.modal}>
    <div className={detalhes.layout}>
      <header className={`${detalhes.cabecalhoLead} plg-parte`}>
        <div className={detalhes.identidadeCabecalho}>
          <div className={detalhes.leadCardLinhaSuperior}>
            <div className={detalhes.iconeLead} aria-hidden="true"><FileText size={20} /></div>
            <div className={detalhes.identidadeLead}>
              <h2 className={detalhes.leadCardTitulo}>{p.projeto}</h2>
              <div className={detalhes.metadadosCabecalho}>
                <span><UserRound size={13} aria-hidden="true" />{p.cliente.nome}</span><span aria-hidden="true">·</span>
                <span>{p.codigo} · v{versao.numero}</span><span aria-hidden="true">·</span>
                <span className={estilosFicha.empresaCabecalho}><EmpresaComPonto empresa={p.empresa} curto /></span>
                <span className={styles.seloNaLinha}><SeloDoEstado estado={p.estado} /></span>
              </div>
            </div>
          </div>
        </div>
        <div className={detalhes.controlesCabecalho}>
          <span className={styles.seloNoTopo}><SeloDoEstado estado={p.estado} /></span>
          <Button variant="secondary" size="sm" icon={<GitBranch size={14} />} onClick={aoCriarVersao}>Nova versão</Button>
          <Button variant="secondary" size="sm" icon={<Download size={14} />} onClick={() => { setAba("previa"); setImprimir(true); }}>Baixar PDF</Button>
          {p.estado === "rascunho" ? <Button size="sm" icon={<Check size={14} />} onClick={aoEnviar}>Marcar como enviada</Button> : null}
          <FecharModal>{(fechar) => <button type="button" className={`${detalhes.botaoFechar} plg-pressiona`} onClick={fechar} aria-label="Fechar"><X size={18} aria-hidden="true" /></button>}</FecharModal>
        </div>
      </header>
      <div className={detalhes.painelPrincipal}>
        <div className={`${detalhes.navegacao} plg-parte`} role="tablist" aria-label="Seções da proposta" aria-orientation="horizontal" onKeyDown={navegar}>
          {abas.map((a, i) => <div key={a.id}>
            <button ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${a.id}`} aria-selected={aba === a.id} aria-controls={`${id}-painel`} aria-label={a.conta !== undefined ? `${a.titulo} ${a.conta}` : a.titulo}
              tabIndex={aba === a.id ? 0 : -1} className={detalhes.abaBotao} onClick={() => setAba(a.id)}>
              <a.icone size={15} aria-hidden="true" /><span>{a.titulo}{a.conta !== undefined ? <span className={estilosFicha.contaAba}> {a.conta}</span> : null}</span>
            </button>
          </div>)}
        </div>
        <section id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} className={`${detalhes.conteudo} ${estilosFicha.painel} plg-parte`}>
          {aba === "resumo" ? <div className={visao.resumo}>
            <section className={visao.secao} aria-labelledby={`${id}-dados`}>
              <h3 id={`${id}-dados`}>Proposta vigente</h3>
              <dl className={visao.grade}>
                <div><dt>Valor</dt><dd>{formatarReais(resultado.preco.valor)}</dd></div>
                <div><dt>Potência</dt><dd>{potenciaLegivel(resultado.potenciaKwp)} · {versao.entradas.kit.modulos} módulos</dd></div>
                <div><dt>Condição de pagamento</dt><dd>{descricaoDaCondicao(versao.entradas.condicao, resultado.plano)}</dd></div>
                <div><dt>Válida até</dt><dd>{diaLegivel(somarDias(versao.criadaEm, versao.validadeDias))}</dd></div>
                <div><dt>Cidade</dt><dd>{p.cidade} · {p.distribuidora}</dd></div>
                <div><dt>Responsável</dt><dd>{p.responsavel}</dd></div>
              </dl>
            </section>
            <section className={visao.secao} aria-labelledby={`${id}-acao`}>
              <h3 id={`${id}-acao`}>Próxima ação</h3>
              {p.proximaAcao && acao
                ? <p className={styles.proximaAcao}><strong>{p.proximaAcao.descricao}</strong><span className={acao.atrasada ? styles.atrasada : undefined}>{acao.texto}{acao.atrasada ? " · atrasada" : ""}</span></p>
                : <p className={styles.semNada}>Sem próxima ação.</p>}
            </section>
            <section className={visao.secao} aria-labelledby={`${id}-resultado`}>
              <h3 id={`${id}-resultado`}>Resultado para o cliente</h3>
              <ResultadoParaOCliente entradas={versao.entradas} resultado={resultado} />
            </section>
            <section className={visao.secao} aria-labelledby={`${id}-historico`}>
              <h3 id={`${id}-historico`}><History size={13} aria-hidden="true" />Histórico de estado</h3>
              <ol className={styles.historico}>
                {[...p.historico].reverse().map((h, i) => <li key={`${h.em}-${h.estado}-${i}`}>
                  <Badge tone={TOM_DO_ESTADO[h.estado]}>{ROTULO_DO_ESTADO[h.estado]}</Badge>
                  <span>{diaLegivel(h.em)} · {h.por}{h.nota ? ` · ${h.nota}` : ""}</span>
                </li>)}
              </ol>
            </section>
          </div> : null}

          {aba === "versoes" ? <ol className={styles.versoes} aria-label="Versões da proposta">
            {[...p.versoes].reverse().map((v) => {
              const r = calcularProposta(v.entradas);
              const vigente = v.numero === p.vigente;
              return <li key={v.numero} className={styles.versaoCard} data-vigente={vigente || undefined}>
                <span className={styles.versaoNumero}>v{v.numero}</span>
                <div className={styles.versaoTexto}>
                  <strong>{v.nota || "Sem anotação"}</strong>
                  <small>{diaLegivel(v.criadaEm)} · {v.por}</small>
                </div>
                <div className={styles.versaoValor}><strong>{formatarReais(r.preco.valor, true)}</strong><small>{formatarDecimal(r.potenciaKwp, 2)} kWp</small></div>
                {vigente ? <Badge tone="info">Vigente</Badge> : <span className={styles.anterior}>Anterior</span>}
              </li>;
            })}
          </ol> : null}

          {aba === "previa" ? <div className={styles.previa}>
            <p className={styles.avisoDaPrevia}>Baixar o PDF não envia a proposta ao cliente: o estado só muda em &quot;Marcar como enviada&quot;.</p>
            <PreviaDaProposta ref={folha} proposta={p} resultado={resultado} />
          </div> : null}
        </section>
      </div>
    </div>
  </Modal>;
}
