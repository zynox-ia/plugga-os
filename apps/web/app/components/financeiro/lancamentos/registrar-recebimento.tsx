"use client";

import { ArrowDown, Calendar, Check } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { hojeEmManaus } from "../../../lib/compras";
import { contasDaEmpresa, problemaDoAnexo } from "../../../lib/ficha-do-lancamento";
import { contaPadraoDoRecebimento, corpoDoRecebimento, empresaCurta, mensagemDaFalha, recusaDoRecebimento, semOCampo, subtituloDoFormulario, TEXTO_DO_ARQUIVO, valorParaOCampo } from "../../../lib/lancamentos-receita";
import { estilosDoModal as m, ModalPadrao } from "../../clientes/base/modal-padrao";
import { CampoDeData } from "../../ui/campo-de-data";
import { enviarAnexo, executarAcao, type PropsDoRecebimento } from "./acoes-da-receita";
import { AreaDeArquivo } from "./area-de-arquivo";
import { CampoDeValor } from "./campo-de-valor";
import { CartoesDeBanco } from "./cartoes-de-banco";
import { FaixaDoLancamento } from "./faixa-do-lancamento";
import estilos from "./janelas-da-receita.module.css";

/**
 * Registrar recebimento (Figma 02N): o dia (não futuro), o valor que entrou (pode diferir do cobrado), o banco e o comprovante, que é opcional.
 * Com comprovante, o arquivo é anexado (tipo comprovante) antes de registrar. O banco abre na conta da cobrança.
 */
export function RegistrarRecebimento({ lancamento: l, opcoes, aoVoltar, aoConcluir, aoConflito }: PropsDoRecebimento) {
  const id = useId();
  const hoje = hojeEmManaus();
  const contas = opcoes ? contasDaEmpresa(opcoes, l.empresa, l.contaCorrente?.id) : [];
  const [recebidoEm, setRecebidoEm] = useState(hoje);
  const [valor, setValor] = useState(valorParaOCampo(l.saldoEmAberto ?? l.valor));
  const [conta, setConta] = useState(() => contaPadraoDoRecebimento(l, contas));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [anexou, setAnexou] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDoRecebimento({ contaCorrenteId: conta, recebidoEm, valor, saldoEsperado: l.saldoEmAberto }, hoje);
    const problema = arquivo && !anexou ? problemaDoAnexo(arquivo) : null;
    if (problema) porCampo.comprovante = problema;
    setErros(porCampo); setFalha(null);
    if (!corpo || problema) return;
    setEnviando(true);
    if (arquivo && !anexou) {
      const anexado = await enviarAnexo(l.id, "comprovante", arquivo, { paraBaixa: "recebimento", saldoEsperado: l.saldoEmAberto });
      if (!anexado.ok) {
        setEnviando(false);
        // A cobrança mudou em outra aba: o aviso é da janela inteira, e os detalhes se recarregam.
        if (anexado.erro.codigo === "CONFLITO_ESTADO") { setFalha(anexado.erro.mensagem); aoConflito(); }
        else setErros({ comprovante: mensagemDaFalha(anexado.erro) });
        return;
      }
      setAnexou(true);
    }
    const r = await executarAcao(l.id, corpo);
    setEnviando(false);
    if (r.ok) { aoConcluir(r.dados); return; }
    const recusa = recusaDoRecebimento(r.erro, arquivo !== null);
    setErros(recusa.porCampo);
    setFalha(recusa.falha);
    if (r.erro.codigo === "CONFLITO_ESTADO") aoConflito();
  }

  return <ModalPadrao titulo="Registrar recebimento" subtitulo={subtituloDoFormulario(l)} icone={ArrowDown} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoVoltar} saidaAnimada={false}
    onSubmit={registrar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoVoltar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}><Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Registrando…" : <><span className={estilos.soDesktop}>Registrar recebimento</span><span className={estilos.soCelular}>Registrar</span></>}</button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      {!opcoes ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não foi possível ler as contas correntes. Recarregue a página para registrar o recebimento.</span></div> : null}
      <FaixaDoLancamento lancamento={l} />
      <div className={estilos.duplas}>
        <div className={m.campo}>
          <label htmlFor={`${id}-recebido`}>Recebido em</label>
          <div className={m.caixa} data-erro={erros.recebidoEm ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-recebido`} rotulo="Recebido em" valor={recebidoEm} max={hoje} entregaForaDoLimite desabilitado={enviando} aoMudar={(dia) => { setRecebidoEm(dia); limpar("recebidoEm"); }} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.recebidoEm ? <span className={m.erro} role="alert">{erros.recebidoEm}</span> : null}
        </div>
        <CampoDeValor id={`${id}-valor`} rotulo="Valor recebido" valor={valor} erro={erros.valor} desabilitado={enviando} aoMudar={(v) => { setValor(v); limpar("valor"); }} />
      </div>
      <CartoesDeBanco contas={contas} empresa={empresaCurta(l.empresa)} selecionada={conta} erro={erros.contaCorrenteId} desabilitado={enviando || !opcoes}
        aoEscolher={(c) => { setConta(c); limpar("contaCorrenteId"); }} />
      <AreaDeArquivo arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); setAnexou(false); limpar("comprovante"); }} titulo="Arraste o comprovante ou clique para escolher" tituloNoCelular="Arraste ou escolha o comprovante"
        apoio={TEXTO_DO_ARQUIVO.comprovante} aceita="application/pdf,image/jpeg,image/png" rotulo="Comprovante do recebimento (opcional)" erro={erros.comprovante} desabilitado={enviando} />
    </div>
  </ModalPadrao>;
}
