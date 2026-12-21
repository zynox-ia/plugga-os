"use client";

import type { Acesso } from "@plugga/shared";
import { PlugZap, Plus, Server } from "lucide-react";
import { useState } from "react";

import { integracoesParaAcesso } from "../lib/integracoes";
import casca from "./casca.module.css";
import { IntegracaoAssinaturaIa } from "./integracao-assinatura-ia";
import { IntegracaoAutentique } from "./integracao-autentique";
import { IntegracaoBrevo } from "./integracao-brevo";
import { IntegracaoCadastro } from "./integracao-cadastro";
import { CartaoDeIntegracao, LogoDaIntegracao } from "./integracao-cartao";
import { IntegracaoGoogleCalendar } from "./integracao-google-calendar";
import { IntegracaoGoogleOAuth } from "./integracao-google-oauth";
import { IntegracaoOpenRouter } from "./integracao-openrouter";
import { IntegracaoTelegram } from "./integracao-telegram";
import estilos from "./integracoes.module.css";
import { SecaoDeConfiguracao } from "./secao";

/** Desenhadas no Figma (268:362072) e ainda sem conexão por trás: ao conectar, a tela avisa. */
const MAIS_INTEGRACOES = [
  { nome: "WhatsApp Business", descricao: ["Avisos e conversas com", "clientes pelo WhatsApp"], logo: "whatsapp" },
  { nome: "Gmail", descricao: ["Enviar propostas e", "registrar e-mails no CRM"], logo: "gmail" },
  { nome: "Google Drive", descricao: ["Contratos, projetos e", "fotos de obra em pastas"], logo: "google-drive" },
  { nome: "Meta Lead Ads", descricao: ["Leads do Facebook e", "Instagram direto no CRM"], logo: "meta" },
] as const;

/**
 * Integrações (Figma 05A, 268:352450 desktop · 268:353238 mobile). As da plataforma (chaves do sistema), que ficavam na aba
 * Desenvolvedor, moram aqui desde 21/12/2026 e seguem visíveis só para o desenvolvedor.
 */
export function IntegracoesView({ acesso }: { acesso: Acesso }) {
  const daPlataforma = integracoesParaAcesso(acesso, "plataforma");
  const [indisponivel, setIndisponivel] = useState<string | null>(null);
  const aviso = (nome: string) => indisponivel === nome ? `A conexão com ${nome} ainda não está disponível.` : null;

  return (
    <div className={casca.secoes}>
      <SecaoDeConfiguracao icone={PlugZap} titulo="Integrações" descricao="Conecte a Plugga às ferramentas que a equipe já usa">
        <div className={estilos.catalogo}>
          <IntegracaoGoogleCalendar />
          <CartaoDeIntegracao nome="Telegram" logo="telegram" descricao="Avisos da Plugga direto no seu Telegram" selo={{ tom: "neutral", texto: "Não conectado" }}
            dados={[["Envia", "Aprovações e atrasos"], ["Conta", "Nenhuma"]]} alerta={aviso("Telegram")} acao={{ rotulo: "Conectar", icone: PlugZap, aoClicar: () => setIndisponivel("Telegram") }} />
        </div>
      </SecaoDeConfiguracao>

      <SecaoDeConfiguracao icone={Plus} titulo="Mais integrações" descricao="Outras ferramentas que a Plugga pode conectar">
        <ul className={estilos.sugestoes}>
          {MAIS_INTEGRACOES.map((item) => (
            <li key={item.nome} className={estilos.sugestao}>
              <LogoDaIntegracao logo={item.logo} />
              <div className={estilos.sugestaoTexto}><h3>{item.nome}</h3><p>{item.descricao[0]}<br />{item.descricao[1]}</p></div>
              <button type="button" className={estilos.sugestaoAcao} aria-label={`Conectar ${item.nome}`} onClick={() => setIndisponivel(item.nome)}>
                <PlugZap className={estilos.soDesktop} size={20} strokeWidth={1.4} absoluteStrokeWidth aria-hidden="true" /><span className={estilos.soDesktop}>Conectar</span>
                <Plus className={estilos.soMobile} size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {MAIS_INTEGRACOES.some((item) => item.nome === indisponivel) ? <p className={estilos.aviso} role="alert">{aviso(indisponivel!)}</p> : null}
      </SecaoDeConfiguracao>

      {daPlataforma.length > 0 ? (
        <SecaoDeConfiguracao icone={Server} titulo="Integrações da plataforma" descricao="Chaves e serviços do sistema, visíveis só para desenvolvedor">
          <div className={estilos.catalogo}>
            {daPlataforma.map((integracao) => {
              switch (integracao.id) {
                case "brevo": return <IntegracaoBrevo key={integracao.id} />;
                case "cadastro": return <IntegracaoCadastro key={integracao.id} />;
                case "telegram": return <IntegracaoTelegram key={integracao.id} />;
                case "autentique": return <IntegracaoAutentique key={integracao.id} />;
                case "openrouter": return <IntegracaoOpenRouter key={integracao.id} />;
                case "claude-assinatura": return <IntegracaoAssinaturaIa key={integracao.id} provedor="claude" />;
                case "codex-assinatura": return <IntegracaoAssinaturaIa key={integracao.id} provedor="codex" />;
                case "google-oauth": return <IntegracaoGoogleOAuth key={integracao.id} />;
                case "google-calendar": return null;
              }
            })}
          </div>
        </SecaoDeConfiguracao>
      ) : null}
    </div>
  );
}
