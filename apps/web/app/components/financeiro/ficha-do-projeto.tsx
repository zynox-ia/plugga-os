"use client";

import { ArrowDownToLine, ArrowUpFromLine, Boxes, LayoutGrid, Maximize2, Plus, ShoppingCart, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { projetoDoCentroRespostaSchema, type Lancamento } from "@plugga/shared";

import { hojeEmManaus } from "../../lib/compras";
import { acoesDoProjeto, hrefDoProjeto, projetoDoContrato, projetoVazio, type AcoesDoCentroDeCusto, type Projeto, type ProjetoCompleto } from "../../lib/centro-de-custo";
import estilosFicha from "../compras/ficha-do-pedido.module.css";
import { FecharModal, Modal } from "../modal";
import detalhes from "../pipelines/detalhes-do-lead-modal.module.css";
import { Alert, Button, Skeleton } from "../ui";
import { BotaoDaCapa, CapaDoProjeto } from "./capa-do-projeto";
import styles from "./capa-do-projeto.module.css";
import { NovaDespesa } from "./nova-despesa";
import { NovaEntradaDoProjeto } from "./nova-entrada-do-projeto";
import { ComprasDoProjeto, EntradasDoProjeto, MaterialDoProjeto, SaidasDoProjeto } from "./registros-do-projeto";
import { VisaoGeralDoProjeto, type LadoDaFicha } from "./visao-geral-do-projeto";

type Aba = "geral" | LadoDaFicha;

type Leitura = { tipo: "lendo" } | { tipo: "erro"; naoEncontrado: boolean } | { tipo: "pronto"; projeto: ProjetoCompleto };

/**
 * A ficha em modal abre a partir do card ou do endereço compartilhável `?projeto=`. As linhas das abas só chegam
 * da API quando ela abre (`GET /api/financeiro/centro-de-custo/:id`); `doResumo` é o projeto da lista, quando está
 * nela, e dá a capa enquanto o detalhe carrega. A falha de leitura aparece dentro do modal, nunca como ficha vazia.
 */
export function FichaDoProjeto({ id, doResumo, acoes, aoFechar }: {
  id: string;
  doResumo: Projeto | null;
  /** O que a pessoa pode criar (pela sessão); o projeto inativo ainda esconde as duas. */
  acoes: AcoesDoCentroDeCusto;
  aoFechar: () => void;
}) {
  const router = useRouter();
  const [leitura, setLeitura] = useState<Leitura>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  // Depois de criar uma entrada ou saída, o projeto é lido de novo sem voltar ao carregamento: a ficha segue aberta, na mesma aba.
  const [recargas, setRecargas] = useState(0);
  useEffect(() => {
    const controle = new AbortController();
    setLeitura((atual) => (recargas > 0 && atual.tipo === "pronto" ? atual : { tipo: "lendo" }));
    fetch(`/api/financeiro/centro-de-custo/${encodeURIComponent(id)}`, { signal: controle.signal, cache: "no-store" })
      .then(async (resposta) => {
        const lido = resposta.ok ? projetoDoCentroRespostaSchema.safeParse(await resposta.json()) : null;
        setLeitura(lido?.success ? { tipo: "pronto", projeto: projetoDoContrato(lido.data.projeto) } : { tipo: "erro", naoEncontrado: resposta.status === 404 });
      })
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setLeitura({ tipo: "erro", naoEncontrado: false }); });
    return () => controle.abort();
  }, [id, tentativa, recargas]);
  // A lista atrás da ficha também lê do servidor de novo: os números do card acompanham o que se criou.
  const aoCriar = () => { setRecargas((n) => n + 1); router.refresh(); };

  const p = leitura.tipo === "pronto" ? leitura.projeto : null;
  const nome = p?.nome ?? doResumo?.nome;
  // Um Modal só, do carregamento à ficha pronta: o diálogo não reabre (nem repete a entrada) quando o detalhe chega.
  return <Modal rotulo={nome ? `Centro de custo de ${nome}` : "Centro de custo do projeto"} aoFechar={aoFechar} largura="larga" className={styles.modal}>
    {p ? <FichaCompleta projeto={p} acoes={acoes} aoCriar={aoCriar} /> : <div className={styles.layout}>
      {doResumo ? <CapaDoProjeto projeto={doResumo} acoes={<FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal>} />
        : <header className={styles.capa}>
          <div className={styles.nome}><h2 className={styles.titulo}>Centro de custo</h2></div>
          <div className={styles.acoes}><FecharModal>{(fechar) => <BotaoDaCapa redondo icone={<X />} rotulo="Fechar" onClick={fechar} />}</FecharModal></div>
        </header>}
      <div className={styles.painel}>
        {leitura.tipo === "erro"
          ? <Alert tone="danger" title={leitura.naoEncontrado ? "Projeto não encontrado" : "Não deu para carregar"}>
            {leitura.naoEncontrado ? "Este projeto não existe mais ou você não tem acesso a ele." : "Não foi possível ler o centro de custo deste projeto."}
            {leitura.naoEncontrado ? null : <> <Button variant="secondary" size="sm" onClick={() => setTentativa((n) => n + 1)}>Tentar de novo</Button></>}
          </Alert>
          : <Skeleton label="Carregando o centro de custo do projeto" />}
      </div>
    </div>}
  </Modal>;
}

function FichaCompleta({ projeto: p, acoes, aoCriar }: { projeto: ProjetoCompleto; acoes: AcoesDoCentroDeCusto; aoCriar: () => void }) {
  const id = useId();
  const podem = acoesDoProjeto(acoes, p.ativo);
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

  return <>
    <div ref={quadro} tabIndex={-1} className={styles.layout}>
      <CapaDoProjeto projeto={p} acoes={<>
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
          {aba === "geral" ? <VisaoGeralDoProjeto projeto={p} hoje={hojeEmManaus()} vazio={projetoVazio(p)} aoVerTodos={irPara} /> : null}
          {aba === "entradas" ? <EntradasDoProjeto projeto={p}
            acao={podem.entrada ? <Button icon={<Plus size={16} />} onClick={() => setCriando("entrada")}>Nova entrada</Button> : undefined} /> : null}
          {aba === "saidas" ? <SaidasDoProjeto projeto={p}
            acao={podem.saida ? <Button icon={<Plus size={16} />} onClick={() => setCriando("saida")}>Nova saída</Button> : undefined} /> : null}
          {aba === "material" ? <MaterialDoProjeto projeto={p} /> : null}
          {aba === "compras" ? <ComprasDoProjeto projeto={p} /> : null}
        </div>
      </section>
    </div>
    {criando === "entrada" && podem.entrada ? <NovaEntradaDoProjeto projeto={p} aoFechar={() => setCriando(null)}
      aoCriar={(l: Lancamento) => { setCriando(null); setAba("entradas"); setAviso(`Entrada ${l.codigo} criada em Lançamentos, vinculada a este projeto.`); aoCriar(); }} /> : null}
    {criando === "saida" && podem.saida ? <NovaDespesa projeto={p} aoFechar={() => setCriando(null)}
      aoCriar={(l: Lancamento) => { setCriando(null); setAba("saidas"); setAviso(`Saída ${l.codigo} criada em Lançamentos, vinculada a este projeto.`); aoCriar(); }} /> : null}
  </>;
}
