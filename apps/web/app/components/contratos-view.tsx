"use client";

import type { ContractSummary } from "@plugga/shared";
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Download, Ellipsis, Eye, FileText, List, MailCheck,
  Plus, Search, Trash2, } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { EntradaDeTela, Mascara } from "./entrada";
import { EMPRESAS_POR_ID } from "../lib/organizacao";
import { EncerrarContrato } from "./contratos/encerrar-contrato";
import { ExcluirContrato } from "./contratos/excluir-contrato";
import { FiltrosDeContratos, SEM_FILTROS, type FiltrosAplicados } from "./contratos/filtros-de-contratos";
import { NovoContratoModal } from "./clientes/ficha/novo-contrato-modal";
import {
  chaveDoSelo, contarSegmentos, dataCurta, noSegmento, normalizar, SITUACOES, valorDoContrato,
  type SegmentoDeContratos,
} from "./contratos/situacao-do-contrato";
import estilos from "./contratos/contratos.module.css";

const ICONE = { size: 16, strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const SEGMENTOS: { valor: SegmentoDeContratos; rotulo: string; icone: typeof List }[] = [
  { valor: "todas", rotulo: "Todas", icone: List },
  { valor: "vigentes", rotulo: "Vigentes", icone: MailCheck },
  { valor: "pendentes", rotulo: "Pendentes", icone: CircleCheck },
];

const POR_PAGINA_DESKTOP = 6;
const POR_PAGINA_MOBILE = 3;

function useTelaPequena(): boolean {
  const [pequena, setPequena] = useState(false);
  useEffect(() => {
    const consulta = window.matchMedia("(max-width: 820px)");
    const atualizar = () => setPequena(consulta.matches);
    atualizar();
    consulta.addEventListener("change", atualizar);
    return () => consulta.removeEventListener("change", atualizar);
  }, []);
  return pequena;
}

function Selo({ status }: { status: ContractSummary["status"] }) {
  const situacao = SITUACOES[status];
  const complemento = situacao.rotuloCompleto.slice(situacao.rotulo.length);
  return (
    <span className={estilos.selo} data-tom={situacao.tom}>
      {situacao.rotulo}
      {complemento && situacao.rotuloCompleto.startsWith(situacao.rotulo) ? <span className="sr-only">{complemento}</span> : null}
    </span>
  );
}

type MenuAberto = { contrato: ContractSummary; x: number; y: number };

export function ContratosView({ items }: { items: ContractSummary[] }) {
  const router = useRouter();
  const telaPequena = useTelaPequena();
  const porPagina = telaPequena ? POR_PAGINA_MOBILE : POR_PAGINA_DESKTOP;
  const [criando, setCriando] = useState(false);
  const [busca, setBusca] = useState("");
  const [segmento, setSegmento] = useState<SegmentoDeContratos>("todas");
  const [filtros, setFiltros] = useState<FiltrosAplicados>(SEM_FILTROS);
  const [filtrando, setFiltrando] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [encerrando, setEncerrando] = useState<ContractSummary | null>(null);
  const [semDocumento, setSemDocumento] = useState(false);
  const [excluindo, setExcluindo] = useState<ContractSummary | null>(null);
  const [menu, setMenu] = useState<MenuAberto | null>(null);
  const [seletorAberto, setSeletorAberto] = useState(false);
  const seletorRef = useRef<HTMLDivElement>(null);

  const contagem = useMemo(() => contarSegmentos(items), [items]);
  const responsaveis = useMemo(() => {
    const porId = new Map<string, string>();
    for (const contrato of items) if (contrato.ownerId && contrato.ownerName) porId.set(contrato.ownerId, contrato.ownerName);
    return [...porId].map(([valor, rotulo]) => ({ valor, rotulo })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));
  }, [items]);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());
    const limite = filtros.periodo ? Date.now() - Number(filtros.periodo) * 86_400_000 : null;
    return items.filter((contrato) =>
      noSegmento(contrato, segmento)
      && (!filtros.ownerId || contrato.ownerId === filtros.ownerId)
      && (!filtros.selo || chaveDoSelo(contrato.status) === filtros.selo)
      && (!filtros.companyId || contrato.companyId === filtros.companyId)
      && (limite === null || new Date(contrato.signedAt ?? contrato.createdAt).getTime() >= limite)
      && (!termo || normalizar(`${contrato.title ?? ""} ${contrato.code} ${contrato.clientName}`).includes(termo)));
  }, [items, busca, segmento, filtros]);

  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicio = (paginaAtual - 1) * porPagina;
  const daPagina = visiveis.slice(inicio, inicio + porPagina);
  const filtrosAtivos = Object.values(filtros).filter(Boolean).length;
  const filtrado = Boolean(busca.trim()) || segmento !== "todas" || filtrosAtivos > 0;

  useEffect(() => {
    if (!menu) return;
    const fechar = () => setMenu(null);
    const aoTecla = (evento: KeyboardEvent) => { if (evento.key === "Escape") fechar(); };
    const aoClicar = (evento: MouseEvent) => {
      if (!(evento.target as HTMLElement).closest("[data-menu-contrato]")) fechar();
    };
    document.addEventListener("keydown", aoTecla);
    document.addEventListener("mousedown", aoClicar);
    window.addEventListener("resize", fechar);
    window.addEventListener("scroll", fechar, true);
    return () => {
      document.removeEventListener("keydown", aoTecla);
      document.removeEventListener("mousedown", aoClicar);
      window.removeEventListener("resize", fechar);
      window.removeEventListener("scroll", fechar, true);
    };
  }, [menu]);

  useEffect(() => {
    if (!seletorAberto) return;
    const aoClicar = (evento: MouseEvent) => {
      if (!seletorRef.current?.contains(evento.target as Node)) setSeletorAberto(false);
    };
    const aoTecla = (evento: KeyboardEvent) => { if (evento.key === "Escape") setSeletorAberto(false); };
    document.addEventListener("mousedown", aoClicar);
    document.addEventListener("keydown", aoTecla);
    return () => {
      document.removeEventListener("mousedown", aoClicar);
      document.removeEventListener("keydown", aoTecla);
    };
  }, [seletorAberto]);

  function abrirMenu(contrato: ContractSummary, botao: HTMLElement) {
    const caixa = botao.getBoundingClientRect();
    const x = Math.max(8, Math.min(caixa.right - 220, window.innerWidth - 228));
    const y = caixa.bottom + 6 + 160 > window.innerHeight ? Math.max(8, caixa.top - 6 - 160) : caixa.bottom + 6;
    setMenu({ contrato, x, y });
  }

  function escolherSegmento(valor: SegmentoDeContratos) {
    setSegmento(valor);
    setPagina(1);
    setSeletorAberto(false);
  }

  const empresaSelecionada = filtros.companyId ? EMPRESAS_POR_ID[filtros.companyId].nome : "Todas as empresas";
  const rotuloDoSegmento = SEGMENTOS.find((s) => s.valor === segmento)!;
  const IconeDoSegmento = rotuloDoSegmento.icone;

  return (
    <EntradaDeTela className={estilos.pagina} coreografia="tela">
      <header className={estilos.cabecalho}>
        <div className={estilos.titulos}>
          <h1 className={estilos.titulo}><Mascara>Contratos</Mascara></h1>
          <p className={estilos.subtitulo}><Mascara>Acompanhe assinaturas e vigência.</Mascara></p>
        </div>
        <div className={`${estilos.acoes} plg-item-topo`}>
          <label className={estilos.busca}>
            <Search size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar contrato, cliente ou código"
              placeholder={telaPequena ? "Buscar contrato…" : "Buscar contrato, cliente ou código…"}
              maxLength={150}
              value={busca}
              onChange={(evento) => { setBusca(evento.target.value); setPagina(1); }}
            />
          </label>
          <button type="button" className={estilos.novo} onClick={() => setCriando(true)}>
            <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
            Novo contrato
          </button>
        </div>
      </header>

      {criando ? (
        <NovoContratoModal
          aoFechar={() => setCriando(false)}
          aoCriar={() => { setCriando(false); router.refresh(); }}
        />
      ) : null}

      <div className={`${estilos.navegacao} plg-item-topo`}>
        <div className={estilos.resumo}>
          <span className={estilos.total}>{contagem.total} {contagem.total === 1 ? "contrato" : "contratos"}</span>
          <span className={estilos.soma}>
            {contagem.vigentes} {contagem.vigentes === 1 ? "vigente" : "vigentes"} · {contagem.pendentes} {contagem.pendentes === 1 ? "pendente" : "pendentes"}
          </span>
        </div>
        <div className={estilos.direita}>
          <div className={estilos.segmentos} role="group" aria-label="Situação dos contratos">
            {SEGMENTOS.map(({ valor, rotulo, icone: Icone }) => (
              <button key={valor} type="button" className={estilos.segmento} aria-pressed={segmento === valor} onClick={() => escolherSegmento(valor)}>
                <Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                {rotulo}
              </button>
            ))}
          </div>
          <div className={`${estilos.seletor} ${estilos.segmentosMobile}`} ref={seletorRef}>
            <button type="button" className={estilos.gatilho} aria-haspopup="listbox" aria-expanded={seletorAberto} aria-label={`Situação: ${rotuloDoSegmento.rotulo}`} onClick={() => setSeletorAberto((aberto) => !aberto)}>
              <IconeDoSegmento size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" style={{ color: "#007c5f" }} />
              <span style={{ flex: 1, textAlign: "left" }}>{rotuloDoSegmento.rotulo}</span>
              <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            </button>
            {seletorAberto ? (
              <div className={estilos.listaDoSeletor} role="listbox" aria-label="Situação dos contratos">
                {SEGMENTOS.map(({ valor, rotulo, icone: Icone }) => (
                  <button key={valor} type="button" role="option" aria-selected={segmento === valor} aria-checked={segmento === valor} className={estilos.menuItem} onClick={() => escolherSegmento(valor)}>
                    <Icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                    {rotulo}
                    {segmento === valor ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" style={{ marginLeft: "auto" }} /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <button type="button" className={`${estilos.gatilho} ${estilos.empresa}`} aria-haspopup="dialog" aria-label={`Filtros de contratos. Empresa: ${empresaSelecionada}`} onClick={() => setFiltrando(true)}>
            <span className={estilos.ponto} aria-hidden="true" />
            <span>Empresa</span>
            <span className={`${estilos.complemento} ${estilos.somenteDesktop}`}>· {empresaSelecionada}</span>
            <ChevronDown size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" style={{ marginLeft: "auto" }} />
          </button>
        </div>
      </div>

      {semDocumento ? (
        <div className={estilos.avisoCondicional} role="alert">
          <span>O documento do contrato ainda não está disponível para baixar.</span>
          <button type="button" onClick={() => setSemDocumento(false)}>Fechar</button>
        </div>
      ) : null}

      <section className={`${estilos.tabela} plg-cartao`} role="table" aria-label="Contratos">
        <div className={estilos.colunas} role="row">
          <span role="columnheader">Contrato</span>
          <span role="columnheader">Cliente</span>
          <span role="columnheader">Valor</span>
          <span role="columnheader">Assinatura</span>
          <span role="columnheader">Estado</span>
          <span role="columnheader" className="sr-only">Ações</span>
        </div>
        {daPagina.map((contrato) => (
          <div key={contrato.id} className={`${estilos.linha} plg-item`} role="row">
            <div className={estilos.celulaContrato} role="cell">
              <span className={estilos.avatar} aria-hidden="true"><FileText size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <div className={estilos.textos}>
                <Link href={`/comercial/contratos/${contrato.id}`} className={estilos.nome}>{contrato.title || "—"}</Link>
                <span className={estilos.detalhe}>
                  {contrato.code}<span className={estilos.somenteMobile}> · {contrato.clientName}</span>
                </span>
                <span className={`${estilos.valorMobile} ${estilos.somenteMobile}`}>{valorDoContrato(contrato)}</span>
              </div>
            </div>
            <div className={`${estilos.celulaCentro} ${estilos.cliente}`} role="cell"><span>{contrato.clientName}</span></div>
            <div className={`${estilos.celulaCentro} ${estilos.valor}`} role="cell"><span>{valorDoContrato(contrato)}</span></div>
            <div className={`${estilos.celulaCentro} ${estilos.assinatura}`} role="cell"><span>{dataCurta(contrato.signedAt)}</span></div>
            <div className={estilos.celulaEstado} role="cell"><Selo status={contrato.status} /></div>
            <div className={estilos.celulaAcoes} role="cell">
              <Link href={`/comercial/contratos/${contrato.id}`} className={`${estilos.botaoIcone} ${estilos.somenteDesktop}`} aria-label={`Ver contrato de ${contrato.clientName}`} title="Ver contrato">
                <Eye {...ICONE} />
              </Link>
              <button type="button" className={`${estilos.botaoIcone} ${estilos.somenteDesktop}`} aria-label={`Baixar contrato de ${contrato.clientName}`} title="Baixar contrato" onClick={() => setSemDocumento(true)}>
                <Download {...ICONE} />
              </button>
              <button type="button" className={`${estilos.botaoIcone} ${estilos.botaoPerigo} ${estilos.somenteDesktop}`} aria-label={`Excluir contrato de ${contrato.clientName}`} title="Excluir contrato" onClick={() => setExcluindo(contrato)}>
                <Trash2 {...ICONE} />
              </button>
              <button type="button" className={`${estilos.botaoIcone} ${estilos.somenteMobile}`} data-menu-contrato="" aria-haspopup="menu" aria-label={`Mais ações do contrato de ${contrato.clientName}`} aria-expanded={menu?.contrato.id === contrato.id} onClick={(evento) => (menu?.contrato.id === contrato.id ? setMenu(null) : abrirMenu(contrato, evento.currentTarget))}>
                <Ellipsis size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
        {visiveis.length === 0 ? (
          <div className={estilos.vazio} role="status">
            <span className={estilos.vazioIcone} aria-hidden="true"><FileText size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <h2>{filtrado ? "Nenhum contrato encontrado" : "Nenhum contrato ainda"}</h2>
            <p>{filtrado ? "Ajuste a busca ou os filtros para ver outros contratos." : "Os contratos criados aparecem aqui."}</p>
          </div>
        ) : null}
      </section>

      {visiveis.length > 0 ? (
        <nav className={`${estilos.paginacao} plg-item`} aria-label="Paginação dos contratos">
          <span className={estilos.paginacaoInfo} role="status">Mostrando {inicio + 1}–{inicio + daPagina.length} de {visiveis.length}</span>
          <div className={estilos.paginas}>
            <button type="button" className={estilos.passo} aria-label="Página anterior" disabled={paginaAtual === 1} onClick={() => setPagina(paginaAtual - 1)}>
              <ChevronLeft size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            </button>
            <span className={estilos.paginaAtual}>{paginaAtual} de {totalPaginas}</span>
            <button type="button" className={estilos.passo} aria-label="Próxima página" disabled={paginaAtual === totalPaginas} onClick={() => setPagina(paginaAtual + 1)}>
              <ChevronRight size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            </button>
          </div>
        </nav>
      ) : null}

      {menu ? (
        <div className={estilos.menu} data-menu-contrato="" role="menu" aria-label={`Ações do contrato de ${menu.contrato.clientName}`} style={{ left: menu.x, top: menu.y }}>
          <Link role="menuitem" href={`/comercial/contratos/${menu.contrato.id}`} className={estilos.menuItem} onClick={() => setMenu(null)}>
            <Eye size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Ver contrato
          </Link>
          <button type="button" role="menuitem" className={estilos.menuItem} onClick={() => { setEncerrando(menu.contrato); setMenu(null); }}>
            <CircleCheck size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Encerrar contrato
          </button>
          <button type="button" role="menuitem" className={estilos.menuItem} onClick={() => { setSemDocumento(true); setMenu(null); }}>
            <Download size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Baixar contrato
          </button>
          <span className={estilos.menuDivisor} role="separator" />
          <button type="button" role="menuitem" className={`${estilos.menuItem} ${estilos.menuPerigo}`} onClick={() => { setExcluindo(menu.contrato); setMenu(null); }}>
            <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            Excluir contrato
          </button>
        </div>
      ) : null}

      {filtrando ? (
        <FiltrosDeContratos
          responsaveis={responsaveis}
          valores={filtros}
          aoAplicar={(novos) => { setFiltros(novos); setPagina(1); setFiltrando(false); }}
          aoFechar={() => setFiltrando(false)}
        />
      ) : null}

      {excluindo ? <ExcluirContrato contrato={excluindo} aoVoltar={() => setExcluindo(null)} aoExcluir={() => { setExcluindo(null); router.refresh(); }} /> : null}

      {encerrando ? (
        <EncerrarContrato
          contrato={encerrando}
          aoVoltar={() => setEncerrando(null)}
          aoEncerrar={() => { setEncerrando(null); router.refresh(); }}
        />
      ) : null}
    </EntradaDeTela>
  );
}
