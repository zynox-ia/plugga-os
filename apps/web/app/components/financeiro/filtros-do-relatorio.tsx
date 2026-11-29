"use client";

import type { CompanyKey, OpcoesDosRelatorios, PeriodoDoRelatorio, RelatorioSalvo } from "@plugga/shared";
import { ArrowDownUp, Building2, CalendarDays, FileText, FolderKanban, Landmark, Layers, ListFilter, Tag, Truck, UserRound } from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactElement } from "react";

import { ROTULO_DA_EMPRESA } from "../../lib/compras";
import {
  agrupamentoDoRelatorio, atalhoDoPeriodo, atalhosDoModal, baseDoRelatorio, diasDoPeriodo, ladosDoRelatorio, modelos, obterModelo, resumoDaSelecao,
  rotulosDasBases, rotulosDasJanelas, rotulosDasSituacoes, rotulosDosAgrupamentos, tipoDoRelatorio, type AtalhoDoModal, type Filtros, type Modelo,
} from "../../lib/relatorios";
import {
  ajustarFiltros, camposDeListaVisiveis, filtrosIniciais, idsDasListas, opcoesConhecidas, opcoesDeCategoria, opcoesDeGrupo, opcoesDePessoaOuCoisa, periodoInicial,
  situacoesPermitidas, TEXTOS_DAS_LISTAS, tiposDaAnalise, type CampoDeLista, type FiltrosEmEdicao, type OpcaoDeLista,
} from "../../lib/relatorios-filtros";
import { CampoDeMenuMultiplo } from "../suprimentos/campo-de-menu-multiplo";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { CampoDeMenu, type OpcaoDoMenu } from "../suprimentos/menu-com-busca";
import { Alert, Button, Checkbox, DatePicker, Dialog, Heading, TextField } from "../ui";
import centro from "./centro-de-custo.module.css";
import styles from "./relatorios.module.css";
import { useBuscaDeOpcoesDoRelatorio, type ListaDeOpcoes } from "./use-busca-de-opcoes-do-relatorio";

/** O que o modal entrega: a definição do relatório; o período guarda o atalho, ou as datas fixas quando é personalizado. */
export type DadosDoRelatorio = { nome: string; modelo: Modelo; filtros: Filtros; periodo: PeriodoDoRelatorio };

type Rascunho = { nome: string; modelo: Modelo; filtros: FiltrosEmEdicao; atalho: AtalhoDoModal; de: string; ate: string };

const iconesDasListas: Record<CampoDeLista, ReactElement> = {
  empresa: <Building2 />, grupo: <Layers />, categoria: <Tag />, cliente: <UserRound />, fornecedor: <Truck />, projeto: <FolderKanban />, conta: <Landmark />,
};
const listaDoCampo: Partial<Record<CampoDeLista, ListaDeOpcoes>> = { cliente: "clientes", fornecedor: "fornecedores", projeto: "projetos", conta: "contas" };
const todos = { value: "", label: "Todos" };
const opcoes = (valores: Record<string, string>): OpcaoDoMenu[] => Object.entries(valores).map(([value, label]) => ({ value, label }));

const rascunhoSalvo = (r: Pick<RelatorioSalvo, "modelo" | "filtros" | "periodo"> & { nome: string }, hoje: string): Rascunho =>
  ({ nome: r.nome, modelo: r.modelo, filtros: r.filtros, atalho: atalhoDoPeriodo(r.periodo), ...diasDoPeriodo(r.periodo, hoje) });
const rascunhoNovo = (modelo: Modelo, hoje: string, nome = ""): Rascunho => ({ nome, modelo, filtros: filtrosIniciais(modelo), ...periodoInicial(modelo, hoje) });

/**
 * O modal de Novo e Editar relatório (PLU-360). Mostra só os filtros do modelo escolhido; empresa, grupo, categoria,
 * cliente, fornecedor, projeto e conta aceitam VÁRIAS opções (caixas de seleção com busca e o resumo "3 clientes").
 * O período vai por atalho (guarda o atalho) ou personalizado (datas fixas). Quem grava é quem abre o modal.
 */
export function FiltrosDoRelatorio({ inicial, modelosDaEquipe, opcoes: dados, hoje, aoFechar, aoGerar }: {
  inicial?: RelatorioSalvo;
  modelosDaEquipe: readonly RelatorioSalvo[];
  opcoes: OpcoesDosRelatorios;
  hoje: string;
  aoFechar: () => void;
  /** Devolve o motivo da falha (o modal o mostra e segue aberto) ou `null` quando gravou. */
  aoGerar: (dados: DadosDoRelatorio, nomeDoModelo?: string) => Promise<string | null>;
}) {
  const formId = useId();
  const [rascunho, setRascunho] = useState<Rascunho>(() => (inicial ? rascunhoSalvo(inicial, hoje) : rascunhoNovo("categorias", hoje)));
  const [selecao, setSelecao] = useState("");
  const [salvarModelo, setSalvarModelo] = useState(false);
  const [nomeDoModelo, setNomeDoModelo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const { nome, modelo, filtros, atalho, de, ate } = rascunho;
  const busca = useBuscaDeOpcoesDoRelatorio(dados, filtros.empresa ?? []);
  // O que o cadastro conhece de projeto e conta, mais o que a tela viu fora do lote de 500 (busca e ids salvos), com a empresa.
  const conhecidas = useMemo(() => opcoesConhecidas(dados, busca.conhecidos), [dados, busca.conhecidos]);
  const idsSalvos = idsDasListas(filtros).join(",");
  // Ao abrir um relatório ou modelo salvo, resolve os ids que ficaram fora do lote (nome e empresa); com eles conhecidos, a
  // troca de empresa os limpa como limpa os do lote. Até lerem (ou se a leitura falhar), o Gerar fica bloqueado: sem a empresa
  // deles, trocar a empresa não os limparia e a combinação incompatível seria gravada.
  useEffect(() => { if (idsSalvos) busca.resolver(idsSalvos.split(",")); }, [idsSalvos, busca.resolver]);
  const leituraDosIds = busca.situacaoDosIds(idsDasListas(filtros));
  const lendoOsIds = leituraDosIds.lendo;
  const falhouOsIds = leituraDosIds.falhou;
  useEffect(() => {
    setRascunho((atual) => {
      const ajustados = ajustarFiltros(atual.modelo, atual.filtros, conhecidas);
      return JSON.stringify(ajustados) === JSON.stringify(atual.filtros) ? atual : { ...atual, filtros: ajustados };
    });
  }, [conhecidas]);
  const tipo = tipoDoRelatorio(modelo, filtros);
  const base = baseDoRelatorio(modelo, filtros);
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const descricao = obterModelo(modelo);
  const situacoes = situacoesPermitidas(modelo, filtros);

  const nomesDosCampos = useMemo(() => ({
    empresa: new Map<string, string>(Object.entries(ROTULO_DA_EMPRESA)),
    grupo: new Map(dados.plano.map((c) => [c.grupo.codigo, c.grupo.nome])),
    categoria: new Map(dados.plano.map((c) => [c.codigo, c.nome])),
  }), [dados.plano]);

  const atualizar = (parcial: FiltrosEmEdicao) => setRascunho((atual) => ({ ...atual, filtros: ajustarFiltros(atual.modelo, { ...atual.filtros, ...parcial }, conhecidas) }));
  const periodoPorAtalho = (valor: AtalhoDoModal) => (valor === "personalizado" ? { de, ate } : diasDoPeriodo({ atalho: valor }, hoje));

  function escolherModelo(valor: string) {
    const daEquipe = modelosDaEquipe.find(({ id }) => id === valor);
    const padrao = modelos.find(({ id }) => id === valor);
    setSelecao(valor);
    setRascunho(!valor && inicial ? rascunhoSalvo(inicial, hoje) : daEquipe ? rascunhoSalvo(daEquipe, hoje)
      : padrao ? rascunhoNovo(padrao.id, hoje, padrao.nome) : rascunhoNovo("categorias", hoje));
  }

  function opcoesDoCampo(campo: CampoDeLista): OpcaoDeLista[] {
    if (campo === "empresa") return Object.entries(ROTULO_DA_EMPRESA).map(([value, label]) => ({ value, label }));
    if (campo === "grupo") return opcoesDeGrupo(dados.plano, modelo, filtros);
    if (campo === "categoria") return opcoesDeCategoria(dados.plano, modelo, filtros);
    const lista = listaDoCampo[campo]!;
    const itens = opcoesDePessoaOuCoisa(busca.achados[lista] ?? conhecidas[lista].itens, filtros);
    // O que o relatório já guarda e a lista (ou a busca) não traz continua no menu, marcado e com o nome.
    const nomes = busca.nomes;
    const faltam = ((filtros[campo] ?? []) as string[]).filter((id) => !itens.some((item) => item.value === id) && nomes.has(id));
    return [...itens, ...faltam.map((id) => ({ value: id, label: nomes.get(id)! }))];
  }

  function campoDeLista(campo: CampoDeLista) {
    const textos = TEXTOS_DAS_LISTAS[campo];
    const lista = listaDoCampo[campo];
    const valores = (filtros[campo] ?? []) as string[];
    const itens = opcoesDoCampo(campo);
    if (!itens.length && !valores.length && !lista) return null;
    const nomes = campo === "empresa" || campo === "grupo" || campo === "categoria" ? nomesDosCampos[campo] : busca.nomes;
    const truncada = lista !== undefined && dados[lista].total > dados[lista].itens.length;
    return <CampoDeMenuMultiplo key={campo} label={textos.rotulo} icon={iconesDasListas[campo]} values={valores} options={itens.map((item) => ({ ...item, icon: campo === "empresa" ? <PontoDaEmpresa empresa={item.value as CompanyKey} /> : iconesDasListas[campo] }))}
      resumo={resumoDaSelecao(valores, nomes, textos.vazio, textos.um, textos.varios)} onChange={(escolhidos) => atualizar({ [campo]: escolhidos })}
      {...(truncada ? { aoBuscar: (texto: string) => busca.buscar(lista, texto), buscando: busca.buscando === lista } : {})} />;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (lendoOsIds || falhouOsIds || !nome.trim() || !de || !ate || de > ate || (salvarModelo && !nomeDoModelo.trim())) return;
    const periodo: PeriodoDoRelatorio = atalho === "personalizado" ? { de, ate } : { atalho };
    setEnviando(true);
    setFalha(null);
    const motivo = await aoGerar({ nome: nome.trim(), modelo, filtros: ajustarFiltros(modelo, filtros, conhecidas), periodo }, salvarModelo ? nomeDoModelo.trim() : undefined);
    setEnviando(false);
    if (motivo) setFalha(motivo);
  }

  const opcoesDeModelo = [
    { value: "", label: inicial ? "Configuração atual" : "Em branco", icon: <FileText /> },
    ...modelos.map(({ id, nome: titulo }) => ({ value: id, label: titulo, grupo: "Modelos do Financeiro", icon: <FileText /> })),
    ...modelosDaEquipe.map(({ id, nome: titulo }) => ({ value: id, label: titulo, grupo: "Modelos da equipe", icon: <FileText /> })),
  ];
  const visiveis = camposDeListaVisiveis(modelo, filtros);

  return <Dialog title={inicial ? "Editar relatório" : "Novo relatório"} icon={<FileText size={20} />}
    onClose={aoFechar} className={styles.dialogo}
    footer={<Button type="submit" form={formId} loading={enviando} disabled={lendoOsIds || falhouOsIds} icon={<FileText size={16} />}>Gerar relatório</Button>}>
    <form id={formId} className="ui-dialog-form" onSubmit={(evento) => { void enviar(evento); }}>
      <section className="ui-dialog-section">
        <CampoDeMenu label="Começar de um modelo" icon={<Layers />} options={opcoesDeModelo} value={selecao} onChange={escolherModelo} />
        <TextField label="Nome do relatório" required maxLength={100} value={nome} placeholder="Ex.: Fechamento mensal"
          onChange={(e) => { e.target.setCustomValidity(e.target.value.trim() ? "" : "Informe o nome do relatório."); setRascunho({ ...rascunho, nome: e.target.value }); }} />
        <div className="ui-dialog-grid">
          <CampoDeMenu label="O que analisar" icon={<ArrowDownUp />} value={tipo} options={opcoes(tiposDaAnalise)} disabled={descricao.tipoFixo !== null}
            onChange={(valor) => atualizar({ tipo: valor ? (valor as "entrada" | "saida") : undefined })} />
          <CampoDeMenu label="Agrupar por" icon={<Layers />} value={agrupamento}
            options={opcoes(rotulosDosAgrupamentos).filter(({ value }) => value !== "atraso" || modelo === "abertas")}
            onChange={(valor) => atualizar({ agrupamento: valor as Filtros["agrupamento"] })} />
        </div>
        {agrupamento === "periodo" && <CampoDeMenu label="Frequência" icon={<CalendarDays />}
          value={filtros.janela ?? "mes"} options={opcoes(rotulosDasJanelas)}
          onChange={(valor) => atualizar({ janela: valor as Filtros["janela"] })} />}
      </section>

      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<CalendarDays />}>Período</Heading></div>
        <CampoDeMenu label="Atalho" icon={<CalendarDays />} options={opcoes(atalhosDoModal)} value={atalho}
          onChange={(valor) => { const escolhido = valor as AtalhoDoModal; setRascunho({ ...rascunho, atalho: escolhido, ...periodoPorAtalho(escolhido) }); }} />
        <div className={`ui-dialog-grid ${centro.semAjuda}`}>
          <DatePicker label="De" hint="" required value={de} max={ate || undefined} onChange={(valor) => setRascunho({ ...rascunho, atalho: "personalizado", de: valor })} />
          <DatePicker label="Até" hint="" required value={ate} min={de || undefined} onChange={(valor) => setRascunho({ ...rascunho, atalho: "personalizado", ate: valor })} />
        </div>
        <div className="ui-dialog-grid">
          {campoDeLista("empresa")}
          <CampoDeMenu label="Base de data" icon={<CalendarDays />} value={base} options={opcoes(rotulosDasBases)} disabled={descricao.baseFixa !== null}
            onChange={(valor) => atualizar({ base: valor as Filtros["base"] })} />
        </div>
      </section>

      {visiveis.length || situacoes.length ? <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<ListFilter />}>Filtros</Heading></div>
        <div className="ui-dialog-grid">
          {visiveis.map(campoDeLista)}
          {situacoes.length ? <CampoDeMenu label="Situação" icon={<ListFilter />} value={filtros.situacao ?? ""}
            options={[todos, ...situacoes.map((value) => ({ value, label: rotulosDasSituacoes[value] }))]}
            onChange={(valor) => atualizar({ situacao: valor ? (valor as Filtros["situacao"]) : undefined })} /> : null}
        </div>
        {ladosDoRelatorio(modelo, filtros).length === 0 ? <p className={styles.avisoDoFiltro} role="status">
          Cliente e fornecedor juntos não deixam nenhuma entrada nem saída.</p> : null}
      </section> : null}

      <section className="ui-dialog-section">
        <Checkbox label="Salvar também como modelo" checked={salvarModelo} onChange={(e) => setSalvarModelo(e.target.checked)} />
        {salvarModelo && <TextField label="Nome do modelo" required maxLength={100} value={nomeDoModelo} placeholder="Ex.: Fechamento por categoria"
          onChange={(e) => { e.target.setCustomValidity(e.target.value.trim() ? "" : "Informe o nome do modelo."); setNomeDoModelo(e.target.value); }} />}
        {falhouOsIds ? <Alert tone="danger" title="Não deu para carregar">Não foi possível ler os clientes, fornecedores, projetos ou contas deste relatório.{" "}
          <Button variant="secondary" size="sm" onClick={() => busca.resolver(idsSalvos.split(","), true)}>Tentar de novo</Button></Alert> : null}
        {falha ? <Alert tone="danger" title="Não foi possível salvar">{falha}</Alert> : null}
      </section>
    </form>
  </Dialog>;
}
