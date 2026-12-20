import type { LucideIcon } from "lucide-react";

import type { ClientDetail, ClientOwner } from "@plugga/shared";

/** Botão primário do cabeçalho da ficha que a aba ativa registra (ex.: "Novo contrato", "Nova cobrança"). Toma o lugar do "Editar"; no mobile vira só o ícone (40 px). */
export type AcaoDoCabecalho = {
  rotulo: string;
  icone: LucideIcon;
  aoClicar: () => void;
  desabilitado?: boolean;
  /** Explicação (title) quando `desabilitado`. */
  motivo?: string;
};

/** Props de toda aba da ficha do cliente. `aoAtualizar` recebe o cliente novo depois de uma gravação (a ficha e a lista por trás se atualizam). */
export type PropsDaAba = {
  cliente: ClientDetail;
  responsaveis: ClientOwner[];
  aoAtualizar: (cliente: ClientDetail) => void;
  /** Troca de aba (ex.: "Ver mais projetos" na Visão geral). */
  aoIrParaAba: (aba: IdDaAba) => void;
  /**
   * Registra (ou, com `null`, remove) o botão primário do cabeçalho. A aba chama num `useEffect` ao montar,
   * a cada mudança de `desabilitado`/`aoClicar` e com `null` ao desmontar. Identidade estável.
   */
  definirAcaoDoCabecalho: (acao: AcaoDoCabecalho | null) => void;
  /** Só a aba Perfil usa: a ficha em modo "Editar perfil" (o cabeçalho esconde Editar). */
  editando?: boolean;
  definirEditando?: (editando: boolean) => void;
};

export const ABAS_DA_FICHA = [
  { id: "geral", rotulo: "Visão geral" },
  { id: "perfil", rotulo: "Perfil" },
  { id: "projetos", rotulo: "Projetos" },
  { id: "propostas", rotulo: "Propostas" },
  { id: "contratos", rotulo: "Contratos" },
  { id: "financeiro", rotulo: "Financeiro" },
  { id: "documentos", rotulo: "Documentos" },
] as const;

export type IdDaAba = (typeof ABAS_DA_FICHA)[number]["id"];
