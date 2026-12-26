"use client";

import { rotulosDaCategoriaDeFornecedor, type CategoriaDeFornecedor, type ResultadoDaCotacaoRecente } from "@plugga/shared";
import { Eye, Mail, MessageCircle, Pencil, Archive, CircleCheck } from "lucide-react";

import { linksDoTelefone } from "../../../lib/fornecedores";
import { ROTULO_DO_RESULTADO_RECENTE } from "../../../lib/fornecedores-tela";
import type { ItemDoMenu } from "../../clientes/base/menu-de-acoes";
import { ICONE, ICONE_DA_CATEGORIA } from "../../compras/tela/pecas";
import estilos from "./pecas.module.css";

export const rotuloDaCategoria = (categoria: CategoriaDeFornecedor) => rotulosDaCategoriaDeFornecedor[categoria] ?? categoria;

/** O quadrado do fornecedor: o ícone da categoria (ainda não há logotipo no cadastro). */
export function MarcaDoFornecedor({ categoria, tamanho = 44, apagada }: { categoria: CategoriaDeFornecedor; tamanho?: 38 | 44 | 52; apagada?: boolean }) {
  const Icone = ICONE_DA_CATEGORIA[categoria];
  return <span className={estilos.marca} data-tamanho={tamanho} data-apagada={apagada ? "true" : undefined} aria-hidden="true">
    <Icone size={tamanho === 52 ? 24 : 20} {...ICONE} />
  </span>;
}

/** Os quadradinhos das cotações, da mais recente para a mais antiga; o texto para leitor de tela diz o mesmo. */
export function Quadradinhos({ resultados, tamanho = "card" }: { resultados: readonly ResultadoDaCotacaoRecente[]; tamanho?: "card" | "linha" | "destaque" | "ficha" }) {
  if (!resultados.length) return null;
  const resumo = resultados.map((r) => ROTULO_DO_RESULTADO_RECENTE[r].toLowerCase()).join(", ");
  return <span className={estilos.quadradinhos} data-tamanho={tamanho} role="img" aria-label={`Últimas cotações, da mais recente: ${resumo}`}>
    {resultados.map((r, i) => <i key={i} data-resultado={r} />)}
  </span>;
}

export type AcoesDoFornecedor = {
  aoVer: () => void;
  aoEditar: () => void;
  aoMudarSituacao: () => void;
};

/** Menu "⋯" do card e da linha (Figma 02L). "Pedir cotação" não existe na API e fica de fora. */
export function itensDoMenu(f: { ativo: boolean; telefone: string | null }, acoes: AcoesDoFornecedor): ItemDoMenu[] {
  const whatsapp = f.ativo ? linksDoTelefone(f.telefone)?.whatsapp : undefined;
  return [
    { rotulo: "Ver detalhes", icone: Eye, aoEscolher: acoes.aoVer },
    ...(whatsapp ? [{ rotulo: "Chamar no WhatsApp", icone: MessageCircle, aoEscolher: () => { window.open(whatsapp, "_blank", "noopener,noreferrer"); } }] : []),
    { rotulo: "Editar", icone: Pencil, aoEscolher: acoes.aoEditar },
    f.ativo
      ? { rotulo: "Inativar fornecedor", icone: Archive, perigo: true, divisorAntes: true, aoEscolher: acoes.aoMudarSituacao }
      : { rotulo: "Reativar fornecedor", icone: CircleCheck, aoEscolher: acoes.aoMudarSituacao },
  ];
}

/** Menu "⋯" dentro dos detalhes: copiar o e-mail e mudar a situação. */
export function itensDoMenuDaFicha(f: { ativo: boolean; email: string | null }, acoes: { aoCopiarEmail: () => void; aoMudarSituacao: () => void }): ItemDoMenu[] {
  return [
    ...(f.email ? [{ rotulo: "Copiar e-mail", icone: Mail, aoEscolher: acoes.aoCopiarEmail }] : []),
    f.ativo
      ? { rotulo: "Inativar fornecedor", icone: Archive, perigo: true, divisorAntes: Boolean(f.email), aoEscolher: acoes.aoMudarSituacao }
      : { rotulo: "Reativar fornecedor", icone: CircleCheck, aoEscolher: acoes.aoMudarSituacao },
  ];
}
