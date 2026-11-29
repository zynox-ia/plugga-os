"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { comEntradasNovas, comSaidasNovas, hrefDoProjeto, type Projeto } from "../../lib/prototipo-centro-de-custo";
import { Button } from "../ui";
import { NovaDespesa, saidasNovasDe, useSaidasNovas } from "./nova-despesa";
import { entradasNovasDe, NovaEntradaDoProjeto, useEntradasNovas } from "./nova-entrada-do-projeto";
import { ProjetoDoCentroDeCusto, type TelasDeOrigem } from "./projeto-do-centro-de-custo";

/** Página inteira do projeto, com criação de entradas e saídas nas respectivas seções. */
export function PaginaDoProjeto({ projeto, outros, abre }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem }) {
  const novas = useEntradasNovas();
  const despesasNovas = useSaidasNovas();
  const [criando, setCriando] = useState<"entrada" | "saida" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  const p = comSaidasNovas(comEntradasNovas(projeto, entradasNovasDe(novas, projeto.id)), saidasNovasDe(despesasNovas, projeto.id));
  return <>
    <ProjetoDoCentroDeCusto projeto={p} outros={outros} abre={abre} hrefDe={hrefDoProjeto}
      acaoEntrada={<Button icon={<Plus size={16} />} onClick={() => setCriando("entrada")}>Nova entrada</Button>}
      acaoSaida={<Button icon={<Plus size={16} />} onClick={() => setCriando("saida")}>Nova saída</Button>}
      aviso={aviso ? <p className="aviso aviso--sucesso" role="status">{aviso}</p> : null} />
    {criando === "entrada" ? <NovaEntradaDoProjeto projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAviso("Entrada criada em Lançamentos, vinculada a este projeto."); }} /> : null}
    {criando === "saida" ? <NovaDespesa projetos={[projeto]} projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAviso("Saída criada em Lançamentos, vinculada a este projeto."); }} /> : null}
  </>;
}
