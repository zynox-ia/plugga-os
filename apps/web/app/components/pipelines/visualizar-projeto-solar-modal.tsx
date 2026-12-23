"use client";

import type { LeadSolarProject } from "@plugga/shared";
import { Pencil, SolarPanel, X } from "lucide-react";
import { createPortal } from "react-dom";
import { formatarBRL, formatarNumero } from "../../lib/format";
import { ROTULO_INSTALACAO_SOLAR, ROTULO_TELHADO_SOLAR } from "../../lib/projetos-solares-lead";
import { nomeDoProjeto } from "./propostas-projetos-contrato";
import { FecharModal, Modal } from "../modal";
import styles from "./novo-projeto-solar-modal.module.css";

/** Detalhes do projeto (somente leitura): mesma casca do Novo projeto (Figma 234:131875), sem frame próprio no Figma. */
export function VisualizarProjetoSolarModal({
  projeto,
  aoEditar,
  aoFechar,
}: {
  projeto: LeadSolarProject;
  aoEditar?: () => void;
  aoFechar: () => void;
}) {
  const modal = (
    <Modal rotulo="Detalhes do projeto" aoFechar={aoFechar} className={styles.dialogo}>
      <header className={styles.cabecalho}>
        <span className={styles.icone} aria-hidden="true"><SolarPanel size={22} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={styles.titulos}>
          <h2>Detalhes do projeto</h2>
          <p>{nomeDoProjeto(projeto)}</p>
        </div>
        <FecharModal>{(fechar) => <button type="button" className={styles.fechar} aria-label="Fechar diálogo" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
      </header>
      <div className={styles.corpo}>
        <section className={styles.cartao} aria-label="Dados do projeto">
          <dl className={styles.detalhes}>
            <div><dt>Tipo de instalação</dt><dd>{ROTULO_INSTALACAO_SOLAR[projeto.installationType]}</dd></div>
            <div><dt>Consumo médio</dt><dd>{formatarNumero(projeto.averageConsumptionKwh)} kWh</dd></div>
            <div><dt>Unidade consumidora</dt><dd>{projeto.consumerUnit}</dd></div>
            <div><dt>Tipo de telhado</dt><dd>{projeto.roofType ? ROTULO_TELHADO_SOLAR[projeto.roofType] : "A definir"}</dd></div>
            <div><dt>Área disponível</dt><dd>{projeto.availableAreaM2 ? `${formatarNumero(projeto.availableAreaM2)} m²` : "A definir"}</dd></div>
            <div><dt>Potência estimada</dt><dd>{projeto.estimatedPowerKwp ? `${formatarNumero(projeto.estimatedPowerKwp)} kWp` : "A definir"}</dd></div>
            <div className={styles.detalheInteiro}><dt>Investimento estimado</dt><dd>{projeto.estimatedInvestment ? formatarBRL(projeto.estimatedInvestment) : "A definir"}</dd></div>
          </dl>
        </section>
        <section className={styles.cartao} aria-label="Unidades e contas">
          <dl className={styles.detalhes}>
            <div className={styles.detalheInteiro}><dt>UCs beneficiárias</dt><dd>{projeto.beneficiaryUcs.length ? projeto.beneficiaryUcs.map((uc) => uc.code).join(", ") : "Nenhuma"}</dd></div>
            <div className={styles.detalheInteiro}>
              <dt>Contas de energia</dt>
              <dd>{projeto.energyBillDocumentIds.length
                ? `${projeto.energyBillDocumentIds.length} conta${projeto.energyBillDocumentIds.length === 1 ? "" : "s"} na aba Documentos`
                : "Nenhuma conta anexada"}</dd>
            </div>
          </dl>
        </section>
      </div>
      <footer className={`${styles.rodape} ${styles.rodapeEntre}`}>
        <FecharModal>{(fechar) => <button type="button" className={styles.botaoTexto} onClick={fechar}>Fechar</button>}</FecharModal>
        {aoEditar ? <button type="button" className={styles.botaoPrimario} onClick={aoEditar}><Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar projeto</button> : null}
      </footer>
    </Modal>
  );

  return typeof document === "undefined" ? null : createPortal(modal, document.body);
}
