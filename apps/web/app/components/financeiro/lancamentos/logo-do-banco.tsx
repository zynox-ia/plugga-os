"use client";

import { Building2 } from "lucide-react";

import { logoDaConta, logoDoBanco } from "../../../lib/logo-do-banco";
import estilos from "./logo-do-banco.module.css";

/**
 * O logotipo do banco (Figma "Plugga/Logo de banco" 378:291816), quadrado e decorativo: o nome do banco vem sempre escrito ao lado.
 * `banco` é o texto do cadastro da conta; sem logotipo para ele, entra o ícone neutro (prédio, fundo verde claro).
 * Para uma conta corrente inteira use `LogoDaConta`, que também tenta o nome da conta.
 */
export function LogoDoBanco({ banco, tamanho = 28, className = "" }: { banco: string | null | undefined; tamanho?: number; className?: string }) {
  return <Logo caminho={logoDoBanco(banco)} tamanho={tamanho} className={className} />;
}

/** O mesmo, a partir da conta corrente (`banco` e, se faltar, o `nome`). */
export function LogoDaConta({ conta, tamanho = 28, className = "" }: { conta: { banco?: string | null; nome: string }; tamanho?: number; className?: string }) {
  return <Logo caminho={logoDaConta(conta)} tamanho={tamanho} className={className} />;
}

function Logo({ caminho, tamanho, className }: { caminho: string | null; tamanho: number; className: string }) {
  const raio = Math.round((tamanho * 8) / 28);
  if (caminho) return <img src={caminho} alt="" width={tamanho} height={tamanho} className={`${estilos.logo} ${className}`} style={{ borderRadius: raio }} draggable={false} />;
  return <span className={`${estilos.neutro} ${className}`} style={{ width: tamanho, height: tamanho, borderRadius: raio }} aria-hidden="true"><Building2 size={Math.round(tamanho * 0.54)} strokeWidth={1.3} absoluteStrokeWidth /></span>;
}
