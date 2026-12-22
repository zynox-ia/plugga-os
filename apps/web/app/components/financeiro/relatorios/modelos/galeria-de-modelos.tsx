"use client";

import { obterModeloDoRelatorio, type ModeloDeRelatorio, type RelatorioSalvo } from "@plugga/shared";
import { ArrowLeft, ArrowRight, Building2, Calendar, Ellipsis, FolderOpen, Pencil, Plus, Trash2, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { podeMexerNoRelatorio, nomeDoAutor } from "../../../../lib/relatorios";
import { etiquetasDoModelo, TIPOS_DE_RELATORIO, type EtiquetaDoModelo } from "../../../../lib/relatorios-novo";
import { MenuDeAcoes, type ItemDoMenu } from "../../../clientes/base/menu-de-acoes";
import { ICONE_DO_TIPO } from "../novo/icones-dos-tipos";
import { NovoRelatorioJanela } from "../novo/novo-relatorio-janela";
import estilos from "./galeria-de-modelos.module.css";
import { ExcluirModeloPopup } from "./excluir-modelo-popup";
import { MiniaturaDoModelo } from "./miniatura-do-modelo";
import { NovoModeloJanela } from "./novo-modelo-janela";
import { UsarModeloJanela } from "./usar-modelo-janela";

const ROTA_DOS_RELATORIOS = "/financeiro/relatorios";
const ICONE_DA_ETIQUETA: Record<EtiquetaDoModelo["tipo"], LucideIcon> = { periodo: Calendar, empresa: Building2, filtro: FolderOpen };
const stroke = { strokeWidth: 1.3, absoluteStrokeWidth: true } as const;

type Aviso = { texto: string; verRelatorios: boolean };

/**
 * Modelos (Figma 07L): "Da equipe" (os modelos salvos, cada um com o desenho do tipo, o período, a empresa, o autor, "Usar modelo" e o
 * menu "…") e "Do Financeiro" (os 8 tipos de fábrica, que abrem o Novo relatório já no passo 2). Quem cria, edita e exclui o modelo da
 * equipe é o autor ou a gerência do Financeiro. Os tipos de fábrica são regra do produto; o que vira filtro (categorias, clientes,
 * centros de custo…) vem do cadastro, nas janelas.
 */
export function GaleriaDeModelos({ modelos, usuarioId, gerencia }: { modelos: readonly RelatorioSalvo[]; usuarioId: string; gerencia: boolean }) {
  const router = useRouter();
  const [usando, setUsando] = useState<RelatorioSalvo | null>(null);
  const [deFabrica, setDeFabrica] = useState<ModeloDeRelatorio | null>(null);
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<RelatorioSalvo | null>(null);
  const [excluindo, setExcluindo] = useState<RelatorioSalvo | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 10_000); return () => clearTimeout(t); }, [aviso]);

  const podeMexer = (modelo: RelatorioSalvo) => podeMexerNoRelatorio(modelo, { usuarioId, gerencia });
  /** Mexeu nos modelos: a lista é lida de novo e o aviso aparece. */
  const mexeu = (texto: string) => { setAviso({ texto, verRelatorios: false }); router.refresh(); };
  /** Gerou um relatório: o aviso leva à lista de relatórios. */
  const gerou = (texto: string) => setAviso({ texto, verRelatorios: true });

  const menuDe = (modelo: RelatorioSalvo): ItemDoMenu[] => [
    { rotulo: "Usar modelo", icone: ArrowRight, aoEscolher: () => setUsando(modelo) },
    ...(podeMexer(modelo) ? [
      { rotulo: "Editar", icone: Pencil, aoEscolher: () => setEditando(modelo) },
      { rotulo: "Excluir modelo", icone: Trash2, perigo: true, divisorAntes: true, aoEscolher: () => setExcluindo(modelo) },
    ] : []),
  ];

  return <div className={estilos.pagina}>
    <header className={estilos.cabecalho}>
      <div className={estilos.titulos}>
        <h1>Modelos</h1>
        <p>Comece um relatório com tudo já escolhido.</p>
      </div>
      <div className={estilos.acoes}>
        <Link href={ROTA_DOS_RELATORIOS} className={estilos.secundario}><ArrowLeft size={16} {...stroke} aria-hidden="true" />Relatórios</Link>
        <button type="button" className={estilos.primario} onClick={() => setCriando(true)}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo modelo</button>
      </div>
    </header>

    {aviso ? <div className={estilos.aviso} role="status"><span>{aviso.texto}</span>
      {aviso.verRelatorios ? <Link href={ROTA_DOS_RELATORIOS}>Ver em Relatórios</Link> : null}</div> : null}

    <section aria-labelledby="modelos-da-equipe" className={estilos.secao}>
      <div className={estilos.tituloDaSecao}>
        <h2 id="modelos-da-equipe">Da equipe</h2><span>{modelos.length === 1 ? "1 modelo" : `${modelos.length} modelos`}</span>
      </div>
      {modelos.length ? <ul className={estilos.cartoes}>
        {modelos.map((modelo) => {
          const itens = menuDe(modelo);
          const Icone = ICONE_DO_TIPO[modelo.modelo];
          return <li key={modelo.id} className={estilos.cartao}>
            <div className={estilos.miniatura}><MiniaturaDoModelo modelo={modelo.modelo} /></div>
            <div className={estilos.corpo}>
              <h3>{modelo.nome}</h3>
              <p className={estilos.tipo}><Icone size={14} {...stroke} aria-hidden="true" /><span>{obterModeloDoRelatorio(modelo.modelo).nome}</span></p>
              <div className={estilos.etiquetas}>
                {etiquetasDoModelo(modelo).map((etiqueta) => {
                  const IconeDaEtiqueta = ICONE_DA_ETIQUETA[etiqueta.tipo];
                  return <span key={etiqueta.tipo} className={estilos.etiqueta}><IconeDaEtiqueta size={14} {...stroke} aria-hidden="true" /><span>{etiqueta.texto}</span></span>;
                })}
              </div>
              <div className={estilos.rodape}>
                <span className={estilos.autor} title={`Criado por ${nomeDoAutor(modelo.autor)}`}><UserRound size={14} {...stroke} aria-hidden="true" /><span>{nomeDoAutor(modelo.autor)}</span></span>
                <button type="button" className={estilos.usar} aria-label={`Usar o modelo ${modelo.nome}`} onClick={() => setUsando(modelo)}>Usar modelo<ArrowRight size={14} {...stroke} aria-hidden="true" /></button>
                {itens.length > 1 ? <MenuDeAcoes rotulo={`Ações do modelo ${modelo.nome}`} itens={itens}
                  gatilho={<button type="button" className={estilos.mais} aria-label={`Mais ações do modelo ${modelo.nome}`}><Ellipsis size={18} {...stroke} aria-hidden="true" /></button>} /> : <span className={estilos.maisVazio} aria-hidden="true" />}
              </div>
            </div>
          </li>;
        })}
      </ul> : <p className={estilos.vazio}>Nenhum modelo da equipe ainda. Os modelos que a equipe criar aparecem aqui.</p>}
    </section>

    <section aria-labelledby="modelos-do-financeiro" className={estilos.secao}>
      <div className={estilos.tituloDaSecao}>
        <h2 id="modelos-do-financeiro">Do Financeiro</h2><span>{TIPOS_DE_RELATORIO.length} modelos prontos</span>
      </div>
      <ul className={estilos.prontos}>
        {TIPOS_DE_RELATORIO.map((tipo) => {
          const Icone = ICONE_DO_TIPO[tipo.id];
          return <li key={tipo.id}>
            <button type="button" className={estilos.pronto} onClick={() => setDeFabrica(tipo.id)}>
              <span className={estilos.prontoIcone} aria-hidden="true"><Icone size={18} {...stroke} /></span>
              <span className={estilos.prontoTexto}><strong>{tipo.nome}</strong><small>{tipo.apoio}</small></span>
              <ArrowRight className={estilos.prontoSeta} size={16} {...stroke} aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
    </section>

    {usando ? <UsarModeloJanela key={usando.id} modelo={usando} aoFechar={() => setUsando(null)} aoConcluido={gerou} /> : null}
    {deFabrica ? <NovoRelatorioJanela key={deFabrica} modeloInicial={deFabrica} aoFechar={() => setDeFabrica(null)} aoConcluido={gerou} /> : null}
    {criando ? <NovoModeloJanela aoFechar={() => setCriando(false)} aoConcluido={mexeu} /> : null}
    {editando ? <NovoModeloJanela key={editando.id} modelo={editando} aoFechar={() => setEditando(null)} aoConcluido={mexeu} /> : null}
    {excluindo ? <ExcluirModeloPopup modelo={excluindo} aoFechar={() => setExcluindo(null)} aoConcluido={mexeu} /> : null}
  </div>;
}
