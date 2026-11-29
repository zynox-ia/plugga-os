"use client";

import { ArrowDownToLine, ArrowUpFromLine, Boxes, LayoutGrid, Maximize2, ShoppingCart, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { hojeEmManaus } from "../../lib/compras";
import { hrefDoProjeto, projetoVazio, type Projeto } from "../../lib/prototipo-centro-de-custo";
import { FecharModal, Modal } from "../modal";
import { BotaoDaCapa, CapaDoProjeto } from "./capa-do-projeto";
import styles from "./capa-do-projeto.module.css";
import { NovaDespesa } from "./nova-despesa";
import { NovaEntradaDoProjeto } from "./nova-entrada-do-projeto";
import { ComprasDoProjeto, EntradasDoProjeto, MaterialDoProjeto, SaidasDoProjeto, type TelasDeOrigem } from "./registros-do-projeto";
import { VisaoGeralDoProjeto, type LadoDaFicha } from "./visao-geral-do-projeto";

type Aba = "geral" | LadoDaFicha;

/**
 * A ficha do projeto em modal (PLU-362), na direção B aprovada pelo André ("capa e salas"): a capa marinho
 * com o avatar do cliente, o tipo do projeto e as ações (Nova entrada, Nova saída, página inteira, fechar),
 * as abas em pílula — a ativa com o fundo da cor do seu sentido — e cada lado numa sala da sua cor. Abre a
 * partir do card, com o endereço `?projeto=` (compartilhável); Esc fecha e devolve o foco ao card.
 *
 * Só leitura, com os dois atalhos da capa: Nova entrada e Nova saída criam o lançamento em Lançamentos com
 * o cliente e o projeto já preenchidos (no protótipo, em memória).
 */
export function FichaDoProjeto({ projeto: p, outros, abre, hrefDe, aoFechar }: {
  projeto: Projeto;
  outros: readonly Projeto[];
  abre: TelasDeOrigem;
  /** O endereço da ficha de outro projeto (a lista por baixo, com a ficha dele aberta). */
  hrefDe: (id: string) => string;
  aoFechar: () => void;
}) {
  const id = useId();
  const [aba, setAba] = useState<Aba>("geral");
  const [criando, setCriando] = useState<"entrada" | "saida" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const rolagem = useRef<HTMLElement | null>(null);
  const quadro = useRef<HTMLDivElement | null>(null);
  // O showModal() põe o foco no primeiro botão (Nova entrada), e o Chrome mostra o anel ao abrir pelo endereço.
  // O foco inicial vai para o próprio quadro da ficha, sem anel: o primeiro Tab segue para a capa e as abas.
  useEffect(() => { quadro.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  // Trocar de aba ou de projeto volta ao topo do painel.
  useEffect(() => { rolagem.current?.scrollTo?.({ top: 0 }); }, [aba, p.id]);

  const abas: { id: Aba; titulo: string; curto: string; conta?: number; icone: LucideIcon; classe?: string }[] = [
    { id: "geral", titulo: "Visão geral", curto: "Geral", icone: LayoutGrid },
    { id: "entradas", titulo: "Entradas", curto: "Entradas", conta: p.entradas.length, icone: ArrowDownToLine, classe: styles.abaEntradas },
    { id: "saidas", titulo: "Saídas", curto: "Saídas", conta: p.saidas.length, icone: ArrowUpFromLine, classe: styles.abaSaidas },
    { id: "material", titulo: "Material do estoque", curto: "Material", conta: p.material.length, icone: Boxes, classe: styles.abaMaterial },
    { id: "compras", titulo: "Compras", curto: "Compras", conta: p.compras.length, icone: ShoppingCart, classe: styles.abaCompras },
  ];
  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const i = abas.findIndex((a) => a.id === aba);
    const j = evento.key === "ArrowRight" ? (i + 1) % abas.length : evento.key === "ArrowLeft" ? (i - 1 + abas.length) % abas.length : evento.key === "Home" ? 0 : evento.key === "End" ? abas.length - 1 : null;
    if (j === null) return;
    evento.preventDefault(); setAba(abas[j]!.id); botoes.current[j]?.focus();
  }
  function irPara(lado: LadoDaFicha) {
    setAba(lado);
    botoes.current[abas.findIndex((a) => a.id === lado)]?.focus();
  }

  return <Modal rotulo={`Centro de custo de ${p.nome}`} aoFechar={aoFechar} largura="larga" className={styles.modal}>
    <div ref={quadro} tabIndex={-1} className={styles.layout}>
      <CapaDoProjeto projeto={p} abre={abre} acoes={<>
        <BotaoDaCapa tom="entrada" icone={<ArrowDownToLine />} rotulo="Nova entrada" curto="Entrada" onClick={() => setCriando("entrada")} />
        <BotaoDaCapa tom="saida" icone={<ArrowUpFromLine />} rotulo="Nova saída" curto="Saída" onClick={() => setCriando("saida")} />
        <BotaoDaCapa redondo icone={<Maximize2 />} rotulo="Abrir em página inteira" href={hrefDoProjeto(p.id)} />
        <FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal>
      </>} />
      <div className={styles.abas} role="tablist" aria-label="Seções do centro de custo" aria-orientation="horizontal" onKeyDown={navegar}>
        {abas.map((a, i) => <button key={a.id} ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${a.id}`} aria-selected={aba === a.id} aria-controls={`${id}-painel`}
          aria-label={a.conta !== undefined ? `${a.titulo} ${a.conta}` : a.titulo} tabIndex={aba === a.id ? 0 : -1} className={`${styles.aba} ${a.classe ?? ""}`} onClick={() => setAba(a.id)}>
          <a.icone aria-hidden="true" /><span className={styles.abaLonga}>{a.titulo}</span><span className={styles.abaCurta} aria-hidden="true">{a.curto}</span>{a.conta !== undefined ? <span className={styles.conta}>{a.conta}</span> : null}
        </button>)}
      </div>
      <section ref={rolagem} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} tabIndex={0} className={styles.rolagem}>
        {aviso ? <p role="status" className={`aviso aviso--sucesso ${styles.aviso}`}>{aviso}</p> : null}
        <div className={styles.painel}>
          {aba === "geral" ? <VisaoGeralDoProjeto projeto={p} outros={outros} abre={abre} hrefDe={hrefDe} hoje={hojeEmManaus()} vazio={projetoVazio(p)} aoVerTodos={irPara} /> : null}
          {aba === "entradas" ? <EntradasDoProjeto projeto={p} abre={abre} /> : null}
          {aba === "saidas" ? <SaidasDoProjeto projeto={p} abre={abre} /> : null}
          {aba === "material" ? <MaterialDoProjeto projeto={p} abre={abre} /> : null}
          {aba === "compras" ? <ComprasDoProjeto projeto={p} abre={abre} /> : null}
        </div>
      </section>
    </div>
    {criando === "entrada" ? <NovaEntradaDoProjeto projeto={p} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAba("entradas"); setAviso("Entrada criada em Lançamentos, vinculada a este projeto."); }} /> : null}
    {criando === "saida" ? <NovaDespesa projetos={[p]} projeto={p} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAba("saidas"); setAviso("Saída criada em Lançamentos, vinculada a este projeto."); }} /> : null}
  </Modal>;
}
