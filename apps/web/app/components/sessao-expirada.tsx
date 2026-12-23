"use client";

import { LogIn } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { enderecoDoLogin, EVENTO_DE_401, vigiarSessao } from "../lib/sessao-expirada";
import { PopupDeConfirmacao } from "./ui/popup-de-confirmacao";

/**
 * Sessão vencida em qualquer tela: avisa e leva ao login, voltando ao mesmo
 * endereço. Não navega sozinho, para não apagar o que a pessoa digitou.
 */
export function SessaoExpirada() {
  const [expirada, setExpirada] = useState(false);
  const dispensar = useRef(() => {});

  useEffect(() => {
    const original = window.fetch;
    const vigia = vigiarSessao(original.bind(window), { origem: window.location.origin, pagina: () => window.location.pathname, aoExpirar: () => setExpirada(true) });
    const conferir = () => void vigia.conferir();
    dispensar.current = vigia.dispensar;
    window.fetch = vigia.fetch;
    window.addEventListener(EVENTO_DE_401, conferir);
    return () => {
      window.fetch = original;
      window.removeEventListener(EVENTO_DE_401, conferir);
    };
  }, []);

  if (!expirada) return null;
  return (
    <PopupDeConfirmacao
      titulo="Sua sessão expirou"
      mensagem="Entre novamente para continuar. O que não foi salvo se perde ao sair desta tela."
      tom="aviso"
      icone={LogIn}
      sobreFicha
      rotuloDaAcao="Entrar novamente"
      aoConfirmar={() => window.location.assign(enderecoDoLogin(window.location.pathname, window.location.search))}
      aoVoltar={() => { dispensar.current(); setExpirada(false); }}
    />
  );
}
