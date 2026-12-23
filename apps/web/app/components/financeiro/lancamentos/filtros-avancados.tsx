"use client";

import { statusDosLancamentos, type OpcoesDoFinanceiro, type StatusDosLancamentos } from "@plugga/shared";
import { Banknote, Calendar, Clock, FolderOpen, SlidersHorizontal, Tag, User, ArrowUpDown } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { comFiltros, ROTULO_DO_STATUS, STATUS_PADRAO, type FiltrosDaTela, type TipoDoFiltro } from "../../../lib/lancamentos-tela";
import { CampoDeSelecao, estilosDoModal as m, ModalPadrao, type OpcaoPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import estilos from "./filtros-avancados.module.css";

const TODOS = "todos";
const TIPOS: readonly OpcaoPadrao[] = [{ value: TODOS, label: "Todos" }, { value: "saida", label: "Despesas" }, { value: "entrada", label: "Receitas" }];

/** Os filtros avançados (Figma 02O): Tipo, Status, Categoria, Centro de custo, Banco, Responsável e o período de vencimento. */
export function FiltrosAvancados({ filtros, opcoes, alcance, aoFechar, aoAplicar }: {
  filtros: FiltrosDaTela;
  /** Nulas quando a leitura falhou: ficam só Tipo, Status e o período. */
  opcoes: OpcoesDoFinanceiro | null;
  alcance: { saidas: boolean; entradas: boolean };
  aoFechar: () => void;
  aoAplicar: (filtros: FiltrosDaTela) => void;
}) {
  const id = useId();
  const [rascunho, setRascunho] = useState<FiltrosDaTela>(filtros);
  const mudar = (parcial: Partial<FiltrosDaTela>) => setRascunho((r) => ({ ...r, ...parcial }));
  const noQuadro = filtros.visao === "quadro";
  const cancelados = rascunho.status === "cancelados" && !noQuadro;
  const periodoInvertido = Boolean(rascunho.venceDe && rascunho.venceAte && rascunho.venceDe > rascunho.venceAte);

  const tipos = TIPOS.filter((t) => t.value === TODOS || (t.value === "saida" ? alcance.saidas : alcance.entradas));
  const status: OpcaoPadrao[] = statusDosLancamentos.map((s) => ({ value: s, label: ROTULO_DO_STATUS[s] }));
  const categorias: OpcaoPadrao[] = [{ value: TODOS, label: "Todas" }, ...(opcoes?.categorias ?? [])
    .filter((c) => c.ativa || c.id === rascunho.categoriaId)
    .filter((c) => !rascunho.tipo || c.tipo === (rascunho.tipo === "saida" ? "despesa" : "receita"))
    .filter((c) => !rascunho.empresa || c.empresa === rascunho.empresa)
    .map((c) => ({ value: c.id, label: `${c.codigo} ${c.nome}`, detalhe: c.grupo.nome }))];
  const centros: OpcaoPadrao[] = [{ value: TODOS, label: "Todos" }, ...(opcoes?.projetos ?? []).filter((p) => !rascunho.empresa || p.empresa === rascunho.empresa).map((p) => ({ value: p.id, label: p.nome }))];
  const bancos: OpcaoPadrao[] = [{ value: TODOS, label: "Todos" }, ...(opcoes?.contasCorrentes ?? []).filter((c) => (c.ativa || c.id === rascunho.contaCorrenteId) && (!rascunho.empresa || c.empresa === rascunho.empresa)).map((c) => ({ value: c.id, label: c.nome }))];
  const pessoas: OpcaoPadrao[] = [{ value: TODOS, label: "Todos" }, ...(opcoes?.responsaveis ?? []).map((p) => ({ value: p.id, label: p.nome }))];

  function aplicar(evento: FormEvent) {
    evento.preventDefault();
    if (periodoInvertido) return;
    const { tipo, categoriaId, projetoId, contaCorrenteId, responsavelId, venceDe, venceAte, status: s } = rascunho;
    aoAplicar({
      ...comFiltros(filtros, { tipo, categoriaId, projetoId, contaCorrenteId, responsavelId, venceDe: cancelados ? undefined : venceDe, venceAte: cancelados ? undefined : venceAte, ...(noQuadro ? {} : { status: s }) }),
    });
  }
  function limpar() {
    setRascunho((r) => {
      const resto: FiltrosDaTela = { ...r, status: STATUS_PADRAO };
      for (const chave of ["tipo", "categoriaId", "projetoId", "contaCorrenteId", "responsavelId", "venceDe", "venceAte"] as const) delete resto[chave];
      return resto;
    });
  }
  const escolha = (valor: string | undefined) => valor ?? TODOS;
  const aoEscolher = (campo: "categoriaId" | "projetoId" | "contaCorrenteId" | "responsavelId") => (v: string) => mudar({ [campo]: v === TODOS ? undefined : v });

  return <ModalPadrao titulo="Filtros avançados" subtitulo="Lançamentos" icone={SlidersHorizontal} larguraDoModal={608} aoFechar={aoFechar} onSubmit={aplicar} rodapeEntre rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={estilos.limpar} onClick={limpar}><span>Limpar<span className={estilos.resto}> filtros</span></span></button>
      <button type="submit" className={m.primario} disabled={periodoInvertido}><SlidersHorizontal size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Aplicar filtros</button>
    </>}>
    <div className={estilos.grade}>
      <CampoDeSelecao id={`${id}-tipo`} rotulo="Tipo" icone={ArrowUpDown} opcoes={tipos} valor={escolha(rascunho.tipo)} aoMudar={(v) => mudar({ tipo: v === TODOS ? undefined : (v as TipoDoFiltro) })} />
      {noQuadro
        ? <CampoDeSelecao id={`${id}-status`} rotulo="Status" icone={Clock} opcoes={[{ value: "quadro", label: "Pelas colunas do quadro" }]} valor="quadro" desabilitado aoMudar={() => undefined} />
        : <CampoDeSelecao id={`${id}-status`} rotulo="Status" icone={Clock} opcoes={status} valor={rascunho.status} aoMudar={(v) => mudar({ status: v as StatusDosLancamentos })} />}
      <CampoDeSelecao id={`${id}-categoria`} rotulo="Categoria" icone={Tag} opcoes={categorias} valor={escolha(rascunho.categoriaId)} desabilitado={!opcoes} aoMudar={aoEscolher("categoriaId")} />
      <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros} valor={escolha(rascunho.projetoId)} desabilitado={!opcoes} aoMudar={aoEscolher("projetoId")} />
      <CampoDeSelecao id={`${id}-banco`} rotulo="Banco" icone={Banknote} opcoes={bancos} valor={escolha(rascunho.contaCorrenteId)} desabilitado={!opcoes} aoMudar={aoEscolher("contaCorrenteId")} />
      <CampoDeSelecao id={`${id}-responsavel`} rotulo="Responsável" icone={User} opcoes={pessoas} valor={escolha(rascunho.responsavelId)} desabilitado={!opcoes} aoMudar={aoEscolher("responsavelId")} />
      <div className={m.campo}>
        <label htmlFor={`${id}-de`}>Vence de</label>
        <div className={m.caixa} data-erro={periodoInvertido ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <CampoDeData id={`${id}-de`} rotulo="Vence de" valor={rascunho.venceDe ?? ""} desabilitado={cancelados} aoMudar={(d) => mudar({ venceDe: d || undefined })} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} invalido={periodoInvertido} />
        </div>
      </div>
      <div className={m.campo}>
        <label htmlFor={`${id}-ate`}>Vence até</label>
        <div className={m.caixa} data-erro={periodoInvertido ? "true" : undefined}>
          <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
          <CampoDeData id={`${id}-ate`} rotulo="Vence até" valor={rascunho.venceAte ?? ""} desabilitado={cancelados} aoMudar={(d) => mudar({ venceAte: d || undefined })} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} invalido={periodoInvertido} alinhamento="end" />
        </div>
        {periodoInvertido ? <span className={m.erro} role="alert">O fim do período vem depois do início.</span> : null}
      </div>
    </div>
    {cancelados ? <p className={estilos.nota}>O cancelado não vence: o período não vale para ele.</p> : null}
  </ModalPadrao>;
}
