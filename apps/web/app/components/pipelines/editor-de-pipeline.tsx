"use client";

import type { CompanyKey } from "@plugga/shared";
import { HardHat, Kanban, List, Settings, Tag, Workflow, Zap, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import { CORES, fundoDaCor, NOME_DA_COR, novaChave, type Rascunho } from "../../lib/pipelines";
import { Button } from "../ui/button";
import { IconPlus } from "../ui/icons";
import estilos from "./configurar-pipelines.module.css";
import { EtapasDoPipeline } from "./etapas-do-pipeline";
import { SecaoEtiquetas } from "./secoes-do-pipeline";
import { SecaoCamposDoPipeline } from "./secao-campos-do-pipeline";
import { SecaoProcessoSolar } from "./secao-processo-solar";

type Aba = "geral" | "etapas" | "etiquetas" | "campos" | "processo";
const ABAS: { id: Aba; rotulo: string; icone: LucideIcon; campos: string[] }[] = [
  { id: "geral", rotulo: "Geral", icone: Settings, campos: ["companyId", "name", "description", "valueLabel", "color"] },
  { id: "etapas", rotulo: "Etapas", icone: Kanban, campos: ["stages", "wonLabel", "lostLabel"] },
  { id: "etiquetas", rotulo: "Etiquetas", icone: Tag, campos: ["tags"] },
  { id: "campos", rotulo: "Campos", icone: List, campos: ["fields"] },
  { id: "processo", rotulo: "Processo", icone: Workflow, campos: [] },
];

export type PropsDaSecao = { rascunho: Rascunho; aoAlterar: (parcial: Partial<Rascunho>) => void; erros: Record<string, string> };

/**
 * Abas e conteúdo do pipeline em edição (Figma 02A · Geral, 271:377623).
 * A aba Geral segue o Figma; Etapas, Etiquetas e Campos ainda usam o conteúdo
 * anterior até as telas 02B–02D serem portadas.
 */
export function EditorDePipeline({
  rascunho,
  aoAlterar,
  empresasPermitidas,
  negociosPorEtapa,
  erros,
  processoSolar,
  aoPedirTrocaDeEmpresa,
}: PropsDaSecao & {
  /** Pipeline com negócios: a troca de empresa passa pela confirmação da migração (pop-up). */
  aoPedirTrocaDeEmpresa: (empresa: CompanyKey) => void;
  /** Pipeline gravado e associado ao processo Solar: mostra a aba Processo. */
  processoSolar?: { alteracoesPendentes: boolean; aoAtivado: () => Promise<void> };
  empresasPermitidas: CompanyKey[];
  negociosPorEtapa: Record<string, number>;
}) {
  const [aba, setAba] = useState<Aba>("geral");
  const abas = ABAS.filter((a) => a.id !== "processo" || (processoSolar && rascunho.id && rascunho.processProfile));

  return (
    <>
      <div className={estilos.abas}>
        <div className={estilos.trilhoAbas} role="tablist" aria-label="Seções do pipeline">
          {abas.map(({ id, rotulo, icone: Icone, campos }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`aba-${id}`}
              aria-controls={`painel-${id}`}
              aria-selected={aba === id}
              className={estilos.aba}
              onClick={() => setAba(id)}
            >
              <Icone size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span className={estilos.abaRotulo}>{rotulo}</span>
              {campos.some((campo) => erros[campo]) ? <span className={estilos.marcaErro} aria-label="(com erro)" /> : null}
            </button>
          ))}
        </div>
      </div>

      <div className={estilos.area}>
        <section id={`painel-${aba}`} role="tabpanel" aria-labelledby={`aba-${aba}`} className={estilos.rolagem} data-aba={aba}>
          {aba === "geral" ? (
            <SecaoGeral
              rascunho={rascunho}
              aoAlterar={aoAlterar}
              erros={erros}
              empresasPermitidas={empresasPermitidas}
              aoEscolherEmpresa={aoPedirTrocaDeEmpresa}
            />
          ) : aba === "etapas" ? (
            <EtapasDoPipeline rascunho={rascunho} aoAlterar={aoAlterar} erros={erros} negociosPorEtapa={negociosPorEtapa} />
          ) : (
            <ConteudoAnterior
              aba={aba}
              rascunho={rascunho}
              aoAlterar={aoAlterar}
              erros={erros}
              processoSolar={processoSolar}
            />
          )}
        </section>
      </div>
    </>
  );
}

function SecaoGeral({ rascunho, aoAlterar, erros, empresasPermitidas, aoEscolherEmpresa }: PropsDaSecao & { empresasPermitidas: CompanyKey[]; aoEscolherEmpresa: (empresa: CompanyKey) => void }) {
  const empresas = Object.values(EMPRESAS_POR_ID).sort((a, b) => Number(a.id === "plugga") - Number(b.id === "plugga"));
  return (
    <div className={estilos.geral}>
      <div className={estilos.card}>
        <TituloDoCard titulo="Identidade" subtitulo="Como o funil aparece para a equipe" />
        <Campo id="pipeline-nome" rotulo="Nome do pipeline" erro={erros.name}>
          {(props) => (
            <input {...props} className={estilos.caixa} required maxLength={60} placeholder="Ex.: Solar" value={rascunho.name} onChange={(e) => aoAlterar({ name: e.target.value })} />
          )}
        </Campo>
        <Campo id="pipeline-valor" rotulo="Nome do campo de valor" erro={erros.valueLabel}>
          {(props) => (
            <input {...props} className={estilos.caixa} required maxLength={40} placeholder="Ex.: Investimento estimado" value={rascunho.valueLabel} onChange={(e) => aoAlterar({ valueLabel: e.target.value })} />
          )}
        </Campo>
        <Campo id="pipeline-descricao" rotulo="Descrição" erro={erros.description} opcional>
          {(props) => (
            <textarea
              {...props}
              className={`${estilos.caixa} ${estilos.caixaTexto}`}
              rows={3}
              maxLength={500}
              placeholder="O que se vende neste pipeline"
              value={rascunho.description ?? ""}
              onChange={(e) => aoAlterar({ description: e.target.value === "" ? null : e.target.value })}
            />
          )}
        </Campo>
      </div>

      <div className={estilos.colunaLateral}>
        <fieldset className={estilos.card}>
          <legend className={estilos.somenteLeitor}>Empresa responsável</legend>
          <TituloDoCard titulo="Empresa responsável" subtitulo="Dona de todos os negócios do funil" />
          <div className={estilos.empresas}>
            {empresas.map((empresa) => {
              const permitida = empresasPermitidas.includes(empresa.id);
              const IconeEmpresa = empresa.id === "plugga" ? Zap : HardHat;
              return (
                <label key={empresa.id} className={estilos.empresa} data-bloqueada={permitida ? undefined : "true"}>
                  <span className={estilos.empresaIcone} aria-hidden="true"><IconeEmpresa size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
                  <span className={estilos.empresaTexto}>
                    <span className={estilos.empresaNome} id={`empresa-${empresa.id}-nome`}>{empresa.nome}</span>
                    <span className={estilos.empresaDescricao} id={`empresa-${empresa.id}-descricao`}>{empresa.id === "waze" ? "Engenharia e obras" : "Consultoria de energia"}</span>
                  </span>
                  <input
                    type="radio"
                    name="pipeline-empresa"
                    className={estilos.radio}
                    aria-labelledby={`empresa-${empresa.id}-nome`}
                    aria-describedby={`empresa-${empresa.id}-descricao`}
                    checked={rascunho.companyId === empresa.id}
                    disabled={!permitida}
                    onChange={() => aoEscolherEmpresa(empresa.id)}
                  />
                </label>
              );
            })}
          </div>
          {erros.companyId ? <p className={estilos.erro} role="alert">{erros.companyId}</p> : null}
        </fieldset>

        <fieldset className={estilos.card}>
          <legend className={estilos.somenteLeitor}>Cor do pipeline</legend>
          <TituloDoCard titulo="Aparência" subtitulo="Cor do funil no seletor e nos relatórios" />
          <div className={estilos.paleta} role="radiogroup" aria-label="Cor do pipeline">
            {CORES.map((cor) => (
              <button
                key={cor}
                type="button"
                role="radio"
                aria-checked={rascunho.color === cor}
                aria-label={NOME_DA_COR[cor]}
                title={NOME_DA_COR[cor]}
                className={estilos.cor}
                onClick={() => aoAlterar({ color: cor })}
              >
                <span style={{ background: fundoDaCor(cor) }} />
              </button>
            ))}
          </div>
          {erros.color ? <p className={estilos.erro} role="alert">{erros.color}</p> : null}
        </fieldset>
      </div>
    </div>
  );
}

function TituloDoCard({ titulo, subtitulo }: { titulo: string; subtitulo: string }) {
  return (
    <div className={estilos.cardTitulo}>
      <h3>{titulo}</h3>
      <p>{subtitulo}</p>
    </div>
  );
}

function Campo({
  id,
  rotulo,
  erro,
  opcional = false,
  children,
}: {
  id: string;
  rotulo: string;
  erro?: string;
  opcional?: boolean;
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const idErro = `${useId()}-erro`;
  return (
    <div className={estilos.campo} data-tipo={opcional ? "texto-longo" : undefined}>
      <label htmlFor={id} className={estilos.rotulo}>
        {rotulo}
        {opcional ? null : <span className={estilos.somenteLeitor}> (obrigatório)</span>}
      </label>
      {children({ id, ...(erro ? { "aria-invalid": true as const, "aria-describedby": idErro } : {}) })}
      {erro ? <p id={idErro} className={estilos.erro}>{erro}</p> : null}
    </div>
  );
}

/** Conteúdo das abas ainda não portadas do Figma (02B–02D e Processo). */
function ConteudoAnterior({
  aba,
  rascunho,
  aoAlterar,
  erros,
  processoSolar,
}: PropsDaSecao & {
  aba: Exclude<Aba, "geral" | "etapas">;
  processoSolar?: { alteracoesPendentes: boolean; aoAtivado: () => Promise<void> };
}) {
  return (
    <div className={`ui-dialog--config-pipelines ${estilos.conteudoAnterior}`}>
      {aba !== "processo" ? <div className="config-resumo-secao">
        <div><strong>{aba === "campos" ? `${rascunho.fields.length} campos próprios` : `${rascunho.tags.length} etiquetas`}</strong>
          <p>{aba === "campos" ? "Aparecem na ficha do negócio nesta ordem" : "Aparecem no cartão do quadro e na lista de negócios"}</p></div>
        <Button variant="primary" size="sm" icon={<IconPlus />} disabled={(aba === "campos" && rascunho.fields.length >= 40) || (aba === "etiquetas" && rascunho.tags.length >= 40)} onClick={() => {
          if (aba === "campos") aoAlterar({ fields: [...rascunho.fields, { chave: novaChave(), name: "", type: "text", options: [], showOnCard: false, showInList: false }] });
          else aoAlterar({ tags: [...rascunho.tags, { chave: novaChave(), name: "", color: "#0077FF" }] });
        }}>
          {aba === "campos" ? "Adicionar campo" : "Nova etiqueta"}
        </Button>
      </div> : null}
      {aba === "etiquetas" ? <SecaoEtiquetas rascunho={rascunho} aoAlterar={aoAlterar} erros={erros} /> : null}
      {aba === "campos" ? <SecaoCamposDoPipeline rascunho={rascunho} aoAlterar={aoAlterar} erros={erros} /> : null}
      {aba === "processo" && processoSolar ? <SecaoProcessoSolar rascunho={rascunho} alteracoesPendentes={processoSolar.alteracoesPendentes} aoAtivado={processoSolar.aoAtivado} /> : null}
    </div>
  );
}
