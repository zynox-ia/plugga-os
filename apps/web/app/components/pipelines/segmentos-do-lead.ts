import { Target } from "lucide-react";
import { useEffect, useState } from "react";
import { listarSegmentosDoLead } from "../../lib/segmentos-do-lead";
import type { OpcaoDoSeletor } from "./campos-da-ficha";

export const SEGMENTO_NAO_INFORMADO = "nao-informado";

/** Catálogo cadastrado pela gestão (sem lista padrão), lido só enquanto o Perfil está em edição. */
export function useSegmentosDoLead(editando: boolean): string[] {
  const [segmentos, setSegmentos] = useState<string[]>([]);
  useEffect(() => {
    if (!editando) return;
    let valido = true;
    void listarSegmentosDoLead().then((resposta) => {
      if (valido && resposta.ok) setSegmentos(resposta.dados.segments.map((segmento) => segmento.name));
    });
    return () => { valido = false; };
  }, [editando]);
  return segmentos;
}

/** Figma 321:293731: "Segmento / interesse principal" é um seletor. O valor já gravado aparece mesmo fora do catálogo. */
export function opcoesDeSegmento(catalogo: readonly string[], atual: string | null | undefined): OpcaoDoSeletor[] {
  const valores = new Set(catalogo);
  if (atual) valores.add(atual);
  return [
    { valor: SEGMENTO_NAO_INFORMADO, rotulo: "Não informado", icone: Target },
    ...[...valores].map((segmento) => ({ valor: segmento, rotulo: segmento, icone: Target })),
  ];
}
