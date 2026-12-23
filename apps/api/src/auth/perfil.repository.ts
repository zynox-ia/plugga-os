import type { EdicaoDoPerfil, TipoDaFotoDoPerfil } from "@plugga/shared";

export interface PerfilRecord {
  name: string;
  email: string;
  celular: string | null;
  cargo: string | null;
  fusoHorario: string | null;
  fotoEm: Date | null;
}

export interface FotoDoPerfil {
  tipo: string;
  bytes: Uint8Array;
}

/** Perfil da própria pessoa. Todo método recebe o id de quem está logado, nunca um id vindo da requisição. */
export abstract class PerfilRepository {
  abstract ler(userId: string): Promise<PerfilRecord | null>;
  /** Grava e registra `auth.profile.updated` na mesma transação, só com os nomes dos campos que mudaram. */
  abstract gravar(userId: string, dados: EdicaoDoPerfil): Promise<PerfilRecord | null>;
  abstract lerFoto(userId: string): Promise<FotoDoPerfil | null>;
  /** `null` remove a foto. */
  abstract gravarFoto(userId: string, foto: { tipo: TipoDaFotoDoPerfil; bytes: Buffer } | null): Promise<PerfilRecord | null>;
}
