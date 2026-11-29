"use client";

import { Building2, CalendarDays, FileText, Filter, Layers, LayoutGrid, List } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { baseDoRelatorio, gerarRelatorio, rotulosDasBases, type CategoriaDoPlano, type Lancamento, type RelatorioSalvo } from "../../lib/prototipo-relatorios";
import { BarraFixa, CampoDaFolha, classeDaPaginaComBarra } from "../barra-fixa";
import clientes from "../clientes/tela-clientes.module.css";
import pipelines from "../pipelines/tela-pipelines.module.css";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { FiltroComBusca } from "../suprimentos/menu-com-busca";
import { Button, IconPlus, IconSearch } from "../ui";
import { CardsDosRelatorios, ListaDosRelatorios, type AcoesDoRelatorio } from "./cartoes-dos-relatorios";
import centro from "./centro-de-custo.module.css";
import { FiltrosDoPrototipoDeRelatorios, type ModeloSalvo } from "./filtros-do-prototipo-de-relatorios";
import { nomeDaEmpresa, SEM_EMPRESA } from "./partes-dos-relatorios";
import styles from "./prototipo-relatorios.module.css";
import { ResultadoDoPrototipoDeRelatorios } from "./resultado-do-prototipo-de-relatorios";

const visoes = [{ value: "cards", label: "Cards", icon: <LayoutGrid size={15} /> }, { value: "lista", label: "Lista", icon: <List size={15} /> }];
const semEmpresa = SEM_EMPRESA;
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

function navegarVisao(evento: KeyboardEvent<HTMLDivElement>) {
  const botoes = evento.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  const outro = evento.currentTarget.querySelector<HTMLButtonElement>('[aria-selected="false"]');
  const proximo = evento.key === "Home" ? botoes[0] : evento.key === "End" ? botoes[1]
    : ["ArrowLeft", "ArrowRight"].includes(evento.key) ? outro : null;
  if (!proximo) return;
  evento.preventDefault();
  proximo.click();
  proximo.focus();
}

export function PrototipoRelatoriosView({ hoje, categorias, lancamentos, salvos: iniciais }: {
  hoje: string; categorias: readonly CategoriaDoPlano[]; lancamentos: readonly Lancamento[]; salvos: RelatorioSalvo[];
}) {
  const [salvos, setSalvos] = useState(iniciais);
  const [modelosSalvos, setModelosSalvos] = useState<ModeloSalvo[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [configurando, setConfigurando] = useState<{ inicial?: RelatorioSalvo } | null>(null);
  const [visao, setVisao] = useState("cards");
  const [busca, setBusca] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [base, setBase] = useState("");
  const itens = useMemo(() => salvos.map((relatorio) => ({
    relatorio, resultado: gerarRelatorio(relatorio.modelo, relatorio.filtros, lancamentos, hoje),
  })), [salvos, lancamentos, hoje]);
  const ficha = itens.find(({ relatorio }) => relatorio.id === aberto);
  const visiveis = itens.filter(({ relatorio }) => normalizar(relatorio.nome).includes(normalizar(busca.trim()))
    && (!empresa || (relatorio.filtros.empresa ?? semEmpresa) === empresa)
    && (!base || baseDoRelatorio(relatorio.modelo, relatorio.filtros) === base));
  const opcoesDeEmpresa = [...new Set(lancamentos.map((item) => item.empresa))].sort();
  const filtrosDaTela = [
    { label: "Empresa", icon: <Building2 />, value: empresa, onChange: setEmpresa,
      options: [{ value: "", label: "Qualquer empresa", icon: <Building2 /> }, { value: semEmpresa, label: semEmpresa, icon: <Layers /> }, ...opcoesDeEmpresa.map((value) => ({ value, label: nomeDaEmpresa(value), icon: <PontoDaEmpresa empresa={value} /> }))] },
    { label: "Base de data", icon: <CalendarDays />, value: base, onChange: setBase,
      options: [{ value: "", label: "Todas as bases" }, ...Object.entries(rotulosDasBases).map(([value, label]) => ({ value, label }))] },
  ];
  const quantosFiltros = [empresa, base, busca.trim()].filter(Boolean).length;
  const limpar = () => { setBusca(""); setEmpresa(""); setBase(""); };
  const acoes: AcoesDoRelatorio = { aoAbrir: (r) => setAberto(r.id), aoEditar: (r) => setConfigurando({ inicial: r }) };

  function gerar(config: Pick<ModeloSalvo, "nome" | "modelo" | "filtros">, nomeDoModelo?: string) {
    const id = configurando?.inicial?.id ?? crypto.randomUUID();
    const relatorio = { ...config, id, geradoEm: hoje };
    setSalvos((atuais) => [relatorio, ...atuais.filter((item) => item.id !== id)]);
    if (nomeDoModelo) setModelosSalvos((atuais) => [...atuais, { ...config, id: crypto.randomUUID(), nome: nomeDoModelo }]);
    setAberto(id);
    setConfigurando(null);
  }

  return <div className={`${clientes.pagina} ${centro.pagina} ${classeDaPaginaComBarra} ${styles.pagina}`}>
    <header className={pipelines.cabecalho}>
      <div className={pipelines.tituloGrupo}>
        <h1 className={pipelines.titulo}>Relatórios</h1>
        <p className={`${pipelines.subtitulo} ${centro.subtitulo}`}>Acompanhe entradas, saídas e resultados do Financeiro.</p>
      </div>
      <div className={`${pipelines.acoes} ${centro.acoesDoCabecalho}`}>
        <div className={centro.buscaDoCabecalho}>
          <form className={`equipe-busca ${centro.busca}`} role="search" aria-label="Buscar relatórios" onSubmit={(e) => e.preventDefault()}>
            <button type="submit" className={clientes.botaoBusca} aria-label="Buscar"><IconSearch className="equipe-busca-icon" /></button>
            <input className="equipe-busca-input" type="search" maxLength={120} aria-label="Buscar por nome"
              value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar relatório…" />
          </form>
        </div>
        <Button icon={<IconPlus />} onClick={() => setConfigurando({})}>Novo relatório</Button>
      </div>
    </header>

    <BarraFixa rotulo="Visualização e filtros dos relatórios"
      abas={<div className={`${pipelines.visoes} ${clientes.abas}`} role="tablist" aria-label="Visualização dos relatórios" onKeyDown={navegarVisao}>
        {visoes.map(({ value, label, icon }) => <button key={value} type="button" id={`relatorios-visao-${value}`} className="ui-tab" role="tab"
          aria-selected={visao === value} aria-controls="relatorios-conteudo" tabIndex={visao === value ? 0 : -1} onClick={() => setVisao(value)}>{icon}{label}</button>)}
      </div>}
      filtros={<div className={centro.filtros} role="group" aria-label="Filtros dos relatórios">
        {filtrosDaTela.map((props) => <div key={props.label} className={centro.filtro}>
          <FiltroComBusca {...props} semFiltro="" classeDoPainel={`${centro.painelDoFiltro} ${styles.painelDoFiltro}`} />
        </div>)}
        {quantosFiltros > 0 && <Button variant="secondary" size="sm" onClick={limpar}>Limpar</Button>}
      </div>}
      movel={{
        visao: { rotulo: "Visualização dos relatórios", opcoes: visoes, valor: visao, aoMudar: setVisao },
        filtrosAtivos: quantosFiltros,
        folha: <>{filtrosDaTela.map((props) => <CampoDaFolha key={props.label} rotulo={props.label}><FiltroComBusca {...props} semFiltro="" classeDoPainel={styles.painelDoFiltro} /></CampoDaFolha>)}</>,
        rotuloDoResultado: visiveis.length === 1 ? "Ver 1 relatório" : `Ver ${visiveis.length} relatórios`,
        ...(quantosFiltros ? { aoLimpar: limpar } : {}),
      }} />

    <section id="relatorios-conteudo" className={`${clientes.conteudo} ${centro.conteudo}`} role="tabpanel" aria-labelledby={`relatorios-visao-${visao}`}>
      {visiveis.length ? (visao === "cards" ? <CardsDosRelatorios itens={visiveis} {...acoes} /> : <ListaDosRelatorios itens={visiveis} {...acoes} />)
        : <div className="lista-negocios-vazia" role="status">
          <div className="lista-negocios-vazia-icone" aria-hidden="true">{quantosFiltros ? <Filter size={22} /> : <FileText size={22} />}</div>
          <h3 className="lista-negocios-vazia-titulo">{quantosFiltros ? "Nenhum relatório com esses filtros" : "Nenhum relatório ainda"}</h3>
          <p className="lista-negocios-vazia-desc">{quantosFiltros ? "Experimente outra busca ou limpe os filtros." : "Os relatórios que você gerar aparecerão aqui."}</p>
        </div>}
    </section>

    {ficha && <ResultadoDoPrototipoDeRelatorios key={ficha.relatorio.id} {...ficha} hoje={hoje} categorias={categorias}
      aoEditar={() => acoes.aoEditar(ficha.relatorio)} aoFechar={() => setAberto(null)} />}
    {configurando && <FiltrosDoPrototipoDeRelatorios {...configurando} modelosSalvos={modelosSalvos} lancamentos={lancamentos} hoje={hoje}
      aoFechar={() => setConfigurando(null)} aoGerar={gerar} />}
  </div>;
}
