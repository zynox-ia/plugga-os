"use client";

import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { useEffect, useState } from "react";

import { comEntradasNovas, comSaidasNovas, hrefDoProjeto, type Projeto } from "../../lib/prototipo-centro-de-custo";
import { BotaoDaCapa } from "./capa-do-projeto";
import { NovaDespesa, saidasNovasDe, useSaidasNovas } from "./nova-despesa";
import { entradasNovasDe, NovaEntradaDoProjeto, useEntradasNovas } from "./nova-entrada-do-projeto";
import { ProjetoDoCentroDeCusto, type TelasDeOrigem } from "./projeto-do-centro-de-custo";

/** A página inteira do projeto (PLU-362), com a Nova entrada e a Nova saída: a forma anterior à ficha em modal, mantida para comparar. */
export function PaginaDoProjeto({ projeto, outros, abre }: { projeto: Projeto; outros: readonly Projeto[]; abre: TelasDeOrigem }) {
  const novas = useEntradasNovas();
  const despesasNovas = useSaidasNovas();
  const [criando, setCriando] = useState<"entrada" | "saida" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  const p = comSaidasNovas(comEntradasNovas(projeto, entradasNovasDe(novas, projeto.id)), saidasNovasDe(despesasNovas, projeto.id));
  return <>
    <ProjetoDoCentroDeCusto projeto={p} outros={outros} abre={abre} hrefDe={hrefDoProjeto}
      acao={<>
        <BotaoDaCapa tom="entrada" icone={<ArrowDownToLine />} rotulo="Nova entrada" curto="Entrada" onClick={() => setCriando("entrada")} />
        <BotaoDaCapa tom="saida" icone={<ArrowUpFromLine />} rotulo="Nova saída" curto="Saída" onClick={() => setCriando("saida")} />
      </>}
      aviso={aviso ? <p className="aviso aviso--sucesso" role="status">{aviso}</p> : null} />
    {criando === "entrada" ? <NovaEntradaDoProjeto projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAviso("Entrada criada em Lançamentos, vinculada a este projeto."); }} /> : null}
    {criando === "saida" ? <NovaDespesa projetos={[projeto]} projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={() => { setCriando(null); setAviso("Saída criada em Lançamentos, vinculada a este projeto."); }} /> : null}
  </>;
}
