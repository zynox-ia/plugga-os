"use client";

import type { Deal } from "@plugga/shared";
import { CircleAlert, ArrowUpRight } from "lucide-react";

import { ROTULO_STATUS } from "../../lib/negocios";
import { LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

type Coincidencia = "e-mail" | "telefone" | "documento";

const digitos = (valor: string | null | undefined) => (valor ?? "").replace(/\D/g, "");

/** Negócios já carregados cujo lead repete o e-mail, o telefone ou o documento do novo lead. Só dados reais; sem consulta nova. */
export function negociosPossivelmenteDuplicados(
  negocios: readonly Deal[],
  lead: { email: string; telefone: string; documento: string },
): { coincidencia: Coincidencia; negocios: Deal[] } | null {
  const email = lead.email.trim().toLowerCase();
  const telefone = digitos(lead.telefone);
  const documento = digitos(lead.documento);
  const tentativas: Array<[Coincidencia, (negocio: Deal) => boolean]> = [
    ["e-mail", (negocio) => email !== "" && (negocio.lead.email ?? "").trim().toLowerCase() === email],
    ["telefone", (negocio) => telefone.length >= 8 && digitos(negocio.lead.phone) === telefone],
    ["documento", (negocio) => documento !== "" && digitos(negocio.lead.document) === documento],
  ];
  for (const [coincidencia, confere] of tentativas) {
    const achados = negocios.filter(confere);
    if (achados.length > 0) return { coincidencia, negocios: achados };
  }
  return null;
}

/**
 * Aviso de possível duplicidade ao criar o lead (Figma 245:100736 desktop, 245:100821 mobile). Lista os negócios
 * já existentes; "Voltar" devolve ao formulário e "Abrir existente" abre o primeiro da lista.
 */
export function PossivelDuplicidade({ coincidencia, valor, negocios, aoAbrirExistente, aoFechar }: {
  coincidencia: Coincidencia;
  valor: string;
  negocios: Deal[];
  aoAbrirExistente?: (negocio: Deal) => void;
  aoFechar: () => void;
}) {
  const primeiro = negocios[0];
  return (
    <ModalSolar titulo="Possível duplicidade" tom="aviso" mensagemFolgada icone={CircleAlert} aoFechar={aoFechar} rotuloSecundario="Voltar" secundario="branco"
      descricao={`Já existe um lead com o ${coincidencia} ${valor}. Confira antes de prosseguir.`}
      rotuloDaAcao="Abrir existente" iconeDaAcao={ArrowUpRight} acaoDesabilitada={!primeiro || !aoAbrirExistente}
      aoConfirmar={() => { if (primeiro) aoAbrirExistente?.(primeiro); }}>
      <ListaSolar rotulo="Registros encontrados">
        {negocios.slice(0, 3).map((negocio) => (
          <LinhaSolar key={negocio.id} titulo={negocio.lead.name} detalhe={`${negocio.title} · ${negocio.owner.name}`}
            selo={{ texto: ROTULO_STATUS[negocio.status], tom: negocio.status === "lost" ? "vermelho" : negocio.status === "won" ? "neutro" : "verde" }} />
        ))}
      </ListaSolar>
    </ModalSolar>
  );
}
