"use client";

import type { SegurancaDaConta } from "@plugga/shared";
import { Circle, CircleCheck, KeyRound, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";

import { forcaDaSenha, TAMANHO_MINIMO_DA_SENHA, trocarSenha, ultimaAlteracao } from "../lib/seguranca";
import { Aviso, CampoDeSenha, Cartao, IconeDoBotao } from "./pecas";
import pecas from "./pecas.module.css";
import estilos from "./seguranca.module.css";

const VAZIO = { atual: "", nova: "", confirmacao: "" };

function problemas({ atual, nova, confirmacao }: typeof VAZIO): Partial<typeof VAZIO> {
  const daNova = nova.length < TAMANHO_MINIMO_DA_SENHA ? `Use pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.` : nova === atual ? "A nova senha precisa ser diferente da atual." : null;
  return {
    ...(atual ? {} : { atual: "Informe a senha atual." }),
    ...(daNova ? { nova: daNova } : confirmacao === nova ? {} : { confirmacao: "As senhas não são iguais." }),
  };
}

/** Senha de acesso (Figma 254:301417). */
export function SenhaDeAcesso({ conta, email, aoTrocar }: { conta: SegurancaDaConta | null; email: string; aoTrocar: () => void }) {
  const [campos, setCampos] = useState(VAZIO);
  const [tentou, setTentou] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [recusa, setRecusa] = useState<string | null>(null);
  const [trocada, setTrocada] = useState(false);

  if (conta && !conta.senhaAlteradaEm) {
    return <Cartao icone={Lock} titulo="Senha de acesso" descricao="Sua conta entra pelo Google e não tem senha para trocar" />;
  }

  const erros = tentou ? problemas(campos) : {};
  const forca = campos.nova ? forcaDaSenha(campos.nova) : null;
  const mudar = (campo: keyof typeof VAZIO) => ({ value: campos[campo], disabled: ocupado, erro: erros[campo], onChange: (e: { target: { value: string } }) => { setTrocada(false); setCampos({ ...campos, [campo]: e.target.value }); } });

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (ocupado) return;
    setTentou(true);
    setRecusa(null);
    setTrocada(false);
    if (Object.keys(problemas(campos)).length > 0) return;
    setOcupado(true);
    const motivo = await trocarSenha(campos.atual, campos.nova);
    setOcupado(false);
    setRecusa(motivo);
    if (motivo) return;
    setCampos(VAZIO);
    setTentou(false);
    setTrocada(true);
    aoTrocar();
  }

  return (
    <Cartao icone={Lock} titulo="Senha de acesso" descricao={conta?.senhaAlteradaEm ? ultimaAlteracao(conta.senhaAlteradaEm) : "Usada para entrar na Plugga"}>
      <form className={estilos.formulario} onSubmit={enviar} noValidate>
        {/* O gerenciador de senhas do navegador precisa saber de qual conta é a senha nova. */}
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <CampoDeSenha rotulo="Senha atual" icone={Lock} placeholder="Digite sua senha atual" autoComplete="current-password" {...mudar("atual")} />
        <div className={estilos.dupla}>
          <CampoDeSenha rotulo="Nova senha" icone={KeyRound} placeholder={`Mínimo de ${TAMANHO_MINIMO_DA_SENHA} caracteres`} autoComplete="new-password" {...mudar("nova")} />
          <CampoDeSenha rotulo="Confirmar nova senha" icone={KeyRound} placeholder="Repita a nova senha" autoComplete="new-password" {...mudar("confirmacao")} />
        </div>
        {forca ? (
          <div className={estilos.forca}>
            <div className={estilos.forcaBarra}><div aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} data-cheio={n <= forca.nivel || undefined} />)}</div><strong aria-live="polite">{forca.rotulo}</strong></div>
            <ul className={estilos.requisitos}>
              {forca.requisitos.map(({ rotulo, ok }) => {
                const Icone = ok ? CircleCheck : Circle;
                return <li key={rotulo} data-ok={ok || undefined}><Icone size={14} strokeWidth={1.3} absoluteStrokeWidth aria-hidden="true" />{rotulo}<span className={pecas.soLeitor}>{ok ? ": atendido" : ": falta"}</span></li>;
              })}
            </ul>
          </div>
        ) : null}
        {recusa ? <Aviso tom="erro" titulo={recusa} /> : trocada ? <Aviso tom="ativo" titulo="Senha alterada">Você continua conectado aqui. Os outros dispositivos foram desconectados.</Aviso> : null}
        <div className={estilos.rodape}>
          <button type="submit" className={`${pecas.botao} ${pecas.primario}`} disabled={ocupado}><IconeDoBotao icone={KeyRound} ocupado={ocupado} />{ocupado ? "Alterando…" : "Alterar senha"}</button>
        </div>
      </form>
    </Cartao>
  );
}
