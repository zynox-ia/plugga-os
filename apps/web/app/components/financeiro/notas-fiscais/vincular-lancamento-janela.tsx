"use client";

import { ArrowDown, Banknote, Check, FileText, Search } from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { hojeEmManaus, valorEmReais } from "../../../lib/compras";
import { ROTULO_DA_EMPRESA_NA_NOTA, type NotaFiscal } from "../../../lib/notas-fiscais";
import { opcoesDasNotas } from "../../../lib/notas-fiscais-api";
import {
  apoioDaNotaNaFaixa,
  apoioDoLancamento,
  avisoDaNotaVinculada,
  filtrarLancamentos,
  lancamentosParaVincular,
  mesmoValorDaNota,
  tituloDaNota,
  type LancamentoDasOpcoes,
} from "../../../lib/notas-fiscais-janelas";
import { vincularNotaAoLancamento } from "../../../lib/notas-fiscais-janelas-api";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import estilos from "./vincular-lancamento-janela.module.css";
import { fraseDaRecusa } from "../../../lib/recusa-da-api";

/**
 * Vincular lançamento (Figma 05F): só para a nota emitida que ainda não tem lançamento. Lista as receitas da mesma empresa e do mesmo cliente que ainda
 * não têm nota; a de mesmo valor vem na frente e marcada "mesmo valor". Vincular grava pela correção da nota (`PATCH`), com o motivo automático
 * "Vinculada ao lançamento <código>.". Ao gravar, chama `aoConcluido` com o aviso que a página mostra e fecha.
 */
export function VincularLancamentoJanela({ nota, aoFechar, aoConcluido }: {
  nota: NotaFiscal;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const hoje = useMemo(() => hojeEmManaus(), []);
  const [lista, setLista] = useState<LancamentoDasOpcoes[] | "carregando" | "erro">("carregando");
  const [busca, setBusca] = useState("");
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const aborto = new AbortController();
    void opcoesDasNotas({ tipo: nota.tipo, empresa: nota.empresa, contraparteId: nota.contraparte.id }, aborto.signal).then((r) => {
      if (aborto.signal.aborted) return;
      if (!r.ok) { setLista("erro"); return; }
      const lancamentos = lancamentosParaVincular(r.dados.lancamentos, nota);
      setLista(lancamentos);
      // O de mesmo valor já vem marcado: na maioria das vezes é o que a pessoa quer.
      const igual = lancamentos.find((l) => mesmoValorDaNota(nota, l));
      if (igual) setEscolhido(igual.id);
    });
    return () => aborto.abort();
  }, [nota]);

  const visiveis = Array.isArray(lista) ? filtrarLancamentos(lista, busca) : [];
  const alvo = Array.isArray(lista) ? lista.find((l) => l.id === escolhido) ?? null : null;

  async function vincular(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || !alvo) return;
    setEnviando(true);
    setFalha(null);
    const r = await vincularNotaAoLancamento(nota.id, alvo);
    if (r.ok) { aoConcluido(avisoDaNotaVinculada(nota, alvo.codigo)); aoFechar(); return; }
    setEnviando(false);
    setFalha(fraseDaRecusa(r.erro));
  }

  return <ModalPadrao titulo="Vincular lançamento" subtitulo={`Só receitas da ${ROTULO_DA_EMPRESA_NA_NOTA[nota.empresa]} ainda sem nota`} icone={Banknote} larguraDoModal={608} larguraNoMobile={358}
    aoFechar={aoFechar} saidaAnimada={false} onSubmit={(e) => void vincular(e)} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || !alvo}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Vinculando…" : "Vincular"}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}

      <div className={estilos.faixa}>
        <span className={estilos.faixaIcone} aria-hidden="true"><FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <div className={estilos.faixaTexto}>
          <strong>{nota.contraparte.nome}</strong>
          <span><span className={estilos.soDesktop}>{apoioDaNotaNaFaixa(nota)}</span><span className={estilos.soCelular}>{tituloDaNota(nota)}</span></span>
        </div>
        <p className={estilos.faixaValor}><span className="sr-only">Valor: </span>{valorEmReais(nota.valor)}</p>
      </div>

      <div className={m.caixa}>
        <span className={m.caixaIcone} aria-hidden="true"><Search size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <input id={`${id}-busca`} className={m.entrada} type="search" aria-label="Buscar lançamento" value={busca} autoComplete="off" placeholder="Buscar código ou descrição…"
          disabled={enviando || !Array.isArray(lista)} onChange={(e) => setBusca(e.target.value)} />
      </div>

      {lista === "carregando" ? <p className={estilos.estado} role="status">Buscando os lançamentos…</p>
        : lista === "erro" ? <p className={estilos.estado} role="alert">Não foi possível carregar os lançamentos. Feche e tente de novo.</p>
          : lista.length === 0 ? <p className={estilos.estado} role="status">Nenhuma receita de {nota.contraparte.nome} está sem nota na {ROTULO_DA_EMPRESA_NA_NOTA[nota.empresa]}.</p>
            : visiveis.length === 0 ? <p className={estilos.estado} role="status">Nenhum lançamento com “{busca.trim()}”.</p>
              : <div className={estilos.lista} role="radiogroup" aria-label="Lançamentos sem nota">
                {visiveis.map((l) => {
                  const marcado = l.id === escolhido;
                  const igual = mesmoValorDaNota(nota, l);
                  return <label key={l.id} className={estilos.opcao} data-marcado={marcado ? "true" : undefined}>
                    <input type="radio" name={`${id}-lancamento`} className="sr-only" value={l.id} checked={marcado} disabled={enviando} onChange={() => setEscolhido(l.id)} />
                    <span className={estilos.opcaoIcone} aria-hidden="true"><ArrowDown size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                    <span className={estilos.opcaoTexto}><strong>{l.descricao}</strong><small>{apoioDoLancamento(l, hoje)}</small></span>
                    <span className={estilos.opcaoValor}><b>{valorEmReais(l.valor)}</b>{igual ? <small>mesmo valor</small> : null}</span>
                    <span className={estilos.radio} aria-hidden="true"><i /></span>
                  </label>;
                })}
              </div>}
    </div>
  </ModalPadrao>;
}
