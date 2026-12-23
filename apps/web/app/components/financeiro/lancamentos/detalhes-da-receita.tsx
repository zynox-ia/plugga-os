"use client";

import type { Lancamento } from "@plugga/shared";
import { ArrowDown, CircleCheck, CreditCard, FileText, Mail, Paperclip, Pencil, Tag, User, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { valorEmReais } from "../../../lib/compras";
import { diaDaPessoa } from "../../../lib/fuso";
import {
  bancoDoBoleto,
  etapasFeitasDaReceita,
  ladoDaFaixa,
  mensagemDaFalha,
  podeEditarAReceita,
  podeReceberAntesDoEnvio,
  proximaEtapaDaReceita,
  seloDaReceita,
  subtitulosDaReceita,
  textoDoEnvio,
  totalDeAnexosDaReceita,
  type JanelaDaReceita,
} from "../../../lib/lancamentos-receita";
import { PopupPadrao } from "../../clientes/base/popup-padrao";
import { estilosDoModal as m } from "../../clientes/base/modal-padrao";
import { FaixaDaJanela, JanelaDeTarefa, LinhaDeDados, ListaDeDados } from "../tarefas/janela-de-tarefa";
import { enviarAnexo, executarAcao, lerLancamento } from "./acoes-da-receita";
import { AnexarBoleto } from "./anexar-boleto";
import { AnexosDoLancamentoJanela } from "./anexos-do-lancamento-janela";
import { EditarLancamento } from "./editar-lancamento";
import { LogoDaConta } from "./logo-do-banco";
import { RegistrarEnvio } from "./registrar-envio";
import { RegistrarNota } from "./registrar-nota";
import { RegistrarRecebimento } from "./registrar-recebimento";
import type { PropsDaJanelaDoLancamento } from "./tipos";
import estilos from "./detalhes-da-receita.module.css";

type Aberta = null | JanelaDaReceita | "editar" | "anexos" | "cancelar";

const ICONE_DA_ETAPA: Record<JanelaDaReceita, LucideIcon> = { nota: FileText, boleto: CreditCard, envio: Mail, recebimento: ArrowDown };
const AVISO_DA_ETAPA: Record<JanelaDaReceita, string> = {
  nota: "Nota registrada.", boleto: "Boleto registrado.", envio: "Envio registrado.", recebimento: "Recebimento registrado.",
};

/** A marca à direita da linha: o círculo vazio (a fazer) ou o círculo marcado em verde (feito). */
function Marca({ feita }: { feita: boolean }) {
  return feita
    ? <CircleCheck className={estilos.feita} size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
    : <span className={estilos.aFazer} aria-hidden="true" />;
}

/**
 * Detalhes da receita (Figma 02I e 02M, desktop e celular): a janela da cobrança. Mostra o valor e o vencimento, a categoria, as três etapas da
 * cobrança (Nota fiscal, Boleto e Envio, cada uma "Pendente" ou com o dado e o círculo marcado) e o responsável. O botão principal do
 * rodapé é a próxima etapa e abre a janela dela; as demais ações são os anexos, Editar e Cancelar receita (confirma, sem pedir motivo).
 * O envio da nota e do boleto ao cliente é feito fora do sistema: a etapa Envio só registra que aconteceu.
 */
export function DetalhesDaReceita({ lancamento: inicial, opcoes, gerente, aoFechar, aoAtualizar }: PropsDaJanelaDoLancamento) {
  const [l, setL] = useState(inicial);
  const [aberta, setAberta] = useState<Aberta>(null);
  const [aviso, setAviso] = useState("");
  const [cancelando, setCancelando] = useState(false);
  const [falhaAoCancelar, setFalhaAoCancelar] = useState<string | null>(null);

  // A página recarrega o lançamento depois de cada ação; a versão mais nova vence.
  useEffect(() => { setL((atual) => (inicial.updatedAt > atual.updatedAt ? inicial : atual)); }, [inicial]);

  const hoje = diaDaPessoa(new Date().toISOString());
  const selo = seloDaReceita(l);
  const subtitulos = subtitulosDaReceita(l);
  const feitas = etapasFeitasDaReceita(l);
  const proxima = proximaEtapaDaReceita(l);
  const lado = ladoDaFaixa(l);
  const podeCancelar = !l.cancelado && l.acoesPermitidas.includes("cancelar");
  const podeEditar = podeEditarAReceita(l) && opcoes !== null;
  const podeReceberAntes = podeReceberAntesDoEnvio(l);
  const contas = opcoes?.contasCorrentes;
  const contaDoBoleto = l.contaCorrente ? (contas?.find((c) => c.id === l.contaCorrente!.id) ?? { banco: null, nome: l.contaCorrente.nome }) : null;
  const banco = bancoDoBoleto(l, contas);
  const ProximoIcone = proxima ? ICONE_DA_ETAPA[proxima.janela] : null;

  function gravou(novo: Lancamento, mensagem: string) {
    setL(novo); setAviso(mensagem); setAberta(null); aoAtualizar();
  }
  async function recarregar() {
    const r = await lerLancamento(l.id);
    if (r.ok) { setL(r.dados); aoAtualizar(); }
  }
  async function anexar(tipo: Parameters<typeof enviarAnexo>[1], arquivo: File): Promise<string | null> {
    const r = await enviarAnexo(l.id, tipo, arquivo);
    if (!r.ok) return mensagemDaFalha(r.erro);
    setL(r.dados); aoAtualizar();
    return null;
  }
  async function cancelar() {
    if (cancelando) return;
    setCancelando(true); setFalhaAoCancelar(null);
    const r = await executarAcao(l.id, { acao: "cancelar" });
    setCancelando(false);
    if (r.ok) { setAberta(null); setL(r.dados); setAviso("Receita cancelada."); aoAtualizar(); return; }
    setFalhaAoCancelar(mensagemDaFalha(r.erro));
    if (r.erro.codigo === "CONFLITO_ESTADO") void recarregar();
  }

  const etapa = { lancamento: l, aoVoltar: () => setAberta(null), aoConflito: () => void recarregar() };
  return <>
    <JanelaDeTarefa titulo={l.favorecido.nome} subtitulo={subtitulos.desktop} subtituloNoCelular={subtitulos.celular} icone={ArrowDown} largura={640} selo={selo} variante="detalhes" aoFechar={aoFechar}
      corpo={<>
        <FaixaDaJanela rotulo="Valor" destaque={valorEmReais(l.valor)}
          lado={<><strong>{lado.destaque}</strong><small><span className={estilos.ponto} aria-hidden="true">· </span>{lado.data}</small></>} />
        <ListaDeDados>
          <LinhaDeDados icone={Tag} rotulo="Categoria">{l.categoria?.nome ?? "Sem categoria"}</LinhaDeDados>
          <LinhaDeDados icone={FileText} rotulo="Nota fiscal" normal={!feitas.nota}>
            <span className={estilos.valorComMarca}>
              <span className={feitas.nota ? undefined : estilos.pendente}>{feitas.nota && l.nf ? `Nº ${l.nf.numero}` : feitas.nota ? "Registrada" : "Pendente"}</span>
              <Marca feita={feitas.nota} />
            </span>
          </LinhaDeDados>
          <LinhaDeDados icone={CreditCard} rotulo="Boleto" normal={!feitas.boleto}>
            <span className={estilos.valorComMarca}>
              {feitas.boleto
                ? <span className={estilos.comLogo}>{contaDoBoleto && banco ? <><LogoDaConta conta={contaDoBoleto} tamanho={20} /><span>{banco}</span></> : <span>Boleto anexado</span>}</span>
                : <span className={estilos.pendente}>Pendente</span>}
              <Marca feita={feitas.boleto} />
            </span>
          </LinhaDeDados>
          <LinhaDeDados icone={Mail} rotulo="Envio" normal={!feitas.envio}>
            <span className={estilos.valorComMarca}>
              <span className={feitas.envio ? undefined : estilos.pendente}>{feitas.envio ? (l.envio ? textoDoEnvio(l.envio, hoje) : "Enviada") : "Pendente"}</span>
              <Marca feita={feitas.envio} />
            </span>
          </LinhaDeDados>
          <LinhaDeDados icone={User} rotulo="Responsável" normal={!l.responsavel}>{l.responsavel?.nome ?? "Sem responsável"}</LinhaDeDados>
        </ListaDeDados>
        <p className="sr-only" role="status">{aviso}</p>
      </>}
      rodape={<div className={estilos.rodape} data-com-editar={podeEditar ? "true" : undefined}>
        <button type="button" className={estilos.anexos} aria-label={`Anexos: ${totalDeAnexosDaReceita(l)}`} onClick={() => setAberta("anexos")}>
          <Paperclip size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />{totalDeAnexosDaReceita(l)}
        </button>
        {podeCancelar ? <button type="button" className={estilos.cancelar} onClick={() => { setFalhaAoCancelar(null); setAberta("cancelar"); }}>
          <X className={estilos.cancelarIcone} size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.cancelarTexto}>Cancelar receita</span>
        </button> : null}
        {podeEditar ? <button type="button" className={`${m.secundario} ${estilos.editar}`} onClick={() => setAberta("editar")}>
          <Pencil size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Editar
        </button> : null}
        {podeReceberAntes ? <button type="button" className={`${m.secundario} ${estilos.editar} ${estilos.receber}`} onClick={() => setAberta("recebimento")}>
          <ArrowDown size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />Registrar recebimento
        </button> : null}
        {proxima && ProximoIcone ? <button type="button" className={`${m.primario} ${estilos.principal}`} onClick={() => setAberta(proxima.janela)}>
          <ProximoIcone size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{proxima.rotulo}
        </button> : null}
      </div>} />

    {aberta === "nota" ? <RegistrarNota {...etapa} aoConcluir={(novo) => gravou(novo, AVISO_DA_ETAPA.nota)} /> : null}
    {aberta === "boleto" ? <AnexarBoleto {...etapa} aoConcluir={(novo) => gravou(novo, AVISO_DA_ETAPA.boleto)} /> : null}
    {aberta === "envio" ? <RegistrarEnvio {...etapa} aoConcluir={(novo) => gravou(novo, AVISO_DA_ETAPA.envio)} /> : null}
    {aberta === "recebimento" ? <RegistrarRecebimento {...etapa} opcoes={opcoes} aoConcluir={(novo) => gravou(novo, AVISO_DA_ETAPA.recebimento)} /> : null}
    {aberta === "editar" && opcoes ? <EditarLancamento lancamento={l} opcoes={opcoes} gerente={gerente} aoCancelar={() => setAberta(null)} aoSalvo={(novo) => gravou(novo, "Receita atualizada.")}
      aoGravouParte={(novo) => { setL(novo); aoAtualizar(); }} /> : null}
    {aberta === "anexos" ? <AnexosDoLancamentoJanela lancamento={l} titulo={l.favorecido.nome} aoEnviar={anexar} aoFechar={() => setAberta(null)} /> : null}
    {aberta === "cancelar" ? <PopupPadrao titulo="Cancelar esta receita?" tom="perigo" icone={X} rotuloDoVoltar="Voltar" rotuloDaAcao={cancelando ? "Cancelando…" : "Cancelar receita"} iconeDaAcao={X}
      mensagem={`A cobrança ${l.codigo} de ${l.favorecido.nome} sai das filas e guarda a etapa em que parou. Não dá para desfazer.`}
      acaoDesabilitada={cancelando} aoConfirmar={() => void cancelar()} aoVoltar={() => { if (!cancelando) setAberta(null); }}>
      {falhaAoCancelar ? <p className={estilos.falha} role="alert">{falhaAoCancelar}</p> : null}
    </PopupPadrao> : null}
  </>;
}
