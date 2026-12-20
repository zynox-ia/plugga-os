"use client";

import type { LeadProposal, SolarPendency } from "@plugga/shared";
import { ArrowUpRight, Check, Lock, Package, Upload } from "lucide-react";
import { useState } from "react";

import { codigoProposta } from "../../lib/propostas-lead";
import { AnexoSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

const NUMEROS = ["", "uma", "duas", "três", "quatro", "cinco"];

/**
 * Compra bloqueada — Figma 245:118543 (desktop) / 245:118634 (mobile). As linhas são as pendências reais do processo
 * (a API ainda não verifica contrato assinado, aceites nem dossiê, então só aparecem as que ela devolve).
 */
export function CompraBloqueadaSolar({ pendencias, aoVerPendencias, aoFechar }: { pendencias: SolarPendency[]; aoVerPendencias: () => void; aoFechar: () => void }) {
  const quantas = NUMEROS[pendencias.length] ?? String(pendencias.length);
  const faltam = pendencias.length === 1 ? "Falta uma confirmação" : `Faltam ${quantas} confirmações`;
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
 * Potência e proposta são do negócio; kit confirmado, OS, dossiê, contrato e aceites não existem na API e ficam de fora.
 * Sem ação negócio → Compras: "Registrar envio" fica desabilitado.
 */
export function EncaminharParaComprasSolar({ kwp, proposta, aoFechar }: { kwp: string | null; proposta: LeadProposal | null; aoFechar: () => void }) {
  const [comprovante, setComprovante] = useState<string | null>(null);
  const codigoDaProposta = proposta ? `${codigoProposta(proposta)}${proposta.version ? ` · v${proposta.version}` : ""}` : null;
  return (
    <ModalSolar titulo="Encaminhar para Compras" descricao={"Tudo conferido. Registre o envio\ndo pedido para Compras."} icone={Package} aoFechar={aoFechar}
      rotuloDaAcao="Registrar envio" iconeDaAcao={Check} acaoDesabilitada>
      {kwp || codigoDaProposta ? <ListaSolar>
        {kwp ? <LinhaSolar titulo={`Kit de ${kwp} kWp`} /> : null}
        {codigoDaProposta ? <LinhaSolar titulo={codigoDaProposta} /> : null}
      </ListaSolar> : null}
      <AnexoSolar titulo="Anexar comprovante" detalhe={comprovante ?? "Comprovante de envio a Compras"} icone={Upload} aceita=".pdf,.jpg,.jpeg,.png"
        aoEscolher={([arquivo]) => setComprovante(arquivo?.name ?? null)} />
    </ModalSolar>
  );
}
