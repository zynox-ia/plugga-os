"use client";

import { alcancaDepartamento } from "@plugga/shared";
import { ArrowDown, ArrowUp, Banknote, Building2, Calendar, ChartNoAxesCombined, CircleCheck, Activity, Clock, Download, Ellipsis, Eye, FolderKanban, LayoutDashboard, Package, Tag, UserRound, User, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { empresaUnica, obterModelo, podeMexerNoRelatorio, type Modelo } from "../../../../lib/relatorios";
import { useSessionUser } from "../../../../lib/use-session-user";
import { MenuDeAcoes } from "../../../clientes/base/menu-de-acoes";
import { FecharModal, Modal } from "../../../modal";
import { NovoRelatorioJanela } from "../novo/novo-relatorio-janela";
import { salvarComoModeloDaEquipe } from "./api-do-relatorio";
import { periodoDoCabecalho, TEXTO_DA_BASE } from "./dados-do-relatorio";
import estilos from "./detalhes-do-relatorio-janela.module.css";
import { ExcluirRelatorioPopup } from "./excluir-relatorio-popup";
import { ExportarRelatorioJanela } from "./exportar-relatorio-janela";
import { AbaDoLado, AbaVisaoGeral } from "./abas-dos-detalhes";
import { itensDoMenuDoRelatorio } from "./menus-do-relatorio";
import { useRelatorioAberto, useSerieDoPeriodo } from "./use-relatorio-aberto";
import { ICONE } from "./pecas-dos-detalhes";

export type AbaDoRelatorio = "visao-geral" | "entradas" | "saidas";

const ICONE_DO_MODELO: Record<Modelo, LucideIcon> = {
  categorias: Tag, impostos: Banknote, fornecedor: Package, cliente: UserRound, projeto: FolderKanban, fluxo: Activity, abertas: Clock, comparativo: ChartNoAxesCombined,
};

const NOME_DA_EMPRESA = { plugga: "Plugga", waze: "Waze" } as const;

/** O endereço do relatório completo para folhear (Figma 07O). */
export const enderecoDoRelatorioCompleto = (id: string): string => `/financeiro/relatorios/${encodeURIComponent(id)}/completo`;

type Aviso = { texto: string; tom: "ok" | "erro" };
type SubJanela = "exportar" | "excluir" | "editar";

/**
 * Detalhes do relatório (Figma 07D a 07F): a janela larga com o topo em degradê (nome, período, empresa, autor e base), "Ver completo",
 * "Exportar", o menu "…" e as abas Visão geral, Entradas e Saídas (a aba do lado que o relatório não lê não aparece). Lê o relatório
 * salvo e o resultado quando abre, e de novo depois de editar. `aoMudou` avisa a página para recarregar a lista atrás (editou, salvou como
 * modelo ou excluiu); `aoAvisar` entrega a mensagem do que aconteceu para a página mostrar depois que a janela fechar.
 * "Editar" abre a janela Novo relatório em modo edição (a mesma da criação).
 */
export function DetalhesDoRelatorioJanela({ relatorioId, abaInicial = "visao-geral", aoFechar, aoMudou, aoAvisar }: {
  relatorioId: string;
  abaInicial?: AbaDoRelatorio;
  aoFechar: () => void;
  aoMudou: () => void;
  aoAvisar?: (mensagem: string) => void;
}) {
  const id = useId();
  const router = useRouter();
  const { usuario } = useSessionUser();
  const { leitura, recarregar, tentarDeNovo } = useRelatorioAberto(relatorioId);
  const aberto = leitura.tipo === "pronto" ? leitura : null;
  const serie = useSerieDoPeriodo(aberto);
  const [aba, setAba] = useState<AbaDoRelatorio>(abaInicial);
  const [sub, setSub] = useState<SubJanela | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const corpo = useRef<HTMLDivElement | null>(null);
  const guardarDialogo = useCallback((elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null), []);

  useEffect(() => { corpo.current?.scrollTo({ top: 0 }); }, [aba]);
  useEffect(() => { if (!aviso || sub) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso, sub]);

  const relatorio = aberto?.relatorio ?? null;
  const resultado = aberto?.resultado ?? null;
  const gerencia = usuario ? alcancaDepartamento(usuario.acesso, "financeiro", "gerente") : false;
  const pode = relatorio && usuario ? podeMexerNoRelatorio(relatorio, { usuarioId: usuario.id, gerencia }) : false;

  const abas = useMemo(() => [
    { id: "visao-geral" as const, rotulo: "Visão geral", icone: LayoutDashboard },
    ...(resultado?.entradas ? [{ id: "entradas" as const, rotulo: "Entradas", icone: ArrowDown }] : []),
    ...(resultado?.saidas ? [{ id: "saidas" as const, rotulo: "Saídas", icone: ArrowUp }] : []),
  ], [resultado]);
  // Se a aba pedida não existe neste relatório (sem o lado), cai na Visão geral.
  const abaAtiva = abas.some((a) => a.id === aba) ? aba : "visao-geral";

  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const i = abas.findIndex((a) => a.id === abaAtiva);
    const n = abas.length;
    const j = evento.key === "ArrowRight" ? (i + 1) % n : evento.key === "ArrowLeft" ? (i - 1 + n) % n : evento.key === "Home" ? 0 : evento.key === "End" ? n - 1 : null;
    if (j === null) return;
    evento.preventDefault();
    setAba(abas[j]!.id);
    botoes.current[j]?.focus();
  }

  async function salvarComoModelo() {
    if (!relatorio) return;
    const problema = await salvarComoModeloDaEquipe(relatorio);
    if (problema) { setAviso({ texto: problema, tom: "erro" }); return; }
    setAviso({ texto: `Modelo “${relatorio.nome}” salvo para a equipe.`, tom: "ok" });
    aoMudou();
  }

  const menu = relatorio ? itensDoMenuDoRelatorio("detalhes", {
    editar: () => setSub("editar"),
    salvarComoModelo: () => void salvarComoModelo(),
    excluir: () => setSub("excluir"),
  }, { editar: pode, excluir: pode }) : [];

  const Icone = relatorio ? ICONE_DO_MODELO[relatorio.modelo] : Tag;
  const periodo = resultado ? periodoDoCabecalho(resultado.periodo.de, resultado.periodo.ate) : null;
  const empresa = relatorio ? empresaUnica(relatorio.filtros) : undefined;
  const nomeDaEmpresa = empresa ? NOME_DA_EMPRESA[empresa] : "Plugga e Waze";
  const fecharSub = () => setSub(null);
  const idDaAba = (a: AbaDoRelatorio) => `${id}-${a}`;
  const fechar = <FecharModal>{(f) => <button type="button" className={estilos.iconeDoBotao} aria-label="Fechar" onClick={f}><X size={18} {...ICONE} /></button>}</FecharModal>;

  return <>
    <Modal rotulo={relatorio ? `Detalhes do relatório ${relatorio.nome}` : "Detalhes do relatório"} largura="larga" className={estilos.janela} aoFechar={aoFechar}>
      <div ref={guardarDialogo} style={{ display: "contents" }}>
        <header className={`${estilos.cabecalho} ${relatorio ? "" : estilos.semDados}`}>
          <div className={estilos.linha}>
            {relatorio ? <span className={estilos.icone} aria-hidden="true"><Icone size={22} {...ICONE} /></span> : null}
            <div className={estilos.nome}>
              {relatorio ? <span className={estilos.modelo}>{obterModelo(relatorio.modelo).nome}</span> : null}
              <h2 title={relatorio?.nome}>{relatorio?.nome ?? "Detalhes do relatório"}</h2>
              {relatorio && periodo && resultado ? <div className={estilos.dados}>
                <span><Calendar size={14} {...ICONE} /><span>{periodo.corpo}{periodo.ano ? <span className={estilos.ano}> {periodo.ano}</span> : null}</span></span>
                <span><Building2 size={14} {...ICONE} />{nomeDaEmpresa}</span>
                <span className={estilos.autor}><User size={14} {...ICONE} />{relatorio.autor.nome.trim() || "Sem nome"}</span>
                <span className={estilos.base}><CircleCheck size={14} {...ICONE} />{TEXTO_DA_BASE[resultado.base]}</span>
              </div> : null}
            </div>
            <div className={estilos.acoes}>
              {relatorio ? <>
                <button type="button" className={estilos.verCompleto} aria-label="Ver completo" onClick={() => router.push(enderecoDoRelatorioCompleto(relatorio.id))}>
                  <Eye size={16} {...ICONE} /><span>Ver completo</span>
                </button>
                <button type="button" className={estilos.exportar} aria-label="Exportar" onClick={() => setSub("exportar")}>
                  <Download size={16} {...ICONE} /><span>Exportar</span>
                </button>
                {menu.length ? <MenuDeAcoes rotulo="Ações do relatório" itens={menu} container={dialogo}
                  gatilho={<button type="button" className={estilos.iconeDoBotao} aria-label="Mais ações do relatório" aria-haspopup="menu"><Ellipsis size={18} {...ICONE} /></button>} /> : null}
              </> : null}
              {fechar}
            </div>
          </div>
        </header>

        {aberto && resultado ? <>
          <div className={estilos.abas} role="tablist" aria-label="Seções do relatório" aria-orientation="horizontal" onKeyDown={navegar}>
            <div className={estilos.seletor} role="presentation">
              {abas.map((a, i) => <button key={a.id} ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={idDaAba(a.id)} aria-selected={abaAtiva === a.id} aria-controls={`${id}-painel`}
                tabIndex={abaAtiva === a.id ? 0 : -1} className={estilos.aba} onClick={() => setAba(a.id)}>
                <a.icone size={16} {...ICONE} /><span>{a.rotulo}</span>
              </button>)}
            </div>
          </div>
          <div ref={corpo} id={`${id}-painel`} role="tabpanel" aria-labelledby={idDaAba(abaAtiva)} tabIndex={0} className={estilos.corpo}>
            {aviso ? <div className={estilos.aviso} data-tom={aviso.tom} role={aviso.tom === "erro" ? "alert" : "status"}>
              <span>{aviso.texto}</span>
              <button type="button" aria-label="Dispensar aviso" onClick={() => setAviso(null)}><X size={14} {...ICONE} /></button>
            </div> : null}
            {abaAtiva === "visao-geral" ? <AbaVisaoGeral aberto={aberto} /> : null}
            {abaAtiva === "entradas" ? <AbaDoLado sentido="entrada" aberto={aberto} serie={serie} /> : null}
            {abaAtiva === "saidas" ? <AbaDoLado sentido="saida" aberto={aberto} serie={serie} /> : null}
          </div>
        </> : leitura.tipo === "erro"
          ? <div className={estilos.erro} role="alert">
            <strong>{leitura.naoEncontrado ? "Relatório não encontrado" : "Não deu para carregar"}</strong>
            <p>{leitura.mensagem}</p>
            {leitura.naoEncontrado ? null : <button type="button" onClick={tentarDeNovo}>Tentar de novo</button>}
          </div>
          : <div className={estilos.espera} role="status" aria-label="Calculando o relatório">
            <div className={estilos.bloco} style={{ height: 96 }} /><div className={estilos.bloco} style={{ height: 330 }} />
          </div>}
      </div>
    </Modal>

    {relatorio && sub === "exportar" ? <ExportarRelatorioJanela relatorio={relatorio} recorte={aberto?.recorte} aoFechar={fecharSub} /> : null}
    {relatorio && sub === "excluir" ? <ExcluirRelatorioPopup relatorio={relatorio} aoFechar={fecharSub}
      aoConcluido={(mensagem) => { aoAvisar?.(mensagem); aoMudou(); aoFechar(); }} /> : null}
    {relatorio && sub === "editar" ? <NovoRelatorioJanela relatorio={relatorio} aoFechar={fecharSub}
      aoConcluido={(mensagem) => { setAviso({ texto: mensagem, tom: "ok" }); recarregar(); aoMudou(); }} /> : null}
  </>;
}
