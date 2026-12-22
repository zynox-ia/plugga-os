"use client";

import { obterModeloDoRelatorio, rotulosDosAgrupamentosDoRelatorio, type RelatorioSalvo } from "@plugga/shared";
import { Check, FileText } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";

import { hojeEmManaus } from "../../../../lib/compras";
import { agrupamentoDoRelatorio } from "../../../../lib/relatorios";
import { avisoDoRelatorioGerado, nomeSugerido, periodoDoRascunho, rascunhoDoSalvo } from "../../../../lib/relatorios-novo";
import { CampoDeTexto, estilosDoModal as m, ModalPadrao } from "../../../clientes/base/modal-padrao";
import { CaixaDoPeriodo, CampoDeEmpresa, useDialogoDoFormulario } from "../novo/formulario-do-relatorio";
import { gravarSalvo } from "../novo/gravar-salvo";
import { ICONE_DO_TIPO } from "../novo/icones-dos-tipos";
import { NovoRelatorioJanela } from "../novo/novo-relatorio-janela";
import novo from "../novo/novo-relatorio-janela.module.css";
import { useRascunhoDoRelatorio } from "../novo/use-rascunho-do-relatorio";
import estilos from "./usar-modelo-janela.module.css";

const minuscula = (texto: string) => `${texto.charAt(0).toLocaleLowerCase("pt-BR")}${texto.slice(1)}`;

/**
 * Usar modelo (Figma 07M): um relatório novo a partir de um modelo da equipe, com o que o modelo já escolheu. Só pede o nome, o período
 * e a empresa; "Ajustar filtros" abre o Novo relatório no passo 2 com tudo preenchido, e "Trocar" volta à escolha do tipo ou do modelo.
 * Grava em `POST /financeiro/relatorios/salvos`. Em sucesso chama `aoConcluido(mensagem, relatorioId)` e depois `aoFechar()`.
 */
export function UsarModeloJanela({ modelo, aoFechar, aoConcluido }: {
  modelo: RelatorioSalvo;
  aoFechar: () => void;
  aoConcluido: (mensagem: string, relatorioId?: string) => void;
}) {
  const hoje = useMemo(() => hojeEmManaus(), []);
  const id = useId();
  const [outra, setOutra] = useState<"ajustar" | "trocar" | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [geral, setGeral] = useState<string | null>(null);
  const [, referencia] = useDialogoDoFormulario();
  const estado = useRascunhoDoRelatorio(rascunhoDoSalvo(modelo, hoje, ""), { sugerirNome: (r) => nomeSugerido(modelo.nome, r.de, r.ate) });
  const { rascunho, erros, busca } = estado;

  if (outra === "ajustar") return <NovoRelatorioJanela aoFechar={aoFechar} aoConcluido={aoConcluido} modeloInicial={modelo} rascunhoInicial={rascunho} />;
  if (outra === "trocar") return <NovoRelatorioJanela aoFechar={aoFechar} aoConcluido={aoConcluido} />;

  async function gerar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando || estado.aguardando || estado.falhou) return;
    setGeral(null);
    const corpo = estado.conferir("relatorio", periodoDoRascunho(rascunho));
    if (!corpo) { setGeral("Confira os campos destacados."); return; }
    setEnviando(true);
    const gravado = await gravarSalvo(corpo);
    setEnviando(false);
    if (!gravado.ok) { setGeral(estado.mostrarErroDaApi(gravado.erro)); return; }
    aoConcluido(avisoDoRelatorioGerado(gravado.relatorio.nome), gravado.relatorio.id);
    aoFechar();
  }

  const Icone = ICONE_DO_TIPO[modelo.modelo];
  const idsSalvos = estado.idsSalvos ? estado.idsSalvos.split(",") : [];
  return <ModalPadrao titulo="Novo relatório" subtitulo="A partir de um modelo da equipe" icone={FileText} larguraDoModal={640} larguraNoMobile={358}
    aoFechar={aoFechar} saidaAnimada={false} onSubmit={(e) => { void gerar(e); }} rodapeCheioNoMobile
    rodape={<>
      <button type="button" className={m.texto} disabled={enviando} onClick={aoFechar}>Cancelar</button>
      <button type="submit" className={m.primario} disabled={enviando || estado.aguardando || estado.falhou}>
        <Check size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />{enviando ? "Gerando…" : "Gerar relatório"}
      </button>
    </>}>
    <div ref={referencia} className={estilos.corpo}>
      {geral ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>{geral}</span></div> : null}
      {busca.leitura.estado === "erro" ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não deu para carregar as opções dos filtros.</span>
        <button type="button" className={novo.tentar} onClick={busca.recarregar}>Tentar de novo</button></div> : null}
      {busca.leitura.estado !== "erro" && estado.falhou ? <div className={`${m.aviso} ${m.avisoErro}`} role="alert"><span>Não foi possível ler os filtros salvos deste modelo.</span>
        <button type="button" className={novo.tentar} onClick={() => busca.resolver(idsSalvos, true)}>Tentar de novo</button></div> : null}

      <div className={estilos.modelo}>
        <span className={estilos.icone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <span className={estilos.texto}><strong>{modelo.nome}</strong><small>{obterModeloDoRelatorio(modelo.modelo).nome}</small></span>
        <button type="button" className={estilos.trocar} disabled={enviando} onClick={() => setOutra("trocar")}>Trocar</button>
      </div>

      <CampoDeTexto id={`${id}-nome`} rotulo="Nome do relatório" icone={FileText} value={rascunho.nome} maxLength={100} autoComplete="off" disabled={enviando}
        placeholder="Ex.: Resultado de dezembro" erro={erros.nome ?? null} onChange={(e) => estado.mudar({ nome: e.target.value })} />
      <CaixaDoPeriodo atalho={rascunho.atalho} de={rascunho.de} ate={rascunho.ate} hoje={hoje} erro={erros.periodo} desabilitado={enviando} aoMudar={estado.mudar} />
      <CampoDeEmpresa id={`${id}-empresa`} filtros={rascunho.filtros} erro={erros.empresa} desabilitado={enviando} aoMudar={estado.mudarEmpresa} />

      <div className={estilos.rodapeDoCorpo}>
        <span>Agrupado por {minuscula(rotulosDosAgrupamentosDoRelatorio[agrupamentoDoRelatorio(rascunho.modelo, rascunho.filtros)])}</span>
        <button type="button" disabled={enviando} onClick={() => setOutra("ajustar")}>Ajustar filtros</button>
      </div>
    </div>
  </ModalPadrao>;
}
