"use client";

import { formatosDaPagina, rotulosDosFormatosDaPagina, type FormatoDaPagina, type RelatorioSalvo } from "@plugga/shared";
import { Archive, Download, FileText, List, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";

import { diasDoPeriodo, EXCEL_DISPONIVEL, type DefinicaoDaFicha, type FormatoDaExportacao } from "../../../../lib/relatorios";
import { FecharModal } from "../../../modal";
import { ModalPadrao, estilosDoModal as m } from "../../../clientes/base/modal-padrao";
import { baixarRelatorio } from "./api-do-relatorio";
import { hojeEmManaus, periodoCurto } from "./dados-do-relatorio";
import estilos from "./exportar-relatorio-janela.module.css";

const ICONE = { strokeWidth: 1.3, absoluteStrokeWidth: true, "aria-hidden": true } as const;

const FORMATOS: readonly { id: FormatoDaExportacao; titulo: string; apoio: string; icone: LucideIcon }[] = [
  { id: "pdf", titulo: "PDF", apoio: "Resumo pronto para apresentar", icone: FileText },
  { id: "xlsx", titulo: "Excel", apoio: "Todos os lançamentos em planilha", icone: List },
  { id: "csv", titulo: "CSV", apoio: "Para levar a outro sistema", icone: Archive },
];

const PAGINAS = formatosDaPagina.map((id) => ({ id, rotulo: rotulosDosFormatosDaPagina[id] }));

/**
 * Exportar relatório (Figma 07I): PDF (com o formato da página: Apresentação, deitado, ou A4 em pé), Excel e CSV. O arquivo vem
 * da API de exportação: do relatório salvo ou, com `recorte`, da definição que a ficha mostra (o mesmo período já resolvido).
 * O Excel só aparece liberado quando a API o entrega (`EXCEL_DISPONIVEL`); enquanto isso fica desabilitado com o aviso.
 */
export function ExportarRelatorioJanela({ relatorio, aoFechar, recorte, paginaInicial = "apresentacao" }: {
  relatorio: Pick<RelatorioSalvo, "id" | "nome" | "periodo">;
  aoFechar: () => void;
  recorte?: DefinicaoDaFicha;
  paginaInicial?: FormatoDaPagina;
}) {
  const id = useId();
  const [formato, setFormato] = useState<FormatoDaExportacao>("pdf");
  const [pagina, setPagina] = useState<FormatoDaPagina>(paginaInicial);
  const [baixando, setBaixando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const opcoes = useRef<(HTMLButtonElement | null)[]>([]);

  const periodo = recorte ? recorte.periodo : relatorio.periodo;
  const dias = diasDoPeriodo(periodo, recorte?.hoje ?? hojeEmManaus());
  const subtitulo = `${relatorio.nome} · ${periodoCurto(dias.de, dias.ate)}`;
  const liberado = (f: FormatoDaExportacao) => f !== "xlsx" || EXCEL_DISPONIVEL;
  const disponiveis = FORMATOS.filter((f) => liberado(f.id));

  function navegar(evento: KeyboardEvent<HTMLDivElement>) {
    const i = disponiveis.findIndex((f) => f.id === formato);
    const j = evento.key === "ArrowDown" || evento.key === "ArrowRight" ? (i + 1) % disponiveis.length : evento.key === "ArrowUp" || evento.key === "ArrowLeft" ? (i - 1 + disponiveis.length) % disponiveis.length : null;
    if (j === null) return;
    evento.preventDefault();
    setFormato(disponiveis[j]!.id);
    opcoes.current[FORMATOS.findIndex((f) => f.id === disponiveis[j]!.id)]?.focus();
  }

  async function baixar() {
    if (baixando) return;
    setBaixando(true);
    setFalha(null);
    const problema = await baixarRelatorio({ relatorio, formato, ...(formato === "pdf" ? { pagina } : {}), ...(recorte ? { recorte } : {}) });
    setBaixando(false);
    if (problema) { setFalha(problema); return; }
    aoFechar();
  }

  const rotuloDoBotao = baixando ? "Gerando…" : `Baixar ${formato === "xlsx" ? "Excel" : formato.toUpperCase()}`;

  return <ModalPadrao titulo="Exportar relatório" subtitulo={subtitulo} icone={Download} larguraDoModal={520} aoFechar={aoFechar} className={estilos.janela}
    rodapeCheioNoMobile
    rodape={<>
      <FecharModal>{(fechar) => <button type="button" className={m.texto} disabled={baixando} onClick={fechar}>Cancelar</button>}</FecharModal>
      <button type="button" className={m.primario} disabled={baixando} onClick={() => void baixar()}><Download size={16} {...ICONE} />{rotuloDoBotao}</button>
    </>}>
    <div className={estilos.formatos} role="radiogroup" aria-label="Formato do arquivo" onKeyDown={navegar}>
      {FORMATOS.map((f, i) => {
        const ligado = liberado(f.id);
        const marcado = formato === f.id;
        return <div key={f.id} className={estilos.bloco}>
          <button ref={(el) => { opcoes.current[i] = el; }} type="button" role="radio" aria-checked={marcado} aria-describedby={ligado ? undefined : `${id}-${f.id}`}
            disabled={!ligado} tabIndex={marcado ? 0 : -1} className={estilos.opcao} data-marcada={marcado ? "true" : undefined} onClick={() => setFormato(f.id)}>
            <span className={estilos.icone} aria-hidden="true"><f.icone size={16} {...ICONE} /></span>
            <span className={estilos.texto}><strong>{f.titulo}</strong><small id={`${id}-${f.id}`}>{ligado ? f.apoio : "Indisponível por enquanto. Use o CSV."}</small></span>
            <span className={estilos.marca} aria-hidden="true" />
          </button>
          {f.id === "pdf" && marcado ? <div className={estilos.pagina} role="radiogroup" aria-label="Formato da página">
            <span className={estilos.tituloDaPagina}>Formato da página</span>
            <div className={estilos.paginas}>
              {PAGINAS.map((p) => <button key={p.id} type="button" role="radio" aria-checked={pagina === p.id} className={estilos.escolhaDaPagina} data-marcada={pagina === p.id ? "true" : undefined} onClick={() => setPagina(p.id)}>
                <i data-folha={p.id} aria-hidden="true" />{p.rotulo}
              </button>)}
            </div>
          </div> : null}
        </div>;
      })}
    </div>
    {falha ? <p className={estilos.falha} role="alert">{falha}</p> : null}
  </ModalPadrao>;
}
