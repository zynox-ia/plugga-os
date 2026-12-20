import type { ComponentType } from "react";

import { AbaContratos } from "./aba-contratos";
import { AbaDocumentos } from "./aba-documentos";
import { AbaFinanceiro } from "./aba-financeiro";
import { AbaPerfil } from "./aba-perfil";
import { AbaProjetos } from "./aba-projetos";
import { AbaPropostas } from "./aba-propostas";
import { AbaVisaoGeral } from "./aba-visao-geral";
import type { IdDaAba, PropsDaAba } from "./tipos";

/** Registro das abas: cada frente edita só o próprio arquivo `aba-*.tsx`; este arquivo e `tipos.ts` não mudam. */
export const COMPONENTE_DA_ABA: Record<IdDaAba, ComponentType<PropsDaAba>> = {
  geral: AbaVisaoGeral,
  perfil: AbaPerfil,
  projetos: AbaProjetos,
  propostas: AbaPropostas,
  contratos: AbaContratos,
  financeiro: AbaFinanceiro,
  documentos: AbaDocumentos,
};
