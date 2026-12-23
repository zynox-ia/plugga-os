"use client";

import type { ClientListItem } from "@plugga/shared";
import { Eye, Mail, Users } from "lucide-react";

import { ROTULO_TIPO_DE_CADASTRO } from "../../lib/clientes";
import { AvatarDoCliente, ResponsavelDoCliente, ROTULO_TIPO_DE_CLIENTE, localDoCliente, SeloDeSituacao } from "./dados-do-cliente";
import { contatoPrincipalDoCliente, ordenarClientes, type OrdemDaLista } from "./lista-clientes";
import { PaginacaoDeClientes } from "./paginacao-clientes";
import { ResumoDeClientes, type SituacaoFiltrada } from "./resumo-de-clientes";
import styles from "./tela-de-clientes.module.css";

/** Cards de clientes (Figma 04B · Cards, 225:65389): grade de 3 colunas, 6 por página (3 no mobile). */
export function CardsDeClientes({
  itens, pagina, porPagina, aoMudarPagina, ordem, aoAbrir, resumo, situacao, aoMudarSituacaoFiltrada, aoSelecionar, podeCriar, filtrado, aoLimparFiltros,
}: {
  itens: ClientListItem[];
  pagina: number;
  porPagina: number;
  aoMudarPagina: (pagina: number) => void;
  ordem: OrdemDaLista;
  aoAbrir: (id: string) => void;
  resumo: { total: number; ativos: number; inativos: number };
  situacao: SituacaoFiltrada;
  aoMudarSituacaoFiltrada: (situacao: SituacaoFiltrada) => void;
  aoSelecionar: () => void;
  filtrado: boolean;
  podeCriar: boolean;
  aoLimparFiltros: () => void;
}) {
  const ordenados = ordenarClientes(itens, ordem);
  const paginas = Math.max(1, Math.ceil(itens.length / porPagina));
  const paginaAtual = Math.min(pagina, paginas);
  const cartoes = ordenados.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);

  return <div className={styles.painelDeCards}>
    <div className={styles.resumo}>
      <ResumoDeClientes {...resumo} situacao={situacao} aoMudarSituacao={aoMudarSituacaoFiltrada} selecionando={false} aoAlternarSelecao={aoSelecionar} />
    </div>

    {itens.length === 0 ? <div className={`${styles.vazio} ${styles.card}`} role="status">
      <span className={styles.vazioIcone} aria-hidden="true"><Users size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
      <h3>{filtrado ? "Nenhum cliente encontrado para a busca." : "Nenhum cliente cadastrado ainda."}</h3>
      <p>{filtrado ? "Não encontramos clientes com os filtros ou o termo de busca atuais." : podeCriar ? "Cadastre o primeiro cliente para começar." : "Os clientes cadastrados aparecem aqui."}</p>
      {filtrado ? <button type="button" className={styles.botaoSecundario} onClick={aoLimparFiltros}>Limpar filtros</button> : null}
    </div> : <>
      <div className={styles.grade}>
        {cartoes.map((item) => {
          const contato = contatoPrincipalDoCliente(item);
          const local = localDoCliente(item);
          return <article key={item.id} className={styles.card} aria-label={`Cliente ${item.name}`}>
            <header className={styles.cardTopo}>
              <AvatarDoCliente tipo={item.personType} grande />
              <div className={styles.cardTitulo}>
                <h3><button type="button" className={styles.cardNome} title={item.name} onClick={() => aoAbrir(item.id)}>{item.name}</button></h3>
                <span className={styles.detalhe}>{`${ROTULO_TIPO_DE_CLIENTE[item.personType]} · ${local ?? "—"}`}</span>
              </div>
              <SeloDeSituacao ativo={item.active} />
            </header>
            <dl className={styles.cardDados}>
              <div className={styles.cardDado}><dt className={styles.cardRotulo}>Telefone de contato</dt><dd className={styles.cardValor} title={item.phoneDisplay ?? undefined}>{item.phoneDisplay ?? "—"}</dd></div>
              <div className={styles.cardDado}>
                <dt className={styles.cardRotulo}>{item.personType === "pj" ? "Contato principal" : "Tipo de cadastro"}</dt>
                <dd className={styles.cardValor} title={item.personType === "pj" ? contato.nome : undefined}>{item.personType === "pj" ? contato.nome : item.registrationType ? ROTULO_TIPO_DE_CADASTRO[item.registrationType] : "—"}</dd>
              </div>
            </dl>
            <div className={styles.cardEmail} title={item.email ?? undefined}><Mail size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{item.email ?? "—"}</span></div>
            <footer className={styles.cardRodape}>
              <ResponsavelDoCliente cliente={item} />
              <button type="button" className={`${styles.botaoSecundario} ${styles.botaoVerFicha}`} aria-label={`Ver ficha de ${item.name}`} onClick={() => aoAbrir(item.id)}><Eye size={13} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Ver ficha</button>
            </footer>
          </article>;
        })}
      </div>
      <PaginacaoDeClientes className={styles.paginacaoCards} pagina={paginaAtual} total={itens.length} porPagina={porPagina} aoMudar={aoMudarPagina} />
    </>}
  </div>;
}
