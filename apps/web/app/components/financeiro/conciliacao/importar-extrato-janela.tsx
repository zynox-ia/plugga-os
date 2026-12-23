"use client";

import type { ContaCorrente } from "@plugga/shared";
import { Upload } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";

import { contaInicialDoExtrato, detalheDaContaNoExtrato, porqueNaoImporta, problemaDoArquivoDoExtrato, TEXTO_DO_EXTRATO } from "../../../lib/janelas-da-conciliacao";
import { empresaCurta } from "../../../lib/lancamentos-receita";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { AreaDeArquivo } from "../lancamentos/area-de-arquivo";
import { CartoesDeBanco } from "../lancamentos/cartoes-de-banco";
import estilos from "./importar-extrato-janela.module.css";
import { useErroDaJanela } from "./use-erro-da-janela";

/**
 * Importar extrato (Figma 04B): a conta como cartões com o logotipo ("Plugga · lido há 3 dias") e a área de arrastar ou clicar do arquivo OFX.
 * O botão só vale com a conta e o arquivo escolhidos, e o texto ao lado diz o que falta. O arquivo é conferido (só .ofx, até 5 MB) antes de
 * `aoImportar`; quem grava, e diz `ocupado` e `erro`, é a tela.
 */
export function ImportarExtratoJanela({ contas, contaInicial, leituras, hoje, ocupado, erro, aoFechar, aoImportar }: {
  /** As contas correntes ativas, já filtradas pela tela. */
  contas: readonly ContaCorrente[];
  contaInicial?: string | undefined;
  /** Id da conta → quando o extrato dela foi lido pela última vez (ISO); conta sem chave = sem leitura conhecida. */
  leituras: Readonly<Record<string, string>>;
  /** Hoje em Manaus (aaaa-mm-dd). */
  hoje: string;
  ocupado: boolean;
  /** A falha do envio, que a tela guardou. */
  erro?: string | null | undefined;
  aoFechar: () => void;
  aoImportar: (contaId: string, arquivo: File) => Promise<void>;
}) {
  const idDoMotivo = useId();
  const { erroVisivel, esconder, mostrar } = useErroDaJanela(erro);
  const [contaId, setContaId] = useState(() => contaInicialDoExtrato(contas, contaInicial));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erroDoArquivo, setErroDoArquivo] = useState<string | undefined>(undefined);
  const detalhes = useMemo(() => {
    const completos: Record<string, string> = {};
    const doCelular: Record<string, string> = {};
    for (const c of contas) {
      completos[c.id] = detalheDaContaNoExtrato(empresaCurta(c.empresa), leituras[c.id], hoje);
      doCelular[c.id] = empresaCurta(c.empresa);
    }
    return { completos, doCelular };
  }, [contas, leituras, hoje]);

  const porque = porqueNaoImporta(contaId, arquivo);
  const escolher = (escolhido: File | null) => {
    esconder();
    const problema = escolhido ? problemaDoArquivoDoExtrato(escolhido) : null;
    setErroDoArquivo(problema ?? undefined);
    setArquivo(problema ? null : escolhido);
  };

  async function importar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupado || porque || !arquivo) return;
    const problema = problemaDoArquivoDoExtrato(arquivo);
    if (problema) { setErroDoArquivo(problema); setArquivo(null); return; }
    mostrar();
    await aoImportar(contaId, arquivo);
  }

  return <ModalPadrao titulo="Importar extrato" subtitulo="Movimentos repetidos não entram de novo" icone={Upload} larguraDoModal={608} larguraNoMobile={358}
    aoFechar={aoFechar} saidaAnimada={false} onSubmit={importar} rodapeEntre rodapeCheioNoMobile
    rodape={<>
      {/* Com a janela em branco o motivo só é lido (Figma 04B não tem frase no rodapé); faltando um dos dois, aparece. */}
      {porque ? <span id={idDoMotivo} className={!contaId && !arquivo ? "sr-only" : estilos.motivoDoRodape}>{porque}</span> : null}
      <div className={estilos.acoes}>
        <button type="button" className={m.texto} disabled={ocupado} onClick={aoFechar}>Cancelar</button>
        <button type="submit" className={m.primario} disabled={ocupado || porque !== null} aria-describedby={porque ? idDoMotivo : undefined}>
          <Upload size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          {ocupado ? "Importando…" : <><span className={estilos.soDesktop}>Importar extrato</span><span className={estilos.soCelular}>Importar</span></>}
        </button>
      </div>
    </>}>
    <div className={estilos.conteudo}>
      {erroVisivel ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{erroVisivel}</span></div> : null}
      <CartoesDeBanco variante="grade" rotulo="Conta" contas={contas} selecionada={contaId} aoEscolher={(c) => { esconder(); setContaId(c); }} detalhes={detalhes.completos} detalhesNoCelular={detalhes.doCelular} desabilitado={ocupado} />
      <AreaDeArquivo variante="grande" arquivo={arquivo} aoEscolher={escolher} titulo="Arraste o extrato ou clique para escolher" tituloNoCelular="Arraste ou escolha o extrato" apoio={TEXTO_DO_EXTRATO}
        aceita=".ofx" rotulo="Arquivo OFX do extrato" erro={erroDoArquivo} desabilitado={ocupado} />
      {porque && (contaId || arquivo) ? <p className={estilos.motivoNoCelular}>{porque}</p> : null}
    </div>
  </ModalPadrao>;
}
