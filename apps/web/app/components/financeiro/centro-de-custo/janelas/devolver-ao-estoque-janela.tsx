"use client";

import type { MaterialDoProjeto, Movimentacao } from "@plugga/shared";
import { Calendar, Check, Hash, MessageSquare, Package } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { enviar } from "../../../../lib/clientes";
import { hojeEmManaus } from "../../../../lib/compras";
import { avisoDaDevolucao, comInicialMaiuscula, corpoDaDevolucao, custoPorUnidade, depoisDaDevolucao, errosDaApi, pedeOCustoDaDevolucao, subtituloDoMaterial } from "../../../../lib/centro-de-custo-janelas";
import { qtd } from "../../../../lib/estoque";
import { semOCampo } from "../../../../lib/lancamentos-receita";
import { CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { CampoDeData } from "../../../ui/campo-de-data";
import estilos from "./janelas.module.css";
import { CampoComUnidade, CampoDeDinheiro, ResumoDaJanela } from "./pecas-das-janelas";

/**
 * Devolver ao estoque (Figma 06M, desktop 395:53919 e celular 395:54510): o que o projeto usa do item (o que saiu do estoque para ele menos o que já
 * voltou), a quantidade devolvida (não passa disso), o dia (não futuro) e a observação. "Fica no projeto" e "Fica no estoque" se calculam ao digitar.
 * Grava uma entrada de origem "devolução" ligada ao projeto: o estoque a recebe pelo custo médio do item e o material do projeto é abatido. Só quando
 * o item nunca teve custo a janela pede o custo unitário (não está no Figma: é a exceção). Em sucesso chama `aoConcluido` com o aviso e fecha.
 *
 * `projetoNome` não aparece na janela (o Figma mostra o item no subtítulo); fica na assinatura combinada com a ficha do projeto.
 */
export function DevolverAoEstoqueJanela({ material, projetoId, aoFechar, aoConcluido }: {
  material: MaterialDoProjeto;
  projetoId: string;
  projetoNome: string;
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const hoje = hojeEmManaus();
  const [quantidade, setQuantidade] = useState("");
  const [data, setData] = useState(hoje);
  const [observacao, setObservacao] = useState("");
  const [custo, setCusto] = useState("");
  const pedeCusto = pedeOCustoDaDevolucao(material);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));
  const depois = depoisDaDevolucao(material, quantidade);

  async function devolver(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const { corpo, porCampo } = corpoDaDevolucao({ material, projetoId, quantidade, data, observacao, custo }, hoje);
    setErros(porCampo); setFalha(porCampo.geral ?? null);
    if (!corpo) return;
    setEnviando(true);
    const r = await enviar<Movimentacao>("/api/suprimentos/estoque/movimentacoes", "POST", corpo);
    setEnviando(false);
    if (r.ok) { aoConcluido(avisoDaDevolucao(material, corpo.quantidade, material.unidade)); aoFechar(); return; }
    const { porCampo: dosCampos, geral } = errosDaApi(r.erro, ["quantidade", "data", "observacao", "custoUnitario"]);
    setErros(dosCampos); setFalha(geral);
  }

  return <ModalPadrao titulo="Devolver ao estoque" subtitulo={subtituloDoMaterial(material)} icone={Package} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false}
    onSubmit={devolver} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
        {enviando ? "Devolvendo…" : <><span className={estilos.soDesktop}>Devolver ao estoque</span><span className={estilos.soCelular}>Devolver</span></>}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{comInicialMaiuscula(falha)}</span></div> : null}
      <ResumoDaJanela titulo="Usado no projeto" apoio={custoPorUnidade(material)} valor={qtd(material.quantidade, material.unidade)} rotuloDoValor="Usado no projeto" />
      <div className={estilos.duplas}>
        <CampoComUnidade id={`${id}-quantidade`} rotulo="Quantidade devolvida" icone={Hash} valor={quantidade} unidade={material.unidade} placeholder={`Quantidade em ${material.unidade}`} decimal
          erro={erros.quantidade ? comInicialMaiuscula(erros.quantidade) : null} desabilitado={enviando} aoMudar={(v) => { setQuantidade(v); limpar("quantidade"); }} />
        <div className={m.campo}>
          <label htmlFor={`${id}-data`}>Data</label>
          <div className={m.caixa} data-erro={erros.data ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-data`} rotulo="Data da devolução" valor={data} max={hoje} entregaForaDoLimite desabilitado={enviando} aoMudar={(dia) => { setData(dia); limpar("data"); }} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.data ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros.data)}</span> : null}
        </div>
      </div>
      {pedeCusto ? <CampoDeDinheiro id={`${id}-custo`} rotulo={`Custo por ${material.unidade}`} valor={custo} aoMudar={(v) => { setCusto(v); limpar("custoUnitario"); }}
        erro={erros.custoUnitario ? comInicialMaiuscula(erros.custoUnitario) : null} desabilitado={enviando} /> : null}
      <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} value={observacao} maxLength={1000} autoComplete="off" placeholder="Opcional" disabled={enviando}
        erro={erros.observacao ? comInicialMaiuscula(erros.observacao) : null} onChange={(e) => { setObservacao(e.target.value); limpar("observacao"); }} />
      <div className={estilos.depois} aria-live="polite">
        <div className={estilos.previa}><span>Fica no projeto</span><strong>{depois.noProjeto}</strong></div>
        <div className={estilos.previa}><span>Fica no estoque</span><strong>{depois.noEstoque}</strong></div>
      </div>
    </div>
  </ModalPadrao>;
}
