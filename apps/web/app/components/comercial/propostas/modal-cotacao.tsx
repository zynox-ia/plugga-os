"use client";

import { Plus, Send, X } from "lucide-react";
import { useState } from "react";

import { FecharModal, Modal } from "../../modal";
import { CampoDeNumero, CampoDeTexto } from "./campos";
import styles from "./modal-conta.module.css";

/**
 * "Registrar cotação" e "Solicitar cotação" da etapa Cotação (Figma 07E · Cotação, 324:305810). Os dois pop-ups não têm frame próprio:
 * seguem o desenho do "Adicionar conta" (07C). Registrar guarda o fornecedor, o valor dos itens a cotar e o prazo; solicitar só registra o pedido,
 * que fica "aguardando resposta". Tudo em memória.
 */
export function ModalCotacao({ modo, itens, aoConfirmar, aoFechar }: {
  modo: "registrar" | "solicitar";
  itens: number;
  aoConfirmar: (dados: { fornecedor: string; total: number | null; prazoDias: number | null }) => void;
  aoFechar: () => void;
}) {
  const [fornecedor, setFornecedor] = useState("");
  const [total, setTotal] = useState(0);
  const [prazo, setPrazo] = useState(0);
  const [tentou, setTentou] = useState(false);
  const registrar = modo === "registrar";
  const titulo = registrar ? "Registrar cotação" : "Solicitar cotação";

  function confirmar() {
    setTentou(true);
    if (!fornecedor.trim() || (registrar && !(total > 0))) return;
    aoConfirmar({ fornecedor: fornecedor.trim(), total: registrar ? Math.round(total) : null, prazoDias: registrar && prazo > 0 ? Math.round(prazo) : null });
  }

  return <Modal rotulo={titulo} aoFechar={aoFechar} saidaAnimada={false} className={styles.dialogo}>
    <div className={styles.corpo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true">{registrar ? <Plus size={22} strokeWidth={1.3} absoluteStrokeWidth /> : <Send size={22} strokeWidth={1.3} absoluteStrokeWidth />}</span>
        <div className={styles.titulos}><h2>{titulo}</h2><p>{itens} {itens === 1 ? "item sem preço" : "itens sem preço"}</p></div>
        <FecharModal>{() => <button type="button" className={styles.fechar} aria-label="Fechar" onClick={aoFechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.campos}>
        <CampoDeTexto variante="plano" rotulo="Fornecedor" value={fornecedor} maxLength={60} onChange={(e) => setFornecedor(e.target.value)} erro={tentou && !fornecedor.trim() ? "Informe o fornecedor." : undefined} />
        {registrar ? <>
          <CampoDeNumero variante="plano" rotulo="Valor dos itens" valor={total} escala={0.01} casas={2} prefixo="R$" max={100_000_000} erro={tentou && !(total > 0) ? "Informe o valor." : undefined} aoMudar={setTotal} />
          <CampoDeNumero variante="plano" rotulo="Prazo de entrega" valor={prazo} sufixo="dias" max={365} aoMudar={setPrazo} />
        </> : null}
      </div>
      <footer className={styles.rodape}>
        <button type="button" className={styles.cancelar} onClick={aoFechar}>Cancelar</button>
        <button type="button" className={styles.salvar} onClick={confirmar}>{registrar ? <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : <Send size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}{titulo}</button>
      </footer>
    </div>
  </Modal>;
}
