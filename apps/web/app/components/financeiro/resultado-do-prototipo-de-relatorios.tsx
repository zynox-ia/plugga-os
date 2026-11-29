
"use client";

import { ArrowDownLeft, ArrowUpRight, ChevronRight, Download, FileText, LayoutGrid, List, Pencil, Scale, X } from "lucide-react";
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { baseDoRelatorio, diaNaBase, gerarRelatorio, reais, rotulosDasBases, rotulosDasSituacoes, situacaoDoLancamento, tipoDoRelatorio,
  type Lancamento, type Linha, type RelatorioSalvo } from "../../lib/prototipo-relatorios";
import { diaLegivel, quantosLancamentos, rotuloDoPeriodo } from "../../lib/relatorios-do-financeiro";
import ficha from "../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../modal";
import detalhes from "../pipelines/detalhes-do-lead-modal.module.css";
import { CardDeMetrica } from "../suprimentos/card-de-metrica";
import { Button, Dialog } from "../ui";
import { BotaoDaCapa } from "./capa-do-projeto";
import capa from "./capa-do-projeto.module.css";
import centro from "./centro-de-custo.module.css";
import cards from "./lancamentos.module.css";
import styles from "./prototipo-relatorios.module.css";

type Resultado = ReturnType<typeof gerarRelatorio>;
type Secao = Resultado["entradas"];
type Recorte = { grupo: string; linha: Linha };
const percentual = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

function valores({ entradas, saidas, saldo }: Resultado) {
  return [
    { nome: "Entradas", valor: entradas.total, cor: styles.entrada, icone: ArrowDownLeft },
    { nome: "Saídas", valor: saidas.total, cor: styles.saida, icone: ArrowUpRight },
    { nome: "Resultado", valor: saldo, cor: saldo < 0 ? centro.negativo : undefined, icone: Scale },
  ];
}

export function ValoresDoRelatorio({ resultado }: { resultado: Resultado }) {
  return valores(resultado).map(({ nome, valor, cor }) => <div key={nome}><dt>{nome}</dt><dd className={cor} title={reais(valor)}>{reais(valor)}</dd></div>);
}

function EstadoVazio({ titulo, texto }: { titulo: string; texto: string }) {
  return <div className="lista-negocios-vazia">
    <div className="lista-negocios-vazia-icone" aria-hidden="true"><List size={20} /></div>
    <h3 className="lista-negocios-vazia-titulo">{titulo}</h3><p className="lista-negocios-vazia-desc">{texto}</p>
  </div>;
}

function SecaoDoResultado({ titulo, secao, classe, aoDetalhar }: {
  titulo: string; secao: Secao; classe: string | undefined; aoDetalhar: (recorte: Recorte) => void;
}) {
  return <section className={`${styles.secao} ${classe ?? ""}`} aria-label={titulo}>
    <header className={styles.topoDaSecao}><h3>{titulo}</h3><span>{reais(secao.total)}</span></header>
    {secao.grupos.length ? secao.grupos.map((grupo) => <details key={grupo.nome} className={styles.grupo}>
      <summary className={styles.resumoDoGrupo}>
        <ChevronRight size={16} aria-hidden="true" /><span>{grupo.nome}</span><span>{reais(grupo.total)}</span>
      </summary>
      <ul className={styles.linhas}>
        {grupo.linhas.map((linha) => {
          const parte = grupo.total ? linha.total / grupo.total : 0;
          return <li key={linha.nome}><button type="button" className={styles.categoria} onClick={() => aoDetalhar({ grupo: grupo.nome, linha })}>
            <span className={styles.textos}><span>{linha.nome}</span><small>{quantosLancamentos(linha.lancamentos.length)}</small></span>
            <span className={styles.parte}>
              <progress max={1} value={parte} aria-label="Proporção do grupo" /><small>{percentual.format(parte)}</small>
            </span>
            <span>{reais(linha.total)}</span><ChevronRight size={15} aria-hidden="true" />
          </button></li>;
        })}
      </ul>
    </details>) : <EstadoVazio titulo={`Sem ${titulo.toLowerCase()} no período`} texto="Amplie o período ou revise os filtros." />}
  </section>;
}

function LancamentosDoRelatorio({ itens, relatorio, hoje, recorte, aoLimpar }: {
  itens: Lancamento[]; relatorio: RelatorioSalvo; hoje: string; recorte: Recorte | null; aoLimpar: () => void;
}) {
  const { modelo, filtros } = relatorio;
  if (!itens.length) return <EstadoVazio titulo="Nenhum lançamento no período" texto="Amplie o período ou revise os filtros." />;
  return <section className={styles.secao} aria-label={recorte ? `Lançamentos de ${recorte.linha.nome}` : "Lançamentos do relatório"}>
    <header className={styles.topoDaSecao}>
      <div className={styles.textos}>
        <h3>{recorte ? `${recorte.grupo} · ${recorte.linha.nome}` : "Todos os lançamentos"}</h3>
        <small>{quantosLancamentos(itens.length)}{recorte ? ` · ${reais(recorte.linha.total)}` : ""}</small>
      </div>
      {recorte && <Button variant="secondary" size="sm" onClick={aoLimpar}>Ver todos</Button>}
    </header>
    <ul className={styles.linhas}>
      {itens.map((item) => <li key={item.id} className={styles.registro}>
        <div className={styles.textos}><span>{item.descricao}</span>
          <small>{[item.fornecedor ?? item.cliente, item.empresa, item.id].filter(Boolean).join(" · ")}</small></div>
        <div className={`${styles.textos} ${styles.dadosDoRegistro}`}>
          <span className={item.tipo === "entrada" ? styles.entrada : styles.saida}>{reais(item.valor)}</span>
          <small>{diaLegivel(diaNaBase(item, modelo, filtros)!)}</small>
          <small>{rotulosDasSituacoes[situacaoDoLancamento(item, hoje)]}</small>
        </div>
      </li>)}
    </ul>
  </section>;
}

const abas = [{ id: "geral", rotulo: "Visão geral", Icone: LayoutGrid }, { id: "lancamentos", rotulo: "Lançamentos", Icone: List }] as const;

export function ResultadoDoPrototipoDeRelatorios({ relatorio, resultado, hoje, aoEditar, aoFechar }: {
  relatorio: RelatorioSalvo; resultado: Resultado; hoje: string; aoEditar: () => void; aoFechar: () => void;
}) {
  const id = useId();
  const [aba, setAba] = useState<(typeof abas)[number]["id"]>("geral");
  const [selecionado, setSelecionado] = useState<Recorte | null>(null);
  const [exportando, setExportando] = useState(false);
  const [formato, setFormato] = useState("");
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const ultimoDetalhe = useRef<HTMLButtonElement | null>(null);
  const layout = useRef<HTMLDivElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const { modelo, filtros } = relatorio;
  const tipo = tipoDoRelatorio(modelo, filtros);
  const secoes = [
    { titulo: "Entradas", secao: resultado.entradas, classe: styles.entrada, visivel: tipo !== "saida" },
    { titulo: "Saídas", secao: resultado.saidas, classe: styles.saida, visivel: tipo !== "entrada" },
  ];
  const linhas = secoes.flatMap(({ secao }) => secao.grupos.flatMap(({ linhas }) => linhas));
  const recorte = selecionado && linhas.includes(selecionado.linha) ? selecionado : null;
  const lancamentos = recorte?.linha.lancamentos ?? linhas.flatMap((linha) => linha.lancamentos)
    .sort((a, b) => diaNaBase(b, modelo, filtros)!.localeCompare(diaNaBase(a, modelo, filtros)!));
  const comparativo = modelo === "comparativo" && (!filtros.agrupamento || filtros.agrupamento === "periodo") && (filtros.granularidade ?? "mes") === "mes";
  const meses = comparativo ? [...new Set([...resultado.entradas.grupos, ...resultado.saidas.grupos]
    .sort((a, b) => a.primeiroDia.localeCompare(b.primeiroDia)).map(({ nome }) => nome))] : [];

  function irPara(indice: number, focar = false) {
    setAba(abas[indice]!.id);
    rolagem.current?.scrollTo({ top: 0 });
    layout.current?.scrollTo({ top: 0 });
    if (focar) botoes.current[indice]?.focus({ preventScroll: true });
  }

  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) {
      evento.preventDefault();
      irPara(evento.key === "Home" ? 0 : evento.key === "End" ? 1 : aba === "geral" ? 1 : 0, true);
    }
  }

  return <Modal rotulo={relatorio.nome} aoFechar={aoFechar} largura="larga" className={capa.modal}>
    <div ref={layout} className={capa.layout}>
      <header className={`${capa.capa} ${styles.capaDoRelatorio}`}>
        <span className={`${capa.avatar} ${cards.caixa}`} aria-hidden="true"><FileText size={20} /></span>
        <div className={capa.nome}>
          <span className={`${capa.tipo} ${styles.rotuloDaFicha}`}>Relatório</span>
          <div className={capa.linhaDoTitulo}><h2 className={capa.titulo}>{relatorio.nome}</h2></div>
          <p className={capa.meta}><span>{rotuloDoPeriodo(filtros.de, filtros.ate)}</span>
            <span>{filtros.empresa ?? "Todas as empresas"}</span><span>{rotulosDasBases[baseDoRelatorio(modelo, filtros)]}</span></p>
        </div>
        <div className={capa.acoes}>
          <BotaoDaCapa icone={<Pencil />} rotulo="Editar" onClick={aoEditar} />
          <BotaoDaCapa icone={<Download />} rotulo="Exportar" onClick={() => { setFormato(""); setExportando(true); }} />
          <FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal>
        </div>
      </header>
      <div className={`${detalhes.navegacao} ${ficha.abas} ${capa.abasDoModal}`}
        role="tablist" aria-label="Seções do relatório" onKeyDown={navegar}>
        {abas.map(({ id: chave, rotulo, Icone }, i) => <div key={chave}>
          <button ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${chave}`}
            aria-selected={aba === chave} aria-controls={`${id}-painel-${chave}`} tabIndex={aba === chave ? 0 : -1}
            className={detalhes.abaBotao} onClick={() => {
              if (chave === "lancamentos" && aba !== chave) setSelecionado(null);
              irPara(i);
            }}><Icone size={15} aria-hidden="true" />{rotulo}</button>
        </div>)}
      </div>
      <div ref={rolagem} className={`${capa.rolagem} ${styles.rolagem}`}>
        <section id={`${id}-painel-geral`} role="tabpanel" aria-labelledby={`${id}-geral`} tabIndex={0} hidden={aba !== "geral"}>
          <div className={capa.painel}>
            <div className={`${centro.metricas} ${styles.metricas}`} style={{ "--colunas": 3 } as CSSProperties} role="group" aria-label="Resumo do período">
              {valores(resultado).map(({ nome, valor, cor, icone: Icone }) => <CardDeMetrica key={nome}
                rotulo={nome === "Resultado" ? "Resultado do período" : nome} valor={<span className={cor}>{reais(valor)}</span>}
                icone={<Icone className={cor} />} nota={null} />)}
            </div>
            {meses.length > 0 && <section className={styles.secao} aria-label="Resultado por mês">
              <header className={styles.topoDaSecao}><h3>Resultado por mês</h3></header>
              <dl className={styles.meses}>{meses.map((mes) => {
                const entrou = resultado.entradas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
                const saiu = resultado.saidas.grupos.find(({ nome }) => nome === mes)?.total ?? 0;
                return <div className={styles.registro} key={mes}><dt>{mes}</dt><dd>{reais(entrou - saiu)}</dd></div>;
              })}</dl>
            </section>}
            <div className={tipo ? styles.secoesSimples : styles.secoes}>
              {secoes.filter(({ visivel }) => visivel).map((secao) => <SecaoDoResultado key={secao.titulo} {...secao} aoDetalhar={(selecao) => {
                ultimoDetalhe.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
                setSelecionado(selecao);
                irPara(1, true);
              }} />)}
            </div>
          </div>
        </section>
        <section id={`${id}-painel-lancamentos`} role="tabpanel" aria-labelledby={`${id}-lancamentos`} tabIndex={0} hidden={aba !== "lancamentos"}>
          <div className={capa.painel}>
            {recorte && <div><Button variant="secondary" size="sm" onClick={() => {
              irPara(0, true);
              requestAnimationFrame(() => ultimoDetalhe.current?.focus());
            }}>Voltar aos grupos</Button></div>}
            <LancamentosDoRelatorio itens={lancamentos} relatorio={relatorio} hoje={hoje} recorte={recorte} aoLimpar={() => {
              setSelecionado(null);
              botoes.current[1]?.focus({ preventScroll: true });
            }} />
          </div>
        </section>
      </div>
    </div>
    {exportando && <Dialog title="Exportar relatório" icon={<Download />} onClose={() => setExportando(false)} cancelText="Fechar"
      className={styles.dialogo}>
      <div className={styles.formatos}>{["PDF", "Excel", "CSV"].map((item) => <Button key={item} variant={formato === item ? "primary" : "secondary"}
        aria-pressed={formato === item} onClick={() => setFormato(item)}>{item}</Button>)}</div>
      <p className={styles.nota} role="status">{formato ? `${formato} selecionado. A geração do arquivo ainda não está disponível.` : "Selecione o formato de exportação."}</p>
    </Dialog>}
  </Modal>;
}
