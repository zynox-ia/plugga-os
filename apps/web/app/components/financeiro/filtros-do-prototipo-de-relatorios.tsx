
"use client";

import { ArrowDownUp, Building2, CalendarDays, FileText, FolderKanban, Landmark, Layers, ListFilter, Tag, Truck, UserRound } from "lucide-react";
import { useId, useState } from "react";

import {
  agrupamentoDoRelatorio, baseDoRelatorio, filtrosIniciais, lancamentosDoModelo, modelos, periodoDoModelo,
  rotulosDaGranularidade, rotulosDasBases, rotulosDasSituacoes, rotulosDosAgrupamentos, rotulosDosFiltros,
  tipoDoRelatorio, type Atalho, type Filtros, type Lancamento, type Modelo, type RelatorioSalvo,
} from "../../lib/prototipo-relatorios";
import { PontoDaEmpresa } from "../suprimentos/empresa";
import { CampoDeMenu, type OpcaoDoMenu } from "../suprimentos/menu-com-busca";
import { Button, Checkbox, DatePicker, Dialog, Heading, TextField } from "../ui";
import centro from "./centro-de-custo.module.css";
import { nomeDaEmpresa } from "./partes-dos-relatorios";
import styles from "./prototipo-relatorios.module.css";

export type ModeloSalvo = Pick<RelatorioSalvo, "id" | "nome" | "modelo" | "filtros">;

const atalhos = {
  mes: "Este mês", anterior: "Mês passado", trimestre: "Este trimestre", ano: "Este ano", personalizado: "Personalizado",
} satisfies Record<Atalho, string>;

const iconesDosFiltros = {
  grupo: Layers, categoria: Tag, cliente: UserRound, fornecedor: Truck, projeto: FolderKanban, conta: Landmark,
};
const campos = Object.keys(iconesDosFiltros) as (keyof typeof iconesDosFiltros)[];
const todos = { value: "", label: "Todos" };
const tipos = { "": "Entradas e saídas", entrada: "Só entradas", saida: "Só saídas" };
const opcoes = (valores: Record<string, string>): OpcaoDoMenu[] =>
  Object.entries(valores).map(([value, label]) => ({ value, label }));

function atalhoDoPeriodo(filtros: Filtros, hoje: string): Atalho {
  for (const atalho of ["mes", "anterior", "trimestre", "ano"] as const) {
    const { de, ate } = periodoDoModelo(atalho, hoje);
    if (de === filtros.de && ate === filtros.ate) return atalho;
  }
  return "personalizado";
}

function configuracaoInicial(modelo: Modelo, hoje: string, nome = "") {
  return { modelo, filtros: filtrosIniciais(modelo, hoje), nome };
}

export function FiltrosDoPrototipoDeRelatorios({ inicial, modelosSalvos, lancamentos, hoje, aoFechar, aoGerar }: {
  inicial?: RelatorioSalvo;
  modelosSalvos: ModeloSalvo[];
  lancamentos: readonly Lancamento[];
  hoje: string;
  aoFechar: () => void;
  aoGerar: (configuracao: Pick<ModeloSalvo, "nome" | "modelo" | "filtros">, nomeDoModelo?: string) => void;
}) {
  const formId = useId();
  const [config, setConfig] = useState(() => inicial ?? configuracaoInicial("categorias", hoje));
  const [atalho, setAtalho] = useState(() => atalhoDoPeriodo(config.filtros, hoje));
  const [selecao, setSelecao] = useState("");
  const [salvarModelo, setSalvarModelo] = useState(false);
  const [nomeDoModelo, setNomeDoModelo] = useState("");
  const { nome, modelo, filtros } = config;
  const tipo = tipoDoRelatorio(modelo, filtros);
  const base = baseDoRelatorio(modelo, filtros);
  const agrupamento = agrupamentoDoRelatorio(modelo, filtros);
  const tipoFixo = ["impostos", "fornecedor", "cliente"].includes(modelo);
  const baseFixa = ["impostos", "fluxo", "abertas"].includes(modelo);
  const itens = lancamentosDoModelo(modelo, lancamentos);
  const empresas = [...new Set(itens.map((item) => item.empresa))].sort().map((value) => ({ value, label: nomeDaEmpresa(value), icon: <PontoDaEmpresa empresa={value} /> }));

  function itensCompativeis(proximos: Filtros) {
    const tipoNovo = tipoDoRelatorio(modelo, proximos);
    return itens.filter((item) => (!tipoNovo || item.tipo === tipoNovo) && (!proximos.empresa || item.empresa === proximos.empresa));
  }

  function atualizar(parcial: Partial<Filtros>) {
    const proximos = { ...filtros, ...parcial };
    if ("grupo" in parcial) delete proximos.categoria;
    if (baseDoRelatorio(modelo, proximos) === "realizado") delete proximos.situacao;
    if ("tipo" in parcial || "empresa" in parcial) {
      const compativeis = itensCompativeis(proximos);
      for (const campo of campos) {
        if (proximos[campo] && !compativeis.some((item) => item[campo] === proximos[campo])) delete proximos[campo];
      }
    }
    setConfig({ ...config, filtros: proximos });
  }

  function escolherModelo(value: string) {
    const salvo = modelosSalvos.find(({ id }) => id === value);
    const padrao = modelos.find(({ id }) => id === value);
    const proxima = !value && inicial ? inicial
      : salvo ?? (padrao ? configuracaoInicial(padrao.id, hoje, padrao.nome) : configuracaoInicial("categorias", hoje));
    setSelecao(value);
    setAtalho(atalhoDoPeriodo(proxima.filtros, hoje));
    setConfig(proxima);
  }

  const itensDoRecorte = itensCompativeis(filtros);
  const filtrosVisiveis = campos.filter((campo) =>
    (campo !== "cliente" || tipo !== "saida") && (campo !== "fornecedor" || tipo !== "entrada")
    && (campo !== "grupo" || modelo !== "impostos") && (campo !== "conta" || modelo !== "abertas"));
  const opcoesDeModelo = [
    { value: "", label: inicial ? "Configuração atual" : "Em branco", icon: <FileText /> },
    ...modelos.map(({ id, nome }) => ({ value: id, label: nome, grupo: "Modelos do Financeiro", icon: <FileText /> })),
    ...modelosSalvos.map(({ id, nome }) => ({ value: id, label: nome, grupo: "Meus modelos", icon: <FileText /> })),
  ];

  return <Dialog title={inicial ? "Editar relatório" : "Novo relatório"} icon={<FileText size={20} />}
    onClose={aoFechar} className={styles.dialogo}
    footer={<Button type="submit" form={formId} icon={<FileText size={16} />}>Gerar relatório</Button>}>
    <form id={formId} className="ui-dialog-form" onSubmit={(evento) => {
      evento.preventDefault();
      if (!nome.trim() || !filtros.de || !filtros.ate || filtros.de > filtros.ate || (salvarModelo && !nomeDoModelo.trim())) return;
      aoGerar({ nome: nome.trim(), modelo, filtros }, salvarModelo ? nomeDoModelo.trim() : undefined);
    }}>
      <section className="ui-dialog-section">
        <CampoDeMenu label="Começar de um modelo" icon={<Layers />} options={opcoesDeModelo} value={selecao} onChange={escolherModelo} />
        <TextField label="Nome do relatório" required maxLength={100} value={nome} placeholder="Ex.: Fechamento mensal"
          onChange={(e) => { e.target.setCustomValidity(e.target.value.trim() ? "" : "Informe o nome do relatório."); setConfig({ ...config, nome: e.target.value }); }} />
        <div className="ui-dialog-grid">
          <CampoDeMenu label="O que analisar" icon={<ArrowDownUp />} value={tipo} options={opcoes(tipos)} disabled={tipoFixo}
            onChange={(valor) => atualizar({ tipo: valor || undefined })} />
          <CampoDeMenu label="Agrupar por" icon={<Layers />} value={agrupamento}
            options={opcoes(rotulosDosAgrupamentos).filter(({ value }) => value !== "atraso" || modelo === "abertas")}
            onChange={(valor) => atualizar({ agrupamento: valor })} />
        </div>
        {agrupamento === "periodo" && <CampoDeMenu label="Frequência" icon={<CalendarDays />}
          value={filtros.granularidade ?? "mes"} options={opcoes(rotulosDaGranularidade)}
          onChange={(valor) => atualizar({ granularidade: valor })} />}
      </section>

      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<CalendarDays />}>Período</Heading></div>
        <CampoDeMenu label="Atalho" icon={<CalendarDays />} options={opcoes(atalhos)} value={atalho}
          onChange={(valor) => {
            const escolhido = valor as Atalho;
            setAtalho(escolhido);
            if (escolhido !== "personalizado") atualizar(periodoDoModelo(escolhido, hoje));
          }} />
        <div className={`ui-dialog-grid ${centro.semAjuda}`}>
          <DatePicker label="De" hint="" required value={filtros.de} max={filtros.ate || undefined} onChange={(valor) => { setAtalho("personalizado"); atualizar({ de: valor }); }} />
          <DatePicker label="Até" hint="" required value={filtros.ate} min={filtros.de || undefined} onChange={(valor) => { setAtalho("personalizado"); atualizar({ ate: valor }); }} />
        </div>
        <div className="ui-dialog-grid">
          <CampoDeMenu label="Empresa" icon={<Building2 />} value={filtros.empresa ?? ""}
            options={[{ value: "", label: "Todas as empresas", icon: <Building2 /> }, ...empresas]} onChange={(valor) => atualizar({ empresa: valor || undefined })} />
          <CampoDeMenu label="Base de data" icon={<CalendarDays />} value={base} options={opcoes(rotulosDasBases)} disabled={baseFixa}
            onChange={(valor) => atualizar({ base: valor, situacao: undefined })} />
        </div>
      </section>

      <section className="ui-dialog-section">
        <div className="ui-dialog-section-header"><Heading as="h3" icon={<ListFilter />}>Filtros</Heading></div>
        <div className="ui-dialog-grid">
          {filtrosVisiveis.map((campo) => {
            const Icone = iconesDosFiltros[campo];
            const valores = [...new Set(itensDoRecorte
              .filter((item) => campo !== "categoria" || !filtros.grupo || item.grupo === filtros.grupo)
              .map((item) => item[campo]).filter((valor): valor is string => Boolean(valor)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
            if (!valores.length) return null;
            return <CampoDeMenu key={campo} label={rotulosDosFiltros[campo]} icon={<Icone />}
              value={filtros[campo] ?? ""} options={[todos, ...valores.map((value) => ({ value, label: value }))]}
              onChange={(valor) => atualizar({ [campo]: valor || undefined })} />;
          })}
          {base !== "realizado" && <CampoDeMenu label="Situação" icon={<ListFilter />} value={filtros.situacao ?? ""}
            options={[todos, ...opcoes(rotulosDasSituacoes).filter(({ value }) => modelo !== "abertas" || value !== "realizada")]}
            onChange={(valor) => atualizar({ situacao: valor || undefined })} />}
        </div>
      </section>

      <section className="ui-dialog-section">
        <Checkbox label="Salvar também como modelo" checked={salvarModelo} onChange={(e) => setSalvarModelo(e.target.checked)} />
        {salvarModelo && <TextField label="Nome do modelo" required maxLength={100} value={nomeDoModelo} placeholder="Ex.: Fechamento por categoria"
          onChange={(e) => { e.target.setCustomValidity(e.target.value.trim() ? "" : "Informe o nome do modelo."); setNomeDoModelo(e.target.value); }} />}
      </section>
    </form>
  </Dialog>;
}
