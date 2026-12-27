"use client";

import { rotulosDaCategoriaDeItemDeEstoque, type ItemDeEstoqueNaLista } from "@plugga/shared";
import { ArrowDownUp, ClipboardList, Ellipsis, Eye } from "lucide-react";

import { COR_DA_EMPRESA } from "../../../lib/compras";
import { qtd, qtdOuTraco } from "../../../lib/estoque";
import { precisaRepor, textoDoMinimo } from "../../../lib/estoque-tela";
import { MenuDeAcoes } from "../../clientes/base/menu-de-acoes";
import { dinheiro } from "../../compras/tela/formato";
import { ICONE } from "../../compras/tela/pecas";
import estilos from "./cards.module.css";
import { itensDoMenuDoItem, Marcador, MarcaDoItem, Nivel, Situacao, type AcoesDoItem, type Escolha } from "./pecas";

export function Cards({ itens, acoes, escolha }: { itens: ItemDeEstoqueNaLista[]; acoes: AcoesDoItem; escolha?: Escolha }) {
  return <ul className={estilos.grade}>
    {itens.map((i) => {
      const pedir = precisaRepor(i) ? acoes.aoPedir : undefined;
      return <li key={i.id} className={estilos.card} data-inativo={i.ativo ? undefined : "true"} data-marcado={escolha?.marcados.has(i.id) ? "true" : undefined}>
        <div className={estilos.topo}>
          {escolha && i.ativo ? <Marcador marcado={escolha.marcados.has(i.id)} rotulo={`Selecionar ${i.nome}`} aoMudar={(m) => escolha.marcar([i.id], m)} /> : null}
          <MarcaDoItem categoria={i.categoria} apagada={!i.ativo} />
          <div className={estilos.identidade}>
            <div><button type="button" onClick={() => acoes.aoVer(i)}>{i.nome}</button><Situacao item={i} curta /></div>
            <p>{i.codigo} · {rotulosDaCategoriaDeItemDeEstoque[i.categoria]} · <i style={{ background: COR_DA_EMPRESA[i.empresa] }} aria-hidden="true" />{i.empresa === "waze" ? "Waze" : "Plugga"}</p>
          </div>
        </div>
        <dl className={estilos.numeros}>
          <div><dt>Em estoque</dt><dd>{qtd(i.saldo.emEstoque, i.unidade)}</dd></div>
          <div><dt>Reservado</dt><dd>{qtdOuTraco(i.saldo.reservado, i.unidade)}</dd></div>
          <div data-situacao={i.saldo.situacao}><dt>Disponível</dt><dd>{qtd(i.saldo.disponivel, i.unidade)}</dd></div>
        </dl>
        <div className={estilos.nivel} data-situacao={i.saldo.situacao}>
          <Nivel item={i} />
          <p>{textoDoMinimo(i)}</p>
        </div>
        <div className={estilos.rodape}>
          <p><span>Valor</span><strong>{dinheiro(i.saldo.valor)}</strong></p>
          <div>
            {i.ativo ? <button type="button" className={estilos.acao} onClick={() => (pedir ?? acoes.aoMovimentar)(i)}>
              {pedir ? <><ClipboardList size={16} {...ICONE} />Pedir compra</> : <><ArrowDownUp size={16} {...ICONE} />Movimentar</>}
            </button> : null}
            <button type="button" className={estilos.icone} aria-label={`Ver detalhes de ${i.nome}`} onClick={() => acoes.aoVer(i)}><Eye size={17} {...ICONE} /></button>
            <MenuDeAcoes rotulo={`Ações de ${i.nome}`} itens={itensDoMenuDoItem(i, acoes)}
              gatilho={<button type="button" className={estilos.icone} aria-label={`Mais ações de ${i.nome}`}><Ellipsis size={17} {...ICONE} /></button>} />
          </div>
        </div>
      </li>;
    })}
  </ul>;
}
