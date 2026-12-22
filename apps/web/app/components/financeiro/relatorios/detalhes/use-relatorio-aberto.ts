"use client";

import type { RelatorioSalvo, ResultadoDoRelatorio, SerieDoRelatorio } from "@plugga/shared";
import { useCallback, useEffect, useState } from "react";

import { definicaoDaFicha, type DefinicaoDaFicha, type Resultado } from "../../../../lib/relatorios";
import { lerRelatorioSalvo, lerResultado, lerSerie } from "./api-do-relatorio";

/**
 * O relatório aberto: o salvo, o resultado que a API calculou (em centavos para a tela e o contrato original, de onde saem o fluxo e
 * as fatias) e o recorte fixo (período já resolvido) que o resto da tela usa.
 */
export type RelatorioAberto = { relatorio: RelatorioSalvo; resultado: Resultado; bruto: ResultadoDoRelatorio; recorte: DefinicaoDaFicha };

export type LeituraDoRelatorio =
  | { tipo: "lendo" }
  | { tipo: "erro"; mensagem: string; naoEncontrado: boolean }
  | ({ tipo: "pronto" } & RelatorioAberto);

/**
 * Lê o relatório salvo e o resultado dele quando abre e de novo a cada `recarregar()`. Depois da primeira leitura, uma releitura
 * que falha não derruba a tela: fica o que já estava. O recorte (`definicaoDaFicha`) é o do resultado, para as expansões e o
 * arquivo seguirem o mesmo período e o mesmo "hoje" mesmo que o relatório seja editado ou o mês vire com a janela aberta.
 */
export function useRelatorioAberto(relatorioId: string): { leitura: LeituraDoRelatorio; recarregar: () => void; tentarDeNovo: () => void } {
  const [leitura, setLeitura] = useState<LeituraDoRelatorio>({ tipo: "lendo" });
  const [tentativa, setTentativa] = useState(0);
  const [recargas, setRecargas] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    const releitura = recargas > 0;
    setLeitura((atual) => (releitura && atual.tipo === "pronto" ? atual : { tipo: "lendo" }));
    const falhar = (mensagem: string, naoEncontrado: boolean) =>
      setLeitura((atual) => (releitura && atual.tipo === "pronto" ? atual : { tipo: "erro", mensagem, naoEncontrado }));
    (async () => {
      const salvo = await lerRelatorioSalvo(relatorioId, controle.signal);
      if (!salvo.ok) { falhar(salvo.status === 404 ? "Este relatório não existe mais ou você não tem acesso a ele." : salvo.mensagem, salvo.status === 404); return; }
      const lido = await lerResultado(salvo.dados, controle.signal);
      if (!lido.ok) { falhar(lido.mensagem, false); return; }
      setLeitura({ tipo: "pronto", relatorio: salvo.dados, resultado: lido.dados.resultado, bruto: lido.dados.bruto, recorte: definicaoDaFicha(salvo.dados, lido.dados.resultado) });
    })().catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) falhar("Sem conexão com o servidor. Tente de novo.", false); });
    return () => controle.abort();
  }, [relatorioId, tentativa, recargas]);

  const recarregar = useCallback(() => setRecargas((n) => n + 1), []);
  const tentarDeNovo = useCallback(() => setTentativa((n) => n + 1), []);
  return { leitura, recarregar, tentarDeNovo };
}

/**
 * A série de entradas e saídas por semana (ou por mês) do período, para a aba Entradas. `null` enquanto lê e `"falhou"` se a leitura
 * falhar (a aba mostra o aviso no lugar do gráfico, o resto continua). A janela (semana ou mês) é a que a API escolhe pelo período.
 */
export function useSerieDoPeriodo(aberto: RelatorioAberto | null): SerieDoRelatorio | "falhou" | null {
  const [serie, setSerie] = useState<SerieDoRelatorio | "falhou" | null>(null);
  const recorte = aberto?.recorte ?? null;

  useEffect(() => {
    if (!recorte) { setSerie(null); return; }
    const controle = new AbortController();
    setSerie(null);
    lerSerie(recorte, controle.signal)
      .then((lido) => setSerie(lido.ok ? lido.dados : "falhou"))
      .catch((erro: unknown) => { if (!(erro instanceof DOMException && erro.name === "AbortError")) setSerie("falhou"); });
    return () => controle.abort();
  }, [recorte]);

  return serie;
}
