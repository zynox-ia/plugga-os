"use client";

import type { MfaSetup } from "@plugga/shared";
import { ArrowLeft, ArrowRight, Check, CircleAlert, Download, FileText, KeyRound, Lock, ShieldCheck, ToggleLeft } from "lucide-react";
import qrcode from "qrcode-generator";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { chaveEmGrupos } from "../lib/seguranca";
import { Aviso, CampoDeLinha, CampoDeSenha, CodigoDeSeisDigitos, IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";
import estilos from "./seguranca.module.css";

const PASSOS = ["Vincular conta", "Confirmar código", "Guardar códigos"];

export function PassosDaAtivacao({ atual }: { atual: 1 | 2 | 3 }) {
  return (
    <ol className={estilos.etapas} aria-label="Passos da ativação">
      {PASSOS.map((nome, i) => {
        const numero = i + 1;
        const estado = numero < atual ? "feito" : numero === atual ? "atual" : undefined;
        return (
          <li key={nome} data-estado={estado} aria-current={estado === "atual" ? "step" : undefined}>
            <b>{estado === "feito" ? <Check size={14} strokeWidth={1.3} absoluteStrokeWidth aria-label="Concluído" /> : numero}</b><span>{nome}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** O QR code como um único desenho vetorial, na tinta da Plugga. */
function DesenhoDoQr({ conteudo }: { conteudo: string }) {
  const { lado, traco } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(conteudo);
    qr.make();
    const total = qr.getModuleCount();
    let caminho = "";
    for (let y = 0; y < total; y += 1) for (let x = 0; x < total; x += 1) if (qr.isDark(y, x)) caminho += `M${x} ${y}h1v1h-1z`;
    return { lado: total, traco: caminho };
  }, [conteudo]);
  return <svg viewBox={`0 0 ${lado} ${lado}`} shapeRendering="crispEdges" role="img" aria-label="QR code para cadastrar sua conta no aplicativo autenticador"><path d={traco} fill="#003333" /></svg>;
}

export function VincularConta({ setup, ocupado, erro, aoCancelar, aoContinuar, aoRenovar }: { setup: MfaSetup; ocupado: boolean; erro: ReactNode; aoCancelar: () => void; aoContinuar: () => void; aoRenovar: () => void }) {
  const [vencido, setVencido] = useState(false);
  const [copia, setCopia] = useState<"" | "ok" | "falhou">("");
  useEffect(() => {
    setVencido(false);
    const relogio = setTimeout(() => setVencido(true), Math.max(0, Date.parse(setup.expiresAt) - Date.now()));
    return () => clearTimeout(relogio);
  }, [setup.expiresAt]);

  return (
    <>
      {erro}
      {vencido ? <Aviso tom="atencao" titulo="O QR code venceu">Por segurança ele vale cinco minutos. Gere outro para continuar.</Aviso> : (
        <div className={`${estilos.caixa} ${estilos.vincular}`}>
          <div className={estilos.qr}><DesenhoDoQr conteudo={setup.otpauthUri} /></div>
          <div className={estilos.instrucoes}>
            <h3>Leia o QR code com o aplicativo autenticador</h3>
            <p>Abra o aplicativo autenticador do seu celular, toque em adicionar conta e aponte a câmera para o código.</p>
            <div className={estilos.chave}>
              <div><span>Não consegue ler? Use a chave manual</span><strong>{chaveEmGrupos(setup.secret)}</strong></div>
              <button type="button" className={estilos.copiar} aria-label="Copiar a chave manual" title="Copiar" onClick={() => void navigator.clipboard.writeText(setup.secret).then(() => setCopia("ok"), () => setCopia("falhou"))}>
                {copia === "ok" ? <Check size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" /> : <FileText size={16} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />}
              </button>
            </div>
            <span className={copia === "falhou" ? pecas.erro : pecas.soLeitor} role="status">{copia === "ok" ? "Chave copiada." : copia === "falhou" ? "Não foi possível copiar. Selecione a chave e copie." : ""}</span>
          </div>
        </div>
      )}
      <div className={estilos.rodape}>
        <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
        {vencido
          ? <button type="button" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado} onClick={aoRenovar}><IconeDoBotao icone={ShieldCheck} ocupado={ocupado} />Gerar outro</button>
          : <button type="button" className={`${pecas.botao} ${pecas.primario}`} onClick={aoContinuar}><IconeDoBotao icone={ArrowRight} />Continuar</button>}
      </div>
    </>
  );
}

export function ConfirmarCodigo({ ocupado, erro, aoVoltar, aoVerificar }: { ocupado: boolean; erro: string | null; aoVoltar: () => void; aoVerificar: (codigo: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState("");
  // O erro vale para o código que foi recusado: ao digitar outro, a marca vermelha sai.
  const [recusado, setRecusado] = useState("");
  const comErro = erro !== null && codigo === recusado;
  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (codigo.length !== 6 || ocupado) return;
    setRecusado(codigo);
    await aoVerificar(codigo);
  }
  return (
    <form className={estilos.formulario} style={{ gap: 20 }} onSubmit={enviar} noValidate>
      <div className={estilos.caixa}>
        <h3>Digite o código de 6 dígitos</h3>
        <p>O código aparece no aplicativo autenticador e muda a cada 30 segundos.</p>
        <div className={estilos.linhaDoCodigo}>
          <CodigoDeSeisDigitos rotulo="Código do aplicativo" valor={codigo} aoMudar={setCodigo} erro={comErro} desabilitado={ocupado} focar />
          {comErro ? <Aviso tom="erro" titulo={/^Código inválido/.test(erro!) ? "Código inválido ou expirado" : erro!}>{/^Código inválido/.test(erro!) ? "Use o código atual do aplicativo." : null}</Aviso> : null}
        </div>
      </div>
      <div className={estilos.rodape}>
        <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoVoltar}><IconeDoBotao icone={ArrowLeft} />Voltar</button>
        <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado || codigo.length !== 6}><IconeDoBotao icone={ShieldCheck} ocupado={ocupado} /><span>Verificar{comErro ? <span className={pecas.soDesktop}> novamente</span> : null}</span></button>
      </div>
    </form>
  );
}

export function GuardarCodigos({ codigos, aviso, concluir, aoConcluir }: { codigos: string[]; aviso: ReactNode; concluir: string; aoConcluir: () => void }) {
  const [copia, setCopia] = useState<"" | "ok" | "falhou">("");
  function baixar() {
    const texto = `Plugga OS: códigos de recuperação\nCada código pode ser usado uma única vez. Guarde em um local seguro.\n\n${codigos.join("\n")}\n`;
    const endereco = URL.createObjectURL(new Blob([texto], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = endereco;
    link.download = "plugga-codigos-de-recuperacao.txt";
    link.click();
    URL.revokeObjectURL(endereco);
  }
  return (
    <div className={estilos.caixa}>
      {aviso}
      <ol className={estilos.codigos} aria-label="Códigos de recuperação">
        {codigos.map((codigo, i) => <li key={codigo}><span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span><code>{codigo}</code></li>)}
      </ol>
      {copia === "falhou" ? <span className={pecas.erro} role="alert">Não foi possível copiar. Baixe os códigos ou selecione-os e copie.</span> : null}
      <div className={estilos.entreLados}>
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={() => void navigator.clipboard.writeText(codigos.join("\n")).then(() => setCopia("ok"), () => setCopia("falhou"))}><IconeDoBotao icone={copia === "ok" ? Check : FileText} />{copia === "ok" ? "Copiado" : "Copiar"}</button>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} onClick={baixar}><IconeDoBotao icone={Download} />Baixar</button>
        </div>
        <button type="button" className={`${pecas.botao} ${pecas.primario}`} onClick={aoConcluir}><IconeDoBotao icone={Check} />{concluir}</button>
      </div>
    </div>
  );
}

type PropsDaConfirmacao = { confirmado: boolean; ocupado: boolean; erro: ReactNode; aoCancelar: () => void };

/**
 * Renovar pede o código do aplicativo, e não a senha do desenho: os códigos de recuperação substituem o segundo
 * fator, e trocá-los só com a senha deixaria quem a descobriu passar pelas duas etapas.
 */
export function RenovarCodigos({ confirmado, ocupado, erro, aoCancelar, aoGerar }: PropsDaConfirmacao & { aoGerar: (codigo: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState("");
  return (
    <form className={estilos.caixa} style={{ gap: 16 }} noValidate onSubmit={(evento) => { evento.preventDefault(); if (confirmado || codigo.trim()) void aoGerar(codigo); }}>
      <Aviso tom="atencao" titulo="Substituir os códigos?">Os códigos anteriores deixarão de funcionar.</Aviso>
      {erro}
      <div className={estilos.renovar}>
        {confirmado ? <p>Segundo fator confirmado há pouco.</p>
          : <CampoDeLinha rotulo="Código do aplicativo ou de recuperação" icone={Lock} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="000000" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={40} autoFocus disabled={ocupado} />}
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
          <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado || (!confirmado && !codigo.trim())}><IconeDoBotao icone={KeyRound} ocupado={ocupado} />Gerar novos códigos</button>
        </div>
      </div>
    </form>
  );
}

/** Antes do QR code, quando o login já tem mais de cinco minutos. */
export function ConfirmarSenha({ ocupado, erro, aoCancelar, aoContinuar }: { ocupado: boolean; erro: ReactNode; aoCancelar: () => void; aoContinuar: (senha: string) => Promise<void> }) {
  const [senha, setSenha] = useState("");
  return (
    <form className={estilos.caixa} style={{ gap: 16 }} noValidate onSubmit={(evento) => { evento.preventDefault(); if (senha && !ocupado) void aoContinuar(senha); }}>
      {erro}
      <div className={estilos.renovar}>
        <CampoDeSenha rotulo="Confirme sua senha" icone={Lock} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoFocus disabled={ocupado} />
        <div>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
          <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado || !senha}><IconeDoBotao icone={ArrowRight} ocupado={ocupado} />Continuar</button>
        </div>
      </div>
    </form>
  );
}

export type Confirmacao = "trocar" | "desativar";

const TEXTO: Record<Confirmacao, { titulo: string; descricao: string; botao: string }> = {
  desativar: { titulo: "Remover o segundo fator?", descricao: "Sua conta fica protegida só pela senha. Confira a política de acesso da empresa.", botao: "Desativar duas etapas" },
  trocar: { titulo: "Trocar de aplicativo?", descricao: "Depois de confirmar o novo, o aplicativo e os códigos de recuperação atuais deixam de funcionar.", botao: "Configurar o novo" },
};

/** Desativar (Figma 259:310809) e trocar o aplicativo, no mesmo desenho. */
export function ConfirmarComCodigo({ tipo, pedirSenha, confirmado, ocupado, erro, aoCancelar, aoConfirmar }: PropsDaConfirmacao & { tipo: Confirmacao; pedirSenha: boolean; aoConfirmar: (codigo: string, senha: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState("");
  const [senha, setSenha] = useState("");
  const [recuperacao, setRecuperacao] = useState(false);
  const texto = TEXTO[tipo];
  const pronto = (confirmado || (recuperacao ? codigo.trim().length >= 6 : codigo.length === 6)) && (!pedirSenha || senha.length > 0);
  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (!pronto || ocupado) return;
    await aoConfirmar(codigo, senha);
    setCodigo("");
  }
  return (
    <form className={`${estilos.caixa} ${estilos.confirmar}`} onSubmit={enviar} noValidate>
      <div className={estilos.alerta} data-tom={tipo === "desativar" ? "erro" : undefined}>
        <span aria-hidden="true"><CircleAlert size={18} strokeWidth={1.3} absoluteStrokeWidth /></span>
        <h3>{texto.titulo}</h3>
        <p>{texto.descricao}</p>
      </div>
      <div className={estilos.confirmarCampos}>
        {erro}
        {pedirSenha ? <CampoDeSenha rotulo="Senha atual" icone={Lock} value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoFocus disabled={ocupado} /> : null}
        {confirmado ? <p>Segundo fator confirmado há pouco.</p> : recuperacao ? (
          <CampoDeLinha rotulo="Código de recuperação" icone={KeyRound} value={codigo} onChange={(e) => setCodigo(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={40} autoFocus disabled={ocupado} />
        ) : (
          <div className={pecas.campo}>
            <span className={pecas.rotulo}><ShieldCheck size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />Código do aplicativo</span>
            <CodigoDeSeisDigitos rotulo="Código do aplicativo" valor={codigo} aoMudar={setCodigo} desabilitado={ocupado} focar={!pedirSenha} />
          </div>
        )}
        {confirmado ? null : <button type="button" className={estilos.link} onClick={() => { setRecuperacao((v) => !v); setCodigo(""); }}>{recuperacao ? "Usar o código do aplicativo" : "Usar código de recuperação"}</button>}
        <div className={estilos.entreLados}>
          <button type="button" className={`${pecas.botao} ${pecas.secundario}`} disabled={ocupado} onClick={aoCancelar}>Cancelar</button>
          <button type="submit" className={`${pecas.botao} ${tipo === "desativar" ? pecas.perigo : pecas.primario}`} disabled={ocupado || !pronto}><IconeDoBotao icone={tipo === "desativar" ? ToggleLeft : ArrowRight} ocupado={ocupado} />{texto.botao}</button>
        </div>
      </div>
    </form>
  );
}
