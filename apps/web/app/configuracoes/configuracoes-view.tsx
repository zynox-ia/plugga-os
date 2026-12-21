"use client";

import * as Popover from "@radix-ui/react-popover";
import { Bell, ChevronDown, PlugZap, ShieldCheck, User, Users, type LucideIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { ListaDaEquipe } from "@plugga/shared";

import { EntradaDeTela, Mascara, PainelDeEntrada } from "../components/entrada";
import { ShellCard } from "../components/plugga-shell";
import { configuracoesParaAcesso, type SecaoConfiguracao } from "../lib/organizacao";
import type { CampoDoPerfil } from "../lib/perfil";
import { useSessionUser } from "../lib/use-session-user";
import estilos from "./casca.module.css";
import { EquipeSemPermissao } from "./equipe-sem-permissao";
import { EquipeView } from "./equipe-view";
import { IntegracoesView } from "./integracoes-view";
import { NotificacoesView } from "./notificacoes-view";
import { PerfilView } from "./perfil-view";
import { SegurancaDaContaView } from "./seguranca-da-conta-view";

const ICONE_DA_SECAO: Record<SecaoConfiguracao["id"], LucideIcon> = {
  perfil: User,
  seguranca: ShieldCheck,
  notificacoes: Bell,
  equipe: Users,
  integracoes: PlugZap,
};

const ALVOS_DA_TELA = { acoes: "[data-abas] [role=tab]" };

/** Endereços antigos: a aba Desenvolvedor saiu em 21/12/2026 e as integrações dela foram para Integrações. */
const ABA_ANTIGA: Record<string, SecaoConfiguracao["id"]> = { desenvolvedor: "integracoes" };

/**
 * Configurações (Figma, página 12): o que se ajusta fica reunido aqui, filtrado pelo papel da sessão.
 * No computador as seções são abas; no celular, um seletor.
 */
export function ConfiguracoesView({ abaInicial, equipeInicial }: { abaInicial?: string | null; equipeInicial: ListaDaEquipe | null }) {
  const { usuario, carregando } = useSessionUser();
  const visiveis = useMemo(() => usuario ? configuracoesParaAcesso(usuario.acesso) : [], [usuario]);
  // O endereço manda: um link para outra aba (o do sino) vale mesmo com a tela já aberta.
  const doEndereco = useSearchParams().get("aba") ?? abaInicial;
  const pedida = doEndereco ? ABA_ANTIGA[doEndereco] ?? doEndereco : null;
  const [ativa, setAtiva] = useState<string | undefined>();
  const [equipe, setEquipe] = useState(equipeInicial);
  const [menuAberto, setMenuAberto] = useState(false);
  const [campoDoPerfil, setCampoDoPerfil] = useState<CampoDoPerfil | null>(null);

  useEffect(() => { if (pedida && visiveis.length > 0) setAtiva(pedida); }, [pedida, visiveis]);

  // Antes do efeito acima rodar, a aba da URL já vale: sem isso o primeiro
  // quadro mostrava (e animava) a primeira aba e logo trocava para a pedida.
  const secao = visiveis.find((item) => item.id === (ativa ?? pedida)) ?? visiveis[0];

  function trocarAba(indice: number) {
    const item = visiveis[indice];
    if (!item) return;
    setCampoDoPerfil(null);
    setAtiva(item.id);
    const url = new URL(window.location.href);
    url.searchParams.set("aba", item.id);
    window.history.replaceState(null, "", url.toString());
  }

  if (carregando) return <ShellCard className="panel-card"><p className="card-note">Carregando permissões…</p></ShellCard>;
  if (!secao || !usuario) {
    return (
      <ShellCard className="panel-card">
        <h1>Sem acesso a esta área</h1>
        <p className="card-note">Nenhuma seção de configuração está liberada para o seu papel. Fale com um administrador se precisar de acesso.</p>
      </ShellCard>
    );
  }

  // Quem abre o endereço da Equipe sem gerir ninguém vê o porquê, em vez de cair no Perfil sem explicação.
  const semEquipe = (ativa ?? pedida) === "equipe" && secao.id !== "equipe";
  const IconeDaSecao = ICONE_DA_SECAO[secao.id];
  return (
    <EntradaDeTela className={`config-layout ${estilos.pagina}`} coreografia="tela" alvos={ALVOS_DA_TELA}>
      <header className={estilos.cabecalho}>
        <div className={estilos.titulos}>
          <h1><Mascara>Configurações</Mascara></h1>
          <p>Sua conta, segurança e preferências da Plugga</p>
        </div>

        <nav className={estilos.abas} data-abas="" aria-label="Seções de configuração" role="tablist">
          {visiveis.map((item, indice) => {
            const Icone = ICONE_DA_SECAO[item.id];
            const selecionado = item === secao && !semEquipe;
            return (
              <button key={item.id} type="button" role="tab" id={`config-aba-${item.id}`} aria-controls={`config-painel-${item.id}`} aria-selected={selecionado}
                tabIndex={item === secao ? 0 : -1} className={estilos.aba} onClick={() => trocarAba(indice)}
                onKeyDown={(evento) => {
                  const proximo = evento.key === "ArrowRight" ? (indice + 1) % visiveis.length
                    : evento.key === "ArrowLeft" ? (indice - 1 + visiveis.length) % visiveis.length
                    : evento.key === "Home" ? 0 : evento.key === "End" ? visiveis.length - 1 : null;
                  if (proximo === null) return;
                  evento.preventDefault();
                  trocarAba(proximo);
                  evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[proximo]?.focus();
                }}>
                <Icone size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <Popover.Root open={menuAberto} onOpenChange={setMenuAberto}>
          <Popover.Trigger asChild>
            <button type="button" className={estilos.seletor} aria-label={`Seção: ${secao.label}`}>
              <span className={estilos.seletorIcone} aria-hidden="true"><IconeDaSecao size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
              <span className={estilos.seletorTexto}><small>Seção · {visiveis.indexOf(secao) + 1} de {visiveis.length}</small><strong>{secao.label}</strong></span>
              <ChevronDown size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className={estilos.menu} sideOffset={8} collisionPadding={16} aria-label="Escolher seção">
              {visiveis.map((item, indice) => {
                const Icone = ICONE_DA_SECAO[item.id];
                return (
                  <button key={item.id} type="button" className={estilos.opcao} aria-current={item === secao ? "true" : undefined} onClick={() => { setMenuAberto(false); trocarAba(indice); }}>
                    <Icone size={18} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /><span>{item.label}</span>
                  </button>
                );
              })}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </header>

      <div className={estilos.painel} role="tabpanel" id={`config-painel-${secao.id}`} aria-label={semEquipe ? "Equipe" : secao.label} tabIndex={0}>
        <PainelDeEntrada key={semEquipe ? "sem-equipe" : secao.id}>
          {semEquipe ? <EquipeSemPermissao aoVoltar={() => trocarAba(0)} />
            : secao.id === "perfil" ? <PerfilView campoInicial={campoDoPerfil} />
            : secao.id === "seguranca" ? <SegurancaDaContaView />
            : secao.id === "notificacoes" ? <NotificacoesView aoAdicionarCelular={() => { trocarAba(visiveis.findIndex((item) => item.id === "perfil")); setCampoDoPerfil("celular"); }} />
            : secao.id === "equipe" ? <EquipeView inicial={equipe} aoCarregar={setEquipe} />
            : <IntegracoesView acesso={usuario.acesso} />}
        </PainelDeEntrada>
      </div>
    </EntradaDeTela>
  );
}
