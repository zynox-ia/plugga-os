"use client";

import type { Deal, Pipeline } from "@plugga/shared";
import { Check, Tag } from "lucide-react";
import { useState } from "react";

import { PopupDeConfirmacao } from "../ui/popup-de-confirmacao";
import estilos from "./acoes-em-lote.module.css";

type Modo = "adicionar" | "manter" | "remover";

/**
 * A API de lote só sabe ADICIONAR uma etiqueta (`{ type: "tag", tagId }`). O modo "Remover" aparece
 * como no Figma, mas enquanto não existir endpoint o "Aplicar etiquetas" fica desabilitado
 * se houver alguma etiqueta marcada para remover.
 */
const REMOVER_NA_API = false;
/** Ordem do clique no selo: Manter → Adicionar → Remover → Manter. */
const MODOS: Modo[] = ["manter", "adicionar", "remover"];
const ROTULO_DO_MODO: Record<Modo, string> = { adicionar: "Adicionar", manter: "Manter", remover: "Remover" };

const POR_EXTENSO = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];

function quantos(total: number): string {
  return total >= 1 && total <= 10 ? POR_EXTENSO[total]! : String(total);
}

function explicacao(modo: Modo, total: number): string {
  if (modo === "manter") return "Preservar atribuições";
  if (modo === "adicionar") return total === 1 ? "Adicionar ao negócio" : `Adicionar aos ${quantos(total)} negócios`;
  return total === 1 ? "Retirar do negócio" : `Retirar dos ${quantos(total)} negócios`;
}

/**
 * Pop-up "Editar etiquetas em lote" da lista de negócios (Figma 245:101572 desktop e 245:101660 mobile).
 * Cada etiqueta do pipeline tem um modo; hoje só "Adicionar" e "Manter" chegam à API.
 */
export function EditarEtiquetasEmLote({
  negocios,
  etiquetas,
  aoAplicar,
  aoVoltar,
}: {
  negocios: Deal[];
  etiquetas: Pipeline["tags"];
  /** Recebe os ids das etiquetas a adicionar e devolve `true` quando a API aceitou tudo. */
  aoAplicar: (adicionar: string[]) => Promise<boolean>;
  aoVoltar: () => void;
}) {
  const [modos, setModos] = useState<Record<string, Modo>>({});
  const [enviando, setEnviando] = useState(false);
  const total = negocios.length;
  const modoDe = (id: string): Modo => modos[id] ?? "manter";
  const aAdicionar = etiquetas.filter((etiqueta) => modoDe(etiqueta.id) === "adicionar").map((etiqueta) => etiqueta.id);
  const aRemover = etiquetas.filter((etiqueta) => modoDe(etiqueta.id) === "remover");
  const semComoAplicar = aAdicionar.length + aRemover.length === 0 || (aRemover.length > 0 && !REMOVER_NA_API);

  const alternar = (id: string) =>
    setModos((atual) => {
      const proximo = MODOS[(MODOS.indexOf(modoDe(id)) + 1) % MODOS.length]!;
      return { ...atual, [id]: proximo };
    });

  async function aplicar() {
    if (semComoAplicar || enviando) return;
    setEnviando(true);
    const ok = await aoAplicar(aAdicionar);
    setEnviando(false);
    if (ok) aoVoltar();
  }

  return (
    <PopupDeConfirmacao
      titulo="Editar etiquetas em lote"
      mensagem={total === 1 ? <>As mudanças valem para <br />o negócio selecionado.</> : <>As mudanças valem para os <br />{total} negócios selecionados.</>}
      tom="sucesso"
      icone={Tag}
      rotuloDaAcao={enviando ? "Aplicando…" : "Aplicar etiquetas"}
      iconeDaAcao={Check}
      rotuloDoVoltar="Cancelar"
      acaoDesabilitada={semComoAplicar || enviando}
      aoConfirmar={aplicar}
      aoVoltar={aoVoltar}
    >
      <div className={estilos.lista} role="list" aria-label="Etiquetas do pipeline">
        {etiquetas.map((etiqueta) => {
          const modo = modoDe(etiqueta.id);
          return (
            <div key={etiqueta.id} className={estilos.linhaEtiqueta} role="listitem">
              <div className={estilos.textos}>
                <strong title={etiqueta.name}>{etiqueta.name}</strong>
                <span>{explicacao(modo, total)}</span>
              </div>
              <button
                type="button"
                className={estilos.selo}
                data-modo={modo}
                aria-label={`${etiqueta.name}: ${ROTULO_DO_MODO[modo]}. Alterar modo`}
                onClick={() => alternar(etiqueta.id)}
              >
                {ROTULO_DO_MODO[modo]}
              </button>
            </div>
          );
        })}
      </div>
    </PopupDeConfirmacao>
  );
}
