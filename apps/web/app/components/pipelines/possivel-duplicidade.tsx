"use client";

import type { DuplicateLeadMatch } from "@plugga/shared";
import { ArrowUpRight, CircleAlert } from "lucide-react";

import { ROTULO_STATUS } from "../../lib/negocios";
import { LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

export type CoincidenciaDeLead = DuplicateLeadMatch["matchedOn"][number];

const ROTULO_DA_COINCIDENCIA: Record<CoincidenciaDeLead, string> = { email: "e-mail", phone: "telefone", document: "documento" };

const diaNoFuso = (data: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(data);

/** "Atualizado hoje", "ontem" ou "há N dias" (dia de calendário em Manaus). */
function atualizadoEm(iso: string): string {
  const dias = Math.round((Date.parse(diaNoFuso(new Date())) - Date.parse(diaNoFuso(new Date(iso)))) / 86_400_000);
  if (dias <= 0) return "Atualizado hoje";
  if (dias === 1) return "Atualizado ontem";
  return `Atualizado há ${dias} dias`;
}

/**
 * Aviso de possível duplicidade ao criar o lead (Figma 245:100736 desktop, 245:100821 mobile). Cada negócio achado
 * pela API vira duas linhas: o lead (responsável e situação) e o negócio (atualização e etapa). "Voltar" devolve ao
 * formulário e "Abrir existente" abre o primeiro da lista.
 */
export function PossivelDuplicidade({ coincidencia, valor, negocios, aoAbrirExistente, aoFechar }: {
  coincidencia: CoincidenciaDeLead;
  valor: string;
  negocios: DuplicateLeadMatch[];
  aoAbrirExistente?: (negocio: DuplicateLeadMatch) => void;
  aoFechar: () => void;
}) {
  const primeiro = negocios[0];
  return (
    <ModalSolar titulo="Possível duplicidade" tom="aviso" mensagemFolgada icone={CircleAlert} aoFechar={aoFechar} rotuloSecundario="Voltar" secundario="branco"
      descricao={`Já existe um lead com o ${ROTULO_DA_COINCIDENCIA[coincidencia]} ${valor}. Confira antes de prosseguir.`}
      rotuloDaAcao="Abrir existente" iconeDaAcao={ArrowUpRight} acaoDesabilitada={!primeiro || !aoAbrirExistente}
      aoConfirmar={() => { if (primeiro) aoAbrirExistente?.(primeiro); }}>
      <ListaSolar rotulo="Registros encontrados">
        {negocios.slice(0, 3).flatMap((negocio) => [
          <LinhaSolar key={`${negocio.id}-lead`} titulo={negocio.leadName} detalhe={`${negocio.pipeline.name} · ${negocio.owner.name}`}
            selo={{ texto: ROTULO_STATUS[negocio.status], tom: negocio.status === "lost" ? "vermelho" : negocio.status === "won" ? "neutro" : "verde" }} />,
          <LinhaSolar key={`${negocio.id}-negocio`} titulo={negocio.title} detalhe={atualizadoEm(negocio.updatedAt)} selo={{ texto: negocio.stage.name, tom: "neutro" }} />,
        ])}
      </ListaSolar>
    </ModalSolar>
  );
}
