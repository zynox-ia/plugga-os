"use client";

import { rotulosDoTipoDeMovimentacao, type ListarMovimentacoesResposta, type Movimentacao, type TipoDeMovimentacao } from "@plugga/shared";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, History, List, Lock, SlidersHorizontal, Undo2, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { enviar } from "../../../lib/clientes";
import { diaCurto } from "../../../lib/compras";
import { consultaDeMovimentacoes, diaPorExtenso, primeiroNome, qtdComSinal, type FiltrosDeEstoque } from "../../../lib/estoque";
import { juntarHistorico, ladoDaMovimentacao, textoDaMovimentacao } from "../../../lib/estoque-tela";
import { horaDaPessoa } from "../../../lib/fuso";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./movimentacoes.module.css";

const TIPOS: { valor: TipoDeMovimentacao | undefined; rotulo: string; icone: LucideIcon }[] = [
  { valor: undefined, rotulo: "Todas", icone: List },
  { valor: "entrada", rotulo: "Entradas", icone: ArrowDown },
  { valor: "saida", rotulo: "Saídas", icone: ArrowUp },
  { valor: "reserva", rotulo: "Reservas", icone: Lock },
  { valor: "ajuste", rotulo: "Ajustes", icone: SlidersHorizontal },
];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
export const iconeDaMovimentacao = (m: Movimentacao): LucideIcon => (m.origem === "devolucao" ? ArrowLeft : { entrada: ArrowDown, saida: ArrowUp, ajuste: SlidersHorizontal, reserva: Lock, liberacao: Undo2 }[m.tipo]);

function periodoEmTexto(f: FiltrosDeEstoque): string {
  if (f.intervalo) return `de ${diaCurto(f.intervalo.de)} a ${diaCurto(f.intervalo.ate)}`;
  return f.periodo === "7" ? "últimos 7 dias" : f.periodo === "mes" ? "este mês" : "últimos 30 dias";
}

/** O primeiro dia do período mostrado, para pedir o que passou do limite de uma consulta. */
function inicioDoPeriodo(f: FiltrosDeEstoque, hoje: string): string {
  if (f.intervalo) return f.intervalo.de;
  if (f.periodo === "mes") return `${hoje.slice(0, 8)}01`;
  return new Date(Date.parse(`${hoje}T12:00:00Z`) - (f.periodo === "7" ? 6 : 29) * 86_400_000).toISOString().slice(0, 10);
}

/** Movimentações (Figma 03C): por dia, o que entrou de um lado e o que saiu ou ficou reservado do outro. */
export function Movimentacoes({ dados, filtros, hoje, limpar, aoMudarTipo, aoAbrir }: {
  dados: ListarMovimentacoesResposta;
  filtros: FiltrosDeEstoque;
  hoje: string;
  /** "Limpar filtro", quando um filtro do endereço está ligado. */
  limpar: ReactNode;
  aoMudarTipo: (tipo: TipoDeMovimentacao | undefined) => void;
  aoAbrir: (m: Movimentacao) => void;
}) {
  const [limite, setLimite] = useState(10);
  const [antigas, setAntigas] = useState<Movimentacao[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const carregadas = juntarHistorico(dados.dias.flatMap((d) => d.movimentacoes), antigas);
  const visiveis = carregadas.slice(0, limite);
  const resto = dados.total - visiveis.length;
  const dias = [...new Set(visiveis.map((m) => m.data))].map((dia) => ({ dia, movimentacoes: visiveis.filter((m) => m.data === dia) }));

  async function verMais() {
    setFalha(null);
    if (limite < carregadas.length) { setLimite(limite + 20); return; }
    // Passou do que uma consulta traz: pede o período daquele dia para trás.
    const consulta = { ...consultaDeMovimentacoes(filtros), periodo: undefined, de: inicioDoPeriodo(filtros, hoje), ate: carregadas.at(-1)!.data };
    setBuscando(true);
    const r = await enviar<ListarMovimentacoesResposta>(`/api/suprimentos/estoque/movimentacoes?${new URLSearchParams(Object.entries(consulta).filter((e): e is [string, string] => Boolean(e[1])))}`, "GET");
    setBuscando(false);
    if (!r.ok) { setFalha(`Não foi possível carregar mais: ${r.erro.mensagem}`); return; }
    setAntigas(juntarHistorico(antigas, r.dados.dias.flatMap((d) => d.movimentacoes)));
    setLimite(limite + 20);
  }

  return <section className={estilos.quadro} aria-label="Movimentações">
    <div className={estilos.topo}>
      <div className={estilos.contagem} role="status">
        <h2>{dados.total === 1 ? "1 movimentação" : `${dados.total} movimentações`}</h2>
        <span>{periodoEmTexto(filtros)}</span>
        {limpar}
      </div>
      <div className={estilos.seletor} role="group" aria-label="Tipo">
        {TIPOS.map((t) => <button key={t.rotulo} type="button" aria-label={t.rotulo} aria-pressed={filtros.tipo === t.valor} onClick={() => aoMudarTipo(t.valor)}>
          <t.icone size={15} {...ICONE} /><span>{t.rotulo}</span>
        </button>)}
      </div>
    </div>

    {dias.length === 0 ? <div className={estilos.nada} role="status">
      <span aria-hidden="true"><History size={20} {...ICONE} /></span>
      <strong>Nenhuma movimentação encontrada</strong>
    </div> : <>
      <div className={estilos.lados} aria-hidden="true">
        <span><ArrowDown size={15} {...ICONE} />O que entrou</span>
        <span><ArrowUp size={15} {...ICONE} />O que saiu ou ficou reservado</span>
      </div>
      <div className={estilos.linhaDoTempo}>
        {dias.map(({ dia, movimentacoes }) => {
          const data = new Date(`${dia}T12:00:00Z`);
          const semana = SEMANA[data.getUTCDay()]!;
          const curto = diaCurto(dia);
          const eHoje = dia === hoje;
          // Só com todos os tipos na tela um lado vazio quer dizer que nada aconteceu.
          const vazios = filtros.tipo ? [] : (["entrou", "saiu"] as const).filter((l) => !movimentacoes.some((m) => ladoDaMovimentacao(m) === l));
          return <section key={dia} className={estilos.dia} aria-label={diaPorExtenso(dia)}>
            <h3 data-hoje={eHoje ? "true" : undefined}>
              <span className={estilos.noComputador}><b>{data.getUTCDate()}</b><small>{eHoje ? "hoje" : dia.slice(0, 7) === hoje.slice(0, 7) ? semana : curto.split(" ")[1]}</small></span>
              <span className={estilos.noCelular}>{eHoje ? "Hoje" : semana.charAt(0).toUpperCase() + semana.slice(1)}, {curto.replace(" ", " de ")}</span>
            </h3>
            <ul>
              {vazios.map((l) => <li key={l} data-lado={l} className={estilos.vazio} aria-hidden="true">{l === "entrou" ? "Nada entrou" : "Nada saiu"}</li>)}
              {movimentacoes.map((m) => {
                const Icone = iconeDaMovimentacao(m);
                const tipo = rotulosDoTipoDeMovimentacao[m.tipo];
                return <li key={m.id} data-lado={ladoDaMovimentacao(m)}>
                  <button type="button" data-tipo={m.tipo} data-devolucao={m.origem === "devolucao" ? "true" : undefined} onClick={() => aoAbrir(m)} aria-label={`${tipo} de ${m.item.nome}, ${qtdComSinal(m)}, ${diaPorExtenso(m.data)}. Ver detalhes`}>
                    <i aria-hidden="true"><Icone size={16} {...ICONE} /></i>
                    <span><strong>{m.item.nome}</strong><small>{textoDaMovimentacao(m)}</small></span>
                    <span><b>{qtdComSinal(m)}</b><small><span>{primeiroNome(m.registradaPor?.nome)} · </span>{horaDaPessoa(m.registradaEm)}</small></span>
                  </button>
                </li>;
              })}
            </ul>
          </section>;
        })}
      </div>
    </>}
    {falha ? <p role="alert" className={estilos.falha}>{falha}</p> : null}
    {resto > 0 && dias.length ? <button type="button" className={estilos.mais} disabled={buscando} onClick={() => void verMais()}><ChevronDown size={16} {...ICONE} />{buscando ? "Carregando…" : `Ver mais ${resto}`}</button> : null}
  </section>;
}
