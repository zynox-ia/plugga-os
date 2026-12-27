"use client";

import type { HistoricoDeCotacoesResposta } from "@plugga/shared";
import { ArrowUpRight, Banknote } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { diaCurto, hojeEmManaus, hrefDeCompras, numeroDoPedido } from "../../../lib/compras";
import { resultadoNaFicha, ROTULO_DO_RESULTADO_RECENTE, textoDoPrazo } from "../../../lib/fornecedores-tela";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./janela-detalhes.module.css";
import { Quadradinhos } from "./pecas";

const INICIAIS = 5;

/** Cotações (Figma 02H): o placar e a tabela; o atalho do pedido só aparece para quem abre Compras. */
export function AbaCotacoes({ historico, podeAbrirCompras }: { historico: HistoricoDeCotacoesResposta | null; podeAbrirCompras: boolean }) {
  const [todas, setTodas] = useState(false);
  if (!historico) return <p role="status" className={estilos.apoio}>Não foi possível carregar as cotações agora.</p>;
  if (!historico.total) return <div className={estilos.vazio} role="status">
    <span aria-hidden="true"><Banknote size={20} {...ICONE} /></span>
    <strong>Nenhuma cotação com este fornecedor ainda.</strong>
  </div>;

  const resultados = historico.itens.map(resultadoNaFicha);
  const vitorias = resultados.filter((r) => r === "venceu").length;
  const visiveis = todas ? historico.itens : historico.itens.slice(0, INICIAIS);

  return <>
    <section className={`${estilos.cartao} ${estilos.placar}`} aria-label="Placar das cotações">
      <div>
        <p className={estilos.apoio}>Venceu</p>
        <strong className={estilos.grande}>{vitorias} de {historico.itens.length}</strong>
      </div>
      <div>
        <Quadradinhos resultados={resultados} tamanho="ficha" />
        {resultados.length >= 3 ? <p className={estilos.extremos}><span>mais recente</span><span>mais antiga</span></p> : null}
      </div>
    </section>

    <section className={estilos.tabela} aria-label="Histórico de cotações">
      <h3>{historico.total === 1 ? "1 cotação" : `${historico.total} cotações`}</h3>
      <table data-sem-link={podeAbrirCompras ? undefined : "true"}>
        <thead>
          <tr><th scope="col">Pedido</th><th scope="col">Data</th><th scope="col">Entrega</th><th scope="col">Resultado</th><th scope="col">Valor</th>{podeAbrirCompras ? <th scope="col">Ações</th> : null}</tr>
        </thead>
        <tbody>
          {visiveis.map((c) => {
            const resultado = resultadoNaFicha(c);
            const numero = numeroDoPedido(c.pedido.numero);
            const data = diaCurto(hojeEmManaus(new Date(c.data)));
            return <tr key={c.id}>
              <td className={estilos.celPedido}><b>{c.pedido.titulo}</b><small>{numero}<span> · {data}</span></small></td>
              <td className={estilos.celData}>{data}</td>
              <td className={estilos.celEntrega}>{textoDoPrazo(c.prazoEntregaDias) ?? "-"}</td>
              <td className={estilos.celResultado}><span data-resultado={resultado}>{ROTULO_DO_RESULTADO_RECENTE[resultado]}</span></td>
              <td className={estilos.celValor}>{dinheiro(c.valorTotal)}</td>
              {podeAbrirCompras ? <td className={estilos.celAcoes}>
                <Link href={hrefDeCompras({ visao: "lista", situacao: "todos" }, c.pedido.id)} aria-label={`Abrir o pedido ${numero}`} title={`Abrir o pedido ${numero}`}><ArrowUpRight size={16} {...ICONE} /></Link>
              </td> : null}
            </tr>;
          })}
        </tbody>
      </table>
      {historico.total > INICIAIS ? <footer>
        <span>Mostrando {visiveis.length} de {historico.total}</span>
        {historico.itens.length > INICIAIS ? <button type="button" aria-expanded={todas} onClick={() => setTodas((v) => !v)}>{todas ? "Ver menos" : "Ver todas"}</button> : null}
      </footer> : null}
    </section>
  </>;
}
