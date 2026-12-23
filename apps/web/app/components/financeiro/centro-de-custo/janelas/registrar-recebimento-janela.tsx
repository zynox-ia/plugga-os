"use client";

import type { EntradaDoProjeto, Lancamento } from "@plugga/shared";
import { Banknote, Calendar, Check } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";

import { enviar } from "../../../../lib/clientes";
import { hojeEmManaus, valorEmReais } from "../../../../lib/compras";
import { avisoDoRecebimentoRegistrado, comInicialMaiuscula, subtituloDoRecebimento, textoDoVencimento } from "../../../../lib/centro-de-custo-janelas";
import { contasDaEmpresa, problemaDoAnexo } from "../../../../lib/ficha-do-lancamento";
import { contaPadraoDoRecebimento, corpoDoRecebimento, empresaCurta, mensagemDaFalha, recusaDoRecebimento, semOCampo, TEXTO_DO_ARQUIVO, valorParaOCampo } from "../../../../lib/lancamentos-receita";
import { estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { CampoDeData } from "../../../ui/campo-de-data";
import { enviarAnexo } from "../../anexos-do-lancamento";
import { AreaDeArquivo } from "../../lancamentos/area-de-arquivo";
import { CampoDeValor } from "../../lancamentos/campo-de-valor";
import { CartoesDeBanco } from "../../lancamentos/cartoes-de-banco";
import { useOpcoesDoFinanceiro } from "../../use-opcoes-do-financeiro";
import estilos from "./janelas.module.css";
import { ResumoDaJanela } from "./pecas-das-janelas";

type LeituraDoLancamento = { tipo: "lendo" } | { tipo: "erro" } | { tipo: "pronto"; lancamento: Lancamento };

/**
 * Registrar recebimento de uma entrada do projeto (Figma 06L, desktop 395:53023 e celular 395:53543): o resumo da cobrança, o valor que entrou
 * (pode diferir do cobrado), o dia (não futuro), o banco em cartões e o comprovante, que é opcional. Com comprovante, o arquivo é anexado antes
 * de registrar. A empresa e a conta da cobrança vêm do próprio lançamento (a entrada do projeto não as traz) e as contas, das opções do
 * Financeiro. Em sucesso chama `aoConcluido` com o aviso e fecha.
 */
export function RegistrarRecebimentoJanela({ entrada, projetoNome, aoFechar, aoConcluido }: {
  entrada: EntradaDoProjeto;
  projetoNome: string;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const hoje = hojeEmManaus();
  const { leitura: leituraDasOpcoes, tentarDeNovo } = useOpcoesDoFinanceiro();
  const [leitura, setLeitura] = useState<LeituraDoLancamento>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  const [recebidoEm, setRecebidoEm] = useState(hoje);
  const [valor, setValor] = useState(valorParaOCampo(entrada.valor));
  const [conta, setConta] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [anexou, setAnexou] = useState(false);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));

  // A empresa e a conta da cobrança são do lançamento, que a entrada do projeto não traz inteiro.
  useEffect(() => {
    const controle = new AbortController();
    setLeitura({ tipo: "lendo" });
    void enviar<Lancamento>(`/api/financeiro/lancamentos/${entrada.id}`, "GET", undefined, controle.signal).then((r) => {
      if (!controle.signal.aborted) setLeitura(r.ok ? { tipo: "pronto", lancamento: r.dados } : { tipo: "erro" });
    });
    return () => controle.abort();
  }, [entrada.id, tentativa]);

  const lancamento = leitura.tipo === "pronto" ? leitura.lancamento : null;
  const opcoes = leituraDasOpcoes.tipo === "pronto" ? leituraDasOpcoes.opcoes : null;
  const pronto = lancamento !== null && opcoes !== null;
  const contas = pronto ? contasDaEmpresa(opcoes, lancamento.empresa, lancamento.contaCorrente?.id) : [];
  const contaEscolhida = conta || (lancamento ? contaPadraoDoRecebimento(lancamento, contas) : "");
  const semLeitura = leitura.tipo === "erro" || leituraDasOpcoes.tipo === "erro";

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || !pronto) return;
    const { corpo, porCampo } = corpoDoRecebimento({ contaCorrenteId: contaEscolhida, recebidoEm, valor, saldoEsperado: lancamento.saldoEmAberto }, hoje);
    const problema = arquivo && !anexou ? problemaDoAnexo(arquivo) : null;
    if (problema) porCampo.comprovante = comInicialMaiuscula(problema);
    setErros(porCampo); setFalha(null);
    if (!corpo || problema) return;
    setEnviando(true);
    if (arquivo && !anexou) {
      const anexado = await enviarAnexo(entrada.id, "comprovante", arquivo, { paraBaixa: "recebimento", saldoEsperado: lancamento.saldoEmAberto });
      if (!anexado.ok) {
        setEnviando(false);
        if (anexado.erro.codigo === "CONFLITO_ESTADO") setFalha(anexado.erro.mensagem);
        else setErros({ comprovante: mensagemDaFalha(anexado.erro) });
        return;
      }
      setAnexou(true);
    }
    const r = await enviar<Lancamento>(`/api/financeiro/lancamentos/${entrada.id}/acoes`, "POST", corpo);
    setEnviando(false);
    if (r.ok) { aoConcluido(avisoDoRecebimentoRegistrado(entrada)); aoFechar(); return; }
    const recusa = recusaDoRecebimento(r.erro, arquivo !== null);
    setErros(recusa.porCampo);
    setFalha(recusa.falha);
  }

  return <ModalPadrao titulo="Registrar recebimento" subtitulo={subtituloDoRecebimento(entrada, projetoNome)} icone={Banknote} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false}
    onSubmit={registrar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || !pronto}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
        {enviando ? "Registrando…" : <><span className={estilos.soDesktop}>Registrar recebimento</span><span className={estilos.soCelular}>Registrar</span></>}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{falha}</span></div> : null}
      {semLeitura ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">
        <span>Não foi possível ler os dados da cobrança e as contas correntes.</span>
        <button type="button" className={m.texto} onClick={() => { setTentativa((n) => n + 1); tentarDeNovo(); }}>Tentar de novo</button>
      </div> : null}
      <ResumoDaJanela titulo={entrada.descricao} apoio={textoDoVencimento(entrada.vencimento)} valor={valorEmReais(entrada.valor) ?? ""} rotuloDoValor="Valor da cobrança" />
      <div className={estilos.duplas}>
        <CampoDeValor id={`${id}-valor`} rotulo="Valor recebido" valor={valor} erro={erros.valor} desabilitado={enviando} aoMudar={(v) => { setValor(v); limpar("valor"); }} />
        <div className={m.campo}>
          <label htmlFor={`${id}-recebido`}>Recebido em</label>
          <div className={m.caixa} data-erro={erros.recebidoEm ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-recebido`} rotulo="Recebido em" valor={recebidoEm} max={hoje} entregaForaDoLimite desabilitado={enviando} aoMudar={(dia) => { setRecebidoEm(dia); limpar("recebidoEm"); }} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.recebidoEm ? <span className={m.erro} role="alert">{erros.recebidoEm}</span> : null}
        </div>
      </div>
      {pronto
        ? <CartoesDeBanco contas={contas} empresa={empresaCurta(lancamento.empresa)} selecionada={contaEscolhida} erro={erros.contaCorrenteId} desabilitado={enviando}
          aoEscolher={(c) => { setConta(c); limpar("contaCorrenteId"); }} />
        : <div className={m.campo}><span className={m.rotulo}>Banco</span><p className={estilos.carregando}>{semLeitura ? "As contas não carregaram." : "Carregando as contas correntes…"}</p></div>}
      <AreaDeArquivo arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); setAnexou(false); limpar("comprovante"); }} titulo="Arraste o comprovante ou clique para escolher" tituloNoCelular="Arraste ou escolha o comprovante"
        apoio={TEXTO_DO_ARQUIVO.comprovante} aceita="application/pdf,image/jpeg,image/png" rotulo="Comprovante do recebimento (opcional)" erro={erros.comprovante} desabilitado={enviando} />
    </div>
  </ModalPadrao>;
}
