"use client";

import { Banknote, CalendarDays, CircleAlert, Clock3, Ellipsis, Expand, Kanban, Plus, Sparkles, Tag, Trash2, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";

import { novaChave, TONS_DE_ETIQUETA, tomDaEtiqueta, type Rascunho, type TomDeEtiqueta } from "../../lib/pipelines";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/shadcn/popover";
import type { PropsDaSecao } from "./editor-de-pipeline";
import estilos from "./etiquetas-do-pipeline.module.css";

type Etiqueta = Rascunho["tags"][number];

const MAXIMO_DE_ETIQUETAS = 40;
const SUGESTOES: { nome: string; icone: LucideIcon }[] = [
  { nome: "Financiamento", icone: Banknote },
  { nome: "Aguardando cliente", icone: Clock3 },
  { nome: "Visita agendada", icone: CalendarDays },
  { nome: "Ampliação de sistema", icone: Expand },
  { nome: "Rural", icone: Tag },
];
const uso = (n: number | undefined) => (!n ? "Ainda não usada" : n === 1 ? "Em 1 negócio" : `Em ${n} negócios`);

/**
 * Aba Etiquetas do modal Configurar pipelines (Figma 02C · Etiquetas, desktop 271:378155, mobile 271:378311).
 * Cartões com a etiqueta no tom do design system (Plugga/Etiqueta 191:25822) e quanto ela é usada.
 */
export function EtiquetasDoPipeline({ rascunho, aoAlterar, erros, usoDasEtiquetas }: PropsDaSecao & { usoDasEtiquetas: Record<string, number> }) {
  const etiquetas = rascunho.tags;
  const grade = useRef<HTMLUListElement>(null);
  const alterar = (i: number, parcial: Partial<Etiqueta>) => aoAlterar({ tags: etiquetas.map((etiqueta, j) => (j === i ? { ...etiqueta, ...parcial } : etiqueta)) });
  const adicionar = (name: string) => aoAlterar({ tags: [...etiquetas, { chave: novaChave(), name, color: TONS_DE_ETIQUETA.verde.cor }] });
  const sugestoes = SUGESTOES.filter(({ nome }) => !etiquetas.some((e) => e.name.trim().toLocaleLowerCase("pt-BR") === nome.toLocaleLowerCase("pt-BR")));
  const cheio = etiquetas.length >= MAXIMO_DE_ETIQUETAS;

  return (
    <div className={estilos.secao}>
      <div className={estilos.resumo}>
        <div className={estilos.resumoTexto}>
          <strong>{etiquetas.length === 1 ? "1 etiqueta" : `${etiquetas.length} etiquetas`}</strong>
          <span>Aparecem no cartão do quadro e na lista de negócios</span>
        </div>
        <button type="button" className={estilos.nova} disabled={cheio} onClick={() => adicionar("")}>
          <Plus size={16} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" />
          Nova etiqueta
        </button>
      </div>

      {erros.tags ? (
        <p className={estilos.erro} role="alert"><CircleAlert size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> {erros.tags}</p>
      ) : null}

      {etiquetas.length > 0 ? (
        <ul ref={grade} className={estilos.grade} aria-label="Etiquetas do pipeline">
          {etiquetas.map((etiqueta, i) => {
            const tom = tomDaEtiqueta(etiqueta.color);
            const nome = etiqueta.name.trim() || `${i + 1}`;
            return (
              <li key={etiqueta.chave} className={estilos.cartao}>
                <div className={estilos.cartaoTopo}>
                  <NomeDaEtiqueta
                    valor={etiqueta.name}
                    tom={tom}
                    rotulo={`Nome da etiqueta ${i + 1}`}
                    aoMudar={(name) => alterar(i, { name })}
                  />
                  <MaisAcoes
                    nome={nome}
                    tom={tom}
                    container={() => grade.current?.closest("dialog") ?? null}
                    aoMudarTom={(novo) => alterar(i, { color: TONS_DE_ETIQUETA[novo].cor })}
                    aoExcluir={() => aoAlterar({ tags: etiquetas.filter((_, j) => j !== i) })}
                  />
                </div>
                <span className={estilos.uso}>
                  <Kanban size={13} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                  {etiqueta.id ? uso(usoDasEtiquetas[etiqueta.id]) : "Ainda não usada"}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {sugestoes.length > 0 ? (
        <section className={estilos.sugestoes} aria-label="Sugestões para este pipeline">
          <p className={estilos.sugestoesTopo}>
            <Sparkles size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            <strong>Sugestões para este pipeline</strong>
            <span>· toque para adicionar</span>
          </p>
          <div className={estilos.sugestoesLista}>
            {sugestoes.map(({ nome, icone: Icone }) => (
              <button key={nome} type="button" className={estilos.sugestao} disabled={cheio} onClick={() => adicionar(nome)}>
                <Plus className={estilos.sugestaoMais} size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                <span className={estilos.sugestaoIcone} aria-hidden="true"><Icone size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                <span>{nome}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/** A etiqueta é o próprio campo: o chip no tom do design system, que cresce com o texto. */
function NomeDaEtiqueta({ valor, tom, rotulo, aoMudar }: { valor: string; tom: TomDeEtiqueta; rotulo: string; aoMudar: (nome: string) => void }) {
  return (
    <span className={estilos.etiqueta} data-tom={tom}>
      <input aria-label={rotulo} value={valor} maxLength={40} placeholder="Nova etiqueta" onChange={(e) => aoMudar(e.target.value)} />
    </span>
  );
}

/** Plugga/Menu de ações (343:276920): tom da etiqueta e exclusão. */
function MaisAcoes({ nome, tom, container, aoMudarTom, aoExcluir }: {
  nome: string;
  tom: TomDeEtiqueta;
  container: () => HTMLElement | null;
  aoMudarTom: (tom: TomDeEtiqueta) => void;
  aoExcluir: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" className={estilos.maisAcoes} aria-label={`Ações da etiqueta ${nome}`}>
          <Ellipsis size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
        </button>
      </PopoverTrigger>
      {aberto ? (
        <PopoverContent container={container()} align="end" sideOffset={6} className={estilos.menu} aria-label={`Ações da etiqueta ${nome}`}>
          <div className={estilos.menuTons} role="radiogroup" aria-label={`Tom da etiqueta ${nome}`}>
            {(Object.keys(TONS_DE_ETIQUETA) as TomDeEtiqueta[]).map((opcao) => (
              <button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={tom === opcao}
                className={estilos.menuTom}
                data-tom={opcao}
                onClick={() => aoMudarTom(opcao)}
              >
                {TONS_DE_ETIQUETA[opcao].nome}
              </button>
            ))}
          </div>
          <span className={estilos.menuDivisor} role="separator" />
          <button
            type="button"
            className={estilos.menuExcluir}
            aria-label={`Excluir etiqueta ${nome}`}
            onClick={() => { setAberto(false); aoExcluir(); }}
          >
            <Trash2 size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> Excluir
          </button>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
