"use client";

import type { Pipeline } from "@plugga/shared";
import { ChartNoAxesCombined, Check, ChevronDown, Kanban, List, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { hrefDaVisao, type Visao } from "../../lib/negocios";
import { EMPRESAS_POR_ID } from "../../lib/organizacao";
import estilos from "./pagina-pipelines.module.css";

const VISOES: { valor: Visao; rotulo: string; icone: (props: { size?: number; strokeWidth?: number; absoluteStrokeWidth?: boolean; className?: string }) => ReactNode }[] = [
  { valor: "kanban", rotulo: "Quadro", icone: Kanban },
  { valor: "lista", rotulo: "Todos os negócios", icone: List },
  { valor: "previsao", rotulo: "Previsão", icone: ChartNoAxesCombined },
];

export function NavegacaoPipelines({
  pipelines,
  selecionado,
  visao,
  podeConfigurar = false,
  carregandoConfiguracao = false,
  aoConfigurar,
  rolagem,
}: {
  pipelines: Pipeline[];
  selecionado: Pipeline;
  visao: Visao;
  podeConfigurar?: boolean;
  carregandoConfiguracao?: boolean;
  aoConfigurar?: () => void;
  rolagem?: ReactNode;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    function aoClicarFora(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAberto(false);
      }
    }
    function aoPressionarTecla(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAberto(false);
      }
    }
    document.addEventListener("mousedown", aoClicarFora);
    document.addEventListener("keydown", aoPressionarTecla);
    return () => {
      document.removeEventListener("mousedown", aoClicarFora);
      document.removeEventListener("keydown", aoPressionarTecla);
    };
  }, [aberto]);

  function selecionarPipeline(pipelineId: string) {
    setAberto(false);
    router.push(hrefDaVisao(pipelineId, visao), { scroll: false });
  }

  const empresaSelecionada = EMPRESAS_POR_ID[selecionado.companyId]?.nome ?? selecionado.companyId;

  return (
    <div className={`${estilos.navegacao} plg-item`}>
      <nav className={estilos.visoes} aria-label="Visualização dos negócios">
        {VISOES.map((opcao) => {
          const IconeComp = opcao.icone;
          return (
            <Link
              key={opcao.valor}
              href={hrefDaVisao(selecionado.id, opcao.valor)}
              aria-current={visao === opcao.valor ? "page" : undefined}
              scroll={false}
            >
              <IconeComp size={15} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              <span>{opcao.rotulo}</span>
            </Link>
          );
        })}
      </nav>

      {rolagem}

      <div className={estilos.direita}>
        <div className={estilos.seletorContainer} ref={containerRef}>
        <button
          type="button"
          className={estilos.seletor}
          aria-haspopup="listbox"
          aria-expanded={aberto}
          aria-label={`Funil atual: ${selecionado.name}. Clique para alternar funis.`}
          onClick={() => setAberto((prev) => !prev)}
        >
          <span className={estilos.seletorPonto} aria-hidden="true" />
          <span className={estilos.seletorNome}>{selecionado.name}</span>
          <span className={estilos.seletorEmpresa}>· {empresaSelecionada}</span>
          <ChevronDown
            size={16}
            strokeWidth={1.3}
            absoluteStrokeWidth
            className={`${estilos.seletorSeta} ${aberto ? estilos.seletorSetaAberta : ""}`}
            aria-hidden="true"
          />
        </button>

        {/* Fallback acessível para automações e leitores de tela */}
        <select
          aria-label="Selecionar pipeline"
          className="sr-only"
          value={selecionado.id}
          onChange={(e) => router.push(hrefDaVisao(e.target.value, visao), { scroll: false })}
        >
          {pipelines.map((pipeline) => (
            <option key={pipeline.id} value={pipeline.id}>
              {pipeline.name} · {EMPRESAS_POR_ID[pipeline.companyId]?.nome ?? pipeline.companyId}
            </option>
          ))}
        </select>

        {aberto && (
          <div className={`${estilos.popover} plg-surge plg-surge--direita`} role="listbox" aria-label="Funis de vendas disponíveis">
            {pipelines.map((pipeline) => {
              const ativo = pipeline.id === selecionado.id;
              const empresa = EMPRESAS_POR_ID[pipeline.companyId]?.nome ?? pipeline.companyId;
              return (
                <button
                  key={pipeline.id}
                  type="button"
                  role="option"
                  aria-selected={ativo}
                  className={`${estilos.opcao} ${ativo ? estilos.opcaoAtiva : ""}`}
                  onClick={() => selecionarPipeline(pipeline.id)}
                >
                  <span className={estilos.opcaoTexto}>
                    <span className={estilos.opcaoNome}>{pipeline.name}</span>
                    <span className={estilos.opcaoEmpresa}>{empresa}</span>
                  </span>
                  {ativo && <Check size={18} strokeWidth={1.3} absoluteStrokeWidth className={estilos.opcaoCheck} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}
        </div>

        {podeConfigurar && aoConfigurar ? (
          <button
            type="button"
            className={estilos.configurar}
            aria-label="Configurar pipelines"
            title="Configurar pipelines"
            disabled={carregandoConfiguracao}
            onClick={aoConfigurar}
          >
            <Settings size={18} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
