"use client";

import { alcancaTela, type CompraDoProjeto } from "@plugga/shared";
import { Briefcase, Check, Clock, CreditCard, FileText, Package, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { avisoDaCotacaoRegistrada, comInicialMaiuscula, corpoDaCotacao, diasDoPrazoDigitados, errosDaApi, ENDERECO_DOS_FORNECEDORES, formularioDaCotacao, rotuloDosDiasUteis, subtituloDaCompra, TELA_DOS_FORNECEDORES, totalDaCotacao } from "../../../../lib/centro-de-custo-janelas";
import { semOCampo } from "../../../../lib/lancamentos-receita";
import { useSessionUser } from "../../../../lib/use-session-user";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { enviarComArquivo } from "../../../compras/nova-cotacao";
import { AreaDeArquivo } from "../../lancamentos/area-de-arquivo";
import estilos from "./janelas.module.css";
import { CampoComUnidade, CampoDeDinheiro, ResumoDaJanela } from "./pecas-das-janelas";
import { useOpcoesDeCompras } from "./use-opcoes-de-compras";

/**
 * Nova cotação de um pedido de compra do projeto (Figma 06N, desktop 395:54933 e celular 395:55544): o fornecedor do cadastro, o valor, o frete, o
 * prazo de entrega em dias úteis, a condição de pagamento e o arquivo da cotação, que é obrigatório. O total (valor mais frete) se calcula ao
 * digitar. "Novo fornecedor" leva ao cadastro de Suprimentos, numa aba nova: o Centro de custo não cadastra fornecedor. Só vale na etapa
 * Cotações do pedido (a API recusa fora dela e a janela mostra o motivo). Em sucesso chama `aoConcluido` com o aviso e fecha.
 */
export function NovaCotacaoJanela({ compra, aoFechar, aoConcluido }: {
  compra: CompraDoProjeto;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const { usuario } = useSessionUser();
  const { leitura, tentarDeNovo } = useOpcoesDeCompras();
  const [fornecedorId, setFornecedorId] = useState("");
  const [valor, setValor] = useState("");
  const [frete, setFrete] = useState("");
  const [prazo, setPrazo] = useState("");
  const [condicoes, setCondicoes] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));

  const fornecedores = leitura.tipo === "pronto" ? leitura.opcoes.fornecedores : [];
  const podeAbrirFornecedores = alcancaTela(usuario?.acesso, TELA_DOS_FORNECEDORES);
  const erro = (campo: string) => (erros[campo] ? comInicialMaiuscula(erros[campo]) : null);

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || leitura.tipo !== "pronto") return;
    const { corpo, porCampo } = corpoDaCotacao({ fornecedorId, valor, frete, prazo, condicoes, arquivo });
    setErros(porCampo); setFalha(null);
    if (!corpo || !arquivo) return;
    setEnviando(true);
    const r = await enviarComArquivo(`/api/suprimentos/compras/pedidos/${compra.id}/cotacoes`, formularioDaCotacao(corpo, arquivo));
    setEnviando(false);
    if (r.ok) { aoConcluido(avisoDaCotacaoRegistrada(compra)); aoFechar(); return; }
    const { porCampo: dosCampos, geral } = errosDaApi(r.erro, ["fornecedorId", "valor", "valorFrete", "prazoEntregaDias", "condicoesPagamento", "arquivo"]);
    setErros(dosCampos); setFalha(geral);
  }

  return <ModalPadrao titulo="Nova cotação" subtitulo={subtituloDaCompra(compra)} icone={FileText} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false}
    onSubmit={registrar} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || leitura.tipo !== "pronto"}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
        {enviando ? "Registrando…" : <><span className={estilos.soDesktop}>Registrar cotação</span><span className={estilos.soCelular}>Registrar</span></>}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{comInicialMaiuscula(falha)}</span></div> : null}
      {leitura.tipo === "erro" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">
        <span>{leitura.mensagem || "Não foi possível ler os fornecedores."}</span>
        <button type="button" className={m.texto} onClick={tentarDeNovo}>Tentar de novo</button>
      </div> : null}
      <ResumoDaJanela titulo="Total da cotação" apoio="Valor com frete" valor={totalDaCotacao(valor, frete)} rotuloDoValor="Total da cotação" />
      <div className={estilos.fornecedor}>
        <div className={m.campo}>
          <CampoDeSelecao id={`${id}-fornecedor`} rotulo="Fornecedor" icone={Briefcase} valor={fornecedorId} placeholder={leitura.tipo === "lendo" ? "Carregando os fornecedores…" : "Selecione o fornecedor"}
            opcoes={fornecedores.map((f) => ({ value: f.id, label: f.nomeFantasia ?? f.nome, icone: Briefcase }))} erro={erro("fornecedorId")}
            desabilitado={enviando || leitura.tipo !== "pronto" || fornecedores.length === 0} aoMudar={(v) => { setFornecedorId(v); limpar("fornecedorId"); }} />
          {leitura.tipo === "pronto" && fornecedores.length === 0 ? <p className={estilos.semFornecedor}>Nenhum fornecedor ativo. Cadastre um em Suprimentos.</p> : null}
        </div>
        {podeAbrirFornecedores
          ? <a className={estilos.novoFornecedor} href={ENDERECO_DOS_FORNECEDORES} target="_blank" rel="noopener noreferrer"><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo fornecedor</a>
          : <button type="button" className={estilos.novoFornecedor} aria-disabled="true" title="Você não tem acesso ao cadastro de fornecedores de Suprimentos." onClick={(e) => e.preventDefault()}><Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Novo fornecedor</button>}
      </div>
      <div className={estilos.duplas}>
        <CampoDeDinheiro id={`${id}-valor`} rotulo="Valor" valor={valor} erro={erro("valor")} desabilitado={enviando} aoMudar={(v) => { setValor(v); limpar("valor"); }} />
        <CampoDeDinheiro id={`${id}-frete`} rotulo="Frete" icone={Package} valor={frete} erro={erro("valorFrete")} desabilitado={enviando} aoMudar={(v) => { setFrete(v); limpar("valorFrete"); }} />
      </div>
      <div className={estilos.duplas}>
        <CampoComUnidade id={`${id}-prazo`} rotulo="Prazo de entrega" icone={Clock} valor={prazo} unidade={rotuloDosDiasUteis(prazo)} placeholder="Dias úteis" erro={erro("prazoEntregaDias")} desabilitado={enviando}
          aoMudar={(v) => { setPrazo(diasDoPrazoDigitados(v)); limpar("prazoEntregaDias"); }} />
        <CampoDeTexto id={`${id}-condicao`} rotulo="Condição de pagamento" icone={CreditCard} value={condicoes} maxLength={500} autoComplete="off" placeholder="Ex.: 30 dias no boleto" disabled={enviando}
          erro={erro("condicoesPagamento")} onChange={(e) => { setCondicoes(e.target.value); limpar("condicoesPagamento"); }} />
      </div>
      <AreaDeArquivo arquivo={arquivo} aoEscolher={(f) => { setArquivo(f); limpar("arquivo"); }} titulo="Arraste a cotação ou clique para escolher" tituloNoCelular="Arraste ou escolha a cotação"
        apoio="Obrigatório · PDF, JPG ou PNG até 25 MB" aceita="application/pdf,image/jpeg,image/png" rotulo="Arquivo da cotação (obrigatório)" erro={erro("arquivo") ?? undefined} desabilitado={enviando} />
    </div>
  </ModalPadrao>;
}
