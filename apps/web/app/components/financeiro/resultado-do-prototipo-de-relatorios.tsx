"use client";

import { ArrowDownToLine, ArrowUpFromLine, Download, LayoutGrid, ListTree, Pencil, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  baseDoRelatorio, obterModelo, periodoLegivel, planoDeContas, rotulosDasBases, tipoDoRelatorio,
  type CategoriaDoPlano, type RelatorioSalvo,
} from "../../lib/prototipo-relatorios";
import ficha from "../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../modal";
import detalhes from "../pipelines/detalhes-do-lead-modal.module.css";
import { Button, Dialog } from "../ui";
import { LadoDoRelatorio, PlanoDoRelatorio, VisaoGeralDoRelatorio, type Sentido } from "./abas-do-relatorio";
import { BotaoDaCapa } from "./capa-do-projeto";
import capa from "./capa-do-projeto.module.css";
import { ehEmpresa, ICONE_DO_MODELO, nomeDaEmpresa, type Resultado } from "./partes-dos-relatorios";
import styles from "./prototipo-relatorios.module.css";

type Aba = "geral" | "entradas" | "saidas" | "categorias";
const contar = (secao: Resultado["entradas"]) => secao.grupos.reduce((s, g) => s + g.linhas.reduce((t, l) => t + l.lancamentos.length, 0), 0);

/**
 * A ficha do relatório (PLU-360) no padrão da ficha do projeto do Centro de custo: capa compacta branca com
 * Editar e Exportar, abas com contagem (Visão geral, Entradas, Saídas e Por categoria) e o conteúdo em cartões da
 * mesma família. O relatório de um lado só não mostra a aba do outro. Nada aqui leva a outra tela.
 */
export function ResultadoDoPrototipoDeRelatorios({ relatorio, resultado, hoje, categorias, aoEditar, aoFechar }: {
  relatorio: RelatorioSalvo; resultado: Resultado; hoje: string; categorias: readonly CategoriaDoPlano[];
  aoEditar: () => void; aoFechar: () => void;
}) {
  const id = useId();
  const [aba, setAba] = useState<Aba>("geral");
  const [exportando, setExportando] = useState(false);
  const [formato, setFormato] = useState("");
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const quadro = useRef<HTMLDivElement>(null);
  const rolagem = useRef<HTMLElement>(null);
  const { modelo, filtros } = relatorio;
  const tipo = tipoDoRelatorio(modelo, filtros);
  const Icone = ICONE_DO_MODELO[modelo];
  const plano = useMemo(() => planoDeContas(categorias,
    [...resultado.entradas.grupos, ...resultado.saidas.grupos].flatMap(({ linhas }) => linhas.flatMap(({ lancamentos }) => lancamentos)),
    filtros.empresa), [categorias, resultado, filtros.empresa]);
  const comMovimento = [...(tipo === "saida" ? [] : plano.entradas.grupos), ...(tipo === "entrada" ? [] : plano.saidas.grupos)]
    .reduce((soma, grupo) => soma + grupo.categorias.filter(({ total }) => total).length, 0);

  // O primeiro Tab segue do quadro para os controles da capa e as abas; trocar de aba volta ao topo.
  useEffect(() => { quadro.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { rolagem.current?.scrollTo({ top: 0 }); quadro.current?.scrollTo({ top: 0 }); }, [aba]);

  const abas = ([
    { id: "geral", titulo: "Visão geral", curto: "Geral", icone: LayoutGrid },
    tipo === "saida" ? null : { id: "entradas", titulo: "Entradas", curto: "Entradas", conta: contar(resultado.entradas), icone: ArrowDownToLine },
    tipo === "entrada" ? null : { id: "saidas", titulo: "Saídas", curto: "Saídas", conta: contar(resultado.saidas), icone: ArrowUpFromLine },
    { id: "categorias", titulo: "Por categoria", curto: "Categorias", conta: comMovimento, icone: ListTree },
  ] satisfies ({ id: Aba; titulo: string; curto: string; conta?: number; icone: LucideIcon } | null)[]).filter((a) => a !== null);

  function irPara(proxima: Aba) {
    setAba(proxima);
    botoes.current[abas.findIndex((a) => a.id === proxima)]?.focus({ preventScroll: true });
  }
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const i = abas.findIndex((a) => a.id === aba);
    const n = abas.length;
    const j = evento.key === "ArrowRight" ? (i + 1) % n : evento.key === "ArrowLeft" ? (i - 1 + n) % n
      : evento.key === "Home" ? 0 : evento.key === "End" ? n - 1 : null;
    if (j === null) return;
    evento.preventDefault();
    irPara(abas[j]!.id);
  }

  return <Modal rotulo={relatorio.nome} aoFechar={aoFechar} largura="larga" className={capa.modal}>
    <div ref={quadro} tabIndex={-1} className={capa.layout}>
      <header className={capa.capa}>
        <span className={`${capa.avatar} ${styles.avatar}`} aria-hidden="true"><Icone size={22} /></span>
        <div className={capa.nome}>
          <span className={capa.tipo}><Icone size={13} aria-hidden="true" />{obterModelo(modelo).nome}</span>
          <div className={capa.linhaDoTitulo}><h2 className={capa.titulo}>{relatorio.nome}</h2></div>
          <p className={capa.meta}>
            <span className={capa.cliente}>{periodoLegivel(filtros.de, filtros.ate)}</span>
            <span className={ehEmpresa(filtros.empresa) ? `${capa.empresa} ${filtros.empresa === "waze" ? capa.waze : ""}` : undefined}>{nomeDaEmpresa(filtros.empresa)}</span>
            <span>{rotulosDasBases[baseDoRelatorio(modelo, filtros)]}</span>
          </p>
        </div>
        <div className={`${capa.acoes} ${styles.acoesDaCapa}`}>
          <BotaoDaCapa icone={<Pencil />} rotulo="Editar" onClick={aoEditar} />
          <BotaoDaCapa icone={<Download />} rotulo="Exportar" onClick={() => { setFormato(""); setExportando(true); }} />
          <FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal>
        </div>
      </header>
      <div className={`${detalhes.navegacao} ${ficha.abas} ${capa.abasDoModal}`} role="tablist" aria-label="Seções do relatório" aria-orientation="horizontal" onKeyDown={navegar}>
        {abas.map((a, i) => <div key={a.id}>
          <button ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${a.id}`} aria-selected={aba === a.id} aria-controls={`${id}-painel`}
            aria-label={"conta" in a ? `${a.titulo} ${a.conta}` : a.titulo} tabIndex={aba === a.id ? 0 : -1} className={detalhes.abaBotao} onClick={() => setAba(a.id)}>
            <a.icone size={15} aria-hidden="true" />
            <span><span className={ficha.abaLonga}>{a.titulo}</span><span className={ficha.abaCurta} aria-hidden="true">{a.curto}</span>
              {"conta" in a ? <span className={ficha.contaAba}> {a.conta}</span> : null}</span>
          </button>
        </div>)}
      </div>
      <section ref={rolagem} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} tabIndex={0} className={capa.rolagem}>
        <div className={capa.painel}>
          {aba === "geral" ? <VisaoGeralDoRelatorio relatorio={relatorio} resultado={resultado}
            aoVer={(sentido: Sentido) => irPara(sentido === "entrada" ? "entradas" : "saidas")} /> : null}
          {aba === "entradas" ? <LadoDoRelatorio sentido="entrada" secao={resultado.entradas} relatorio={relatorio} hoje={hoje} /> : null}
          {aba === "saidas" ? <LadoDoRelatorio sentido="saida" secao={resultado.saidas} relatorio={relatorio} hoje={hoje} /> : null}
          {aba === "categorias" ? <PlanoDoRelatorio plano={plano} tipo={tipo} /> : null}
        </div>
      </section>
    </div>
    {exportando && <Dialog title="Exportar relatório" icon={<Download />} onClose={() => setExportando(false)} cancelText="Fechar"
      className={styles.dialogo}>
      <div className={styles.formatos}>{["PDF", "Excel", "CSV"].map((item) => <Button key={item} variant={formato === item ? "primary" : "secondary"}
        aria-pressed={formato === item} onClick={() => setFormato(item)}>{item}</Button>)}</div>
      <p className={styles.nota} role="status">{formato ? `${formato} selecionado. A geração do arquivo ainda não está disponível.` : "Selecione o formato de exportação."}</p>
    </Dialog>}
  </Modal>;
}
