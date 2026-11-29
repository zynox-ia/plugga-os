"use client";

import { resultadoDoRelatorioSchema, type RelatorioSalvo } from "@plugga/shared";
import { ArrowDownToLine, ArrowUpFromLine, Download, LayoutGrid, ListFilter, ListTree, Pencil, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  baseDoRelatorio, categoriasComMovimento, consultaDaDefinicao, consultaDaExportacao, definicaoDaFicha, diasDoPeriodo, empresaUnica, FORMATOS_DA_EXPORTACAO, mensagemDoErro, nomeDoArquivoBaixado,
  nomeDoAutor, obterModelo, periodoLegivel, resultadoDoContrato, rotulosDasBases, type FormatoDaExportacao, type Resultado,
} from "../../lib/relatorios";
import ficha from "../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../modal";
import detalhes from "../pipelines/detalhes-do-lead-modal.module.css";
import { Alert, Button, Dialog, Skeleton } from "../ui";
import { LadoDoRelatorio, PlanoDoRelatorio, VisaoGeralDoRelatorio, type Sentido } from "./abas-do-relatorio";
import { BotaoDaCapa } from "./capa-do-projeto";
import capa from "./capa-do-projeto.module.css";
import { EstadoVazio, ehEmpresa, ICONE_DO_MODELO, nomeDaEmpresa } from "./partes-dos-relatorios";
import styles from "./relatorios.module.css";

type Aba = "geral" | "entradas" | "saidas" | "categorias";
type Leitura = { tipo: "lendo" } | { tipo: "erro"; mensagem: string } | { tipo: "pronto"; resultado: Resultado };

/**
 * A ficha do relatório (PLU-360) no padrão da ficha do projeto do Centro de custo: capa compacta branca com
 * Editar e Exportar, abas com contagem (Visão geral, Entradas, Saídas e Por categoria) e o conteúdo em cartões da
 * mesma família. O resultado é lido da API quando a ficha abre (o relatório sempre mostra os valores atuais); a
 * falha de leitura aparece dentro do modal, nunca como ficha vazia. O relatório de um lado só não mostra a aba do
 * outro. Nada aqui leva a outra tela.
 */
export function FichaDoRelatorio({ relatorio, hoje, podeEditar, aoEditar, aoFechar }: {
  relatorio: RelatorioSalvo; hoje: string; podeEditar: boolean; aoEditar: () => void; aoFechar: () => void;
}) {
  const id = useId();
  const [leitura, setLeitura] = useState<Leitura>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  const [aba, setAba] = useState<Aba>("geral");
  const [exportando, setExportando] = useState(false);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const quadro = useRef<HTMLDivElement>(null);
  const rolagem = useRef<HTMLElement>(null);
  const { modelo, filtros } = relatorio;
  const Icone = ICONE_DO_MODELO[modelo];
  const resultado = leitura.tipo === "pronto" ? leitura.resultado : null;
  // Cliente com fornecedor não deixa lado nenhum: a ficha diz isso, em vez de abas e cartões em branco.
  // O recorte da ficha, fixo enquanto ela está aberta: as categorias e o arquivo leem este, não a última versão salva.
  const recorte = useMemo(() => definicaoDaFicha(relatorio, resultado), [relatorio, resultado]);
  const semLados = resultado !== null && !resultado.entradas && !resultado.saidas;

  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ tipo: "lendo" });
    fetch(`/api/financeiro/relatorios/resultado?${consultaDaDefinicao(relatorio).toString()}`, { signal: controle.signal, cache: "no-store" })
      .then(async (resposta) => {
        const corpo: unknown = await resposta.json().catch(() => null);
        const lido = resposta.ok ? resultadoDoRelatorioSchema.safeParse(corpo) : null;
        setLeitura(lido?.success ? { tipo: "pronto", resultado: resultadoDoContrato(lido.data) }
          : { tipo: "erro", mensagem: mensagemDoErro(corpo, "Não foi possível calcular este relatório.") });
      })
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setLeitura({ tipo: "erro", mensagem: "Sem conexão com o servidor." }); });
    return () => controle.abort();
  }, [relatorio, tentativa]);

  // O primeiro Tab segue do quadro para os controles da capa e as abas; trocar de aba volta ao topo.
  useEffect(() => { quadro.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { rolagem.current?.scrollTo({ top: 0 }); quadro.current?.scrollTo({ top: 0 }); }, [aba]);

  const todasAsAbas = ([
    { id: "geral", titulo: "Visão geral", curto: "Geral", icone: LayoutGrid },
    !resultado || resultado.entradas ? { id: "entradas", titulo: "Entradas", curto: "Entradas", ...(resultado?.entradas ? { conta: resultado.entradas.quantidade } : {}), icone: ArrowDownToLine } : null,
    !resultado || resultado.saidas ? { id: "saidas", titulo: "Saídas", curto: "Saídas", ...(resultado?.saidas ? { conta: resultado.saidas.quantidade } : {}), icone: ArrowUpFromLine } : null,
    { id: "categorias", titulo: "Por categoria", curto: "Categorias", ...(resultado ? { conta: categoriasComMovimento(resultado.plano) } : {}), icone: ListTree },
  ] satisfies ({ id: Aba; titulo: string; curto: string; conta?: number; icone: LucideIcon } | null)[]).filter((a) => a !== null);
  const abas = semLados ? todasAsAbas.filter((a) => a.id === "geral") : todasAsAbas;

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

  const periodo = resultado?.periodo ?? diasDoPeriodo(relatorio.periodo, hoje);
  const empresa = empresaUnica(filtros);
  return <Modal rotulo={relatorio.nome} aoFechar={aoFechar} largura="larga" className={capa.modal}>
    <div ref={quadro} tabIndex={-1} className={capa.layout}>
      <header className={capa.capa}>
        <span className={`${capa.avatar} ${styles.avatar}`} aria-hidden="true"><Icone size={22} /></span>
        <div className={capa.nome}>
          <span className={capa.tipo}><Icone size={13} aria-hidden="true" />{obterModelo(modelo).nome}</span>
          <div className={capa.linhaDoTitulo}><h2 className={capa.titulo}>{relatorio.nome}</h2></div>
          <p className={capa.meta}>
            <span className={capa.cliente}>{periodoLegivel(periodo.de, periodo.ate)}</span>
            <span className={ehEmpresa(empresa) ? `${capa.empresa} ${empresa === "waze" ? capa.waze : ""}` : undefined}>{nomeDaEmpresa(empresa)}</span>
            <span>{rotulosDasBases[resultado?.base ?? baseDoRelatorio(modelo, filtros)]}</span>
            {resultado?.saidasPeloVencimento ? <span>Saídas pelo vencimento</span> : null}
            <span title={`Criado por ${nomeDoAutor(relatorio.autor)}`}>Por {nomeDoAutor(relatorio.autor)}</span>
          </p>
        </div>
        <div className={`${capa.acoes} ${styles.acoesDaCapa}`}>
          {podeEditar ? <BotaoDaCapa icone={<Pencil />} rotulo="Editar" onClick={aoEditar} /> : null}
          <BotaoDaCapa icone={<Download />} rotulo="Exportar" onClick={() => setExportando(true)} />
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
          {leitura.tipo === "lendo" ? <Skeleton label="Calculando o relatório" /> : null}
          {leitura.tipo === "erro" ? <Alert tone="danger" title="Não deu para carregar">{leitura.mensagem}{" "}
            <Button variant="secondary" size="sm" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</Button></Alert> : null}
          {semLados ? <EstadoVazio icone={ListFilter} titulo="Nenhuma entrada nem saída para mostrar"
            texto="Cliente e fornecedor juntos excluem os dois lados. Edite o relatório e escolha só um deles." /> : null}
          {resultado && !semLados && aba === "geral" ? <VisaoGeralDoRelatorio resultado={resultado}
            aoVer={(sentido: Sentido) => irPara(sentido === "entrada" ? "entradas" : "saidas")} /> : null}
          {resultado?.entradas && !semLados && aba === "entradas" ? <LadoDoRelatorio sentido="entrada" secao={resultado.entradas} base={resultado.base} definicao={recorte} /> : null}
          {resultado?.saidas && !semLados && aba === "saidas" ? <LadoDoRelatorio sentido="saida" secao={resultado.saidas} base={resultado.base} definicao={recorte} /> : null}
          {resultado && !semLados && aba === "categorias" ? <PlanoDoRelatorio plano={resultado.plano} /> : null}
        </div>
      </section>
    </div>
    {exportando ? <Exportar nome={relatorio.nome} recorte={recorte} aoFechar={() => setExportando(false)} /> : null}
  </Modal>;
}

/**
 * Exportar: PDF (o resumo) e CSV (todos os lançamentos) por download direto; o arquivo vem da API pelo proxy da própria origem.
 * Leva a definição da ficha com o período resolvido (a rota de exportação por definição), para o arquivo ser o recorte que a
 * ficha mostra mesmo que o relatório tenha sido editado por outra pessoa ou o mês tenha virado depois de aberta.
 */
function Exportar({ nome, recorte, aoFechar }: { nome: string; recorte: ReturnType<typeof definicaoDaFicha>; aoFechar: () => void }) {
  const [formato, setFormato] = useState<FormatoDaExportacao | "">("");
  const [baixando, setBaixando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  async function baixar(escolhido: FormatoDaExportacao) {
    setFormato(escolhido);
    setBaixando(true);
    setFalha(null);
    try {
      const resposta = await fetch(`/api/financeiro/relatorios/exportar?${consultaDaExportacao(recorte, escolhido, nome).toString()}`, { cache: "no-store" });
      if (!resposta.ok) { setFalha(mensagemDoErro(await resposta.json().catch(() => null), "Não foi possível gerar o arquivo. Tente de novo.")); return; }
      const url = URL.createObjectURL(await resposta.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeDoArquivoBaixado(resposta.headers.get("content-disposition"), `relatorio.${escolhido}`);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      aoFechar();
    } catch {
      setFalha("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setBaixando(false);
    }
  }

  return <Dialog title="Exportar relatório" icon={<Download />} onClose={aoFechar} cancelText="Fechar" className={styles.dialogo}>
    <div className={styles.formatos}>{FORMATOS_DA_EXPORTACAO.map(({ id, rotulo }) => <Button key={id} variant={formato === id ? "primary" : "secondary"}
      aria-pressed={formato === id} loading={baixando && formato === id} disabled={baixando} onClick={() => { void baixar(id); }}>{rotulo}</Button>)}</div>
    <p className={falha ? `${styles.nota} ${styles.notaDeErro}` : styles.nota} role={falha ? "alert" : "status"}>
      {falha ?? (baixando ? "Gerando o arquivo…" : "Selecione o formato de exportação.")}</p>
  </Dialog>;
}
