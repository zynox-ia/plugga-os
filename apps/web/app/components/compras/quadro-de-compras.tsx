import type { PedidoDeCompraResumo } from "@plugga/shared";

import { COR_DA_EMPRESA, ROTULO_DA_EMPRESA } from "../../lib/compras";
import styles from "./compras.module.css";

/** A empresa do pedido com o ponto da cor dela, na ficha do fornecedor. */
export function EmpresaDoPedido({ empresa, curta = false }: { empresa: PedidoDeCompraResumo["empresa"]; curta?: boolean }) {
  const nome = ROTULO_DA_EMPRESA[empresa];
  return <span className={styles.empresa} title={`Empresa: ${nome}`}>
    <span className={styles.empresaPonto} style={{ background: COR_DA_EMPRESA[empresa] }} aria-hidden="true" />
    {curta ? nome.split(" ")[0] : nome}
  </span>;
}
