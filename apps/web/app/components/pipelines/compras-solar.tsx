"use client";

import type { LeadProposal, LeadSolarProject, SolarPendency } from "@plugga/shared";
import { ArrowUpRight, Check, Lock, Package, Upload } from "lucide-react";
import { useState } from "react";

import { formatarNumero } from "../../lib/format";
import { codigoProposta } from "../../lib/propostas-lead";
import { AnexoSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

/**
 * Compra bloqueada — Figma 245:118543 (desktop) / 245:118634 (mobile). As linhas são as pendências reais do processo.
 */
export function CompraBloqueadaSolar({ pendencias, aoVerPendencias, aoFechar }: { pendencias: SolarPendency[]; aoVerPendencias: () => void; aoFechar: () => void }) {
  const faltam = pendencias.length === 1 ? "Falta uma confirmação" : `Faltam ${pendencias.length} confirmações`;
  return (
    <ModalSolar titulo="Compra bloqueada" descricao={`${faltam}. Resolva\nos itens antes de encaminhar o pedido.`} icone={Lock} tom="aviso" aoFechar={aoFechar}
      rotuloDaAcao="Ver pendências" iconeDaAcao={ArrowUpRight} aoConfirmar={aoVerPendencias}>
      <ListaSolar>
        {pendencias.map((pendencia) => <LinhaSolar key={pendencia.code} titulo={pendencia.message} selo={{ texto: "Pendente", tom: "ambar" }} />)}
      </ListaSolar>
    </ModalSolar>
  );
}

/**
 * Encaminhar para Compras — Figma 245:118692 (desktop) / 245:118789 (mobile).
 * A API não tem ação negócio → Compras: "Registrar envio" fica desabilitado; o comprovante só é escolhido na tela.
 */
export function EncaminharParaComprasSolar({ projetos, proposta, aoFechar }: { projetos: LeadSolarProject[]; proposta: LeadProposal | null; aoFechar: () => void }) {
  const [comprovante, setComprovante] = useState<string | null>(null);
  const kwp = projetos.map((projeto) => Number(projeto.estimatedPowerKwp)).filter((valor) => Number.isFinite(valor) && valor > 0).reduce((soma, valor) => soma + valor, 0);
  return (
    <ModalSolar titulo="Encaminhar para Compras" descricao={"Registre o envio\ndo pedido para Compras."} icone={Package} aoFechar={aoFechar}
      rotuloDaAcao="Registrar envio" iconeDaAcao={Check} acaoDesabilitada>
      {kwp > 0 || proposta ? <ListaSolar>
        {kwp > 0 ? <LinhaSolar titulo={`Kit de ${formatarNumero(kwp)} kWp`} /> : null}
        {proposta ? <LinhaSolar titulo={`${codigoProposta(proposta)} · v${proposta.version}`} detalhe="Proposta vigente" /> : null}
      </ListaSolar> : null}
      <AnexoSolar titulo="Anexar comprovante" detalhe={comprovante ?? "Comprovante de envio a Compras"} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png"
        aoEscolher={([arquivo]) => setComprovante(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
