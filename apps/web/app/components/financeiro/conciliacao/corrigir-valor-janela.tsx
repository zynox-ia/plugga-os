"use client";

import { conciliarSchema, type ContaCorrente, type PainelDaConciliacao } from "@plugga/shared";
import { Check, Ellipsis, FileText, Pencil, Percent, Tag, X, type LucideIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";

import { enviar } from "../../../lib/clientes";
import { diaCurto } from "../../../lib/compras";
import { corpoDaCorrecao } from "../../../lib/ficha-do-lancamento";
import {
  diferencaDaApi,
  diferencaDaCorrecao,
  mensagemDaCorrecao,
  motivoDaCorrecao,
  motivosDaCorrecao,
  recebimentoCorrigido,
  subtituloDaCorrecao,
  valorDaJanela,
  type MotivoDaCorrecao,
} from "../../../lib/janelas-da-conciliacao";
import { fraseDaRecusa, recusaDaApi } from "../../../lib/recusa-da-api";
import { CampoDeTexto, estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FecharModal, Modal } from "../../modal";
import { LogoDaConta } from "../lancamentos/logo-do-banco";
import estilos from "./corrigir-valor-janela.module.css";

const ICONE_DO_MOTIVO: Record<MotivoDaCorrecao, LucideIcon> = { juros: Percent, desconto: Tag, errado: Pencil, outro: Ellipsis };

/**
 * Corrigir valor (Figma 04E): o par com valor diferente, o valor do Plugga OS ligado ao do banco pela diferença e o motivo em opções prontas.
 * "Corrigir e conciliar" muda o valor do lançamento para o do extrato (a mesma ação `corrigir_valor` da ficha, com o motivo na linha do tempo)
 * e, em seguida, concilia o par. A falha da API aparece dentro da janela; se só a conciliação falhar, o valor já mudou: `aoCorrigido` leva
 * o aviso que diz isso e o par fica em Sugeridos.
 * Nenhum motivo abre marcado (decisão do André, 23/12, diferente do Figma): "Desconto" quita a conta, então a pessoa é quem escolhe.
 */
export function CorrigirValorJanela({ par, correcao, banco, ocupado, aoFechar, aoCorrigido }: {
  par: PainelDaConciliacao["valorDiferente"][number];
  /** O que `correcaoDoPar` devolve: o valor do extrato como se digita e o valor que a API corrige agora. */
  correcao: { valorInicial: string; valorAtual: string };
  /** A conta do extrato, para o logotipo e o nome ("Itaú PJ"). */
  banco: Pick<ContaCorrente, "nome" | "banco"> | null;
  ocupado: boolean;
  aoFechar: () => void;
  aoCorrigido: (mensagem: string) => void;
}) {
  const id = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const noBanco = par.movimento.valor.replace(/^-/, "");
  const [escolhido, setEscolhido] = useState<MotivoDaCorrecao | null>(null);
  const [outro, setOutro] = useState("");
  const [erroDoMotivo, setErroDoMotivo] = useState<string | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const parado = ocupado || enviando;
  const abatimentoSobre = par.lancamento.comAbatimento ? par.lancamento.valor : null;

  // A largura vive no <dialog>, que o Modal cria: a variável vai direto nele (como no ModalPadrao).
  useLayoutEffect(() => {
    const dialogo = raiz.current?.closest("dialog");
    dialogo?.style.setProperty("--largura-modal", "608px");
    dialogo?.style.setProperty("--largura-modal-mobile", "358px");
  }, []);

  async function corrigir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (parado) return;
    setFalha(null);
    const motivo = motivoDaCorrecao(escolhido, outro);
    setErroDoMotivo(motivo.problema ?? null);
    if (motivo.problema !== undefined) {
      if (!escolhido) raiz.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
      return;
    }
    const { corpo, porCampo } = corpoDaCorrecao({ valor: correcao.valorInicial, motivo: motivo.motivo }, correcao.valorAtual);
    if (!corpo) { setFalha(`Não foi possível corrigir: ${porCampo.valor ?? porCampo.motivo ?? "confira o valor."}`); return; }
    const diferenca = diferencaDaApi(escolhido, motivo.motivo, noBanco, par.lancamento.esperado, par.lancamento.saldoEmAberto, abatimentoSobre);
    setEnviando(true);
    const corrigido = await enviar<Parameters<typeof recebimentoCorrigido>[0]>(`/api/financeiro/lancamentos/${par.lancamento.id}/acoes`, "POST", {
      ...corpo, ...(par.lancamento.saldoEmAberto ? { saldoEsperado: par.lancamento.saldoEmAberto } : {}), ...(par.lancamento.baixaId ? { baixaId: par.lancamento.baixaId } : {}), ...(diferenca ? { diferenca } : {}),
    });
    if (!corrigido.ok) {
      // A janela só tem o campo do motivo escrito: a recusa do valor ou do recebimento vai no alto.
      const recusa = recusaDaApi(corrigido.erro, escolhido === "outro" ? ["motivo"] : []);
      setEnviando(false); setErroDoMotivo(recusa.porCampo.motivo ?? null); setFalha(recusa.geral);
      return;
    }
    // Na cobrança, concilia o recebimento que entrou no lugar do mostrado, nunca outro dela: sem achá-lo, fica para Sugeridos.
    const novaBaixa = par.lancamento.baixaId ? recebimentoCorrigido(corrigido.dados, par.lancamento.baixaId) : null;
    const corpoDaConciliacao = conciliarSchema.safeParse({ movimentoId: par.movimento.id, lancamentoId: par.lancamento.id, ...(novaBaixa ? { baixaId: novaBaixa } : {}) });
    const conciliado = corpoDaConciliacao.success && (!par.lancamento.baixaId || novaBaixa) ? await enviar<unknown>("/api/financeiro/conciliacao/conciliar", "POST", corpoDaConciliacao.data) : null;
    setEnviando(false);
    aoCorrigido(conciliado?.ok ? mensagemDaCorrecao(par.lancamento.codigo, true) : mensagemDaCorrecao(par.lancamento.codigo, false, conciliado && !conciliado.ok ? fraseDaRecusa(conciliado.erro) : undefined));
  }

  return <Modal rotulo="Corrigir valor" largura="media" className={`${m.dialogo} ${estilos.janela}`} saidaAnimada={false} aoFechar={aoFechar}>
    <div ref={raiz} style={{ display: "contents" }}>
      <form noValidate onSubmit={(e) => void corrigir(e)} style={{ display: "contents" }}>
        <div className={estilos.topo}>
          <div className={estilos.linha}>
            <span className={estilos.selo}><i aria-hidden="true" />Valor diferente</span>
            <FecharModal>{(fechar) => <button type="button" className={estilos.fechar} aria-label="Fechar" onClick={fechar}><X size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /></button>}</FecharModal>
          </div>
          <div className={estilos.titulo}>
            <span className={estilos.icone} aria-hidden="true"><Pencil size={26} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <div className={estilos.titulos}>
              <h2>Corrigir valor</h2>
              <p>{subtituloDaCorrecao(par.lancamento.descricao || par.lancamento.favorecido, par.lancamento.codigo)}</p>
            </div>
          </div>
          <div className={estilos.valores}>
            <div className={estilos.cartao}>
              <div className={estilos.origem}>
                <span className={estilos.origemIcone} aria-hidden="true"><FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <div className={estilos.origemTexto}><strong>No Plugga OS</strong><span>Lançado em {diaCurto(par.lancamento.liquidadoEm)}</span></div>
              </div>
              <p className={estilos.valor}>{valorDaJanela(correcao.valorAtual)}</p>
            </div>
            <div className={estilos.diferenca}>
              <span className={estilos.selaDaDiferenca}><span className="sr-only">Diferença: </span>{diferencaDaCorrecao(noBanco, correcao.valorAtual)}</span>
            </div>
            <div className={`${estilos.cartao} ${estilos.cartaoDoBanco}`}>
              <div className={estilos.origem}>
                <LogoDaConta conta={banco ?? { nome: "" }} tamanho={32} />
                <div className={estilos.origemTexto}><strong>No banco</strong><span>{[banco?.nome, diaCurto(par.movimento.dia)].filter(Boolean).join(" · ")}</span></div>
              </div>
              <p className={`${estilos.valor} ${estilos.valorDoBanco}`}>{valorDaJanela(noBanco)}</p>
            </div>
          </div>
        </div>

        <div className={estilos.corpo}>
          {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
          <h3 id={`${id}-motivo`} className={estilos.pergunta}>Por que o valor mudou?</h3>
          <div className={estilos.motivos} role="radiogroup" aria-required="true" aria-labelledby={`${id}-motivo`}
            aria-invalid={!escolhido && erroDoMotivo ? true : undefined} aria-describedby={!escolhido && erroDoMotivo ? `${id}-erro` : undefined}>
            {motivosDaCorrecao(par.lancamento.saldoEmAberto, { noBanco, esperado: par.lancamento.esperado, abatimentoSobre, jurosAcimaDe: par.lancamento.jurosAcimaDe }).map((opcao) => {
              const Icone = escolhido === opcao.id ? Check : ICONE_DO_MOTIVO[opcao.id];
              return <label key={opcao.id} className={estilos.motivo} data-marcado={escolhido === opcao.id ? "true" : undefined}>
                <input type="radio" name={`${id}-motivo`} className="sr-only" value={opcao.id} checked={escolhido === opcao.id} disabled={parado}
                  onChange={() => { setEscolhido(opcao.id); setErroDoMotivo(null); }} />
                <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                <span>{opcao.rotulo}</span>
              </label>;
            })}
          </div>
          {!escolhido && erroDoMotivo ? <p id={`${id}-erro`} className={m.erro} role="alert">{erroDoMotivo}</p> : null}
          {escolhido === "outro" ? <CampoDeTexto id={`${id}-outro`} rotulo="Qual foi o motivo?" icone={FileText} value={outro} maxLength={500} autoFocus autoComplete="off" disabled={parado} placeholder="Escreva o motivo"
            onChange={(e) => { setOutro(e.target.value); setErroDoMotivo(null); }} erro={erroDoMotivo} /> : null}
        </div>

        <div className={estilos.rodape}>
          <FecharModal>{(fechar) => <button type="button" className={m.texto} disabled={parado} onClick={fechar}>Cancelar</button>}</FecharModal>
          <button type="submit" className={m.primario} disabled={parado}>
            <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{parado ? "Corrigindo…" : "Corrigir e conciliar"}
          </button>
        </div>
      </form>
    </div>
  </Modal>;
}
