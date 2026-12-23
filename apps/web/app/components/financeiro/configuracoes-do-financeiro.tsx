"use client";

import type { CategoriaEditada, CategoriaFinanceira, CompanyKey, ContaCorrente, OpcoesDoFinanceiro } from "@plugga/shared";
import { ArrowDown, ArrowUp, Banknote, FolderOpen, Pencil, Plus, Search, Settings, Tag, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent } from "react";

import { comCategoriaSalva, comContaSalva, podeCadastrarNoFinanceiro } from "../../lib/cadastros-do-financeiro";
import { enviar } from "../../lib/clientes";
import { ROTULO_DA_EMPRESA, valorEmReais } from "../../lib/compras";
import { categoriasAgrupadas, contagemDasCategorias, contasDaTela, resumoDasContas, saldoDaConta, type AbaDasConfiguracoes } from "../../lib/configuracoes-do-financeiro";
import { logoDaConta } from "../../lib/logo-do-banco";
import { useSessionUser } from "../../lib/use-session-user";
import { estilosDoModal as m, ModalPadrao } from "../clientes/base/modal-padrao";
import { CategoriaJanela } from "./configuracoes/categoria-janela";
import estilos from "./configuracoes/configuracoes.module.css";
import { ContaJanela } from "./configuracoes/conta-janela";
import { GruposJanela } from "./configuracoes/grupos-janela";
import { ImportarJanela } from "./configuracoes/importar-janela";
import { Icone, PontoDaCor, SeletorDeEmpresa } from "./configuracoes/pecas";
import { LogoDaConta } from "./lancamentos/logo-do-banco";

type Cadastros = Pick<OpcoesDoFinanceiro, "contasCorrentes" | "categorias" | "grupos">;
type Janela = { de: "conta"; conta?: ContaCorrente } | { de: "categoria"; categoria?: CategoriaFinanceira } | { de: "grupos" } | { de: "importar" };

const ABAS = [
  { id: "contas", rotulo: "Contas correntes", curto: "Contas", icone: Banknote },
  { id: "categorias", rotulo: "Categorias", curto: "Categorias", icone: Tag },
] as const;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Configurações do Financeiro (Figma 08A a 08J), aberto pela engrenagem: as contas correntes e as categorias de cada empresa,
 * as mesmas opções dos menus dos lançamentos. A gerência do Financeiro cadastra, edita, organiza os grupos e importa (a API
 * confere de novo); quem não é da gerência vê tudo em leitura, sem botão.
 */
export function ConfiguracoesDoFinanceiro({ opcoes, aoFechar }: { opcoes: OpcoesDoFinanceiro; aoFechar: () => void }) {
  const router = useRouter();
  const { usuario } = useSessionUser();
  const pode = podeCadastrarNoFinanceiro(usuario?.acesso);
  const [aba, setAba] = useState<AbaDasConfiguracoes>("contas");
  const [empresa, setEmpresa] = useState<CompanyKey | "todas">("todas");
  const [busca, setBusca] = useState("");
  const [dados, setDados] = useState<Cadastros>(opcoes);
  const [janela, setJanela] = useState<Janela | null>(null);
  const [aviso, setAviso] = useState("");
  const filtro = empresa === "todas" ? null : empresa;

  // A tela atrás recarrega as opções depois de salvar: o modal segue com as novas.
  useEffect(() => { setDados(opcoes); }, [opcoes]);

  /** Depois de salvar: a lista já mostra o salvo e relê as opções (o saldo calculado vem delas); a tela atrás também relê. */
  async function salvo(texto: string, atualizar: (d: Cadastros) => Cadastros = (d) => d) {
    setDados(atualizar);
    setAviso(texto);
    const lidas = await enviar<OpcoesDoFinanceiro>("/api/financeiro/opcoes", "GET");
    if (lidas.ok) setDados(lidas.dados);
    router.refresh();
  }

  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(evento.key)) return;
    evento.preventDefault();
    const proxima: AbaDasConfiguracoes = evento.key === "Home" ? "contas" : evento.key === "End" ? "categorias" : aba === "contas" ? "categorias" : "contas";
    setAba(proxima);
    evento.currentTarget.querySelector<HTMLButtonElement>(`#config-fin-${proxima}`)?.focus();
  }

  const ativas = contasDaTela(dados, filtro).filter((c) => c.ativa).length;
  const categorias = dados.categorias.filter((c) => !filtro || c.empresa === filtro).length;
  const resumoCurto = `${plural(ativas, "conta", "contas")} · ${plural(categorias, "categoria", "categorias")}`;

  return <>
    <ModalPadrao titulo="Configurações do Financeiro" subtitulo={`${plural(ativas, "conta ativa", "contas ativas")} · ${plural(categorias, "categoria", "categorias")}`}
      noMobile={{ titulo: "Configurações", subtitulo: `Financeiro · ${resumoCurto}` }} icone={Settings} larguraDoModal={880} aoFechar={aoFechar} saidaAnimada={false}
      className={`${estilos.janela} ${estilos.principal}`}>
      <div className={estilos.barra}>
        <div className={estilos.abas} role="tablist" aria-label="Seções das configurações" onKeyDown={navegar}>
          {ABAS.map((a) => <button key={a.id} type="button" id={`config-fin-${a.id}`} role="tab" aria-selected={aba === a.id} aria-controls="config-fin-painel" aria-label={a.rotulo}
            tabIndex={aba === a.id ? 0 : -1} onClick={() => { setAba(a.id); setAviso(""); }}>
            <span className={estilos.soDesktop}><Icone de={a.icone} tamanho={15} />{a.rotulo}</span><span className={estilos.soMobile}>{a.curto}</span>
          </button>)}
        </div>
        <SeletorDeEmpresa todas valor={empresa} aoMudar={setEmpresa} />
      </div>
      <span className={aviso.includes("tarifas") || aviso.startsWith("Parte") ? m.aviso : "sr-only"} role="status">{aviso}</span>
      <section id="config-fin-painel" role="tabpanel" aria-labelledby={`config-fin-${aba}`} className={estilos.painel}>
        {aba === "contas"
          ? <Contas dados={dados} empresa={filtro} pode={pode} aoAbrir={(conta) => setJanela({ de: "conta", ...(conta ? { conta } : {}) })} />
          : <Categorias dados={dados} empresa={filtro} pode={pode} busca={busca} aoBuscar={setBusca} aoAbrir={setJanela} />}
      </section>
    </ModalPadrao>
    {janela?.de === "conta" ? <ContaJanela conta={janela.conta} empresa={filtro} aoFechar={() => setJanela(null)}
      aoSalvar={(salva, texto) => { setJanela(null); void salvo(texto, (d) => ({ ...d, contasCorrentes: comContaSalva(d.contasCorrentes, salva) })); }} /> : null}
    {janela?.de === "categoria" ? <CategoriaJanela categoria={janela.categoria} categorias={dados.categorias} grupos={dados.grupos ?? []} empresa={filtro} aoFechar={() => setJanela(null)}
      aoSalvar={(salva: CategoriaEditada, texto) => { setJanela(null); void salvo(texto, (d) => ({ ...d, categorias: comCategoriaSalva(d.categorias, salva) })); }} /> : null}
    {janela?.de === "grupos" ? <GruposJanela grupos={dados.grupos ?? []} categorias={dados.categorias} empresaInicial={filtro ?? "plugga"} aoFechar={() => setJanela(null)} aoSalvar={(texto) => void salvo(texto)} /> : null}
    {janela?.de === "importar" ? <ImportarJanela empresaInicial={filtro ?? "plugga"} aoFechar={() => setJanela(null)} aoImportar={(texto) => void salvo(texto)} /> : null}
  </>;
}

function Vazio({ icone, titulo, texto }: { icone: typeof Tag; titulo: string; texto: string }) {
  return <div className={estilos.vazio} role="status"><Icone de={icone} tamanho={24} /><strong>{titulo}</strong><p>{texto}</p></div>;
}

function Contas({ dados, empresa, pode, aoAbrir }: { dados: Cadastros; empresa: CompanyKey | null; pode: boolean; aoAbrir: (conta?: ContaCorrente) => void }) {
  const contas = contasDaTela(dados, empresa);
  const resumo = resumoDasContas(contas);
  return <>
    <div className={estilos.resumo}>
      <div className={estilos.total}>
        <strong>{plural(resumo.ativas, "conta ativa", "contas ativas")}</strong>
        {resumo.total ? <small>{valorEmReais(resumo.total)} no total</small> : null}
      </div>
      <div className={estilos.distribuicao}>
        {resumo.partes.length > 0 ? <div className={estilos.barraDeSaldo} aria-hidden="true">
          {resumo.partes.map((p) => <i key={p.id} data-empresa={p.empresa} data-indice={p.indice % 2} style={{ flexGrow: p.peso }} />)}
        </div> : null}
        <div className={estilos.legenda}>{resumo.porEmpresa.map((e) => <span key={e.empresa}>{ROTULO_DA_EMPRESA[e.empresa].split(" ")[0]} {valorEmReais(e.total)}</span>)}</div>
      </div>
      {pode ? <button type="button" className={`${m.primario} ${estilos.novaConta}`} onClick={() => aoAbrir()}>
        <Icone de={Plus} traco={1.4} /><span>Nova conta<span className={estilos.soMobile}> corrente</span></span>
      </button> : null}
    </div>
    {contas.length === 0 ? <Vazio icone={Banknote} titulo="Nenhuma conta corrente" texto={empresa ? `A ${ROTULO_DA_EMPRESA[empresa]} ainda não tem conta cadastrada.` : "As contas cadastradas aparecem aqui."} />
      : <div className={estilos.tabela}>
        <table className={estilos.contas}>
          <caption className="sr-only">Contas correntes</caption>
          <thead><tr><th scope="col">Conta corrente</th><th scope="col">Empresa</th><th scope="col">Saldo</th><th scope="col">Situação</th><th scope="col"><span className="sr-only">Editar</span></th></tr></thead>
          <tbody>{contas.map((c) => {
            const saldo = saldoDaConta(c);
            const detalhe = c.banco ?? (c.saldoInicial ? "" : "Sem saldo inicial");
            return <tr key={c.id} data-inativa={!c.ativa || undefined}>
              <td><div className={estilos.nomeDaConta}>
                {logoDaConta(c) ? <LogoDaConta conta={c} tamanho={34} /> : <span className={estilos.semLogo} aria-hidden="true"><Icone de={Banknote} /></span>}
                <span className={estilos.texto}><strong>{c.nome}</strong>{detalhe ? <small>{detalhe}</small> : null}</span>
              </div></td>
              <td><span className={estilos.empresa}><PontoDaCor empresa={c.empresa} />{ROTULO_DA_EMPRESA[c.empresa].split(" ")[0]}</span></td>
              <td className={estilos.saldo} title={saldo.nota}>{saldo.valor ? valorEmReais(saldo.valor) : "—"}</td>
              <td><span className={estilos.situacao} data-ativa={c.ativa}>{c.ativa ? "Ativa" : "Inativa"}</span></td>
              <td>{pode ? <button type="button" className={`${estilos.acao} ${estilos.editar}`} aria-label={`Editar ${c.nome}`} title="Editar" onClick={() => aoAbrir(c)}><Icone de={Pencil} /></button> : null}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
  </>;
}

function Categorias({ dados, empresa, pode, busca, aoBuscar, aoAbrir }: {
  dados: Cadastros; empresa: CompanyKey | null; pode: boolean; busca: string; aoBuscar: (v: string) => void; aoAbrir: (j: Janela) => void;
}) {
  const grupos = categoriasAgrupadas(dados, empresa, busca);
  return <>
    <div className={estilos.acoes}>
      <label className={estilos.busca}><Icone de={Search} />
        <input type="search" maxLength={80} aria-label="Buscar categoria por nome, código ou grupo" placeholder="Buscar por nome, código ou grupo…" value={busca} onChange={(e) => aoBuscar(e.target.value)} />
      </label>
      {pode ? <>
        <button type="button" className={`${m.secundario} ${estilos.grupo}`} onClick={() => aoAbrir({ de: "grupos" })}><Icone de={FolderOpen} />Grupos</button>
        <button type="button" className={`${m.secundario} ${estilos.importar}`} onClick={() => aoAbrir({ de: "importar" })}><Icone de={Upload} />Importar</button>
        <button type="button" className={`${m.primario} ${estilos.nova}`} onClick={() => aoAbrir({ de: "categoria" })}><Icone de={Plus} traco={1.4} />Nova categoria</button>
      </> : null}
    </div>
    <span className={estilos.contagemDaLista} role="status">{contagemDasCategorias(grupos)}</span>
    {grupos.length === 0 ? <Vazio icone={Tag} titulo={busca ? "Nada com essa busca" : "Nenhuma categoria"} texto={busca ? "Tente outro nome, código ou grupo." : "As categorias cadastradas aparecem aqui."} />
      : <div className={estilos.tabela}>
        <table className={estilos.categorias}>
          <caption className="sr-only">Categorias, por grupo</caption>
          <thead><tr><th scope="col">Categoria</th><th scope="col">Tipo</th><th scope="col">Empresa</th><th scope="col">Situação</th><th scope="col"><span className="sr-only">Editar</span></th></tr></thead>
          {grupos.map((g) => <tbody key={g.chave}>
            <tr className={estilos.faixaDoGrupo}><th scope="rowgroup" colSpan={5}><span><b>{g.codigo}</b><strong>{g.nome}</strong><small>{plural(g.categorias.length, "categoria", "categorias")}</small></span></th></tr>
            {g.categorias.map((c) => {
              const tipo = c.tipo === "receita" ? "Receita" : "Despesa";
              return <tr key={c.id} data-inativa={!c.ativa || undefined}>
                <td><div className={estilos.nomeDaConta}>
                  <span className={estilos.seta} data-tipo={c.tipo} aria-hidden="true"><Icone de={c.tipo === "receita" ? ArrowDown : ArrowUp} /></span>
                  <span className={estilos.texto}><strong>{c.nome}</strong><small>{c.codigo}<span className={estilos.soMobile}> · {tipo}{c.ativa ? "" : " · Inativa"}</span></small></span>
                </div></td>
                <td><span className={estilos.tipo} data-tipo={c.tipo}>{tipo}</span></td>
                <td><span className={estilos.empresa}><PontoDaCor empresa={c.empresa} />{ROTULO_DA_EMPRESA[c.empresa].split(" ")[0]}</span></td>
                <td><span className={estilos.situacao} data-ativa={c.ativa}>{c.ativa ? "Ativa" : "Inativa"}</span></td>
                <td>{pode ? <button type="button" className={`${estilos.acao} ${estilos.editar}`} aria-label={`Editar ${c.codigo} ${c.nome}`} title="Editar" onClick={() => aoAbrir({ de: "categoria", categoria: c })}><Icone de={Pencil} /></button> : null}</td>
              </tr>;
            })}
          </tbody>)}
        </table>
      </div>}
  </>;
}
