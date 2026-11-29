"use client";

import { ArrowDownToLine, ArrowUpFromLine, Boxes, LayoutGrid, Maximize2, Plus, ShoppingCart, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { hojeEmManaus } from "../../lib/compras";
import { hrefDoProjeto, projetoVazio, type Projeto } from "../../lib/prototipo-centro-de-custo";
import estilosFicha from "../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../modal";
import detalhes from "../pipelines/detalhes-do-lead-modal.module.css";
import { Button } from "../ui";
import { BotaoDaCapa, CapaDoProjeto } from "./capa-do-projeto";
import styles from "./capa-do-projeto.module.css";
import { NovaDespesa } from "./nova-despesa";
import { NovaEntradaDoProjeto } from "./nova-entrada-do-projeto";
import { ComprasDoProjeto, EntradasDoProjeto, MaterialDoProjeto, SaidasDoProjeto, type TelasDeOrigem } from "./registros-do-projeto";
import { VisaoGeralDoProjeto, type LadoDaFicha } from "./visao-geral-do-projeto";

type Aba = "geral" | LadoDaFicha;

/**
 * A ficha em modal abre a partir do card ou do endereço compartilhável `?projeto=`.
 * As ações em Entradas e Saídas preenchem o cliente e o projeto no formulário correspondente.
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
  // O primeiro Tab segue do quadro para os controles da capa e as abas.
  useEffect(() => { quadro.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  // Trocar de aba ou de projeto volta ao topo do painel.
  useEffect(() => {
    rolagem.current?.scrollTo({ top: 0 });
    quadro.current?.scrollTo({ top: 0 });
  }, [aba, p.id]);

  const abas: { id: Aba; titulo: string; curto: string; conta?: number; icone: LucideIcon }[] = [
    { id: "geral", titulo: "Visão geral", curto: "Geral", icone: LayoutGrid },
    { id: "entradas", titulo: "Entradas", curto: "Entradas", conta: p.entradas.length, icone: ArrowDownToLine },
    { id: "saidas", titulo: "Saídas", curto: "Saídas", conta: p.saidas.length, icone: ArrowUpFromLine },
    { id: "material", titulo: "Material do estoque", curto: "Material", conta: p.material.length, icone: Boxes },
    { id: "compras", titulo: "Compras", curto: "Compras", conta: p.compras.length, icone: ShoppingCart },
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
        <BotaoDaCapa redondo icone={<Maximize2 />} rotulo="Abrir em página inteira" href={hrefDoProjeto(p.id)} />
        <FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal>
      </>} />
      <div className={`${detalhes.navegacao} ${estilosFicha.abas} ${styles.abasDoModal}`} role="tablist" aria-label="Seções do centro de custo" aria-orientation="horizontal" onKeyDown={navegar}>
        {abas.map((a, i) => <div key={a.id}>
          <button ref={(el) => { botoes.current[i] = el; }} type="button" role="tab" id={`${id}-${a.id}`} aria-selected={aba === a.id} aria-controls={`${id}-painel`}
            aria-label={a.conta !== undefined ? `${a.titulo} ${a.conta}` : a.titulo} tabIndex={aba === a.id ? 0 : -1} className={detalhes.abaBotao} onClick={() => setAba(a.id)}>
            <a.icone size={15} aria-hidden="true" />
            <span><span className={estilosFicha.abaLonga}>{a.titulo}</span><span className={estilosFicha.abaCurta} aria-hidden="true">{a.curto}</span>{a.conta !== undefined ? <span className={estilosFicha.contaAba}> {a.conta}</span> : null}</span>
          </button>
        </div>)}
      </div>
      <section ref={rolagem} id={`${id}-painel`} role="tabpanel" aria-labelledby={`${id}-${aba}`} tabIndex={0} className={styles.rolagem}>
        {aviso ? <p role="status" className={`aviso aviso--sucesso ${styles.aviso}`}>{aviso}</p> : null}
        <div className={styles.painel}>
          {aba === "geral" ? <VisaoGeralDoProjeto projeto={p} outros={outros} abre={abre} hrefDe={hrefDe} hoje={hojeEmManaus()} vazio={projetoVazio(p)} aoVerTodos={irPara} /> : null}
          {aba === "entradas" ? <EntradasDoProjeto projeto={p} abre={abre}
            acao={<Button size="sm" icon={<Plus size={14} />} onClick={() => setCriando("entrada")}>Nova entrada</Button>} /> : null}
          {aba === "saidas" ? <SaidasDoProjeto projeto={p} abre={abre}
            acao={<Button size="sm" icon={<Plus size={14} />} onClick={() => setCriando("saida")}>Nova saída</Button>} /> : null}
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
