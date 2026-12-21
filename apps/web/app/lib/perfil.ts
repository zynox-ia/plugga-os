import { fusosDoPerfil, type EdicaoDoPerfil, type FusoDoPerfil, type Perfil } from "@plugga/shared";

import { rotuloDoFuso } from "./fuso.ts";

/** Endereço da foto de quem está logado; a versão no endereço troca a imagem guardada pelo navegador. */
export const fotoDoPerfil = (fotoEm: string): string => `/api/auth/perfil/foto?v=${encodeURIComponent(fotoEm)}`;

export type RascunhoDoPerfil = { name: string; celular: string; cargo: string; fusoHorario: FusoDoPerfil | null };

export type CampoDoPerfil = "name" | "celular" | "cargo";

export function problemasDoPerfil(r: RascunhoDoPerfil): Partial<Record<CampoDoPerfil, string>> {
  const digitos = r.celular.replace(/\D/g, "").length;
  return {
    ...(r.name.trim() ? {} : { name: "Informe o seu nome." }),
    ...(digitos === 0 || digitos === 10 || digitos === 11 ? {} : { celular: "Informe o DDD e o número." }),
  };
}

export const corpoDoPerfil = (r: RascunhoDoPerfil): EdicaoDoPerfil => ({
  name: r.name.trim(),
  celular: r.celular.replace(/\D/g, "") || null,
  cargo: r.cargo.trim() || null,
  fusoHorario: r.fusoHorario,
});

export type ItemDoPerfil = { rotulo: string; feito: boolean; campo?: CampoDoPerfil };

/** Os quatro itens do cartão "Perfil completo". Nome, e-mail e empresa toda conta já tem. */
export const itensDoPerfil = (p: Pick<Perfil, "celular" | "cargo">): ItemDoPerfil[] => [
  { rotulo: "Nome e e-mail", feito: true },
  { rotulo: "Função", feito: Boolean(p.cargo), campo: "cargo" },
  { rotulo: "Empresa", feito: true },
  { rotulo: "Celular e WhatsApp", feito: Boolean(p.celular), campo: "celular" },
];

/** Valor do menu para "sem escolha": o Radix Select não aceita valor vazio. */
export const FUSO_AUTOMATICO = "automatico";

export const opcoesDeFuso = (detectado: string): { value: string; label: string }[] => [
  { value: FUSO_AUTOMATICO, label: `Automático · ${rotuloDoFuso(detectado)}` },
  ...fusosDoPerfil.map((fuso) => ({ value: fuso, label: rotuloDoFuso(fuso) })),
];

async function pedir(caminho: string, falha: string, init?: RequestInit): Promise<Perfil> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho, { cache: "no-store", ...init });
  } catch {
    throw new Error("Não foi possível conectar. Verifique sua internet e tente de novo.");
  }
  const corpo = (await resposta.json().catch(() => null)) as (Perfil & { message?: unknown }) | null;
  if (resposta.ok && corpo) return corpo;
  // Só a recusa do arquivo traz texto para a pessoa; o resto vira a mensagem da tela.
  throw new Error([413, 415].includes(resposta.status) && typeof corpo?.message === "string" ? corpo.message : falha);
}

export const lerPerfil = () => pedir("/api/auth/perfil", "Não foi possível carregar o seu perfil.");

export const gravarPerfil = (dados: EdicaoDoPerfil) =>
  pedir("/api/auth/perfil", "Não foi possível salvar. Confira os campos e tente de novo.", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(dados),
  });

export function gravarFoto(foto: Blob | null): Promise<Perfil> {
  if (!foto) return pedir("/api/auth/perfil/foto", "Não foi possível remover a foto. Tente de novo.", { method: "DELETE" });
  const corpo = new FormData();
  corpo.append("arquivo", foto, "foto.jpg");
  return pedir("/api/auth/perfil/foto", "Não foi possível enviar a foto. Tente de novo.", { method: "PUT", body: corpo });
}

const LADO_DA_FOTO = 512;

/** Recorta o centro em quadrado e reduz: a foto do celular, de vários MB, vira um JPG de poucas dezenas de KB. */
export async function prepararFoto(arquivo: File): Promise<Blob> {
  const falha = new Error("Não foi possível abrir essa imagem. Use uma foto em JPG, PNG ou WebP.");
  if (!arquivo.type.startsWith("image/")) throw falha;
  const imagem = await createImageBitmap(arquivo, { imageOrientation: "from-image" }).catch(() => { throw falha; });
  const origem = Math.min(imagem.width, imagem.height);
  const lado = Math.min(LADO_DA_FOTO, origem);
  const tela = document.createElement("canvas");
  tela.width = lado;
  tela.height = lado;
  const contexto = tela.getContext("2d");
  if (!contexto) throw falha;
  contexto.fillStyle = "#ffffff";
  contexto.fillRect(0, 0, lado, lado);
  contexto.drawImage(imagem, (imagem.width - origem) / 2, (imagem.height - origem) / 2, origem, origem, 0, 0, lado, lado);
  imagem.close();
  return new Promise((resolver, recusar) => tela.toBlob((blob) => (blob ? resolver(blob) : recusar(falha)), "image/jpeg", 0.88));
}
