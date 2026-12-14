"use client";

import { Bell, Cable, ShieldCheck, Terminal, UserRound, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import type { JobRunInventoryItem, ListaDaEquipe } from "@plugga/shared";

import type { ErroDeApi } from "../lib/api-core";
import { ShellCard, StatusPill } from "../components/plugga-shell";
import { CONFIGURACOES, ROTULO_DO_PAPEL, configuracoesParaAcesso } from "../lib/organizacao";
import { useSessionUser } from "../lib/use-session-user";
import styles from "./configuracoes.module.css";
import { DesenvolvedorView, SubAbasDoDesenvolvedor, type SubAbaDoDesenvolvedor } from "./desenvolvedor-view";
import { EquipeView } from "./equipe-view";
import { IntegracoesView } from "./integracoes-view";
import { NotificacoesView } from "./notificacoes-view";
import { PerfilView } from "./perfil-view";
import { SegurancaDaContaView } from "./seguranca-da-conta-view";
import { EntradaDeTela, Mascara, PainelDeEntrada } from "../components/entrada";

const ICONE_DA_SECAO: Record<string, ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>> = {
  perfil: UserRound,
  seguranca: ShieldCheck,
  notificacoes: Bell,
  equipe: Users,
  integracoes: Cable,
  desenvolvedor: Terminal,
};

/** Fora do painel da aba, entram só as abas (e as sub-abas do Desenvolvedor) depois do título. */
const ALVOS_DA_TELA = { acoes: ".config-nav [role=tab], .ui-tabs-list" };

export type ConfiguracoesViewProps = {
  abaInicial?: string | null;
  erroJobs?: ErroDeApi | null;
  equipeInicial: ListaDaEquipe | null;
  jobsDados?: {
    items: JobRunInventoryItem[];
    isLive: boolean;
  } | null;
};

/**
 * Configurações com navegação própria em abas lineares:
 * O que se ajusta fica reunido aqui, filtrado pelo papel da sessão.
 */
export function ConfiguracoesView({
  abaInicial,
  equipeInicial,
  jobsDados,
  erroJobs,
}: ConfiguracoesViewProps) {
  const { usuario, carregando } = useSessionUser();

  const visiveis = useMemo(() => usuario ? configuracoesParaAcesso(usuario.acesso) : [], [usuario]);

  const [ativa, setAtiva] = useState<string | undefined>();
  const [equipe, setEquipe] = useState(equipeInicial);
  const [subDev, setSubDev] = useState<SubAbaDoDesenvolvedor>("integracoes");

  // Sincroniza a aba ativa quando as seções visíveis ou o abaInicial mudarem
  useEffect(() => {
    if (abaInicial && visiveis.length > 0) {
      setAtiva(abaInicial);
    }
  }, [abaInicial, visiveis]);

  // Antes do efeito acima rodar, a aba da URL já vale: sem isso o primeiro
  // quadro mostrava (e animava) a primeira aba e logo trocava para a pedida.
  const secao = visiveis.find((item) => item.id === (ativa ?? abaInicial)) ?? visiveis[0];

  function trocarAba(indice: number) {
    const item = visiveis[indice];
    setAtiva(item?.id);
    if (item?.id && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("aba", item.id);
      window.history.replaceState(null, "", url.toString());
    }
  }

  if (carregando) {
    return (
      <ShellCard className="panel-card">
        <p className="card-note">Carregando permissões…</p>
      </ShellCard>
    );
  }

  if (visiveis.length === 0) {
    return (
      <EntradaDeTela>
      <ShellCard className="panel-card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">Configurações</span>
            <h2><Mascara>Sem acesso a esta área</Mascara></h2>
          </div>
        </div>
        <p className="card-note">
          Nenhuma seção de configuração está liberada para o seu papel. Fale com um
          administrador se precisar de acesso.
        </p>
        <p className="card-note">
          {CONFIGURACOES.length} seções existem no sistema; o seu papel não alcança nenhuma.
        </p>
      </ShellCard>
      </EntradaDeTela>
    );
  }

  // Entrada (PLU-325): título em máscara e as abas em cascata; o conteúdo da
  // aba entra pelo painel, que remonta a cada troca de aba. O cabeçalho só troca
  // o texto: não re-anima ao mudar de aba nem a query string.
  return (
    <EntradaDeTela className="config-layout" coreografia="tela" alvos={ALVOS_DA_TELA}>
      <nav className={`config-nav ${styles.navegacaoAbas}`} aria-label="Seções de configuração" role="tablist">
        {visiveis.map((item, indice) => {
          const IconeComp = item.id ? ICONE_DA_SECAO[item.id] : null;
          const selecionado = item === secao;
          return (
            <button
              key={item.label}
              type="button"
              role="tab"
              id={`config-aba-${item.id}`}
              aria-controls={`config-painel-${item.id}`}
              aria-selected={selecionado}
              tabIndex={selecionado ? 0 : -1}
              className={styles.abaBotao}
              onClick={() => trocarAba(indice)}
              onKeyDown={(evento) => {
                const proximo = evento.key === "ArrowRight" ? (indice + 1) % visiveis.length
                  : evento.key === "ArrowLeft" ? (indice - 1 + visiveis.length) % visiveis.length
                  : evento.key === "Home" ? 0 : evento.key === "End" ? visiveis.length - 1 : null;
                if (proximo === null) return;
                evento.preventDefault();
                trocarAba(proximo);
                const botoes = evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                botoes?.[proximo]?.focus();
              }}
            >
              {IconeComp ? <IconeComp size={16} aria-hidden={true} /> : null}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className={secao?.id === "equipe" ? "equipe-layout" : undefined} role="tabpanel" id={`config-painel-${secao?.id}`} aria-labelledby={`config-aba-${secao?.id}`} tabIndex={0}>
      <header className={styles.cabecalhoPagina}>
        <div className={styles.cabecalhoTextos}>
          <h1><Mascara>{secao?.label}</Mascara></h1>
          <h2><Mascara>{secao?.descricao}</Mascara></h2>
        </div>
        {secao?.id === "desenvolvedor" ? <SubAbasDoDesenvolvedor valor={subDev} aoMudar={setSubDev} /> : null}
      </header>
      <PainelDeEntrada key={secao?.id === "desenvolvedor" ? `desenvolvedor-${subDev}` : secao?.id}>
      {secao?.id === "perfil" ? (
        <PerfilView />
      ) : secao?.id === "seguranca" ? (
        <SegurancaDaContaView />
      ) : secao?.id === "notificacoes" ? (
        <NotificacoesView />
      ) : secao?.id === "equipe" ? (
        <EquipeView inicial={equipe} aoCarregar={setEquipe} />
      ) : secao?.id === "integracoes" && usuario ? (
        <IntegracoesView acesso={usuario.acesso} escopo="pessoal" />
      ) : secao?.id === "desenvolvedor" ? (
        <DesenvolvedorView subAba={subDev} jobsDados={jobsDados} erroJobs={erroJobs} acesso={usuario?.acesso ?? null} />
      ) : (
        <ShellCard className="panel-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">Configurações</span>
              <h2>{secao?.label}</h2>
            </div>
            <StatusPill variant={secao?.status === "em-breve" ? "neutral" : "success"}>
              {secao?.status === "em-breve" ? "Em breve" : "Disponível"}
            </StatusPill>
          </div>

          <p className="card-note">{secao?.descricao}</p>

          <p className="card-note">
            Visível a partir de: <b>{secao ? ROTULO_DO_PAPEL[secao.minimo] : ""}</b>.
          </p>
        </ShellCard>
      )}
      </PainelDeEntrada>
      </div>
    </EntradaDeTela>
  );
}
