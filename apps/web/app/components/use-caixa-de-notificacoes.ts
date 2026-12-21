"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CaixaDeNotificacoes } from "@plugga/shared";

import { lerCaixa, marcarLidas } from "../lib/notificacoes";

const INTERVALO_MS = 60_000;
/**
 * Consultar renova a sessão. Depois deste tempo sem ninguém mexer, o sino para de perguntar,
 * para uma aba esquecida não manter a pessoa logada nem contar como último acesso.
 */
const SEM_USO_MS = 5 * 60_000;

/** O sino: lê ao abrir a tela, de minuto em minuto enquanto há uso, e ao voltar para a aba. */
export function useCaixaDeNotificacoes(): { caixa: CaixaDeNotificacoes | null; falhou: boolean; atualizar: () => void; ler: (ids?: string[]) => void } {
  const [caixa, setCaixa] = useState<CaixaDeNotificacoes | null>(null);
  const [falhou, setFalhou] = useState(false);
  const pedido = useRef(0);

  const executar = useCallback((acao: () => Promise<CaixaDeNotificacoes>) => {
    // Só a resposta do último pedido vale: a leitura antiga não desfaz o "marcar como lida".
    const este = ++pedido.current;
    acao().then(
      (nova) => { if (este === pedido.current) { setCaixa(nova); setFalhou(false); } },
      () => { if (este === pedido.current) setFalhou(true); },
    );
  }, []);
  const atualizar = useCallback(() => executar(lerCaixa), [executar]);

  const ler = useCallback((ids?: string[]) => {
    setCaixa((atual) => {
      if (!atual) return atual;
      const itens = atual.itens.map((item) => (!ids || ids.includes(item.id) ? { ...item, lida: true } : item));
      const lidasAgora = atual.itens.filter((item, i) => !item.lida && itens[i]!.lida).length;
      return { itens, naoLidas: ids ? atual.naoLidas - lidasAgora : 0 };
    });
    executar(() => marcarLidas(ids));
  }, [executar]);

  useEffect(() => {
    let ultimoUso = Date.now();
    const usou = () => { ultimoUso = Date.now(); };
    const voltou = () => { if (document.visibilityState === "visible") { usou(); atualizar(); } };
    atualizar();
    const relogio = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - ultimoUso < SEM_USO_MS) atualizar();
    }, INTERVALO_MS);
    window.addEventListener("pointermove", usou, { passive: true });
    window.addEventListener("keydown", usou);
    document.addEventListener("visibilitychange", voltou);
    return () => {
      window.clearInterval(relogio);
      window.removeEventListener("pointermove", usou);
      window.removeEventListener("keydown", usou);
      document.removeEventListener("visibilitychange", voltou);
    };
  }, [atualizar]);

  return { caixa, falhou, atualizar, ler };
}
