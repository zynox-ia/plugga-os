"use client";

import type { CompanyKey } from "@plugga/shared";
import type { LucideIcon } from "lucide-react";
import { Building2, Eye, Filter, LayoutGrid, List, ListChecks, Sun } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";

import {
  estadosDaProposta,
  filtrarPropostas,
  formatarReais,
  marcarComoEnviada,
  novaVersao,
  quantasPropostas,
  resumoDaProposta,
  ROTULO_DA_ETAPA_DO_LEAD,
  ROTULO_DO_ESTADO,
  temFiltroNasPropostas,
  type CidadeDaProposta,
  type LeadParaProposta,
  type EstadoDaProposta,
  type FiltrosDasPropostas,
  type Proposta,
} from "../../../lib/propostas";
import type { CotacaoDeFornecedor, EntradasDaProposta } from "../../../lib/propostas-solar";
import estilosClientes from "../../clientes/tela-clientes.module.css";
import estilosNotas from "../../financeiro/notas-fiscais.module.css";
import estilosLancamentos from "../../financeiro/lancamentos.module.css";
import estilosLista from "../../pipelines/lista-de-negocios.module.css";
import estilosPipelines from "../../pipelines/tela-pipelines.module.css";
import { ShellCard, ShellTable } from "../../plugga-shell";
import { EmpresaComPonto, PontoDaEmpresa } from "../../suprimentos/empresa";
import { FiltroComBusca } from "../../suprimentos/menu-com-busca";
import { Button, IconPlus, IconSearch } from "../../ui";
import { CardsDasPropostas, type ResumoDaLinha } from "./cards-das-propostas";
import { FichaDaProposta } from "./ficha-da-proposta";
import { NovaProposta, type Editor } from "./nova-proposta";
import { potenciaLegivel, quandoDaAcao, SeloDoEstado } from "./partes";
import styles from "./propostas.module.css";

type Visao = "cards" | "lista";
const VISOES: Record<Visao, { rotulo: string; icone: LucideIcon }> = { cards: { rotulo: "Cards", icone: LayoutGrid }, lista: { rotulo: "Lista", icone: List } };
const ordemDasVisoes: readonly Visao[] = ["cards", "lista"];

export type ExemplosDasPropostas = { propostas: Proposta[]; leads: LeadParaProposta[]; cidades: CidadeDaProposta[]; cotacoes: CotacaoDeFornecedor[] };

/**
 * Propostas de energia solar (PLU-315), PROTÓTIPO visual com dados de exemplo: a lista em
 * Cards ou Lista, os filtros de empresa e estado, a busca, a ficha com a prévia da proposta e
 * "Nova proposta" em etapas. Tudo em memória: nada vai à API, e recarregar volta aos exemplos.
 */
export function PropostasView({ hoje, visaoInicial, exemplos }: {
  hoje: string;
  /** A visão do endereço (?visao=lista); os Cards são a padrão. */
  visaoInicial: Visao;
  /** Os dados de exemplo chegam do servidor por props: o módulo deles nunca entra num bundle de cliente. */
  exemplos: ExemplosDasPropostas;
}) {
  const [propostas, setPropostas] = useState<Proposta[]>(exemplos.propostas);
  const [filtros, setFiltros] = useState<FiltrosDasPropostas>({});
  const [visao, setVisao] = useState<Visao>(visaoInicial);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  const visoesRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => { if (!destaque) return; const t = setTimeout(() => setDestaque(null), 4000); return () => clearTimeout(t); }, [destaque]);

  // A etapa de cada lead acompanha o estado da proposta dele: criar, enviar ou aceitar mexe no pipeline.
  const leads = useMemo(() => exemplos.leads.map((l) => ({ ...l, etapa: propostas.find((p) => p.lead.id === l.id)?.lead.etapa ?? l.etapa })), [exemplos.leads, propostas]);
  const resumos = useMemo(() => new Map<string, ResumoDaLinha>(propostas.map((p) => [p.id, resumoDaProposta(p)])), [propostas]);
  const filtradas = useMemo(() => filtrarPropostas(propostas, filtros), [propostas, filtros]);
  const filtrado = temFiltroNasPropostas(filtros);
  const propostaAberta = aberta ? propostas.find((p) => p.id === aberta) ?? null : null;
  const abertasNaLista = propostas.filter((p) => p.estado === "enviada" || p.estado === "negociacao");
  const emNegociacao = abertasNaLista.reduce((s, p) => s + resumos.get(p.id)!.valor, 0);

  function escolherVisao(nova: Visao) {
    setVisao(nova);
    // A visão vai no endereço (?visao=lista), sem recarregar; os Cards, que são a padrão, não precisam dele.
    const url = new URL(window.location.href);
    if (nova === "lista") url.searchParams.set("visao", "lista"); else url.searchParams.delete("visao");
    window.history.replaceState(null, "", url);
  }
  function navegarVisoes(evento: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const proxima = ordemDasVisoes[evento.key === "Home" ? 0 : evento.key === "End" ? ordemDasVisoes.length - 1 : (ordemDasVisoes.indexOf(visao) + (evento.key === "ArrowRight" ? 1 : ordemDasVisoes.length - 1)) % ordemDasVisoes.length]!;
    escolherVisao(proxima);
    visoesRef.current?.querySelector<HTMLButtonElement>(`#propostas-visao-${proxima}`)?.focus();
  }
  const mudarFiltros = (parcial: Partial<FiltrosDasPropostas>) => setFiltros((atuais) => {
    const novos = { ...atuais, ...parcial };
    for (const chave of Object.keys(novos) as (keyof FiltrosDasPropostas)[]) if (!novos[chave]) delete novos[chave];
    return novos;
  });
  function buscar(evento: FormEvent) { evento.preventDefault(); mudarFiltros({ busca: busca.trim() || undefined }); }
  const limpar = () => { setBusca(""); setFiltros({}); };

  function atualizar(id: string, f: (p: Proposta) => Proposta) { setPropostas((atuais) => atuais.map((p) => (p.id === id ? f(p) : p))); }
  function salvar(proposta: Proposta) {
    setPropostas((atuais) => [proposta, ...atuais]);
    setEditor(null);
    // A proposta nova tem de aparecer: os filtros que a esconderiam saem.
    if (filtrarPropostas([proposta], filtros).length === 0) limpar();
    setDestaque(proposta.id);
    setAviso(`Proposta ${proposta.codigo} criada como rascunho.`);
  }
  function salvarVersao(id: string, entradas: EntradasDaProposta, validadeDias: number, nota: string) {
    atualizar(id, (p) => novaVersao(p, { entradas, validadeDias, em: hoje, por: "Você", nota }));
    setEditor(null);
    setAberta(id);
    setAviso("Nova versão criada e marcada como vigente.");
  }
  const enviar = (id: string) => { atualizar(id, (p) => marcarComoEnviada(p, { em: hoje, por: "Você" })); setAviso("Proposta marcada como enviada."); };

  const empresas = [{ value: "", label: "Todas as empresas", icon: <Building2 /> }, { value: "plugga", label: "Plugga", icon: <PontoDaEmpresa empresa="plugga" /> }, { value: "waze", label: "Waze Energia", icon: <PontoDaEmpresa empresa="waze" /> }];
  const estados = [{ value: "", label: "Todos os estados", icon: <ListChecks /> }, ...estadosDaProposta.map((e) => ({ value: e, label: ROTULO_DO_ESTADO[e], icon: <ListChecks /> }))];

  const vazio = filtradas.length === 0 ? <div className="lista-negocios-vazia" role="status">
    <div className="lista-negocios-vazia-icone" aria-hidden="true">{filtrado ? <Filter size={22} /> : <Sun size={22} />}</div>
    <h3 className="lista-negocios-vazia-titulo">{filtrado ? "Nenhuma proposta com esses filtros" : "Nenhuma proposta ainda"}</h3>
    <p className="lista-negocios-vazia-desc">{filtrado ? "Experimente outra busca, outra empresa ou outro estado." : "Aqui ficam as propostas de energia solar da Plugga e da Waze Energia. Crie a primeira a partir do consumo do cliente."}</p>
    {filtrado ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar filtros</Button> : <Button size="sm" icon={<IconPlus />} onClick={() => setEditor({ modo: "nova" })}>Nova proposta</Button>}
  </div> : null;

  return <div className={`${estilosClientes.pagina} ${styles.pagina}`}>
    <header className={`${estilosPipelines.cabecalho} ${styles.cabecalho}`}>
      <div className={estilosPipelines.tituloGrupo}>
        <h1 className={estilosPipelines.titulo}>Propostas</h1>
        <h2 className={`${estilosPipelines.subtitulo} ${styles.subtitulo}`}>
          {abertasNaLista.length ? `${quantasPropostas(abertasNaLista.length)} aguardando resposta, somando ${formatarReais(emNegociacao, true)}.` : "Propostas de energia solar das duas empresas."}
        </h2>
      </div>
      <div className={`${estilosPipelines.acoes} ${styles.acoes}`}>
        <Button className={styles.nova} icon={<IconPlus />} onClick={() => setEditor({ modo: "nova" })}>Nova proposta</Button>
      </div>
    </header>

    <div className={estilosNotas.barra} role="group" aria-label="Visualização, busca e filtros das propostas">
      <div className={estilosNotas.ladoEsquerdo}>
        <div ref={visoesRef} className={`${estilosPipelines.visoes} ${estilosClientes.abas} ${estilosLancamentos.abas} ${estilosNotas.abas}`} role="tablist" aria-label="Visualização das propostas" onKeyDown={navegarVisoes}>
          {ordemDasVisoes.map((id) => {
            const { rotulo, icone: Icone } = VISOES[id];
            return <button key={id} type="button" id={`propostas-visao-${id}`} className="ui-tab" role="tab" aria-selected={visao === id} aria-controls="propostas-lista"
              tabIndex={visao === id ? 0 : -1} onClick={() => escolherVisao(id)}><Icone size={15} aria-hidden="true" />{rotulo}</button>;
          })}
        </div>
        <form className={`equipe-busca ${estilosNotas.busca}`} onSubmit={buscar} role="search" aria-label="Buscar propostas">
          <button type="submit" className={estilosClientes.botaoBusca} aria-label="Buscar"><IconSearch className="equipe-busca-icon" /></button>
          <input className="equipe-busca-input" type="search" maxLength={120} aria-label="Buscar por código, lead ou projeto" value={busca}
            onChange={(e) => { setBusca(e.target.value); if (!e.target.value) mudarFiltros({ busca: undefined }); }} placeholder="Buscar código, lead ou projeto…" />
        </form>
      </div>
      <div className={estilosNotas.filtros}>
        <FiltroComBusca label="Empresa" icon={<Building2 />} semFiltro="" value={filtros.empresa ?? ""} options={empresas} classeDoPainel={estilosNotas.painelDoFiltro}
          onChange={(v) => mudarFiltros({ empresa: (v || undefined) as CompanyKey | undefined })} />
        <FiltroComBusca label="Estado" icon={<ListChecks />} semFiltro="" value={filtros.estado ?? ""} options={estados} classeDoPainel={estilosNotas.painelDoFiltro}
          onChange={(v) => mudarFiltros({ estado: (v || undefined) as EstadoDaProposta | undefined })} />
        {filtrado ? <Button variant="secondary" size="sm" onClick={limpar}>Limpar</Button> : null}
      </div>
    </div>

    {aviso ? <p className="aviso aviso--sucesso" role="status">{aviso}</p> : null}

    <section id="propostas-lista" role="tabpanel" aria-labelledby={`propostas-visao-${visao}`} className={styles.conteudo}>
      {vazio ?? (visao === "cards" ? <CardsDasPropostas propostas={filtradas} resumos={resumos} hoje={hoje} destaque={destaque} aoAbrir={setAberta} /> : <div className={`lista-negocios ${estilosLista.lista} ${styles.lista}`}>
        <ShellCard className="table-card lista-negocios-card">
          <div className={`${estilosLista.rolagemTabela} ${styles.rolagem}`} role="region" aria-label={`Propostas: ${quantasPropostas(filtradas.length).toLowerCase()}`}>
            <ShellTable caption="Propostas de energia solar">
              <thead><tr>
                <th scope="col">Projeto</th><th scope="col">Lead ou cliente</th><th scope="col">Potência</th><th scope="col">Valor</th>
                <th scope="col">Versão</th><th scope="col">Estado</th><th scope="col">Próxima ação</th><th scope="col">Ações</th>
              </tr></thead>
              <tbody>{filtradas.map((p, indice) => {
                const { potenciaKwp, valor } = resumos.get(p.id)!;
                const acao = quandoDaAcao(p, hoje);
                return <tr key={p.id} data-proposta={p.id} data-selected={destaque === p.id || undefined} className={estilosLancamentos.entra} style={{ "--i": indice } as CSSProperties}
                  onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) setAberta(p.id); }}>
                  <td data-l="Projeto"><div className={estilosLista.oportunidade}>
                    <span className={estilosLista.iconeOportunidade} aria-hidden="true"><Sun size={16} /></span>
                    <div className="celula-lead-bloco">
                      <button type="button" className={`lead-nome ${estilosLista.titulo}`} onClick={() => setAberta(p.id)}>{p.projeto}</button>
                      <span className={estilosLista.codigo}>{p.codigo} · {p.cidade}</span>
                    </div>
                  </div></td>
                  <td data-l="Lead ou cliente"><div className={estilosNotas.quem}><strong title={p.lead.nome}>{p.lead.nome}</strong><EmpresaComPonto empresa={p.empresa} /></div></td>
                  <td data-l="Potência"><span className={styles.numero}>{potenciaLegivel(potenciaKwp)}</span></td>
                  <td data-l="Valor"><div className={estilosLista.valor}><strong>{formatarReais(valor, true)}</strong></div></td>
                  <td data-l="Versão"><span className={styles.versao} title={`${p.versoes.length} ${p.versoes.length === 1 ? "versão" : "versões"}; a vigente é a v${p.vigente}`}>v{p.vigente}</span></td>
                  <td data-l="Estado"><div className={styles.estadoDaLinha}><SeloDoEstado estado={p.estado} /><small>{ROTULO_DA_ETAPA_DO_LEAD[p.lead.etapa]}</small></div></td>
                  <td data-l="Próxima ação">{acao
                    ? <div className={styles.acaoDaLinha}><span title={p.proximaAcao!.descricao}>{p.proximaAcao!.descricao}</span><small className={acao.atrasada ? styles.atrasada : undefined}>{acao.texto}</small></div>
                    : <span className={estilosNotas.semNada}>Sem próxima ação</span>}</td>
                  <td><div className={estilosLista.acoesLinha}><Button variant="secondary" size="sm" iconOnly icon={<Eye size={14} />} aria-label={`Abrir a proposta ${p.codigo}`} onClick={() => setAberta(p.id)} /></div></td>
                </tr>;
              })}</tbody>
            </ShellTable>
          </div>
        </ShellCard>
      </div>)}
    </section>

    {propostaAberta ? <FichaDaProposta proposta={propostaAberta} hoje={hoje} aoFechar={() => setAberta(null)} aoEnviar={() => enviar(propostaAberta.id)}
      aoCriarVersao={() => { setEditor({ modo: "versao", id: propostaAberta.id }); }} /> : null}
    {editor ? <NovaProposta editor={editor} hoje={hoje} propostas={propostas} leads={leads} cidades={exemplos.cidades} cotacoes={exemplos.cotacoes}
      aoCancelar={() => setEditor(null)} aoCriar={salvar} aoCriarVersao={salvarVersao} /> : null}
  </div>;
}
