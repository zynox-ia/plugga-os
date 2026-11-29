"use client";

import type { Lancamento } from "@plugga/shared";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { ProjetoCompleto } from "../../lib/centro-de-custo";
import { Button } from "../ui";
import { NovaDespesa } from "./nova-despesa";
import { NovaEntradaDoProjeto } from "./nova-entrada-do-projeto";
import { ProjetoDoCentroDeCusto } from "./projeto-do-centro-de-custo";

/** Página inteira do projeto, com criação de entradas e saídas nas respectivas seções; depois de criar, a página lê o projeto do servidor de novo. */
export function PaginaDoProjeto({ projeto }: { projeto: ProjetoCompleto }) {
  const router = useRouter();
  const [criando, setCriando] = useState<"entrada" | "saida" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  return <>
    <ProjetoDoCentroDeCusto projeto={projeto}
      acaoEntrada={<Button icon={<Plus size={16} />} onClick={() => setCriando("entrada")}>Nova entrada</Button>}
      acaoSaida={<Button icon={<Plus size={16} />} onClick={() => setCriando("saida")}>Nova saída</Button>}
      aviso={aviso ? <p className="aviso aviso--sucesso" role="status">{aviso}</p> : null} />
    {criando === "entrada" ? <NovaEntradaDoProjeto projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={(l: Lancamento) => { setCriando(null); setAviso(`Entrada ${l.codigo} criada em Lançamentos, vinculada a este projeto.`); router.refresh(); }} /> : null}
    {criando === "saida" ? <NovaDespesa projeto={projeto} aoFechar={() => setCriando(null)}
      aoCriar={(l: Lancamento) => { setCriando(null); setAviso(`Saída ${l.codigo} criada em Lançamentos, vinculada a este projeto.`); router.refresh(); }} /> : null}
  </>;
}
