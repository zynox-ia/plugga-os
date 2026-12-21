"use client";

import { Check, CircleCheck, FileText, Mail } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { CANAIS_DE_ENVIO, corpoDoEnvio, itensDoEnvio, mensagemDaFalha, subtituloDoFormulario, type CanalDeEnvio } from "../../../lib/lancamentos-receita";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { executarAcao, type PropsDaEtapaDaReceita } from "./acoes-da-receita";
import { FaixaDoLancamento } from "./faixa-do-lancamento";
import estilos from "./janelas-da-receita.module.css";

/**
 * Registrar envio (Figma 02L): o que vai para o cliente (a nota e o boleto) e por onde foi. O envio é feito FORA do sistema (e-mail da
 * pessoa, WhatsApp, em mãos): esta janela só registra que a nota e o boleto foram enviados. Não envia nada e não existe reenvio.
 */
export function RegistrarEnvio({ lancamento: l, aoVoltar, aoConcluir, aoConflito }: PropsDaEtapaDaReceita) {
  const id = useId();
  const [canal, setCanal] = useState<CanalDeEnvio>("E-mail");
  const [outro, setOutro] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const itens = itensDoEnvio(l);

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDoEnvio({ canal, outro });
    setErros(porCampo); setFalha(null);
    if (!corpo) return;
    setEnviando(true);
    const r = await executarAcao(l.id, corpo);
    setEnviando(false);
    if (r.ok) { aoConcluir(r.dados); return; }
    setFalha(mensagemDaFalha(r.erro));
    if (r.erro.codigo === "CONFLITO_ESTADO") aoConflito();
  }

  return <ModalPadrao titulo="Registrar envio" subtitulo={subtituloDoFormulario(l)} icone={Mail} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoVoltar} saidaAnimada={false}
    onSubmit={registrar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoVoltar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Registrando…" : "Registrar envio"}</button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      <FaixaDoLancamento lancamento={l} />
      <div className={estilos.envio} role="group" aria-labelledby={`${id}-vai`}>
        <span className={estilos.rotulo} id={`${id}-vai`}>O que vai para o cliente</span>
        <ul className={estilos.arquivos}>
          {itens.map((item) => <li key={item.chave}>
            <span className={estilos.arquivoIcone} aria-hidden="true"><FileText size={16} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <span className={estilos.arquivoTexto}><strong>{item.titulo}</strong><small>{item.apoio}</small></span>
            <CircleCheck className={estilos.arquivoMarca} size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          </li>)}
        </ul>
      </div>
      <CampoDeSelecao id={`${id}-canal`} rotulo="Enviado por" icone={Mail} opcoes={CANAIS_DE_ENVIO.map((c) => ({ value: c, label: c }))} valor={canal} desabilitado={enviando}
        aoMudar={(v) => { setCanal(v as CanalDeEnvio); setErros({}); }} erro={canal === "Outro" ? null : (erros.canal ?? null)} />
      {canal === "Outro" ? <CampoDeTexto id={`${id}-outro`} rotulo="Por onde?" icone={Mail} maxLength={60} autoComplete="off" autoFocus placeholder="Ex.: correio, portal do cliente" disabled={enviando}
        value={outro} erro={erros.canal ?? null} onChange={(e) => { setOutro(e.target.value); setErros({}); }} /> : null}
      <p className={estilos.apoio}>O envio é feito fora do Plugga OS. Aqui você só registra que a nota e o boleto foram enviados.</p>
    </div>
  </ModalPadrao>;
}
