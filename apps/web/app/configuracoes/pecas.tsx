"use client";

import { CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type ClipboardEvent, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";

import casca from "./casca.module.css";
import estilos from "./pecas.module.css";
import codigo from "./seguranca.module.css";

const traco = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

/** Ícone de botão: 16 px, traço 1,4; gira enquanto a ação está em andamento. */
export function IconeDoBotao({ icone: Icone, ocupado = false }: { icone: LucideIcon; ocupado?: boolean }) {
  return ocupado ? <LoaderCircle {...traco} strokeWidth={1.4} size={16} className={estilos.girando} /> : <Icone {...traco} strokeWidth={1.4} size={16} />;
}

export function Selo({ tom, children }: { tom?: "ativo" | "atencao"; children: ReactNode }) {
  return <span className={estilos.selo} data-tom={tom}><i aria-hidden="true" />{children}</span>;
}

export function Aviso({ tom, titulo, children }: { tom: "ativo" | "atencao" | "erro"; titulo: string; children?: ReactNode }) {
  const Icone = tom === "ativo" ? CircleCheck : CircleAlert;
  return (
    <div className={estilos.aviso} data-tom={tom} role={tom === "erro" ? "alert" : tom === "ativo" ? "status" : undefined}>
      <Icone {...traco} size={16} />
      <div><strong>{titulo}</strong>{children ? <span>{children}</span> : null}</div>
    </div>
  );
}

/** Cartão de vidro com ícone verde, título, descrição e, à direita, selo ou ações. */
export function Cartao({ icone: Icone, titulo, descricao, lado, className = "", children }: { icone: LucideIcon; titulo: string; descricao: ReactNode; lado?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <section className={`${estilos.cartao} ${className} plg-cartao`} aria-label={titulo}>
      <div className={codigo.topo}>
        <span className={codigo.topoIcone} aria-hidden="true"><Icone {...traco} size={18} /></span>
        <div className={casca.secaoTitulos}><h2>{titulo}</h2><p>{descricao}</p></div>
        {lado}
      </div>
      {children}
    </section>
  );
}

type Rotulado = { rotulo: string; icone: LucideIcon; erro?: string | undefined };

/** Senha com mostrar/ocultar. */
export function CampoDeSenha({ rotulo, icone: Icone, erro, ...props }: Rotulado & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  const proprio = useId();
  const id = props.id ?? proprio;
  const [visivel, setVisivel] = useState(false);
  const Olho = visivel ? EyeOff : Eye;
  return (
    <div className={estilos.campo}>
      <label className={estilos.rotulo} htmlFor={id}><Icone {...traco} size={14} />{rotulo}</label>
      <div className={codigo.caixaDaSenha}>
        <input maxLength={200} {...props} id={id} type={visivel ? "text" : "password"} className={estilos.entrada} aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined} />
        <button type="button" className={codigo.olho} aria-pressed={visivel} aria-label={`${visivel ? "Ocultar" : "Mostrar"} ${rotulo.toLowerCase()}`} onClick={() => setVisivel((v) => !v)}><Olho {...traco} size={16} /></button>
      </div>
      {erro ? <span id={`${id}-erro`} className={estilos.erro} role="alert">{erro}</span> : null}
    </div>
  );
}

/** Campo de uma linha com rótulo e ícone. */
export function CampoDeLinha({ rotulo, icone: Icone, erro, ...props }: Rotulado & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  const id = useId();
  return (
    <div className={estilos.campo}>
      <label className={estilos.rotulo} htmlFor={id}><Icone {...traco} size={14} />{rotulo}</label>
      <input {...props} id={id} className={estilos.entrada} aria-invalid={erro ? true : undefined} aria-describedby={erro ? `${id}-erro` : undefined} />
      {erro ? <span id={`${id}-erro`} className={estilos.erro} role="alert">{erro}</span> : null}
    </div>
  );
}

const DIGITOS = 6;

/** O código de seis dígitos do aplicativo, uma caixa por dígito. Colar ou preencher automático distribui nas caixas. */
export function CodigoDeSeisDigitos({ rotulo, valor, aoMudar, erro = false, desabilitado, focar = false }: { rotulo: string; valor: string; aoMudar: (valor: string) => void; erro?: boolean; desabilitado?: boolean; focar?: boolean }) {
  const caixas = useRef<(HTMLInputElement | null)[]>([]);
  const ir = (indice: number) => caixas.current[Math.max(0, Math.min(DIGITOS - 1, indice))]?.focus();

  function escrever(indice: number, texto: string) {
    const digitos = texto.replace(/\D/g, "");
    if (!digitos) { if (!texto) aoMudar(valor.slice(0, indice) + valor.slice(indice + 1)); return; }
    // Sobre uma caixa já preenchida chegam dois caracteres: vale o digitado agora.
    const novos = digitos.length === 2 && valor[indice] ? digitos.replace(valor[indice]!, "") || digitos[0]! : digitos;
    const inicio = Math.min(indice, valor.length);
    aoMudar((valor.slice(0, inicio) + novos + valor.slice(inicio + novos.length)).slice(0, DIGITOS));
    ir(inicio + novos.length);
  }

  function teclar(indice: number, evento: KeyboardEvent) {
    // Backspace apaga o dígito da caixa onde quer que o cursor esteja; na vazia, apaga o anterior.
    if (evento.key === "Backspace") {
      evento.preventDefault();
      const alvo = valor[indice] ? indice : indice - 1;
      if (alvo >= 0) { aoMudar(valor.slice(0, alvo) + valor.slice(alvo + 1)); ir(alvo); }
    }
    else if (evento.key === "ArrowLeft") { evento.preventDefault(); ir(indice - 1); }
    else if (evento.key === "ArrowRight") { evento.preventDefault(); ir(indice + 1); }
  }

  function colar(evento: ClipboardEvent) {
    evento.preventDefault();
    const digitos = evento.clipboardData.getData("text").replace(/\D/g, "").slice(0, DIGITOS);
    if (digitos) { aoMudar(digitos); ir(digitos.length); }
  }

  return (
    <div className={codigo.digitos} role="group" aria-label={rotulo} data-erro={erro || undefined}>
      {Array.from({ length: DIGITOS }, (_, i) => (
        <input key={i} ref={(no) => { caixas.current[i] = no; }} value={valor[i] ?? ""} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} autoFocus={focar && i === 0} disabled={desabilitado}
          aria-label={`Dígito ${i + 1} de ${DIGITOS}`} aria-invalid={erro || undefined} onFocus={(evento) => evento.target.select()} onChange={(evento) => escrever(i, evento.target.value)} onKeyDown={(evento) => teclar(i, evento)} onPaste={colar} />
      ))}
    </div>
  );
}
