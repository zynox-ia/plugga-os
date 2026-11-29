"use client";

import { relatorioSalvoSchema, type OpcoesDosRelatorios, type RelatorioSalvo } from "@plugga/shared";
import { Building2, CalendarDays, FileText, Filter, Layers, LayoutGrid, List } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent } from "react";

import { baseDoItem, empresaUnica, mensagemDoErro, podeMexerNoRelatorio, rotulosDasBases, type ItemDoRelatorio } from "../../lib/relatorios";
import { BarraFixa, CampoDaFolha, classeDaPaginaComBarra } from "../barra-fixa";
import clientes from "../clientes/tela-clientes.module.css";
import pipelines from "../pipelines/tela-pipelines.module.css";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { FiltroComBusca } from "../suprimentos/menu-com-busca";
import { Alert, Button, IconPlus, IconSearch } from "../ui";
import { CardsDosRelatorios, ListaDosRelatorios, type AcoesDoRelatorio } from "./cartoes-dos-relatorios";
import centro from "./centro-de-custo.module.css";
import { FichaDoRelatorio } from "./ficha-do-relatorio";
import { FiltrosDoRelatorio, type DadosDoRelatorio } from "./filtros-do-relatorio";
import { nomeDaEmpresa, SEM_EMPRESA } from "./partes-dos-relatorios";
import styles from "./relatorios.module.css";

const visoes = [{ value: "cards", label: "Cards", icon: <LayoutGrid size={15} /> }, { value: "lista", label: "Lista", icon: <List size={15} /> }];
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
const empresasDoFiltro = ["plugga", "waze"] as const;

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

async function gravar(url: string, metodo: "POST" | "PATCH", corpo: object): Promise<{ relatorio: RelatorioSalvo } | { erro: string }> {
  try {
    const resposta = await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    const dados: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) return { erro: mensagemDoErro(dados, "Não foi possível salvar o relatório. Tente de novo.") };
    const lido = relatorioSalvoSchema.safeParse(dados);
    return lido.success ? { relatorio: lido.data } : { erro: "A resposta do servidor não pôde ser lida." };
  } catch {
    return { erro: "Sem conexão com o servidor. Tente de novo." };
  }
}

const URL_DOS_SALVOS = "/api/financeiro/relatorios/salvos";

/**
 * Relatórios do Financeiro (PLU-360): a lista de relatórios da equipe (cards ou lista) com o resumo de cada um, lido
 * pelo servidor na sessão de quem abre. Novo, Editar e "Salvar também como modelo" gravam pela API e a lista é lida
 * de novo; a ficha busca o resultado ao abrir. Os modelos da equipe são os relatórios salvos de espécie `modelo`, lidos à parte:
 * os relatórios passam do teto da lista sem fazer um modelo sumir do seletor, e a lista diz "Mostrando N de TOTAL" quando passam.
 */
export function RelatoriosView({ hoje, itens, total, modelosDaEquipe, opcoes, usuarioId, gerencia }: {
  hoje: string; itens: ItemDoRelatorio[]; total: number; modelosDaEquipe: readonly RelatorioSalvo[]; opcoes: OpcoesDosRelatorios; usuarioId: string; gerencia: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState<RelatorioSalvo | null>(null);
  const [configurando, setConfigurando] = useState<{ inicial?: RelatorioSalvo } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [visao, setVisao] = useState("cards");
  const [busca, setBusca] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [base, setBase] = useState("");
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);

  const visiveis = itens.filter(({ relatorio }) => normalizar(relatorio.nome).includes(normalizar(busca.trim()))
    && (!empresa || (empresaUnica(relatorio.filtros) ?? SEM_EMPRESA) === empresa)
    && (!base || baseDoItem({ relatorio, resumo: null }) === base));
  const filtrosDaTela = [
    { label: "Empresa", icon: <Building2 />, value: empresa, onChange: setEmpresa,
      options: [{ value: "", label: "Qualquer empresa", icon: <Building2 /> }, { value: SEM_EMPRESA, label: SEM_EMPRESA, icon: <Layers /> }, ...empresasDoFiltro.map((value) => ({ value, label: nomeDaEmpresa(value), icon: <PontoDaEmpresa empresa={value} /> }))] },
    { label: "Base de data", icon: <CalendarDays />, value: base, onChange: setBase,
      options: [{ value: "", label: "Todas as bases" }, ...Object.entries(rotulosDasBases).map(([value, label]) => ({ value, label }))] },
  ];
  const quantosFiltros = [empresa, base, busca.trim()].filter(Boolean).length;
  const limpar = () => { setBusca(""); setEmpresa(""); setBase(""); };
  const podeEditar = (relatorio: RelatorioSalvo) => podeMexerNoRelatorio(relatorio, { usuarioId, gerencia });
  // O "de TOTAL" só aparece quando a API cortou a lista no teto; o filtro de busca da tela, que esconde alguns, não é corte.
  const acoes: AcoesDoRelatorio = { hoje, total: total > itens.length ? total : visiveis.length, podeEditar, aoAbrir: setAberto, aoEditar: (r) => setConfigurando({ inicial: r }) };

  /** Grava o relatório (e, se pedido, o modelo); devolve a causa da falha ou `null` quando tudo foi salvo. */
  async function gerar({ nome, ...definicao }: DadosDoRelatorio, nomeDoModelo?: string): Promise<string | null> {
    const editando = configurando?.inicial;
    const salvo = await (editando ? gravar(`${URL_DOS_SALVOS}/${editando.id}`, "PATCH", { nome, ...definicao })
      : gravar(URL_DOS_SALVOS, "POST", { especie: "relatorio", nome, ...definicao }));
    if ("erro" in salvo) return salvo.erro;
    if (nomeDoModelo) {
      const modelo = await gravar(URL_DOS_SALVOS, "POST", { especie: "modelo", nome: nomeDoModelo, ...definicao });
      if ("erro" in modelo) setAviso(`O relatório foi salvo, mas o modelo não: ${modelo.erro}`);
    }
    router.refresh();
    setAberto(salvo.relatorio);
    setConfigurando(null);
    return null;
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
      {aviso ? <Alert tone="warning" title="Atenção">{aviso}</Alert> : null}
      {visiveis.length ? (visao === "cards" ? <CardsDosRelatorios itens={visiveis} {...acoes} /> : <ListaDosRelatorios itens={visiveis} {...acoes} />)
        : <div className="lista-negocios-vazia" role="status">
          <div className="lista-negocios-vazia-icone" aria-hidden="true">{quantosFiltros ? <Filter size={22} /> : <FileText size={22} />}</div>
          <h3 className="lista-negocios-vazia-titulo">{quantosFiltros ? "Nenhum relatório com esses filtros" : "Nenhum relatório ainda"}</h3>
          <p className="lista-negocios-vazia-desc">{quantosFiltros ? "Experimente outra busca ou limpe os filtros." : "Os relatórios que você gerar aparecerão aqui."}</p>
        </div>}
    </section>

    {aberto && <FichaDoRelatorio key={aberto.id} relatorio={aberto} hoje={hoje} podeEditar={podeEditar(aberto)}
      aoEditar={() => setConfigurando({ inicial: aberto })} aoFechar={() => setAberto(null)} />}
    {configurando && <FiltrosDoRelatorio {...configurando} modelosDaEquipe={modelosDaEquipe} opcoes={opcoes} hoje={hoje}
      aoFechar={() => setConfigurando(null)} aoGerar={gerar} />}
  </div>;
}
