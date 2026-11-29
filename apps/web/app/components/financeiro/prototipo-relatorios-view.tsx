"use client";

import {
  ArrowDownLeft, ArrowLeft, ArrowUpRight, ChevronRight, Copy, FileDown, FileText, FolderKanban,
  Layers, Plus, ReceiptText, Save, SlidersHorizontal, Timer, Trash2, TrendingUp, Wallet,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { diaLegivel, rotuloDoPeriodo } from "../../lib/relatorios-do-financeiro";
import {
  filtrosIniciais, modelos, obterModelo, rotulosDaGranularidade, rotulosDasBases,
  rotulosDasSituacoes, rotulosDosTipos, type Lancamento, type Modelo, type RelatorioSalvo,
} from "../../lib/prototipo-relatorios";
import { Button, Dialog, DropdownMenu, TextField } from "../ui";
import { FiltrosDoPrototipoDeRelatorios } from "./filtros-do-prototipo-de-relatorios";
import { ResultadoDoPrototipoDeRelatorios, VazioDosRelatorios } from "./resultado-do-prototipo-de-relatorios";
import styles from "./prototipo-relatorios.module.css";

const icones = {
  categorias: Layers, impostos: ReceiptText, fornecedor: ArrowUpRight, cliente: ArrowDownLeft,
  projeto: FolderKanban, fluxo: Wallet, abertas: Timer, comparativo: TrendingUp,
};

function resumoDosFiltros({ filtros, modelo }: RelatorioSalvo) {
  const { de, ate, empresa, base, situacao, tipo, granularidade, ...demais } = filtros;
  return [rotuloDoPeriodo(de, ate), empresa ?? "Todas as empresas",
    rotulosDasBases[base ?? (modelo === "abertas" ? "vencimento" : "realizado")],
    situacao && rotulosDasSituacoes[situacao], tipo && rotulosDosTipos[tipo],
    granularidade && rotulosDaGranularidade[granularidade], ...Object.values(demais)].filter(Boolean).join(" · ");
}

function NomeDoRelatorio({ relatorio, title, aoFechar, aoSalvar }: {
  relatorio: RelatorioSalvo; title: string; aoFechar: () => void; aoSalvar: (nome: string) => void;
}) {
  const id = useId();
  const [nome, setNome] = useState(relatorio.nome);
  return <Dialog title={title} icon={<Save />} onClose={aoFechar}
    className={styles.dialogo} footer={<Button type="submit" form={id} disabled={!nome.trim()}>Salvar</Button>}>
    <form id={id} onSubmit={(evento) => { evento.preventDefault(); if (nome.trim()) aoSalvar(nome.trim()); }}>
      <TextField label="Nome" required maxLength={100} value={nome} onChange={(evento) => setNome(evento.target.value)} />
    </form>
  </Dialog>;
}

type Modal = { tipo: "modelos" | "exportar" }
  | { tipo: "filtros" | "salvar" | "duplicar" | "apagar"; relatorio: RelatorioSalvo };

function ListaDeModelos({ aoEscolher }: { aoEscolher: (modelo: Modelo) => void }) {
  return <ul className={styles.modelos}>{modelos.map(({ id, nome, descricao }) => {
    const Icone = icones[id];
    return <li key={id}><button type="button" className={styles.modelo} onClick={() => aoEscolher(id)}>
      <span className={styles.icone}><Icone size={18} aria-hidden="true" /></span>
      <span className={styles.textoDoModelo}><span>{nome}</span><small>{descricao}</small></span>
      <ChevronRight size={16} aria-hidden="true" className={styles.setaDoModelo} />
    </button></li>;
  })}</ul>;
}

export function PrototipoRelatoriosView({ hoje, lancamentos, salvos: iniciais }: {
  hoje: string; lancamentos: readonly Lancamento[]; salvos: RelatorioSalvo[];
}) {
  const [salvos, setSalvos] = useState(iniciais);
  const [resultado, setResultado] = useState<RelatorioSalvo | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [aviso, setAviso] = useState("");
  const [formato, setFormato] = useState("");
  const titulo = useRef<HTMLHeadingElement>(null);
  const focarTitulo = useRef(false);
  useEffect(() => {
    if (focarTitulo.current && !modal) {
      focarTitulo.current = false;
      titulo.current?.focus();
      titulo.current?.scrollIntoView({ block: "nearest" });
    }
  }, [resultado, modal]);

  const fechar = () => { setModal(null); setFormato(""); };
  function escolher(modelo: Modelo) {
    setModal({ tipo: "filtros", relatorio: {
      id: crypto.randomUUID(), modelo, nome: obterModelo(modelo).nome, filtros: filtrosIniciais(modelo, hoje), geradoEm: hoje,
    } });
  }
  function abrirResultado(relatorio: RelatorioSalvo) {
    const gerado = { ...relatorio, geradoEm: hoje };
    setSalvos((atuais) => atuais.map((item) => item === relatorio ? gerado : item));
    focarTitulo.current = true;
    setResultado(gerado);
    setAviso("");
    fechar();
  }
  function salvar(relatorio: RelatorioSalvo, nome: string, copiar: boolean) {
    const salvo = { ...relatorio, nome, id: copiar ? crypto.randomUUID() : relatorio.id };
    setSalvos((atuais) => atuais.some((item) => item.id === salvo.id)
      ? atuais.map((item) => item.id === salvo.id ? salvo : item)
      : [...atuais, salvo]);
    if (!copiar && resultado?.id === salvo.id) setResultado(salvo);
    setAviso(copiar ? "Cópia salva em Meus relatórios." : "Relatório salvo em Meus relatórios.");
    fechar();
  }
  function voltar() {
    focarTitulo.current = true;
    setResultado(null);
    setAviso("");
  }

  const jaSalvo = salvos.some((item) => item.id === resultado?.id);
  return <div className={styles.pagina}>
    {resultado && <div className={styles.voltar}>
      <Button variant="secondary" size="sm" icon={<ArrowLeft size={16} />} onClick={voltar}>Relatórios</Button>
    </div>}
    <header className={styles.cabecalho}>
      <div>
        <h1 ref={titulo} tabIndex={-1}>{resultado ? resultado.nome : "Relatórios"}</h1>
        <p>{resultado ? resumoDosFiltros(resultado) : "Relatórios financeiros salvos e modelos para novas análises."}</p>
      </div>
      <div className={styles.acoes}>
        {resultado ? <>
          <Button variant="secondary" icon={<SlidersHorizontal size={16} />} onClick={() => setModal({ tipo: "filtros", relatorio: resultado })}>Editar filtros</Button>
          <Button variant="secondary" icon={<FileDown size={16} />} onClick={() => setModal({ tipo: "exportar" })}>Exportar</Button>
          <Button icon={<Save size={16} />} onClick={() => setModal({ tipo: "salvar", relatorio: resultado })}>{jaSalvo ? "Salvar alterações" : "Salvar relatório"}</Button>
        </> : <Button icon={<Plus size={18} />} onClick={() => setModal({ tipo: "modelos" })}>Novo relatório</Button>}
      </div>
    </header>
    <div role="status" className={aviso ? styles.aviso : styles.status}>{aviso}</div>

    {resultado ? <ResultadoDoPrototipoDeRelatorios key={resultado.id} relatorio={resultado} lancamentos={lancamentos} hoje={hoje} /> : <>
      <section className={styles.painel} aria-labelledby="meus-relatorios">
        <header className={styles.topoDoPainel}><h2 id="meus-relatorios">Meus relatórios</h2></header>
        {salvos.length ? <>
          <div className={styles.colunas} aria-hidden="true"><span>Relatório</span><span>Filtros</span><span>Última geração</span></div>
          <ul className={styles.salvos}>{salvos.map((relatorio) => <li key={relatorio.id} className={styles.salvo}>
            <button type="button" className={styles.abrirSalvo} onClick={() => abrirResultado(relatorio)}>
              <span className={styles.icone}><FileText size={17} aria-hidden="true" /></span>
              <span><span>{relatorio.nome}</span><small>{obterModelo(relatorio.modelo).nome}</small></span>
            </button>
            <small className={styles.filtrosSalvos}>{resumoDosFiltros(relatorio)}</small>
            <span className={styles.dataSalva}><span className={styles.rotuloDaData}>Gerado em </span><time dateTime={relatorio.geradoEm}>{diaLegivel(relatorio.geradoEm)}</time></span>
            <span className={styles.menu}><DropdownMenu label={`Ações de ${relatorio.nome}`} variant="icon" items={[
              { id: "editar", label: "Editar filtros", icon: <SlidersHorizontal />, onSelect: () => setModal({ tipo: "filtros", relatorio }) },
              { id: "duplicar", label: "Duplicar", icon: <Copy />, onSelect: () => setModal({ tipo: "duplicar", relatorio }) },
              { id: "apagar", label: "Apagar", icon: <Trash2 />, danger: true, onSelect: () => setModal({ tipo: "apagar", relatorio }) },
            ]} /></span>
          </li>)}</ul>
        </> : <VazioDosRelatorios titulo="Nenhum relatório salvo" texto="Ao salvar um relatório, você poderá abri-lo de novo por aqui." />}
      </section>
      <section className={styles.galeria} aria-labelledby="modelos-dos-relatorios">
        <h2 id="modelos-dos-relatorios">Modelos de relatório</h2>
        <ListaDeModelos aoEscolher={escolher} />
      </section>
    </>}

    {modal?.tipo === "modelos" && <Dialog title="Escolher modelo" icon={<Layers />} size="larga" semRodape
      onClose={fechar} className={styles.dialogo}><ListaDeModelos aoEscolher={escolher} /></Dialog>}
    {modal?.tipo === "filtros" && <FiltrosDoPrototipoDeRelatorios modelo={modal.relatorio.modelo} iniciais={modal.relatorio.filtros}
      lancamentos={lancamentos} hoje={hoje} aoFechar={fechar} aoGerar={(filtros) => abrirResultado({ ...modal.relatorio, filtros })} />}
    {modal?.tipo === "salvar" && <NomeDoRelatorio relatorio={modal.relatorio} title="Salvar relatório"
      aoFechar={fechar} aoSalvar={(nome) => salvar(modal.relatorio, nome, false)} />}
    {modal?.tipo === "duplicar" && <NomeDoRelatorio relatorio={{ ...modal.relatorio, nome: `Cópia de ${modal.relatorio.nome}`.slice(0, 100) }} title="Duplicar relatório"
      aoFechar={fechar} aoSalvar={(nome) => salvar(modal.relatorio, nome, true)} />}
    {modal?.tipo === "apagar" && <Dialog title="Apagar relatório" variant="danger" icon={<Trash2 />} onClose={fechar} cancelAutoFocus
      className={styles.dialogo} footer={<Button variant="danger" onClick={() => {
        setSalvos((atuais) => atuais.filter((item) => item.id !== modal.relatorio.id));
        focarTitulo.current = true;
        setAviso("Relatório apagado.");
        fechar();
      }}>Apagar</Button>}>
      <p className={styles.paragrafo}>O relatório “{modal.relatorio.nome}” será removido de Meus relatórios.</p>
    </Dialog>}
    {modal?.tipo === "exportar" && <Dialog title="Exportar relatório" icon={<FileDown />} onClose={fechar} cancelText="Fechar" className={styles.dialogo}>
      <div className={styles.acoes}>
        {["PDF", "Excel", "CSV"].map((item) => <Button key={item} variant={formato === item ? "primary" : "secondary"}
          aria-pressed={formato === item} onClick={() => setFormato(item)}>{item}</Button>)}
      </div>
      <p className={styles.estadoDaExportacao} role="status">{formato ? `${formato} selecionado. A geração do arquivo ainda não está disponível.` : "Selecione o formato de exportação."}</p>
    </Dialog>}
  </div>;
}
