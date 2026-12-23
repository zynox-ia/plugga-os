"use client";

import type { ModeloDeRelatorio, RelatorioSalvo } from "@plugga/shared";
import { ArrowLeft, ArrowRight, Check, FileText } from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";

import { hojeEmManaus } from "../../../../lib/compras";
import {
  avisoDoRelatorioEDoModelo, avisoDoRelatorioGerado, avisoDoRelatorioSalvo, avisoSoDoRelatorio, nomeDaCopia, nomeSugerido, periodoDoRascunho,
  rascunhoDoSalvo, rascunhoNovo, tipoDeRelatorio, TIPOS_DE_RELATORIO, type Rascunho,
} from "../../../../lib/relatorios-novo";
import { estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { FormularioDoRelatorio } from "./formulario-do-relatorio";
import { gravarSalvo } from "./gravar-salvo";
import { ICONE_DO_TIPO } from "./icones-dos-tipos";
import estilos from "./novo-relatorio-janela.module.css";
import { useModelosDaEquipe } from "./use-opcoes-do-relatorio";
import { useRascunhoDoRelatorio } from "./use-rascunho-do-relatorio";
import { fraseDaRecusa } from "../../../../lib/recusa-da-api";

/** De onde o Novo relatório parte: um dos 8 tipos de fábrica, ou um relatório ou modelo salvo (a janela abre já no passo 2, preenchida). */
export type ModeloInicial = ModeloDeRelatorio | RelatorioSalvo;

function rascunhoDeUmModeloInicial(inicial: ModeloInicial | undefined, hoje: string): Rascunho {
  if (inicial === undefined) return rascunhoNovo("categorias", hoje);
  if (typeof inicial === "string") return rascunhoNovo(inicial, hoje);
  return rascunhoDoSalvo(inicial, hoje, inicial.especie === "relatorio" ? nomeDaCopia(inicial.nome) : "");
}

/**
 * Novo relatório (Figma 07G e 07H), em dois passos: (1) o tipo, em cartões (o marcado em verde claro com borda), com os "Modelos da equipe"
 * como atalhos para o passo 2; (2) nome, período, o que analisar, agrupar por, empresa, contar pela data de e os filtros em chips, com
 * "Salvar também como modelo da equipe". O título é a ação e o tipo vai no subtítulo. Grava em `POST /financeiro/relatorios/salvos`.
 *
 * Com `modeloInicial` abre já no passo 2 (Voltar leva ao passo 1). Com `relatorio` é a EDIÇÃO: a mesma janela, já preenchida, "Editar
 * relatório", sem o passo 1 e sem o interruptor, e grava em `PATCH`. Os erros da API aparecem no campo certo.
 *
 * Em sucesso chama `aoConcluido(mensagem, relatorioId)` e depois `aoFechar()`.
 */
export function NovoRelatorioJanela({ aoFechar, aoConcluido, modeloInicial, relatorio, rascunhoInicial }: {
  aoFechar: () => void;
  aoConcluido: (mensagem: string, relatorioId?: string) => void;
  modeloInicial?: ModeloInicial;
  /** Modo edição: o relatório aberto; a janela vira "Editar relatório" e grava com `PATCH`. */
  relatorio?: RelatorioSalvo;
  /** O que a janela Usar modelo já tinha (nome, período, empresa) ao pedir "Ajustar filtros": abre no passo 2 com isso. */
  rascunhoInicial?: Rascunho;
}) {
  const hoje = useMemo(() => hojeEmManaus(), []);
  const editando = relatorio !== undefined;
  const [passo, setPasso] = useState<1 | 2>(editando || modeloInicial !== undefined || rascunhoInicial !== undefined ? 2 : 1);
  const [tipoEscolhido, setTipoEscolhido] = useState<ModeloDeRelatorio>(() => (editando ? relatorio.modelo : typeof modeloInicial === "string" ? modeloInicial : modeloInicial?.modelo ?? "categorias"));
  const [salvarComoModelo, setSalvarComoModelo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const baseDoNome = useRef(typeof modeloInicial === "object" && modeloInicial.especie === "modelo" ? modeloInicial.nome : tipoDeRelatorio(tipoEscolhido).nome);
  const modelosDaEquipe = useModelosDaEquipe();

  const estado = useRascunhoDoRelatorio(
    editando ? rascunhoDoSalvo(relatorio, hoje) : rascunhoInicial ?? rascunhoDeUmModeloInicial(modeloInicial, hoje),
    editando ? {} : { sugerirNome: (r) => nomeSugerido(baseDoNome.current, r.de, r.ate) },
  );
  const { rascunho, busca } = estado;
  const tipo = tipoDeRelatorio(rascunho.modelo);

  const jaPassouPeloPasso2 = useRef(passo === 2);

  function continuar() {
    setGeral(null);
    if (tipoEscolhido !== rascunho.modelo || !jaPassouPeloPasso2.current) {
      baseDoNome.current = tipoDeRelatorio(tipoEscolhido).nome;
      estado.trocarRascunho(rascunhoNovo(tipoEscolhido, hoje));
    }
    jaPassouPeloPasso2.current = true;
    setPasso(2);
  }
  function usarModeloDaEquipe(modelo: RelatorioSalvo) {
    setGeral(null);
    baseDoNome.current = modelo.nome;
    setTipoEscolhido(modelo.modelo);
    estado.trocarRascunho(rascunhoDoSalvo(modelo, hoje, ""));
    jaPassouPeloPasso2.current = true;
    setPasso(2);
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    if (passo === 1) { continuar(); return; }
    if (estado.aguardando || estado.falhou) return;
    setGeral(null);
    const corpo = estado.conferir(editando ? relatorio.especie : "relatorio", periodoDoRascunho(rascunho));
    if (!corpo) { setGeral("Confira os campos destacados."); return; }
    setEnviando(true);
    const gravado = await gravarSalvo(corpo, relatorio?.id);
    if (!gravado.ok) { setEnviando(false); setGeral(estado.mostrarErroDaApi(gravado.erro)); return; }
    let mensagem = editando ? avisoDoRelatorioSalvo(gravado.relatorio.nome) : avisoDoRelatorioGerado(gravado.relatorio.nome);
    if (salvarComoModelo && !editando) {
      const modelo = await gravarSalvo({ ...corpo, especie: "modelo" });
      mensagem = modelo.ok ? avisoDoRelatorioEDoModelo(gravado.relatorio.nome) : avisoSoDoRelatorio(gravado.relatorio.nome, fraseDaRecusa(modelo.erro));
    }
    setEnviando(false);
    aoConcluido(mensagem, gravado.relatorio.id);
    aoFechar();
  }

  const titulo = editando ? "Editar relatório" : "Novo relatório";
  const subtitulo = passo === 1 ? "Escolha o que você quer ver" : tipo.subtitulo;
  const bloqueado = estado.aguardando || estado.falhou;
  const idsSalvos = estado.idsSalvos ? estado.idsSalvos.split(",") : [];

  return <ModalPadrao titulo={titulo} subtitulo={subtitulo} icone={passo === 1 ? FileText : ICONE_DO_TIPO[rascunho.modelo]}
    larguraDoModal={passo === 1 ? 680 : 640} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false} onSubmit={(e) => { void enviar(e); }}
    rodapeEntre={passo === 2} rodapeCheioNoMobile
    rodape={passo === 1 ? <>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario}><ArrowRight size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Continuar</button>
    </> : <>
      {editando
        ? <button type="button" className={m.texto} disabled={enviando} onClick={aoFechar}>Cancelar</button>
        : <button type="button" className={m.texto} disabled={enviando} onClick={() => { setGeral(null); setTipoEscolhido(rascunho.modelo); setPasso(1); }}>
          <ArrowLeft size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Voltar</button>}
      <button type="submit" className={m.primario} disabled={enviando || bloqueado}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Salvando…" : editando ? "Salvar" : "Gerar relatório"}
      </button>
    </>}>
    {passo === 1 ? <div className={estilos.passo}>
      <div className={estilos.tipos} role="radiogroup" aria-label="Tipo de relatório">
        {TIPOS_DE_RELATORIO.map((t) => {
          const Icone = ICONE_DO_TIPO[t.id];
          return <button key={t.id} type="button" role="radio" aria-checked={tipoEscolhido === t.id} className={estilos.tipo} onClick={() => setTipoEscolhido(t.id)}>
            <span className={estilos.tipoIcone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={estilos.tipoTexto}><strong>{t.nome}</strong><small>{t.apoio}</small></span>
            <span className={estilos.radio} aria-hidden="true"><i /></span>
          </button>;
        })}
      </div>
      {modelosDaEquipe.leitura.estado === "pronto" && modelosDaEquipe.leitura.dados.length ? <section className={estilos.equipe} aria-labelledby="modelos-da-equipe">
        <h3 id="modelos-da-equipe">Modelos da equipe</h3>
        <div className={estilos.atalhos}>
          {modelosDaEquipe.leitura.dados.map((modelo) => <button key={modelo.id} type="button" className={estilos.atalho} onClick={() => usarModeloDaEquipe(modelo)}>
            <FileText size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{modelo.nome}</span>
          </button>)}
        </div>
      </section> : null}
      {modelosDaEquipe.leitura.estado === "erro" ? <p className={estilos.apoio}>Não deu para carregar os modelos da equipe.{" "}
        <button type="button" onClick={modelosDaEquipe.recarregar}>Tentar de novo</button></p> : null}
    </div> : <FormularioDoRelatorio modo="relatorio" estado={estado} hoje={hoje} desabilitado={enviando} tipoEditavel={false}
      {...(editando ? {} : { salvarComoModelo: { ligado: salvarComoModelo, aoMudar: setSalvarComoModelo } })}>
      {geral ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{geral}</span></div> : null}
      {estado.busca.leitura.estado === "erro" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não deu para carregar as opções dos filtros.</span>
        <button type="button" className={estilos.tentar} onClick={busca.recarregar}>Tentar de novo</button></div> : null}
      {estado.busca.leitura.estado !== "erro" && estado.falhou ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não foi possível ler os filtros salvos deste relatório.</span>
        <button type="button" className={estilos.tentar} onClick={() => busca.resolver(idsSalvos, true)}>Tentar de novo</button></div> : null}
    </FormularioDoRelatorio>}
  </ModalPadrao>;
}
