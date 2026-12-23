"use client";

import type { MaterialDoProjeto, PedidoDeCompra } from "@plugga/shared";
import { Calendar, Check, ClipboardList, FolderOpen, Hash, MessageSquare, User } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { enviar } from "../../../../lib/clientes";
import { hojeEmManaus } from "../../../../lib/compras";
import { apoioDoDisponivel, avisoDoPedidoAberto, comInicialMaiuscula, corpoDoPedido, errosDaApi, opcoesDeCentroDeCusto, quantidadeSugerida, SEM_RESPONSAVEL, subtituloDoMaterial } from "../../../../lib/centro-de-custo-janelas";
import { qtd } from "../../../../lib/estoque";
import { semOCampo } from "../../../../lib/lancamentos-receita";
import { CampoDeSelecao, CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { CampoDeData } from "../../../ui/campo-de-data";
import estilos from "./janelas.module.css";
import { CampoComUnidade, ResumoDaJanela } from "./pecas-das-janelas";
import { useOpcoesDeCompras } from "./use-opcoes-de-compras";

/**
 * Pedir compra de um material do projeto (Figma 06O, desktop 395:56011 e celular 395:56627): quanto do item de estoque pedir, a entrega desejada,
 * o centro de custo (o projeto de onde se pede já vem escolhido), o responsável e uma observação. Abre um pedido de compra de um item, ligado ao
 * item do estoque, com destino no projeto, e ele entra em "Pedido gerado". Em sucesso chama `aoConcluido` com o aviso e fecha.
 */
export function PedirCompraJanela({ material, projeto, aoFechar, aoConcluido }: {
  material: MaterialDoProjeto;
  projeto: { id: string; nome: string; tipo: string };
  aoFechar: () => void;
  aoConcluido: (mensagem: string) => void;
}) {
  const id = useId();
  const hoje = hojeEmManaus();
  const { leitura, tentarDeNovo } = useOpcoesDeCompras();
  const [quantidade, setQuantidade] = useState(() => quantidadeSugerida(material));
  const [entrega, setEntrega] = useState("");
  const [obraId, setObraId] = useState(projeto.id);
  const [responsavelId, setResponsavelId] = useState("");
  const [observacao, setObservacao] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const limpar = (campo: string) => setErros((e) => semOCampo(e, campo));

  const opcoes = leitura.tipo === "pronto" ? leitura.opcoes : null;
  const centros = opcoesDeCentroDeCusto(opcoes?.obras ?? [], projeto);
  const responsaveis = [{ value: SEM_RESPONSAVEL, label: "Sem responsável" }, ...(opcoes?.pessoas ?? []).map((p) => ({ value: p.id, label: p.nome }))];
  const erro = (campo: string) => (erros[campo] ? comInicialMaiuscula(erros[campo]) : null);

  async function pedir(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || !opcoes) return;
    const { corpo, porCampo } = corpoDoPedido({ material, obras: opcoes.obras, quantidade, entrega, obraId, responsavelId, observacao }, hoje);
    setErros(porCampo); setFalha(null);
    if (!corpo) return;
    setEnviando(true);
    const r = await enviar<PedidoDeCompra>("/api/suprimentos/compras/pedidos", "POST", corpo);
    setEnviando(false);
    if (r.ok) { aoConcluido(avisoDoPedidoAberto(r.dados.numero)); aoFechar(); return; }
    const { porCampo: dosCampos, geral } = errosDaApi(r.erro, ["quantidade", "prazoEntregaDesejado", "obraId", "responsavelId", "descricao"]);
    setErros(dosCampos); setFalha(geral);
  }

  return <ModalPadrao titulo="Pedir compra" subtitulo={subtituloDoMaterial(material)} icone={ClipboardList} larguraDoModal={608} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false}
    onSubmit={pedir} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || !opcoes}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Pedindo…" : "Pedir compra"}
      </button>
    </>}>
    <div className={estilos.conteudo}>
      {falha ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{comInicialMaiuscula(falha)}</span></div> : null}
      {leitura.tipo === "erro" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert">
        <span>{leitura.mensagem || "Não foi possível ler os projetos e as pessoas."}</span>
        <button type="button" className={m.texto} onClick={tentarDeNovo}>Tentar de novo</button>
      </div> : null}
      <ResumoDaJanela titulo="Disponível no estoque" apoio={apoioDoDisponivel(material)} valor={qtd(material.disponivel, material.unidade)} rotuloDoValor="Disponível no estoque" />
      <div className={estilos.duplas}>
        <CampoComUnidade id={`${id}-quantidade`} rotulo="Quantidade" icone={Hash} valor={quantidade} unidade={material.unidade} placeholder={`Quantidade em ${material.unidade}`} decimal
          erro={erro("quantidade")} desabilitado={enviando} aoMudar={(v) => { setQuantidade(v); limpar("quantidade"); }} />
        <div className={m.campo}>
          <label htmlFor={`${id}-entrega`}>Entrega desejada</label>
          <div className={m.caixa} data-erro={erros.prazoEntregaDesejado ? "true" : undefined}>
            <span className={m.caixaIcone} aria-hidden="true"><Calendar size={20} strokeWidth={1.3} absoluteStrokeWidth /></span>
            <CampoDeData id={`${id}-entrega`} rotulo="Entrega desejada" valor={entrega} min={hoje} desabilitado={enviando} aoMudar={(dia) => { setEntrega(dia); limpar("prazoEntregaDesejado"); }} semCaixa classeDaEntrada={m.entrada} mostrarErro={false} />
          </div>
          {erros.prazoEntregaDesejado ? <span className={m.erro} role="alert">{comInicialMaiuscula(erros.prazoEntregaDesejado)}</span> : null}
        </div>
      </div>
      <CampoDeSelecao id={`${id}-centro`} rotulo="Centro de custo" icone={FolderOpen} opcoes={centros.map((c) => ({ ...c, icone: FolderOpen }))} valor={obraId} erro={erro("obraId")}
        desabilitado={enviando || !opcoes} aoMudar={(v) => { setObraId(v); limpar("obraId"); }} />
      <CampoDeSelecao id={`${id}-responsavel`} rotulo="Responsável" icone={User} opcoes={responsaveis.map((r) => ({ ...r, icone: User }))} valor={responsavelId} placeholder="Selecionar o responsável" erro={erro("responsavelId")}
        desabilitado={enviando || !opcoes} aoMudar={(v) => { setResponsavelId(v); limpar("responsavelId"); }} />
      <CampoDeTexto id={`${id}-observacao`} rotulo="Observação" icone={MessageSquare} value={observacao} maxLength={4000} autoComplete="off" placeholder="Opcional" disabled={enviando}
        erro={erro("descricao")} onChange={(e) => { setObservacao(e.target.value); limpar("descricao"); }} />
    </div>
  </ModalPadrao>;
}
