"use client";

import { LogOut, PlugZap, RefreshCw, Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { AutorizacaoDoGoogleCalendar, EstadoDoGoogleCalendar } from "@plugga/shared";

import { formatarDataHora } from "../lib/format";
import { MENSAGEM_DO_RESULTADO, resultadoDaUrl } from "../lib/google-calendar-resultado";
import { detalheDoErro } from "./integracao-api";
import { CartaoDeIntegracao, type SeloDaIntegracao } from "./integracao-cartao";
import { AvisoDaJanela, DesconectarConta, JanelaDaIntegracao, Permissoes, RodapeDeConexao } from "./integracao-janelas";
import { Notificacao, type DadosDaNotificacao } from "./notificacao";

type Janela = "conectar" | "configurar" | "desconectar" | null;

const ORIGEM_DO_CONSENTIMENTO = "https://accounts.google.com";
const DESCRICAO = "Visitas, reuniões e prazos das tarefas na sua agenda";
const PERMISSOES = ["Ver seus compromissos para evitar choque de horário", "Criar eventos das visitas e prazos das tarefas", "Atualizar o evento quando algo mudar na Plugga"];
const SINCRONIZACAO = "A sincronização das visitas e prazos com a agenda ainda não está disponível. Por enquanto, fica pronta só a conexão.";

/**
 * Google Agenda da PRÓPRIA pessoa (Figma 268:353738, 268:355163 e 268:359298). Qualquer papel conecta a sua, e só ela a vê.
 * Nenhum token passa por aqui. "Continuar com Google" leva ao consentimento, que volta pela aba (`?google=resultado`).
 */
export function IntegracaoGoogleCalendar() {
  const [estado, setEstado] = useState<EstadoDoGoogleCalendar | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState<string | null>(null);
  const [janela, setJanela] = useState<Janela>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [notificacao, setNotificacao] = useState<DadosDaNotificacao | null>(null);
  const fecharNotificacao = useCallback(() => setNotificacao(null), []);

  const carregar = useCallback(async () => {
    try {
      const resposta = await fetch("/api/google/calendar/conexao", { cache: "no-store" });
      if (!resposta.ok) throw new Error(await detalheDoErro(resposta, "não foi possível ler a conexão com o Google"));
      setEstado((await resposta.json()) as EstadoDoGoogleCalendar);
      setFalhaAoLer(null);
    } catch (falha) {
      setFalhaAoLer(falha instanceof Error ? falha.message : "falha ao consultar o Google");
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar]);

  // O resultado do consentimento vem na URL: mostra uma vez e tira do endereço.
  useEffect(() => {
    const url = new URL(window.location.href);
    const resultado = resultadoDaUrl(url.searchParams.get("google"));
    if (!resultado) return;
    if (resultado === "conectado") setNotificacao({ titulo: "Google Agenda conectado", texto: "A sincronização das visitas e prazos chega em breve." });
    else { setErro(MENSAGEM_DO_RESULTADO[resultado].texto); setJanela("conectar"); }
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url.toString());
  }, []);

  const abrir = (qual: Janela) => { setErro(null); setJanela(qual); };
  const fechar = () => { if (!ocupado) { setErro(null); setJanela(null); } };

  async function conectar() {
    if (estado && !estado.disponivel) { setErro("A conexão com o Google Agenda ainda não está disponível."); return; }
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch("/api/google/calendar/conexao/autorizacao", { method: "POST" });
      if (!resposta.ok) throw new Error(await detalheDoErro(resposta, "não foi possível iniciar a conexão com o Google"));
      const { url } = (await resposta.json()) as AutorizacaoDoGoogleCalendar;
      // Só segue para o consentimento do Google, nunca para outro endereço.
      if (new URL(url).origin !== ORIGEM_DO_CONSENTIMENTO) throw new Error("endereço de consentimento inesperado");
      window.location.assign(url);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "não foi possível iniciar a conexão com o Google");
      setOcupado(false);
    }
  }

  async function desconectar() {
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await fetch("/api/google/calendar/conexao", { method: "DELETE" });
      if (!resposta.ok) throw new Error(await detalheDoErro(resposta, "não foi possível desconectar o Google Agenda"));
      setEstado((await resposta.json()) as EstadoDoGoogleCalendar);
      setJanela(null);
      setNotificacao({ titulo: "Google Agenda desconectado", texto: "A Plugga não acessa mais a sua agenda." });
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "não foi possível desconectar o Google Agenda");
    } finally {
      setOcupado(false);
    }
  }

  const conectado = estado?.conectado === true;
  const selo: SeloDaIntegracao = !estado ? { tom: "neutral", texto: "Consultando" } : conectado ? { tom: "success", texto: "Conectado" } : { tom: "neutral", texto: "Não conectado" };
  const dados: [string, string][] = conectado
    ? [["Conta", estado.email ?? "Conectada"], ["Agenda", "Principal"], ["Sincronização", "Em breve"]]
    : [["Sincroniza", "Visitas e prazos de tarefas"], ["Conta", estado ? "Nenhuma" : "—"]];

  return (
    <>
      <CartaoDeIntegracao nome="Google Agenda" logo="google-agenda" descricao={DESCRICAO} selo={selo} dados={dados} alerta={janela ? null : falhaAoLer}
        acao={conectado ? { rotulo: "Configurar", icone: Settings, aoClicar: () => abrir("configurar") } : { rotulo: "Conectar", icone: PlugZap, desabilitada: !estado, aoClicar: () => abrir("conectar") }}
        {...(conectado ? { secundaria: { rotulo: "Desconectar", icone: LogOut, aoClicar: () => abrir("desconectar") } } : {})} />

      {janela === "conectar" || janela === "configurar" ? (
        <JanelaDaIntegracao logo="google-agenda" titulo={janela === "conectar" ? "Conectar Google Agenda" : "Google Agenda"} subtitulo={janela === "conectar" ? "Visitas, reuniões e prazos na sua agenda" : estado?.email ?? DESCRICAO}
          aoFechar={fechar} rodape={<RodapeDeConexao rotulo={janela === "conectar" ? "Continuar com Google" : "Reconectar"} {...(janela === "configurar" ? { icone: RefreshCw, cancelar: "Fechar" } : {})} ocupado={ocupado} aoContinuar={() => void conectar()} />}>
          {erro ? <AvisoDaJanela tom={estado && !estado.disponivel ? "atencao" : "erro"}>{erro}</AvisoDaJanela> : null}
          <Permissoes itens={PERMISSOES} />
          <AvisoDaJanela>{janela === "configurar" && estado?.conectadoEm ? `Conectada em ${formatarDataHora(estado.conectadoEm)}. ${SINCRONIZACAO}` : SINCRONIZACAO}</AvisoDaJanela>
        </JanelaDaIntegracao>
      ) : null}
      {janela === "desconectar" ? (
        <DesconectarConta nome="Google Agenda" texto="Os eventos já criados continuam na sua agenda." ocupado={ocupado} erro={erro} aoCancelar={fechar} aoConfirmar={() => void desconectar()} />
      ) : null}
      <Notificacao dados={notificacao} aoFechar={fecharNotificacao} />
    </>
  );
}
