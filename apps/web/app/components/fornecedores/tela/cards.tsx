"use client";

import type { FornecedorNaLista } from "@plugga/shared";
import { Ellipsis, Eye, MessageCircle, User } from "lucide-react";

import { linksDoTelefone, nomeDoFornecedor } from "../../../lib/fornecedores";
import { textoDeVitorias, textoDoPrazo } from "../../../lib/fornecedores-tela";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import { itensDoMenu, MarcaDoFornecedor, Quadradinhos, rotuloDaCategoria } from "./pecas";
import estilos from "./cards.module.css";

export type PropsDaColecao = {
  itens: FornecedorNaLista[];
  ano: string;
  aoAbrir: (id: string) => void;
  aoEditar: (f: FornecedorNaLista) => void;
  aoMudarSituacao: (f: FornecedorNaLista) => void;
};

/** Os cards de fornecedor (Figma 02A): comprado no ano, prazo, últimas cotações e o contato. */
export function Cards({ itens, ano, aoAbrir, aoEditar, aoMudarSituacao }: PropsDaColecao) {
  return <ul className={estilos.grade}>
    {itens.map((f) => {
      const nome = nomeDoFornecedor(f);
      const Categoria = ICONE_DA_CATEGORIA[f.categoria];
      const vitorias = textoDeVitorias(f.vitorias, f.cotacoes);
      const prazo = textoDoPrazo(f.prazoMedioDeEntregaDias);
      const whatsapp = f.ativo ? linksDoTelefone(f.telefone)?.whatsapp : undefined;
      return <li key={f.id}>
        <article className={estilos.card} data-inativo={f.ativo ? undefined : "true"} aria-label={`Fornecedor ${nome}`}>
          <header className={estilos.topo}>
            <MarcaDoFornecedor categoria={f.categoria} apagada={!f.ativo} />
            <div>
              <h3><button type="button" onClick={() => aoAbrir(f.id)}>{nome}</button></h3>
              <p><Categoria size={13} {...ICONE} /><span>{[rotuloDaCategoria(f.categoria), f.cidade].filter(Boolean).join(" · ")}</span></p>
            </div>
            {f.ativo ? null : <span className={estilos.selo}>Inativo</span>}
          </header>

          <div className={estilos.numeros}>
            <div>
              <p>Comprado em {ano}</p>
              {f.compradoNoAno === null ? <span className={estilos.vazio}>Sem compra no ano</span> : <strong>{dinheiro(f.compradoNoAno)}</strong>}
            </div>
            {prazo ? <div className={estilos.prazo}><p>Entrega em</p><b>{prazo}</b></div> : null}
          </div>

          <div className={estilos.cotacoes}>
            <p><span>Últimas cotações</span>{vitorias ? <b>{vitorias}</b> : null}</p>
            {f.cotacoesRecentes.length ? <Quadradinhos resultados={f.cotacoesRecentes} /> : <span className={estilos.vazio}>Nenhuma cotação ainda</span>}
          </div>

          <footer className={estilos.rodape}>
            <span className={estilos.contato}>
              <i aria-hidden="true"><User size={13} {...ICONE} /></i>
              <span>{f.contatoNome ?? "Sem contato"}</span>
            </span>
            <span className={estilos.acoes}>
              {whatsapp ? <a href={whatsapp} target="_blank" rel="noreferrer" aria-label={`Chamar ${nome} no WhatsApp`} title="Chamar no WhatsApp"><MessageCircle size={16} {...ICONE} /></a> : null}
              <button type="button" aria-label={`Ver detalhes de ${nome}`} title="Ver detalhes" onClick={() => aoAbrir(f.id)}><Eye size={16} {...ICONE} /></button>
              <MenuDeAcoes rotulo={`Ações de ${nome}`} itens={itensDoMenu(f, { aoVer: () => aoAbrir(f.id), aoEditar: () => aoEditar(f), aoMudarSituacao: () => aoMudarSituacao(f) })}
                gatilho={<button type="button" aria-label={`Mais ações de ${nome}`}><Ellipsis size={16} {...ICONE} /></button>} />
            </span>
          </footer>
        </article>
      </li>;
    })}
  </ul>;
}
