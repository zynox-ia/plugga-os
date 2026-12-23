"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Trigger } from "@radix-ui/react-select";
import type { CompanyKey } from "@plugga/shared";
import { Check, ChevronDown, HardHat, Lock, Search, Zap, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { COR_DA_EMPRESA, ROTULO_DA_EMPRESA } from "../../../lib/compras";
import { bancoDaLista, BANCOS } from "../../../lib/configuracoes-do-financeiro";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { Select, SelectContent, SelectItem } from "../../ui/shadcn/select";
import { LogoDoBanco } from "../lancamentos/logo-do-banco";
import { useDialogo } from "../novo-lancamento/pecas-do-novo-lancamento";
import estilos from "./configuracoes.module.css";

export const EMPRESAS = ["plugga", "waze"] as const;
export const ICONE_DA_EMPRESA: Record<CompanyKey, LucideIcon> = { plugga: Zap, waze: HardHat };
export const RAMO_DA_EMPRESA: Record<CompanyKey, string> = { plugga: "Consultoria de energia", waze: "Engenharia e obras" };
const RAMO_CURTO: Record<CompanyKey, string> = { plugga: "Consultoria", waze: "Engenharia" };

/** Ícone lucide no traço fino do Figma. */
export function Icone({ de: De, tamanho = 16, traco = 1.3 }: { de: LucideIcon; tamanho?: number; traco?: number }) {
  return <De size={tamanho} strokeWidth={traco} absoluteStrokeWidth aria-hidden="true" />;
}

export function PontoDaCor({ empresa }: { empresa: CompanyKey | null }) {
  return <i className={estilos.ponto} style={empresa ? { background: COR_DA_EMPRESA[empresa] } : undefined} aria-hidden="true" />;
}

/** Dois cartões lado a lado, como os de tipo do Novo lançamento. */
export function CartoesDeEscolha<T extends string>({ rotulo, opcoes, valor, aoMudar, visivel = true }: {
  rotulo: string; valor: string; aoMudar: (v: T) => void; visivel?: boolean;
  opcoes: readonly { value: T; nome: string; nota: string; icone: LucideIcon; tom?: string | undefined }[];
}) {
  return <div className={m.campo}>
    {visivel ? <span className={m.rotulo}>{rotulo}</span> : null}
    <div className={estilos.cartoes} role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => <button key={o.value} type="button" role="radio" aria-checked={valor === o.value} className={`${estilos.cartao} ${o.tom ?? ""}`} onClick={() => aoMudar(o.value)}>
        <span className={estilos.cartaoIcone} aria-hidden="true"><Icone de={o.icone} tamanho={18} /></span>
        <span className={estilos.cartaoTexto}><strong>{o.nome}</strong><small>{o.nota}</small></span>
        <span className={estilos.radio} aria-hidden="true"><i /></span>
      </button>)}
    </div>
  </div>;
}

export function CartoesDeEmpresa({ valor, aoMudar }: { valor: string; aoMudar: (v: CompanyKey) => void }) {
  return <CartoesDeEscolha rotulo="Empresa" valor={valor} aoMudar={aoMudar}
    opcoes={EMPRESAS.map((e) => ({ value: e, nome: ROTULO_DA_EMPRESA[e], nota: RAMO_DA_EMPRESA[e], icone: ICONE_DA_EMPRESA[e] }))} />;
}

/** O seletor de empresa da linha das abas; `todas` oferece as duas juntas. */
export function SeletorDeEmpresa<T extends CompanyKey | "todas">({ valor, aoMudar, todas = false }: { valor: T; aoMudar: (v: T) => void; todas?: boolean }) {
  const [dialogo, ref] = useDialogo();
  const nome = valor === "todas" ? "Todas as empresas" : ROTULO_DA_EMPRESA[valor as CompanyKey];
  const complemento = valor === "todas" ? "Plugga e Waze" : todas ? "" : RAMO_CURTO[valor as CompanyKey];
  return <div ref={ref} className={estilos.seletorDeEmpresa}>
    <Select value={valor} onValueChange={(v) => aoMudar(v as T)}>
      <Trigger className={estilos.seletor} aria-label="Empresa">
        <PontoDaCor empresa={valor === "todas" ? null : valor as CompanyKey} />
        <strong>{nome}</strong>{complemento ? <small>· {complemento}</small> : null}
        <ChevronDown className={estilos.setaDoSeletor} size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
      </Trigger>
      <SelectContent className={m.menu} container={dialogo} align="end" aria-label="Empresa">
        {(todas ? (["todas", ...EMPRESAS] as const) : EMPRESAS).map((e) => <SelectItem key={e} value={e} className={m.opcao}
          icone={<PontoDaCor empresa={e === "todas" ? null : e} />}>{e === "todas" ? "Todas as empresas" : ROTULO_DA_EMPRESA[e]}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>;
}

const OUTRO = "Outro banco";

/** Banco da lista (com logotipo e busca) ou "Outro banco", em texto livre (Figma 08D). */
export function CampoDeBanco({ valor, aoMudar, erro }: { valor: string; aoMudar: (banco: string) => void; erro?: string | undefined }) {
  const id = useId();
  const [dialogo, ref] = useDialogo();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [outro, setOutro] = useState(() => valor.trim() !== "" && !bancoDaLista(valor));
  const escolhido = outro ? OUTRO : bancoDaLista(valor);
  const semAcento = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
  const achados = BANCOS.filter((b) => semAcento(b).includes(semAcento(busca.trim())));
  function escolher(banco: string) {
    setOutro(banco === OUTRO);
    aoMudar(banco === OUTRO ? "" : banco);
    setAberto(false);
  }
  return <>
    <div ref={ref} className={m.campo}>
      <label htmlFor={id}>Banco</label>
      <PopoverPrimitive.Root open={aberto} onOpenChange={(v) => { setAberto(v); setBusca(""); }}>
        <PopoverPrimitive.Trigger asChild>
          <button id={id} type="button" className={`${m.caixa} ${m.caixaSelecao} ${estilos.caixaDoBanco}`} aria-haspopup="listbox" data-state={aberto ? "open" : "closed"}>
            <LogoDoBanco banco={outro ? null : valor} tamanho={28} />
            <span className={`${m.valor} ${escolhido ? "" : m.valorVazio}`}>{escolhido ?? "Selecione o banco"}</span>
            <ChevronDown size={20} strokeWidth={1.3} absoluteStrokeWidth className={m.seta} aria-hidden="true" />
          </button>
        </PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal container={dialogo}>
          <PopoverPrimitive.Content className={estilos.menuDeBancos} align="start" sideOffset={6} collisionPadding={8} aria-label="Bancos">
            <div className={estilos.buscaDoMenu}><Icone de={Search} /><input autoFocus type="search" aria-label="Buscar banco" placeholder="Buscar banco…" value={busca} onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (achados[0]) escolher(achados[0]); } }} /></div>
            <ul>{[...achados, OUTRO].map((banco) => <li key={banco}>
              <button type="button" aria-pressed={escolhido === banco} onClick={() => escolher(banco)}>
                <LogoDoBanco banco={banco === OUTRO ? null : banco} tamanho={18} />{banco}
                {escolhido === banco ? <Check className={estilos.marcado} size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : null}
              </button>
            </li>)}</ul>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
      {erro && !outro ? <span className={m.erro} role="alert">{erro}</span> : null}
    </div>
    {outro ? <div className={`${m.campo} ${estilos.outroBanco}`}>
      <label htmlFor={`${id}-outro`}>Nome do banco</label>
      <div className={m.caixa}><input id={`${id}-outro`} className={m.entrada} maxLength={80} value={valor} onChange={(e) => aoMudar(e.target.value)} /></div>
      {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
    </div> : null}
  </>;
}

/** A linha com título, explicação e chave (Figma 08E a 08G). */
export function Chave({ titulo, nota, ligada, aoMudar, desabilitada = false, erro }: { titulo: string; nota: string; ligada: boolean; aoMudar: (v: boolean) => void; desabilitada?: boolean; erro?: string | undefined }) {
  const id = useId();
  return <div className={m.campo}>
    <div className={estilos.linhaDaChave}>
      <span><strong id={id}>{titulo}</strong><small id={`${id}-nota`}>{nota}</small></span>
      <button type="button" role="switch" aria-checked={ligada} aria-labelledby={id} aria-describedby={`${id}-nota`} className={estilos.chave} disabled={desabilitada} onClick={() => aoMudar(!ligada)}><i /></button>
    </div>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/** O que não muda, em faixa clara com cadeado. */
export function Travado({ itens }: { itens: readonly { rotulo: string; valor: ReactNode }[] }) {
  return <div className={estilos.travado}>
    <dl>{itens.map((i) => <div key={i.rotulo}><dt>{i.rotulo}</dt><dd>{i.valor}</dd></div>)}</dl>
    <Icone de={Lock} />
  </div>;
}
