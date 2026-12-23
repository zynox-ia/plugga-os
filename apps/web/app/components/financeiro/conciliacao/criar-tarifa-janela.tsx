"use client";

import {
  sugestaoDaTarifaSchema,
  type ContaCorrente,
  type CriarTarifa,
  type CriarTarifas,
  type MovimentoDoExtrato,
  type OpcoesDoFinanceiro,
  type SugestaoDaTarifa,
} from "@plugga/shared";
import { ArrowUp, Banknote, Building2, Check, FileText, Tag } from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { lerErro } from "../../../lib/clientes";
import {
  corpoDaTarifa,
  corpoDasTarifas,
  descricaoSugeridaDaTarifa,
  faixaDoLote,
  faixaDoMovimento,
  faltaNoLoteDeTarifas,
  rotuloDaContaNaJanela,
} from "../../../lib/janelas-da-conciliacao";
import { semOCampo } from "../../../lib/lancamentos-receita";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import estilos from "./criar-tarifa-janela.module.css";
import { useErroDaJanela } from "./use-erro-da-janela";
import { recusaDaApi } from "../../../lib/recusa-da-api";

type EstadoDasSugestoes = { fase: "carregando" } | { fase: "falha"; mensagem: string } | { fase: "pronta"; sugestoes: SugestaoDaTarifa[] };

/**
 * A sugestão de cada linha (`GET financeiro/conciliacao/movimentos/:id/tarifa`): a categoria de tarifas marcada na empresa e o fornecedor da última
 * tarifa da conta. Um pedido por linha da lista; `tentar` refaz depois de uma falha.
 */
function useSugestoesDaTarifa(movimentoIds: readonly string[]): { estado: EstadoDasSugestoes; tentar: () => void } {
  const [estado, setEstado] = useState<EstadoDasSugestoes>({ fase: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  const chave = movimentoIds.join(",");
  useEffect(() => {
    let ativo = true;
    setEstado({ fase: "carregando" });
    void Promise.all(chave.split(",").filter(Boolean).map(async (id): Promise<SugestaoDaTarifa> => {
      const resposta = await fetch(`/api/financeiro/conciliacao/movimentos/${id}/tarifa`);
      const payload: unknown = await resposta.json().catch(() => null);
      if (!resposta.ok) throw new Error(lerErro(payload, "Não foi possível preparar a tarifa.").mensagem);
      const lido = sugestaoDaTarifaSchema.safeParse(payload);
      if (!lido.success) throw new Error("A sugestão da tarifa veio incompleta.");
      return lido.data;
    })).then((sugestoes) => { if (ativo) setEstado({ fase: "pronta", sugestoes }); })
      .catch((e: unknown) => { if (ativo) setEstado({ fase: "falha", mensagem: e instanceof TypeError ? "Sem conexão com o servidor. Tente de novo." : e instanceof Error ? e.message : "Não foi possível preparar a tarifa." }); });
    return () => { ativo = false; };
  }, [chave, tentativa]);
  return { estado, tentar: () => setTentativa((n) => n + 1) };
}

/** As categorias de despesa ativas das empresas, para escolher quando a empresa não marcou a categoria de tarifas. */
function opcoesDeCategoria(opcoes: OpcoesDoFinanceiro | null, empresas: ReadonlySet<string>) {
  return (opcoes?.categorias ?? []).filter((c) => c.ativa && c.tipo === "despesa" && (empresas.size === 0 || empresas.has(c.empresa))).map((c) => ({ value: c.id, label: `${c.codigo} · ${c.nome}` }));
}

/** A faixa clara do topo (Figma "Linha do extrato" 380:337799): a seta de saída, o que o extrato diz e o valor em Zalando. */
function FaixaDoExtrato({ titulo, apoio, valor }: { titulo: string; apoio: string; valor: string }) {
  return <div className={estilos.faixa}>
    <span className={estilos.faixaIcone} aria-hidden="true"><ArrowUp size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
    <div className={estilos.faixaTexto}><strong>{titulo}</strong><span>{apoio}</span></div>
    <p className={estilos.faixaValor}><span className="sr-only">Valor: </span>{valor}</p>
  </div>;
}

function Casca({ titulo, subtitulo, faixa, estado, tentar, ocupado, erro, aoFechar, aoEnviar, children }: {
  titulo: string;
  subtitulo: string | undefined;
  faixa: { titulo: string; apoio: string; valor: string };
  estado: EstadoDasSugestoes;
  tentar: () => void;
  ocupado: boolean;
  erro: string | null | undefined;
  aoFechar: () => void;
  aoEnviar: () => void;
  children: ReactNode;
}) {
  const enviar = (evento: FormEvent<HTMLFormElement>) => { evento.preventDefault(); if (!ocupado && estado.fase === "pronta") aoEnviar(); };
  return <ModalPadrao titulo={titulo} {...(subtitulo ? { subtitulo } : {})} icone={Banknote} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false} onSubmit={enviar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} disabled={ocupado} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={ocupado || estado.fase !== "pronta"}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{ocupado ? "Criando…" : "Criar e conciliar"}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {erro ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{erro}</span></div> : null}
      {estado.fase === "falha" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{estado.mensagem}</span><button type="button" className={estilos.tentar} onClick={tentar}>Tentar de novo</button></div> : null}
      <FaixaDoExtrato {...faixa} />
      {children}
    </div>
  </ModalPadrao>;
}

/**
 * Criar tarifa (Figma 04C): a linha de débito do extrato vira uma despesa já paga e conciliada. A categoria de tarifas marcada na empresa vem
 * sugerida (e fixa: a API recusa outra); sem ela a pessoa escolhe. O fornecedor da última tarifa da conta vem sugerido e, quando falta, a
 * pessoa escolhe. A descrição sugerida é editável. `aoCriar` recebe o corpo já validado; quem grava é a tela.
 */
export function CriarTarifaJanela({ movimento, conta, opcoes, ocupado, erro, campos, aoFechar, aoCriar }: {
  movimento: MovimentoDoExtrato;
  conta: ContaCorrente | null;
  opcoes: OpcoesDoFinanceiro | null;
  ocupado: boolean;
  erro?: string | null | undefined;
  /** O que a API apontou por campo na recusa (`erro` é a frase dela). */
  campos?: Record<string, string> | undefined;
  aoFechar: () => void;
  aoCriar: (corpo: CriarTarifa) => void;
}) {
  const id = useId();
  const { estado, tentar } = useSugestoesDaTarifa([movimento.id]);
  const sugestao = estado.fase === "pronta" ? estado.sugestoes[0] ?? null : null;
  const [categoriaId, setCategoriaId] = useState("");
  const [fornecedorId, setFornecedorId] = useState("");
  const [descricao, setDescricao] = useState(() => descricaoSugeridaDaTarifa(movimento.descricao, movimento.dia));
  const [erros, setErros] = useState<Record<string, string>>({});
  // Só os campos que a janela mostra recebem a frase embaixo; o resto fica no alto.
  const recusa = recusaDaApi({ mensagem: erro ?? "", porCampo: campos ?? {} }, ["categoriaId", "descricao", ...(sugestao && !sugestao.fornecedor ? ["fornecedorId"] : [])]);
  const { erroVisivel, esconder, mostrar } = useErroDaJanela(erro ? recusa.geral : null);
  const doCampo = (campo: string) => erros[campo] ?? (erro ? recusa.porCampo[campo] : undefined) ?? null;
  const limpar = (campo: string) => { esconder(); setErros((e) => semOCampo(e, campo)); };
  const empresas = useMemo(() => new Set(conta ? [conta.empresa] : []), [conta]);
  const categorias = useMemo(() => opcoesDeCategoria(opcoes, empresas), [opcoes, empresas]);
  const fornecedores = useMemo(() => (opcoes?.fornecedores ?? []).map((f) => ({ value: f.id, label: f.nome })), [opcoes]);

  function criar() {
    if (!sugestao) return;
    const { corpo, porCampo } = corpoDaTarifa(movimento.id, { fornecedorId, categoriaId, descricao }, sugestao);
    setErros(porCampo);
    if (corpo) { mostrar(); aoCriar(corpo); }
  }

  const marcada = sugestao?.categoria ?? null;
  return <Casca titulo="Criar tarifa" subtitulo={conta ? rotuloDaContaNaJanela(conta) : undefined} faixa={faixaDoMovimento(movimento)} estado={estado} tentar={tentar}
    ocupado={ocupado} erro={erros.geral ?? erroVisivel} aoFechar={aoFechar} aoEnviar={criar}>
    <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} placeholder={estado.fase === "carregando" ? "Carregando…" : "Escolher a categoria"}
      opcoes={marcada ? [{ value: marcada.id, label: marcada.nome }] : categorias} valor={marcada ? marcada.id : categoriaId}
      aoMudar={(v) => { setCategoriaId(v); limpar("categoriaId"); }} erro={doCampo("categoriaId")} desabilitado={ocupado || estado.fase !== "pronta" || marcada !== null} />
    {sugestao && !sugestao.fornecedor ? <CampoDeSelecao id={`${id}-fornecedor`} rotulo="Fornecedor" icone={Building2} placeholder="Escolher o fornecedor" opcoes={fornecedores}
      valor={fornecedorId} aoMudar={(v) => { setFornecedorId(v); limpar("fornecedorId"); }} erro={doCampo("fornecedorId")} desabilitado={ocupado} /> : null}
    <CampoDeTexto id={`${id}-descricao`} rotulo="Descrição" icone={FileText} value={descricao} maxLength={200} autoComplete="off" disabled={ocupado}
      onChange={(e) => { setDescricao(e.target.value); limpar("descricao"); }} erro={doCampo("descricao")} />
  </Casca>;
}

/**
 * "Criar as N tarifas" (a seção Sem lançamento): cada linha usa a categoria marcada e o fornecedor da última tarifa da conta dela. A janela só
 * pede a categoria e o fornecedor que faltam em alguma conta, e a descrição de cada tarifa é a padrão da API.
 */
export function CriarTarifasEmLoteJanela({ movimentos, opcoes, ocupado, erro, campos, aoFechar, aoCriar }: {
  movimentos: readonly MovimentoDoExtrato[];
  opcoes: OpcoesDoFinanceiro | null;
  ocupado: boolean;
  erro?: string | null | undefined;
  /** O que a API apontou por campo na recusa (`erro` é a frase dela). */
  campos?: Record<string, string> | undefined;
  aoFechar: () => void;
  aoCriar: (corpo: CriarTarifas) => void;
}) {
  const id = useId();
  // A sugestão é por conta: um pedido pela primeira linha de cada conta.
  const porConta = useMemo(() => {
    const primeiras = new Map<string, MovimentoDoExtrato>();
    for (const mov of movimentos) if (!primeiras.has(mov.contaCorrenteId)) primeiras.set(mov.contaCorrenteId, mov);
    return [...primeiras.values()];
  }, [movimentos]);
  const { estado, tentar } = useSugestoesDaTarifa(porConta.map((mov) => mov.id));
  const [categoriaId, setCategoriaId] = useState("");
  const [fornecedorId, setFornecedorId] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const sugestoesProntas = estado.fase === "pronta" ? estado.sugestoes : [];
  const faltando = faltaNoLoteDeTarifas(sugestoesProntas);
  // Só os campos que a janela mostra recebem a frase embaixo; o resto fica no alto.
  const recusa = recusaDaApi({ mensagem: erro ?? "", porCampo: campos ?? {} }, [...(faltando.categoria ? ["categoriaId"] : []), ...(faltando.fornecedor ? ["fornecedorId"] : [])]);
  const { erroVisivel, esconder, mostrar } = useErroDaJanela(erro ? recusa.geral : null);
  const doCampo = (campo: string) => erros[campo] ?? (erro ? recusa.porCampo[campo] : undefined) ?? null;
  const limpar = (campo: string) => { esconder(); setErros((e) => semOCampo(e, campo)); };

  const contas = useMemo(() => porConta.flatMap((mov) => opcoes?.contasCorrentes.find((c) => c.id === mov.contaCorrenteId) ?? []), [porConta, opcoes]);
  const sugestoes = estado.fase === "pronta" ? estado.sugestoes : [];
  const falta = faltaNoLoteDeTarifas(sugestoes);
  const empresasSemCategoria = useMemo(() => new Set(porConta.flatMap((mov, i) => (sugestoes[i]?.categoria ? [] : opcoes?.contasCorrentes.find((c) => c.id === mov.contaCorrenteId)?.empresa ?? []))), [porConta, sugestoes, opcoes]);
  const categorias = useMemo(() => opcoesDeCategoria(opcoes, empresasSemCategoria), [opcoes, empresasSemCategoria]);
  const fornecedores = useMemo(() => (opcoes?.fornecedores ?? []).map((f) => ({ value: f.id, label: f.nome })), [opcoes]);

  function criar() {
    const { corpo, porCampo } = corpoDasTarifas(movimentos.map((mov) => mov.id), { fornecedorId, categoriaId }, falta);
    setErros(porCampo);
    if (corpo) { mostrar(); aoCriar(corpo); }
  }

  const n = movimentos.length;
  const subtitulo = contas.length === 1 ? rotuloDaContaNaJanela(contas[0]!) : porConta.length > 1 ? `${porConta.length} contas` : undefined;
  return <Casca titulo={n === 1 ? "Criar tarifa" : `Criar as ${n} tarifas`} subtitulo={subtitulo} faixa={faixaDoLote(movimentos)} estado={estado} tentar={tentar}
    ocupado={ocupado} erro={erros.geral ?? erroVisivel} aoFechar={aoFechar} aoEnviar={criar}>
    {falta.categoria ? <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} placeholder="Escolher a categoria" opcoes={categorias} valor={categoriaId}
      aoMudar={(v) => { setCategoriaId(v); limpar("categoriaId"); }} erro={doCampo("categoriaId")} desabilitado={ocupado} /> : null}
    {falta.fornecedor ? <CampoDeSelecao id={`${id}-fornecedor`} rotulo="Fornecedor" icone={Building2} placeholder="Escolher o fornecedor" opcoes={fornecedores}
      valor={fornecedorId} aoMudar={(v) => { setFornecedorId(v); limpar("fornecedorId"); }} erro={doCampo("fornecedorId")} desabilitado={ocupado} /> : null}
  </Casca>;
}
