
"use client";

import { ArrowUpRight, Building2, CalendarDays, FileText, Filter, LayoutGrid, List, Pencil } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { baseDoRelatorio, gerarRelatorio, rotulosDasBases, type Lancamento, type RelatorioSalvo } from "../../lib/prototipo-relatorios";
import { diaLegivel, rotuloDoPeriodo } from "../../lib/relatorios-do-financeiro";
import { BarraFixa, CampoDaFolha, classeDaPaginaComBarra } from "../barra-fixa";
import clientes from "../clientes/tela-clientes.module.css";
import lista from "../pipelines/lista-de-negocios.module.css";
import pipelines from "../pipelines/tela-pipelines.module.css";
import { ShellCard, ShellTable } from "../plugga-shell";
import { FiltroComBusca } from "../suprimentos/menu-com-busca";
import { Button, IconPlus, IconSearch } from "../ui";
import centro from "./centro-de-custo.module.css";
import { FiltrosDoPrototipoDeRelatorios, type ModeloSalvo } from "./filtros-do-prototipo-de-relatorios";
import cards from "./lancamentos.module.css";
import styles from "./prototipo-relatorios.module.css";
import { ResultadoDoPrototipoDeRelatorios, ValoresDoRelatorio } from "./resultado-do-prototipo-de-relatorios";

const visoes = [{ value: "cards", label: "Cards", icon: <LayoutGrid size={15} /> }, { value: "lista", label: "Lista", icon: <List size={15} /> }];
const semEmpresa = "Todas as empresas";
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

type Item = { relatorio: RelatorioSalvo; resultado: ReturnType<typeof gerarRelatorio> };
type Acoes = { aoAbrir: (relatorio: RelatorioSalvo) => void; aoEditar: (relatorio: RelatorioSalvo) => void };

function AcoesDoRelatorio({ relatorio, aoAbrir, aoEditar }: { relatorio: RelatorioSalvo } & Acoes) {
  return <>
    <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<Pencil />}
      aria-label={`Editar ${relatorio.nome}`} title="Editar relatório" onClick={() => aoEditar(relatorio)} />
    <Button variant="secondary" size="sm" className={centro.botaoDoRodape} iconOnly icon={<ArrowUpRight />}
      aria-label={`Abrir ${relatorio.nome}`} title="Abrir relatório" onClick={() => aoAbrir(relatorio)} />
  </>;
}

function Metadados({ relatorio }: { relatorio: RelatorioSalvo }) {
  const { filtros, modelo } = relatorio;
  return <>{rotuloDoPeriodo(filtros.de, filtros.ate)}<br />{filtros.empresa ?? semEmpresa} · {rotulosDasBases[baseDoRelatorio(modelo, filtros)]}</>;
}

function CardsDosRelatorios({ itens, ...acoes }: { itens: Item[] } & Acoes) {
  return <div className={cards.grade}>
    {itens.map(({ relatorio, resultado }) => <article key={relatorio.id} className={`shell-card ${cards.card} ${centro.cardCompacto}`}>
      <div className={centro.topoDoCard}>
        <span className={`${cards.caixa} ${centro.caixaCompacta}`} aria-hidden="true"><FileText size={18} /></span>
        <div className={centro.quemDoCard}>
          <h3><button className={styles.tituloDoCard} type="button" onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button></h3>
          <p><Metadados relatorio={relatorio} /></p>
        </div>
      </div>
      <dl className={`${centro.numerosDoCard} ${styles.numerosDoCard}`}>
        <ValoresDoRelatorio resultado={resultado} />
      </dl>
      <footer className={`${cards.rodape} ${centro.rodapeCompacto}`}>
        <span className={cards.prazo}><small>Gerado em <time dateTime={relatorio.geradoEm}>{diaLegivel(relatorio.geradoEm)}</time></small></span>
        <AcoesDoRelatorio relatorio={relatorio} {...acoes} />
      </footer>
    </article>)}
  </div>;
}

function ListaDosRelatorios({ itens, ...acoes }: { itens: Item[] } & Acoes) {
  return <div className={`lista-negocios ${lista.lista}`}>
    <ShellCard className="table-card lista-negocios-card">
      <div className={lista.rolagemTabela}>
        <ShellTable caption="Relatórios financeiros">
          <thead><tr><th scope="col">Relatório</th><th scope="col">Resumo do período</th><th scope="col">Gerado em</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
          <tbody>{itens.map(({ relatorio, resultado }) => <tr key={relatorio.id}>
            <td data-l="Relatório"><div className={lista.oportunidade}>
              <span className={lista.iconeOportunidade} aria-hidden="true"><FileText size={16} /></span>
              <div className={centro.quemDoCard}><h3><button className={styles.tituloDoCard} onClick={() => acoes.aoAbrir(relatorio)}>{relatorio.nome}</button></h3>
                <p><Metadados relatorio={relatorio} /></p></div>
            </div></td>
            <td data-l="Resumo do período"><dl className={`${centro.numerosDoCard} ${styles.numerosDoCard}`}><ValoresDoRelatorio resultado={resultado} /></dl></td>
            <td data-l="Gerado em"><time dateTime={relatorio.geradoEm}>{diaLegivel(relatorio.geradoEm)}</time></td>
            <td><div className={lista.acoesLinha}><AcoesDoRelatorio relatorio={relatorio} {...acoes} /></div></td>
          </tr>)}</tbody>
        </ShellTable>
      </div>
    </ShellCard>
  </div>;
}

export function PrototipoRelatoriosView({ hoje, lancamentos, salvos: iniciais }: {
  hoje: string; lancamentos: readonly Lancamento[]; salvos: RelatorioSalvo[];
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
  const opcoesDeEmpresa = [...new Set(lancamentos.map((item) => item.empresa))];
  const filtrosDaTela = [
    { label: "Empresa", icon: <Building2 />, value: empresa, onChange: setEmpresa,
      options: [{ value: "", label: "Qualquer empresa" }, { value: semEmpresa, label: semEmpresa }, ...opcoesDeEmpresa.map((value) => ({ value, label: value }))] },
    { label: "Base de data", icon: <CalendarDays />, value: base, onChange: setBase,
      options: [{ value: "", label: "Todas as bases" }, ...Object.entries(rotulosDasBases).map(([value, label]) => ({ value, label }))] },
  ];
  const quantosFiltros = [empresa, base, busca.trim()].filter(Boolean).length;
  const limpar = () => { setBusca(""); setEmpresa(""); setBase(""); };
  const acoes: Acoes = { aoAbrir: (r) => setAberto(r.id), aoEditar: (r) => setConfigurando({ inicial: r }) };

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

    {ficha && <ResultadoDoPrototipoDeRelatorios key={ficha.relatorio.id} {...ficha} hoje={hoje}
      aoEditar={() => acoes.aoEditar(ficha.relatorio)} aoFechar={() => setAberto(null)} />}
    {configurando && <FiltrosDoPrototipoDeRelatorios {...configurando} modelosSalvos={modelosSalvos} lancamentos={lancamentos} hoje={hoje}
      aoFechar={() => setConfigurando(null)} aoGerar={gerar} />}
  </div>;
}
