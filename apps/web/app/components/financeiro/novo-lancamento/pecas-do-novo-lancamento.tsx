"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ClientesDoFinanceiroResposta } from "@plugga/shared";
import { ChevronDown, IdCard, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import styles from "./novo-lancamento.module.css";

/**
 * As peças que a janela Novo lançamento e a sua variante pela linha do extrato (`novo-lancamento-do-extrato.tsx`) dividem: o selo de
 * status, a busca de cliente e a área de soltar o comprovante.
 */

export type Cliente = ClientesDoFinanceiroResposta["itens"][number];

const TOM_DO_SELO = { pendente: styles.seloPendente!, pago: styles.seloPago! } as const;

/** O selo de status do Figma: ponto e rótulo. "Recebido" usa o mesmo tom de "Pago". */
export function SeloDeStatus({ rotulo, tom }: { rotulo: string; tom: keyof typeof TOM_DO_SELO }) {
  return <span className={`${styles.selo} ${TOM_DO_SELO[tom]}`}><i aria-hidden="true" />{rotulo}</span>;
}

/** O container dos menus: eles abrem dentro do `<dialog>`, senão ficam atrás dele. */
export function useDialogo() {
  const [dialogo, setDialogo] = useState<HTMLElement | null>(null);
  return [dialogo, (elemento: HTMLElement | null) => setDialogo(elemento?.closest("dialog") ?? null)] as const;
}

/**
 * Cliente: busca no cadastro do CRM (2+ letras); escolhido, o nome fica no campo e digitar de novo troca. Pelo teclado: setas percorrem a
 * lista, Enter escolhe e Esc a fecha (sem fechar a janela); o foco não sai do campo. Se a busca falha, a lista diz e oferece tentar de novo.
 */
export function CampoDeCliente({ id, cliente, aoEscolher, erro }: { id: string; cliente: Cliente | null; aoEscolher: (c: Cliente | null) => void; erro?: string | undefined }) {
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState<Cliente[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [destaque, setDestaque] = useState(0);
  const [aberto, setAberto] = useState(false);
  const [dialogo, ref] = useDialogo();
  const listaId = useId();
  useEffect(() => {
    setFalhou(false);
    if (cliente || busca.trim().length < 2) { setAchados(null); return; }
    const controle = new AbortController();
    const espera = setTimeout(async () => {
      const r = await enviar<ClientesDoFinanceiroResposta>(`/api/financeiro/clientes?${new URLSearchParams({ busca: busca.trim() })}`, "GET", undefined, controle.signal);
      if (controle.signal.aborted) return;
      setDestaque(0);
      if (r.ok) setAchados(r.dados.itens);
      else { setAchados(null); setFalhou(true); }
    }, 250);
    return () => { clearTimeout(espera); controle.abort(); };
  }, [busca, cliente, tentativa]);
  const mostra = aberto && !cliente && (achados !== null || falhou);
  const opcoes = mostra && achados ? achados : [];
  const ativa = opcoes.length ? Math.min(destaque, opcoes.length - 1) : -1;
  const escolher = (c: Cliente) => { aoEscolher(c); setBusca(""); setAberto(false); };
  const tentarDeNovo = () => { setFalhou(false); setTentativa((n) => n + 1); };

  function teclado(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setAberto(true);
      if (opcoes.length) setDestaque((ativa + (evento.key === "ArrowDown" ? 1 : opcoes.length - 1)) % opcoes.length);
    } else if (evento.key === "Enter" && mostra) {
      evento.preventDefault();
      if (falhou) tentarDeNovo();
      else if (opcoes[ativa]) escolher(opcoes[ativa]);
    } else if (evento.key === "Escape" && mostra) {
      evento.preventDefault();
      evento.stopPropagation();
      setAberto(false);
    }
  }

  return <div ref={ref} className={m.campo}>
    <label htmlFor={id}>Cliente</label>
    <PopoverPrimitive.Root open={mostra}>
      <PopoverPrimitive.Anchor asChild>
        <div className={m.caixa} data-erro={erro ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><IdCard size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <input id={id} className={m.entrada} type="text" autoComplete="off" role="combobox" aria-expanded={mostra} aria-autocomplete="list" aria-controls={mostra ? listaId : undefined}
            aria-activedescendant={ativa >= 0 ? `${listaId}-${ativa}` : undefined} placeholder="Buscar cliente"
            value={cliente ? cliente.nome : busca} aria-invalid={erro ? true : undefined} onKeyDown={teclado}
            onFocus={() => setAberto(true)} onBlur={() => setAberto(false)}
            onChange={(e) => { if (cliente) aoEscolher(null); setBusca(e.target.value); setAberto(true); }} />
          {cliente ? <button type="button" className={styles.limpar} aria-label="Trocar o cliente" onClick={() => { aoEscolher(null); setBusca(""); }}><X size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : <ChevronDown size={18} strokeWidth={1.3} absoluteStrokeWidth className={styles.setaDoCampo} aria-hidden="true" />}
        </div>
      </PopoverPrimitive.Anchor>
      <PopoverPrimitive.Portal container={dialogo}>
        <PopoverPrimitive.Content className={styles.painel} align="start" sideOffset={6} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()} aria-label="Clientes encontrados">
          {falhou ? <div className={styles.falhaDoPainel} role="alert">
            <span>Não foi possível buscar os clientes.</span>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={tentarDeNovo}>Tentar de novo</button>
          </div> : opcoes.length ? <ul id={listaId} role="listbox" aria-label="Clientes">{opcoes.map((c, i) => <li key={c.id} id={`${listaId}-${i}`} role="option" aria-selected={i === ativa}
            onMouseEnter={() => setDestaque(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(c)}>
              <strong>{c.nome}</strong>{c.ucs.length ? <small>{c.ucs.length === 1 ? "1 UC" : `${c.ucs.length} UCs`}</small> : null}
            </li>)}</ul> : <p className={styles.vazioDoPainel}>Nenhum cliente com esse nome.</p>}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
    {erro ? <span className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}

/** A área de soltar o comprovante (PDF, JPG ou PNG até 25 MB); escolhido, mostra o nome e deixa tirar. */
export function AreaDoComprovante({ arquivo, aoEscolher, erro, obrigatorio }: { arquivo: File | null; aoEscolher: (f: File | null) => void; erro?: string | undefined; obrigatorio: boolean }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [sobre, setSobre] = useState(false);
  const idDoErro = useId();
  const soltar = (e: DragEvent) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (f) aoEscolher(f); };
  return <div className={styles.comprovante}>
    <input ref={entrada} type="file" hidden accept="application/pdf,image/jpeg,image/png" aria-label={obrigatorio ? "Comprovante (obrigatório)" : "Comprovante"} onChange={(e) => { const f = e.target.files?.[0]; if (f) aoEscolher(f); e.target.value = ""; }} />
    <div className={styles.area} data-sobre={sobre ? "true" : undefined} data-erro={erro ? "true" : undefined}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }} onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSobre(false); }} onDrop={soltar}>
      <button type="button" className={styles.areaBotao} onClick={() => entrada.current?.click()} aria-describedby={erro ? idDoErro : undefined}>
        <span className={styles.areaIcone} aria-hidden="true"><Upload size={18} strokeWidth={1.5} absoluteStrokeWidth /></span>
        <span className={styles.areaTexto}>
          <strong><span className={styles.soDesktop}>{arquivo ? arquivo.name : "Arraste o comprovante ou clique para escolher"}</span><span className={styles.soMobile}>{arquivo ? arquivo.name : "Arraste ou escolha o comprovante"}</span></strong>
          <small>{arquivo ? "Clique para trocar o arquivo" : "PDF, JPG ou PNG até 25 MB"}</small>
        </span>
      </button>
      {arquivo ? <button type="button" className={styles.areaTirar} aria-label="Tirar o comprovante" onClick={() => aoEscolher(null)}><X size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button> : null}
    </div>
    {erro ? <span id={idDoErro} className={m.erro} role="alert">{erro}</span> : null}
  </div>;
}
