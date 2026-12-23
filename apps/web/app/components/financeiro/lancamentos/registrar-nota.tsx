"use client";

import { Calendar, Check, FileText, Hash } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { hojeEmManaus } from "../../../lib/compras";
import { problemaDoArquivoDaNf } from "../../../lib/ficha-do-lancamento";
import { corpoDoRegistroDaNf, semOCampo, MODELOS_DA_NOTA, subtituloDoFormulario, TEXTO_DO_ARQUIVO, valorParaOCampo } from "../../../lib/lancamentos-receita";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { executarAcao, type PropsDaEtapaDaReceita } from "./acoes-da-receita";
import { AreaDeArquivo } from "./area-de-arquivo";
import { CampoDeValor } from "./campo-de-valor";
import { FaixaDoLancamento } from "./faixa-do-lancamento";
import estilos from "./janelas-da-receita.module.css";
import { recusaDaApi } from "../../../lib/recusa-da-api";

type Modelo = (typeof MODELOS_DA_NOTA)[number]["valor"];

/**
 * Registrar nota (Figma 02J): o número, o modelo, a emissão e o valor da nota fiscal da cobrança, com o arquivo (PDF ou XML) se a pessoa tiver.
 * A nota entra no cadastro de Notas fiscais, vinculada à cobrança; o arquivo vai na mesma requisição, então, se a ação falhar, nada fica guardado.
 */
export function RegistrarNota({ lancamento: l, aoVoltar, aoConcluir, aoConflito }: PropsDaEtapaDaReceita) {
  const id = useId();
  const hoje = hojeEmManaus();
  const [numero, setNumero] = useState("");
  const [modelo, setModelo] = useState<Modelo>("nfse");
  const [emitidaEm, setEmitidaEm] = useState(hoje);
  const [valor, setValor] = useState(valorParaOCampo(l.valor));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDoRegistroDaNf({ numero, emitidaEm, valor, modelo }, hoje);
    const problema = arquivo ? problemaDoArquivoDaNf(arquivo) : null;
    if (problema) porCampo.arquivo = problema;
    setErros(porCampo); setFalha(null);
    if (!corpo || problema) return;
    setEnviando(true);
    const r = await executarAcao(l.id, corpo, arquivo ?? undefined);
    setEnviando(false);
    if (r.ok) { aoConcluir(r.dados); return; }
    const recusa = recusaDaApi(r.erro, ["numero", "emitidaEm", "valor", "arquivo"]);
    setErros(recusa.porCampo);
    setFalha(recusa.geral);
    if (r.erro.codigo === "CONFLITO_ESTADO") aoConflito();
  }

  return <ModalPadrao titulo="Registrar nota" subtitulo={subtituloDoFormulario(l)} icone={FileText} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoVoltar} saidaAnimada={false}
    onSubmit={registrar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoVoltar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Registrando…" : "Registrar nota"}</button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      <FaixaDoLancamento lancamento={l} />
      <div className={estilos.duplas}>
        <CampoDeTexto id={`${id}-numero`} rotulo="Número da nota" icone={Hash} inputMode="numeric" maxLength={12} autoComplete="off" autoFocus placeholder="Ex.: 1042" disabled={enviando}
          value={numero} erro={erros.numero ?? null} onChange={(e) => { setNumero(e.target.value); limpar("numero"); }} />
        <CampoDeSelecao id={`${id}-modelo`} rotulo="Modelo" icone={FileText} opcoes={MODELOS_DA_NOTA.map((o) => ({ value: o.valor, label: o.rotulo }))} valor={modelo} desabilitado={enviando}
          aoMudar={(v) => setModelo(v as Modelo)} />
      </div>
      <div className={estilos.duplas}>
        <div className={m.campo}>
          <label htmlFor={`${id}-emitida`}>Emitida em</label>
          <div className={m.caixa} data-erro={erros.emitidaEm ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-emitida`} rotulo="Emitida em" valor={emitidaEm} max={hoje} entregaForaDoLimite desabilitado={enviando} aoMudar={(dia) => { setEmitidaEm(dia); limpar("emitidaEm"); }} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.emitidaEm ? <span className={m.erro} role="alert">{erros.emitidaEm}</span> : null}
        </div>
        <CampoDeValor id={`${id}-valor`} rotulo="Valor da nota" valor={valor} erro={erros.valor} desabilitado={enviando} aoMudar={(v) => { setValor(v); limpar("valor"); }} />
      </div>
      <AreaDeArquivo arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); limpar("arquivo"); }} titulo="Arraste a nota ou clique para escolher" tituloNoCelular="Arraste ou escolha a nota"
        apoio={TEXTO_DO_ARQUIVO.nota} aceita="application/pdf,text/xml,application/xml,.xml" rotulo="Arquivo da nota (opcional)" erro={erros.arquivo} desabilitado={enviando} />
    </div>
  </ModalPadrao>;
}
