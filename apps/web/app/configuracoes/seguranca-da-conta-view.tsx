"use client";

import { PainelDeEntrada } from "../components/entrada";
import type { MfaRecoveryCodes, MfaSetup, MfaStatus, SegurancaDaConta } from "@plugga/shared";
import { Info, KeyRound, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { MfaError, mfaRequest } from "../lib/mfa-client";
import { lerSeguranca } from "../lib/seguranca";
import { useSessionUser } from "../lib/use-session-user";
import { Aviso, Cartao, IconeDoBotao, Selo } from "./pecas";
import pecas from "./pecas.module.css";
import { ConfirmarComCodigo, ConfirmarCodigo, ConfirmarSenha, GuardarCodigos, PassosDaAtivacao, RenovarCodigos, VincularConta, type Confirmacao } from "./seguranca-duas-etapas";
import estilos from "./seguranca.module.css";
import { AcessoDaEquipe, PoliticaDaEquipe } from "./seguranca-politica";
import { SenhaDeAcesso } from "./seguranca-senha";

type Painel =
  | { tipo: "inicio" | "politica" | "renovar" | "trocar" | "desativar" | "senha" }
  | { tipo: "etapas"; setup: MfaSetup; passo: 1 | 2 }
  | { tipo: "codigos"; codigos: string[]; origem: "ativacao" | "renovacao" };

const INICIO: Painel = { tipo: "inicio" };
const ENTRAR_DE_NOVO = "Entre novamente para configurar a autenticação em duas etapas.";

/** Segurança (Figma 02A e 02B): senha, duas etapas, códigos de recuperação e a política da equipe. */
export function SegurancaDaContaView() {
  const { usuario, recarregar } = useSessionUser();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [conta, setConta] = useState<SegurancaDaConta | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState<string | null>(null);
  const [painel, setPainel] = useState<Painel>(INICIO);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    setFalhaAoLer(null);
    const [fator, seguranca] = await Promise.allSettled([mfaRequest<MfaStatus>("status"), lerSeguranca()]);
    if (fator.status === "fulfilled") setStatus(fator.value); else setFalhaAoLer((fator.reason as Error).message);
    if (seguranca.status === "fulfilled") setConta(seguranca.value);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  if (!usuario) return null;

  function abrir(novo: Painel) {
    setErro(null);
    setAviso(null);
    setPainel(novo);
  }

  /** Confirma o segundo fator se a confirmação de cinco minutos venceu e roda a ação; a falha fica no painel aberto. */
  async function executar(codigo: string, acao: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try {
      if (status?.enabled && !status.recentlyVerified) {
        await mfaRequest("confirm", { code: codigo.trim() });
        setStatus({ ...status, recentlyVerified: true });
      }
      await acao();
    } catch (falha) {
      setErro((falha as Error).message);
      if (falha instanceof MfaError && falha.status === 403) setStatus((atual) => atual && { ...atual, recentlyVerified: false });
    } finally {
      setOcupado(false);
    }
  }

  /** Com login de mais de cinco minutos a API pede outra prova: quem tem senha confirma aqui mesmo; quem só usa o Google entra de novo. */
  async function configurar(senha = "") {
    try {
      abrir({ tipo: "etapas", setup: await mfaRequest<MfaSetup>("setup", senha ? { currentPassword: senha } : {}), passo: 1 });
    } catch (falha) {
      if (senha || conta?.senhaAlteradaEm === null || !(falha instanceof MfaError) || falha.message !== ENTRAR_DE_NOVO) throw falha;
      abrir({ tipo: "senha" });
    }
  }

  const ativar = (codigo: string) => executar("", async () => {
    const { recoveryCodes } = await mfaRequest<MfaRecoveryCodes>("enable", { code: codigo });
    setStatus({ enabled: true, recoveryCodesRemaining: recoveryCodes.length, recentlyVerified: true });
    abrir({ tipo: "codigos", codigos: recoveryCodes, origem: "ativacao" });
    recarregar();
  });

  const renovar = (codigo: string) => executar(codigo, async () => {
    const { recoveryCodes } = await mfaRequest<MfaRecoveryCodes>("recovery-codes", {});
    setStatus((atual) => atual && { ...atual, recoveryCodesRemaining: recoveryCodes.length, recentlyVerified: true });
    abrir({ tipo: "codigos", codigos: recoveryCodes, origem: "renovacao" });
  });

  const confirmar = (tipo: Confirmacao, codigo: string, senha: string) => executar(codigo, async () => {
    if (tipo === "trocar") return configurar();
    await mfaRequest("disable", senha ? { currentPassword: senha } : {});
    setStatus({ enabled: false, recoveryCodesRemaining: 0, recentlyVerified: false });
    abrir(INICIO);
    setAviso("Duas etapas desativadas. Os outros dispositivos foram desconectados.");
  });

  async function entrarDeNovo() {
    setOcupado(true);
    const saiu = await fetch("/api/auth/logout", { method: "POST" }).then((r) => r.ok, () => false);
    if (saiu) { window.location.assign("/login?redirectTo=%2Fconfiguracoes%3Faba%3Dseguranca"); return; }
    setOcupado(false);
    setErro("Não foi possível sair. Tente novamente.");
  }

  if (painel.tipo === "politica" && conta) {
    return <PoliticaDaEquipe politica={conta.politica} aoCancelar={() => abrir(INICIO)} aoSalvar={(nova) => { setConta(nova); abrir(INICIO); setAviso("Política da equipe salva."); }} />;
  }

  const ativada = status?.enabled === true;
  const pendente = usuario.duasEtapasPendentes === true && !ativada;
  const alerta = erro ? <Aviso tom="erro" titulo={erro} /> : null;
  const cartaoDosCodigos = painel.tipo === "inicio" || painel.tipo === "senha" || (painel.tipo === "etapas" && !ativada) || (painel.tipo === "codigos" && painel.origem === "ativacao");

  return (
    <div className={pecas.grade}>
      <div className={pecas.coluna}>
        {painel.tipo === "inicio" ? (
          <>
            {pendente ? <Aviso tom="atencao" titulo="Ative as duas etapas para continuar">A política da equipe exige o segundo fator na sua conta. As outras telas abrem assim que você ativar.</Aviso> : null}
            {aviso ? <Aviso tom="ativo" titulo={aviso} /> : null}
            <SenhaDeAcesso conta={conta} email={usuario.email} aoTrocar={() => void carregar()} />
            <Cartao icone={ShieldCheck} titulo="Duas etapas" descricao={ativada ? "Aplicativo autenticador" : "Peça um código do aplicativo autenticador ao entrar"} className={estilos.cartaoDuasEtapas}
              lado={status ? <Selo {...(ativada ? { tom: "ativo" as const } : {})}>{ativada ? "Ativada" : "Desativada"}</Selo> : null}>
              {falhaAoLer ? <Aviso tom="erro" titulo={falhaAoLer} /> : alerta}
              <div className={estilos.acoesDoCartao}>
                {falhaAoLer ? <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => void carregar()}>Tentar de novo</button>
                  : erro === ENTRAR_DE_NOVO ? <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado} onClick={() => void entrarDeNovo()}>Sair e entrar de novo</button>
                  : !status ? <p className={pecas.estado} role="status">Carregando…</p>
                  : ativada ? (
                    <>
                      <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => abrir({ tipo: "trocar" })}>Trocar aplicativo</button>
                      {conta?.exigida ? null : <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => abrir({ tipo: "desativar" })}>Desativar</button>}
                    </>
                  ) : (
                    <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={() => { setAviso(null); void executar("", () => configurar()); }}>
                      <IconeDoBotao icone={ShieldCheck} ocupado={ocupado} /><span>Ativar<span className={pecas.soMobile}> duas etapas</span></span>
                    </button>
                  )}
              </div>
            </Cartao>
          </>
        ) : painel.tipo === "etapas" ? (
          <Cartao icone={ShieldCheck} titulo="Duas etapas" descricao={painel.passo === 1 ? "Vincule um aplicativo autenticador à sua conta" : "Confirme o código do aplicativo"} className={estilos.emEtapas} lado={<Selo tom="atencao">Configurando</Selo>}>
            <PassosDaAtivacao atual={painel.passo} />
            {painel.passo === 1
              ? <VincularConta setup={painel.setup} ocupado={ocupado} erro={alerta} aoCancelar={() => abrir(INICIO)} aoContinuar={() => abrir({ ...painel, passo: 2 })} aoRenovar={() => void executar("", () => configurar())} />
              : <ConfirmarCodigo ocupado={ocupado} erro={erro} aoVoltar={() => abrir({ ...painel, passo: 1 })} aoVerificar={ativar} />}
          </Cartao>
        ) : painel.tipo === "codigos" ? (
          painel.origem === "ativacao" ? (
            <Cartao icone={ShieldCheck} titulo="Duas etapas" descricao="Guarde os códigos de recuperação" className={estilos.emEtapas} lado={<Selo tom="atencao">Configurando</Selo>}>
              <PassosDaAtivacao atual={3} />
              <GuardarCodigos codigos={painel.codigos} concluir="Concluir ativação" aoConcluir={() => { abrir(INICIO); setAviso("Duas etapas ativadas. Os outros dispositivos foram desconectados."); }}
                aviso={<Aviso tom="atencao" titulo="Guarde em local seguro">Cada código permite um único acesso, caso você perca o celular. Eles não aparecem de novo.</Aviso>} />
            </Cartao>
          ) : (
            <Cartao icone={KeyRound} titulo="Códigos de recuperação" descricao="Uso único para recuperar o acesso" className={estilos.emEtapas} lado={<Selo tom="ativo">Renovados</Selo>}>
              <GuardarCodigos codigos={painel.codigos} concluir="Concluir" aoConcluir={() => abrir(INICIO)}
                aviso={<Aviso tom="ativo" titulo="Novos códigos gerados">Os anteriores não funcionam mais. Guarde estes em local seguro: eles não aparecem de novo.</Aviso>} />
            </Cartao>
          )
        ) : painel.tipo === "senha" ? (
          <Cartao icone={ShieldCheck} titulo="Duas etapas" descricao="Confirme que é você para ativar" className={estilos.emEtapas} lado={<Selo>Desativada</Selo>}>
            <ConfirmarSenha ocupado={ocupado} erro={alerta} aoCancelar={() => abrir(INICIO)} aoContinuar={(senha) => executar("", () => configurar(senha))} />
          </Cartao>
        ) : painel.tipo === "renovar" ? (
          <Cartao icone={KeyRound} titulo="Códigos de recuperação" descricao="Uso único para recuperar o acesso" className={estilos.emEtapas} lado={<Selo tom="ativo">{status?.recoveryCodesRemaining ?? 0} disponíveis</Selo>}>
            <RenovarCodigos confirmado={status?.recentlyVerified === true} ocupado={ocupado} erro={alerta} aoCancelar={() => abrir(INICIO)} aoGerar={renovar} />
          </Cartao>
        ) : (
          <Cartao icone={ShieldCheck} titulo="Duas etapas" descricao="Aplicativo autenticador" className={estilos.emEtapas} lado={<Selo tom="ativo">Ativada</Selo>}>
            <ConfirmarComCodigo key={painel.tipo} tipo={painel.tipo as Confirmacao} pedirSenha={painel.tipo === "desativar" && conta?.senhaAlteradaEm !== null} confirmado={status?.recentlyVerified === true}
              ocupado={ocupado} erro={alerta} aoCancelar={() => abrir(INICIO)} aoConfirmar={(codigo, senha) => confirmar(painel.tipo as Confirmacao, codigo, senha)} />
          </Cartao>
        )}
      </div>

      <div className={pecas.coluna}>
        {/* Chega depois dos outros cartões: entra quando aparece. */}
        {conta ? <PainelDeEntrada><AcessoDaEquipe politica={conta.politica} {...(conta.podeEditarPolitica && !pendente ? { aoVerRegras: () => abrir({ tipo: "politica" }) } : {})} /></PainelDeEntrada> : null}
        {cartaoDosCodigos ? (
          <Cartao icone={KeyRound} titulo="Códigos de recuperação" descricao={<>Uso único para recuperar o acesso{ativada && painel.tipo === "inicio" ? <span className={estilos.seloAbaixo}><Selo tom="ativo">{status.recoveryCodesRemaining} disponíveis</Selo></span> : null}</>}>
            {ativada && painel.tipo === "inicio"
              ? <button type="button" className={`${pecas.botao} ${pecas.secundario} ${estilos.larguraToda}`} onClick={() => abrir({ tipo: "renovar" })}>Renovar</button>
              : <p className={estilos.nota}><Info size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Disponíveis depois de ativar as duas etapas</p>}
          </Cartao>
        ) : null}
      </div>
    </div>
  );
}
