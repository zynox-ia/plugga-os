"use client";

import type { LeadDocument, LeadProposal, LeadSolarProject } from "@plugga/shared";
import { ArrowUpRight, FolderOpen, Upload } from "lucide-react";
import { useState } from "react";

import { enviarDocumentoDoLead, FORMATOS_DOCUMENTO } from "../../lib/documentos-lead";
import { codigoProposta } from "../../lib/propostas-lead";
import { AnexoSolar, ErroSolar, LinhaSolar, ListaSolar, ModalSolar } from "./modal-solar";

const arquivos = (n: number) => `${n} ${n === 1 ? "arquivo" : "arquivos"}`;
const ativos = (docs: LeadDocument[], categoria: LeadDocument["category"]) => docs.filter((doc) => doc.category === categoria && !doc.archivedAt);

/** UCs do projeto (principal e beneficiárias), sem repetir: "UC 80415 e UC 80416". */
export function ucsDosProjetos(projetos: LeadSolarProject[]): string {
  const codigos = [...new Set(projetos.flatMap((projeto) => [projeto.consumerUnit, ...projeto.beneficiaryUcs.map((uc) => uc.code)]).map((codigo) => codigo.trim()).filter(Boolean))].map((codigo) => `UC ${codigo}`);
  return codigos.length > 1 ? `${codigos.slice(0, -1).join(", ")} e ${codigos[codigos.length - 1]}` : codigos[0] ?? "";
}

/**
 * Dossiê do negócio — Figma 245:117804 (desktop) / 245:117901 (mobile).
 * Contas de energia, documentação do titular e proposta vêm do negócio. A visita técnica (OS) e os selos de conferência
 * não têm dado na API e ficam de fora.
 */
export function DossieSolar({ negocioId, nomeTitular, documentos, projetos, proposta, aoAtualizar, aoRevisarEnvio, aoFechar }: {
  negocioId: string; nomeTitular: string; documentos: LeadDocument[]; projetos: LeadSolarProject[]; proposta: LeadProposal | null;
  aoAtualizar: () => void; aoRevisarEnvio: () => void; aoFechar: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const contas = ativos(documentos, "conta_de_energia");
  const titular = ativos(documentos, "documento_do_cliente");
  const ucs = ucsDosProjetos(projetos);

  async function anexar(arquivo: File) {
    setEnviando(true); setErro(null);
    try { await enviarDocumentoDoLead(negocioId, arquivo, "outros"); aoAtualizar(); }
    catch (falha) { setErro(falha instanceof Error ? falha.message : "Não foi possível anexar o documento."); }
    finally { setEnviando(false); }
  }

  return (
    <ModalSolar titulo="Dossiê do negócio" descricao={"Confira os documentos reunidos\nantes de revisar o envio."} icone={FolderOpen} aoFechar={aoFechar}
      rotuloDaAcao="Revisar envio" iconeDaAcao={ArrowUpRight} aoConfirmar={aoRevisarEnvio} ocupado={enviando}>
      {erro ? <ErroSolar>{erro}</ErroSolar> : null}
      <ListaSolar>
        <LinhaSolar titulo="Contas de energia" detalhe={ucs || undefined} selo={{ texto: arquivos(contas.length), tom: contas.length ? "verde" : "ambar" }} />
        <LinhaSolar titulo="Documentação do titular" detalhe={nomeTitular} selo={{ texto: arquivos(titular.length), tom: titular.length ? "verde" : "ambar" }} />
        {proposta ? <LinhaSolar titulo="Proposta comercial" detalhe={`${codigoProposta(proposta)}${proposta.version ? ` · v${proposta.version}` : ""}`} selo={{ texto: "Vigente" }} /> : null}
      </ListaSolar>
      <AnexoSolar titulo={enviando ? "Enviando…" : "Adicionar ao dossiê"} detalhe="Documento complementar" icone={Upload} aceita={FORMATOS_DOCUMENTO} desabilitado={enviando}
        aoEscolher={([arquivo]) => { if (arquivo) void anexar(arquivo); }} />
    </ModalSolar>
  );
}
