"use client";

import type { FormatoDeExportacaoDoCentro } from "@plugga/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";

import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import estilos from "./aba-de-contas.module.css";
import { baixarPorPost } from "./baixar-do-projeto";
import { BarraDeExportacao } from "./barra-de-exportacao";
import { contagemDeEntradas, contagemDeSaidas, diaLegivel, paraCentavos, reais, somaDaSelecao, type SituacaoDaLinha } from "./detalhes-do-projeto";
import { AcoesDaLinha, BotaoDeSelecionar, CaixaDeMarcar, CartaoDaLista, IconeDaLinha, ListaVazia, Selo, TextoDaLinha } from "./pecas-da-lista";
import pecas from "./pecas-da-lista.module.css";

export type LinhaDeConta = {
  id: string;
  titulo: string;
  apoio: string;
  apoioNoCelular: string;
  vencimento: string;
  /** Decimal da API ("32000.00"). */
  valor: string;
  situacao: SituacaoDaLinha;
  itens: ItemDoMenu[];
  /** Nulo sem acesso ao lançamento (a API recusaria). */
  aoVer?: (() => void) | undefined;
};

export type AvisoDaAba = { texto: string; tom: "ok" | "erro" };

/**
 * As abas Entradas e Saídas (Figma 06F, 06G e 06J): a faixa com o total e os riscos, a lista com o selo de situação, o olho e o menu "…"
 * de cada linha e a seleção (botão do título → caixas de marcar → barra "Exportar contas ▾ | PDF ▾ | Aplicar"). Quem monta as linhas e os
 * menus é a janela; esta peça cuida da seleção e da exportação (`POST /financeiro/centro-de-custo/:id/exportar-contas`).
 */
export function AbaDeContas({ lado, faixa, linhas, projetoId, container, destaque, aoAvisar }: {
  lado: "entrada" | "saida";
  faixa: ReactNode;
  linhas: readonly LinhaDeConta[];
  projetoId: string;
  container: HTMLElement | null;
  /** A linha a realçar (e rolar até ela), quando a pessoa chega por "Ver conta em Saídas". */
  destaque?: string | null;
  aoAvisar: (aviso: AvisoDaAba) => void;
}) {
  const entrada = lado === "entrada";
  const [selecionando, setSelecionando] = useState(false);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [exportando, setExportando] = useState(false);
  const linhaDoDestaque = useRef<HTMLDivElement | null>(null);

  const idsDaLista = useMemo(() => linhas.map((l) => l.id), [linhas]);
  // A lista muda (recarregou, cancelou uma conta): a seleção fica só com o que ainda está nela.
  useEffect(() => { setMarcadas((atual) => { const ficam = atual.filter((id) => idsDaLista.includes(id)); return ficam.length === atual.length ? atual : ficam; }); }, [idsDaLista]);
  useEffect(() => { if (destaque) linhaDoDestaque.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [destaque]);

  const todas = linhas.length > 0 && marcadas.length === linhas.length;
  const alternar = (id: string) => setMarcadas((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const sair = () => { setSelecionando(false); setMarcadas([]); };

  function aoClicarNaLinha(evento: MouseEvent, id: string) {
    if (!selecionando) return;
    if ((evento.target as HTMLElement).closest("button, a, label, input, [role='menu']")) return;
    alternar(id);
  }

  async function exportar(formato: FormatoDeExportacaoDoCentro) {
    if (exportando || marcadas.length === 0) return;
    setExportando(true);
    const problema = await baixarPorPost(`/api/financeiro/centro-de-custo/${encodeURIComponent(projetoId)}/exportar-contas`, { aba: entrada ? "entradas" : "saidas", ids: marcadas, formato }, `${entrada ? "entradas" : "saidas"}-do-projeto.${formato}`);
    setExportando(false);
    aoAvisar(problema
      ? { texto: problema, tom: "erro" }
      : { texto: `${marcadas.length} ${marcadas.length === 1 ? "conta exportada" : "contas exportadas"} em ${formato.toUpperCase()}.`, tom: "ok" });
  }

  const barra = selecionando && marcadas.length > 0;
  const titulo = entrada ? contagemDeEntradas(linhas.length) : contagemDeSaidas(linhas.length);
  const Icone = entrada ? ArrowDown : ArrowUp;
  const tom = entrada ? "entrada" : "saida";
  const rotuloDaColuna = entrada ? "Entrada" : "Saída";

  return <div className={estilos.aba}>
    {faixa}
    <CartaoDaLista titulo={titulo} rotulo={entrada ? "Entradas do projeto" : "Saídas do projeto"} acao={linhas.length > 0 ? <BotaoDeSelecionar ativo={selecionando} aoAlternar={() => (selecionando ? sair() : setSelecionando(true))} /> : undefined}>
      {linhas.length === 0
        ? <ListaVazia titulo={entrada ? "Nenhuma entrada neste projeto" : "Nenhuma saída neste projeto"} texto={entrada ? "As cobranças e os recebimentos do projeto aparecem aqui. Use Novo lançamento para criar a primeira." : "As contas a pagar do projeto aparecem aqui. Use Novo lançamento para criar a primeira."} />
        : <>
          <div className={`${pecas.cabecalho} ${estilos.cabecalho}`} data-selecionando={selecionando ? "true" : undefined}>
            <span className={estilos.primeiraDoCabecalho}>
              {selecionando ? <CaixaDeMarcar marcado={todas} parcial={marcadas.length > 0} rotulo={todas ? "Desmarcar todas" : "Marcar todas"} aoMudar={() => setMarcadas(todas ? [] : [...idsDaLista])} /> : null}
              <span className={estilos.rotuloDaColuna}>{selecionando ? <><span className={pecas.soCelular}>Selecionar todos</span><span className={pecas.soDesktop}>{rotuloDaColuna}</span></> : rotuloDaColuna}</span>
            </span>
            <span className={`${pecas.centro} ${estilos.colunaDeDesktop}`}>Vencimento</span>
            <span className={`${pecas.centro} ${estilos.colunaDeDesktop}`}>Situação</span>
            <span className={`${pecas.direita} ${estilos.colunaDeDesktop}`}>Valor</span>
            <span className={`${pecas.centro} ${estilos.colunaDeDesktop}`}>Ações</span>
          </div>
          {linhas.map((l) => {
            const marcada = marcadas.includes(l.id);
            const aqui = destaque === l.id;
            return <div key={l.id} ref={aqui ? linhaDoDestaque : undefined} className={`${pecas.linha} ${estilos.linha}`} data-marcada={marcada ? "true" : undefined} data-destaque={aqui ? "true" : undefined}
              onClick={(e) => aoClicarNaLinha(e, l.id)}>
              <span className={`${pecas.primeira} ${estilos.nome}`}>
                {selecionando ? <CaixaDeMarcar marcado={marcada} rotulo={`Marcar ${l.titulo}`} aoMudar={() => alternar(l.id)} /> : null}
                <IconeDaLinha icone={Icone} tom={tom} />
                <TextoDaLinha titulo={l.titulo} apoio={l.apoio} apoioNoCelular={l.apoioNoCelular} />
              </span>
              <span className={`${pecas.data} ${pecas.centro} ${estilos.vencimento}`}>{diaLegivel(l.vencimento)}</span>
              <span className={`${pecas.celula} ${estilos.situacao}`}><Selo tom={l.situacao.tom} rotulo={l.situacao.rotulo} /></span>
              <span className={`${pecas.valor} ${pecas.direita} ${estilos.valor}`}>{reais(paraCentavos(l.valor))}</span>
              <span className={`${pecas.celula} ${estilos.acoes}`}><AcoesDaLinha nome={l.titulo} rotuloDoVer="Ver detalhes" aoVer={l.aoVer} itens={l.itens} container={container} /></span>
            </div>;
          })}
        </>}
    </CartaoDaLista>
    {barra ? <div className={estilos.reserva} aria-hidden="true" /> : null}
    {barra
      ? <BarraDeExportacao quantidade={marcadas.length} soma={somaDaSelecao(linhas, marcadas)} exportando={exportando} container={container} aoLimpar={sair} aoAplicar={(f) => void exportar(f)} />
      : null}
  </div>;
}
