import type { PoliticaDeDuasEtapas, SegurancaDaConta } from "@plugga/shared";

import { fusoAtual, relogioNoFuso } from "./fuso.ts";

export const TAMANHO_MINIMO_DA_SENHA = 12;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "Última alteração em outubro"; de outro ano, "em outubro de 2025". */
export function ultimaAlteracao(iso: string, agora: Date = new Date()): string {
  const [ano, mes] = relogioNoFuso(new Date(iso), fusoAtual()).split("-") as [string, string];
  const nome = MESES[Number(mes) - 1];
  return `Última alteração em ${nome}${ano === relogioNoFuso(agora, fusoAtual()).slice(0, 4) ? "" : ` de ${ano}`}`;
}

export type ForcaDaSenha = { nivel: 1 | 2 | 3 | 4; rotulo: string; requisitos: { rotulo: string; ok: boolean }[] };

/** Só o tamanho é exigido; maiúscula e número são recomendação e contam na barra. */
export function forcaDaSenha(senha: string): ForcaDaSenha {
  const tamanho = senha.length >= TAMANHO_MINIMO_DA_SENHA;
  const maiuscula = /\p{Lu}/u.test(senha);
  const numero = /\d/.test(senha);
  const extra = senha.length >= 16 || /[^\p{L}\d\s]/u.test(senha);
  const nivel = tamanho ? (1 + [maiuscula, numero, extra].filter(Boolean).length) as 1 | 2 | 3 | 4 : 1;
  const rotulo = tamanho ? { 1: "Senha simples", 2: "Senha média", 3: "Senha forte", 4: "Senha muito forte" }[nivel] : "Senha curta";
  return {
    nivel,
    rotulo,
    requisitos: [{ rotulo: `${TAMANHO_MINIMO_DA_SENHA} ou mais caracteres`, ok: tamanho }, { rotulo: "Letra maiúscula", ok: maiuscula }, { rotulo: "Número", ok: numero }],
  };
}

/** `JBSW Y3DP EHPK 3PXP`: a chave manual em grupos de quatro, para digitar no celular sem se perder. */
export const chaveEmGrupos = (chave: string): string => chave.match(/.{1,4}/g)?.join(" ") ?? chave;

async function pedir(caminho: string, falha: string, init?: RequestInit): Promise<SegurancaDaConta> {
  let resposta: Response;
  try {
    resposta = await fetch(caminho, { cache: "no-store", ...init });
  } catch {
    throw new Error("Não foi possível conectar. Verifique sua internet e tente de novo.");
  }
  const corpo = (await resposta.json().catch(() => null)) as (SegurancaDaConta & { message?: unknown }) | null;
  if (resposta.ok && corpo) return corpo;
  throw new Error((resposta.status === 409 || resposta.status === 403) && typeof corpo?.message === "string" ? corpo.message : falha);
}

export const lerSeguranca = () => pedir("/api/auth/seguranca", "Não foi possível carregar a segurança da conta.");

export const gravarPolitica = (politica: PoliticaDeDuasEtapas) =>
  pedir("/api/auth/seguranca/politica", "Não foi possível salvar a política. Tente de novo.", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(politica) });

/** Troca a senha de quem está logado. Devolve o motivo da recusa, ou `null` quando deu certo. */
export async function trocarSenha(atual: string, nova: string): Promise<string | null> {
  let resposta: Response;
  try {
    resposta = await fetch("/api/auth/password", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ currentPassword: atual, newPassword: nova }) });
  } catch {
    return "Não foi possível conectar. Verifique sua conexão e tente novamente.";
  }
  if (resposta.ok) return null;
  if (resposta.status === 429) return "Muitas tentativas. Aguarde um minuto e tente novamente.";
  if (resposta.status === 401) return "Sua sessão expirou. Entre novamente para trocar a senha.";
  const corpo = (await resposta.json().catch(() => null)) as { message?: unknown } | null;
  // 400 (senha atual errada, nova igual) e 409 (conta do Google) trazem texto próprio e legível.
  if ([400, 409].includes(resposta.status) && typeof corpo?.message === "string" && !/validation|expected|invalid/i.test(corpo.message)) return corpo.message;
  return "Não foi possível trocar a senha. Confira os campos e tente novamente.";
}
