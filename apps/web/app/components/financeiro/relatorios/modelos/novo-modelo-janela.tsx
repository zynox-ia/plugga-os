"use client";

import type { RelatorioSalvo } from "@plugga/shared";
import { Check, FileText, Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { hojeEmManaus } from "../../../../lib/compras";
import { avisoDoModeloCriado, avisoDoModeloSalvo, periodoDoRascunho, rascunhoDoSalvo, rascunhoNovo } from "../../../../lib/relatorios-novo";
import { estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { FormularioDoRelatorio } from "../novo/formulario-do-relatorio";
import { gravarSalvo } from "../novo/gravar-salvo";
import novo from "../novo/novo-relatorio-janela.module.css";
import { useRascunhoDoRelatorio } from "../novo/use-rascunho-do-relatorio";

/**
 * Novo modelo (Figma 07N): o ponto de partida que a equipe usa para criar relatórios, gravado como modelo da equipe (espécie `modelo`).
 * Nome, tipo, período padrão, o que analisar, agrupar por, empresa, contar pela data de e os filtros em chips: o mesmo corpo do Novo
 * relatório, com o tipo escolhido aqui. Os erros da API aparecem no campo certo.
 *
 * Com `modelo` é a EDIÇÃO ("Editar modelo", grava com `PATCH`); com `partirDe` (um relatório ou modelo salvo) cria já preenchido, como
 * em "Salvar como modelo". Em sucesso chama `aoConcluido(mensagem, modeloId)` e depois `aoFechar()`.
 */
export function NovoModeloJanela({ aoFechar, aoConcluido, modelo, partirDe }: {
  aoFechar: () => void;
  aoConcluido: (mensagem: string, modeloId?: string) => void;
  /** Modo edição: o modelo da equipe aberto. */
  modelo?: RelatorioSalvo;
  /** Cria já preenchido com a definição de um relatório ou modelo salvo. */
  partirDe?: RelatorioSalvo;
}) {
  const hoje = useMemo(() => hojeEmManaus(), []);
  const editando = modelo !== undefined;
  const origem = modelo ?? partirDe;
  const estado = useRascunhoDoRelatorio(origem ? rascunhoDoSalvo(origem, hoje) : rascunhoNovo("categorias", hoje));
  const { rascunho, busca } = estado;
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || estado.aguardando || estado.falhou) return;
    setGeral(null);
    const corpo = estado.conferir("modelo", periodoDoRascunho(rascunho));
    if (!corpo) { setGeral("Confira os campos destacados."); return; }
    setEnviando(true);
    const gravado = await gravarSalvo(corpo, modelo?.id);
    setEnviando(false);
    if (!gravado.ok) { setGeral(estado.mostrarErroDaApi(gravado.erro)); return; }
    aoConcluido(editando ? avisoDoModeloSalvo(gravado.relatorio.nome) : avisoDoModeloCriado(gravado.relatorio.nome), gravado.relatorio.id);
    aoFechar();
  }

  const idsSalvos = estado.idsSalvos ? estado.idsSalvos.split(",") : [];
  return <ModalPadrao titulo={editando ? "Editar modelo" : "Novo modelo"} subtitulo="A equipe usa para criar relatórios" icone={FileText}
    larguraDoModal={640} larguraNoMobile={358} aoFechar={aoFechar} saidaAnimada={false} onSubmit={(e) => { void criar(e); }} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} disabled={enviando} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || estado.aguardando || estado.falhou}>
        {editando ? <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /> : <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />}
        {enviando ? "Salvando…" : editando ? "Salvar" : "Criar modelo"}
      </button>
    </>}>
    <FormularioDoRelatorio modo="modelo" estado={estado} hoje={hoje} desabilitado={enviando}>
      {geral ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{geral}</span></div> : null}
      {busca.leitura.estado === "erro" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não deu para carregar as opções dos filtros.</span>
        <button type="button" className={novo.tentar} onClick={busca.recarregar}>Tentar de novo</button></div> : null}
      {busca.leitura.estado !== "erro" && estado.falhou ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não foi possível ler os filtros salvos deste modelo.</span>
        <button type="button" className={novo.tentar} onClick={() => busca.resolver(idsSalvos, true)}>Tentar de novo</button></div> : null}
    </FormularioDoRelatorio>
  </ModalPadrao>;
}
