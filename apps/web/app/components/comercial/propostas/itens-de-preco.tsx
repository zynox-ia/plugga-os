"use client";

import { Plus, Trash2 } from "lucide-react";

import { formatarReais } from "../../../lib/propostas";
import { itemEhPercentual, itemNovo, ROTULO_DO_TIPO_DE_ITEM, tiposDeItemDePreco, validarItensDePreco, type ItemCalculado, type ItemDePreco, type TipoDeItemDePreco } from "../../../lib/propostas-preco";
import { CampoDeMenu } from "../../suprimentos/menu-com-busca";
import { Button, Checkbox, CurrencyField, TextField } from "../../ui";
import { CampoNumerico } from "./campo-numerico";
import styles from "./itens-de-preco.module.css";

const emReais = (centavos: number) => (centavos / 100).toFixed(2);

/**
 * Os itens que compõem o preço sobre o custo: percentual do preço, do kit ou do serviço, por kWp e valor fixo, cada um
 * marcado como comissão e/ou lucro. Os padrões (lucro e comissão) ficam à vista; o montante de cada item é calculado ao lado.
 */
export function ItensDePreco({ itens, calculados, erroDoPreco, aoMudar }: { itens: readonly ItemDePreco[]; calculados: readonly ItemCalculado[]; erroDoPreco: string | null; aoMudar: (itens: ItemDePreco[]) => void }) {
  const erro = validarItensDePreco(itens) ?? (erroDoPreco ? { mensagem: erroDoPreco } : null);
  const trocar = (id: string, parcial: Partial<ItemDePreco>) => aoMudar(itens.map((i) => (i.id === id ? { ...i, ...parcial } : i)));
  return <div className={styles.itens} data-campo="itens">
    {itens.map((item, k) => {
      const nome = item.nome || `Item ${k + 1}`;
      return <article key={item.id} className={styles.item} aria-label={`Item de preço: ${nome}`}>
        <TextField label="Item" maxLength={40} value={item.nome} onChange={(e) => trocar(item.id, { nome: e.target.value })} />
        <CampoDeMenu label="Tipo" options={tiposDeItemDePreco.map((t) => ({ value: t, label: ROTULO_DO_TIPO_DE_ITEM[t] }))} value={item.tipo}
          onChange={(tipo) => trocar(item.id, { tipo: tipo as TipoDeItemDePreco, valor: 0 })} />
        {itemEhPercentual(item.tipo)
          ? <CampoNumerico label="Percentual" sufixo="%" escala={0.01} casas={2} max={99.99} valor={item.valor} aoMudar={(bp) => trocar(item.id, { valor: Math.round(bp) })} />
          : <CurrencyField label={item.tipo === "por-kwp" ? "Valor por kWp" : "Valor"} mascaraDeCentavos maximoDeAlgarismos={10} value={emReais(item.valor)} onValueChange={(v) => trocar(item.id, { valor: Math.round(Number(v || "0") * 100) })} />}
        <div className={styles.marcas}>
          <Checkbox label="Comissão" checked={item.comissao} onChange={(e) => trocar(item.id, { comissao: e.target.checked })} />
          <Checkbox label="Lucro" checked={item.lucro} onChange={(e) => trocar(item.id, { lucro: e.target.checked })} />
        </div>
        <div className={styles.montante}><span>Montante</span><strong>{formatarReais(calculados[k]?.montante ?? 0)}</strong></div>
        <Button variant="secondary" size="sm" iconOnly icon={<Trash2 size={14} />} aria-label={`Remover o item ${nome}`} onClick={() => aoMudar(itens.filter((i) => i.id !== item.id))} />
      </article>;
    })}
    <div className={styles.rodape}>
      <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => aoMudar([...itens, itemNovo(`item-${Date.now().toString(36)}`, "fixo")])}>Adicionar item</Button>
      {erro ? <p className="ui-field-error" role="alert">Erro: {erro.mensagem}</p> : null}
    </div>
  </div>;
}
