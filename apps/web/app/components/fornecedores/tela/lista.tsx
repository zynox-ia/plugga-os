"use client";

import { ArrowUpDown, Ellipsis, Eye } from "lucide-react";

import { nomeDoFornecedor, telefoneFormatado } from "../../../lib/fornecedores";
import { textoDeVitorias, textoDoPrazo, type ColunaDeOrdem, type OrdemDeFornecedores } from "../../../lib/fornecedores-tela";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import type { PropsDaColecao } from "./cards";
import { itensDoMenu, MarcaDoFornecedor, Quadradinhos, rotuloDaCategoria } from "./pecas";
import estilos from "./lista.module.css";

const COLUNAS: { id?: ColunaDeOrdem; titulo: string; classe: keyof typeof estilos }[] = [
  { id: "nome", titulo: "Fornecedor", classe: "colNome" },
  { titulo: "Contato", classe: "colContato" },
  { id: "cotacoes", titulo: "Últimas cotações", classe: "colCotacoes" },
  { id: "entrega", titulo: "Entrega", classe: "colEntrega" },
  { id: "comprado", titulo: "Comprado", classe: "colComprado" },
  { titulo: "Situação", classe: "colSituacao" },
  { titulo: "Ações", classe: "colAcoes" },
];

/** A lista de fornecedores (Figma 02B): no celular cada linha vira nome, comprado, quadradinhos e "N de M". */
export function Lista({ itens, aoAbrir, aoEditar, aoMudarSituacao, ordem, aoOrdenar }: PropsDaColecao & { ordem: OrdemDeFornecedores; aoOrdenar: (coluna: ColunaDeOrdem) => void }) {
  return <div className={estilos.tabela} role="table" aria-label="Fornecedores">
    <div role="rowgroup">
      <div className={estilos.cabecalho} role="row">
        {COLUNAS.map((c) => <div key={c.titulo} role="columnheader" className={estilos[c.classe]}
          aria-sort={c.id && ordem.coluna === c.id ? (ordem.direcao === "asc" ? "ascending" : "descending") : undefined}>
          {c.id ? <button type="button" onClick={() => aoOrdenar(c.id!)}>{c.titulo}<ArrowUpDown size={13} {...ICONE} /></button> : c.titulo}
        </div>)}
      </div>
    </div>
    <div role="rowgroup">
      {itens.map((f) => {
        const nome = nomeDoFornecedor(f);
        const Categoria = ICONE_DA_CATEGORIA[f.categoria];
        const vitorias = textoDeVitorias(f.vitorias, f.cotacoes);
        return <div key={f.id} className={estilos.linha} role="row" data-inativo={f.ativo ? undefined : "true"}
          onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, [role=menu]")) aoAbrir(f.id); }}>
          <div role="cell" className={estilos.colNome}>
            <MarcaDoFornecedor categoria={f.categoria} tamanho={38} apagada={!f.ativo} />
            <span>
              <button type="button" title={nome} onClick={() => aoAbrir(f.id)}>{nome}</button>
              <small><Categoria size={12} {...ICONE} />{rotuloDaCategoria(f.categoria)}</small>
            </span>
          </div>
          <div role="cell" className={estilos.colContato}>
            <span>{f.contatoNome ?? "Sem contato"}</span>
            {f.telefone ? <small>{telefoneFormatado(f.telefone)}</small> : null}
          </div>
          <div role="cell" className={estilos.colCotacoes}>
            {f.cotacoesRecentes.length ? <Quadradinhos resultados={f.cotacoesRecentes} tamanho="linha" /> : null}
            <small>
              <span className={estilos.textoLongo}>{vitorias ?? "Nenhuma cotação"}</span>
              <span className={estilos.textoCurto} aria-hidden="true">{f.cotacoes ? `${f.vitorias} de ${f.cotacoes}` : "Sem cotação"}</span>
            </small>
          </div>
          <div role="cell" className={estilos.colEntrega}>{textoDoPrazo(f.prazoMedioDeEntregaDias) ?? "-"}</div>
          <div role="cell" className={estilos.colComprado}>{f.compradoNoAno === null ? <span>-</span> : <strong>{dinheiro(f.compradoNoAno)}</strong>}</div>
          <div role="cell" className={estilos.colSituacao}><span data-ativo={f.ativo ? "true" : undefined}>{f.ativo ? "Ativo" : "Inativo"}</span></div>
          <div role="cell" className={estilos.colAcoes}>
            <button type="button" aria-label={`Ver detalhes de ${nome}`} title="Ver detalhes" onClick={() => aoAbrir(f.id)}><Eye size={16} {...ICONE} /></button>
            <MenuDeAcoes rotulo={`Ações de ${nome}`} itens={itensDoMenu(f, { aoVer: () => aoAbrir(f.id), aoEditar: () => aoEditar(f), aoMudarSituacao: () => aoMudarSituacao(f) })}
              gatilho={<button type="button" aria-label={`Mais ações de ${nome}`}><Ellipsis size={16} {...ICONE} /></button>} />
          </div>
        </div>;
      })}
    </div>
  </div>;
}
