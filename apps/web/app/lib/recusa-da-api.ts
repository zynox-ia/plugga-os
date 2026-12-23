/**
 * A recusa da API numa janela. Com `detalhes`, o envelope chega com a mensagem genérica ("Confira os campos destacados.") e a
 * frase que explica fica no campo: ela aparece embaixo do campo que a janela tem e, quando a janela não tem o campo, no aviso
 * do alto. A mesma frase não aparece nos dois lugares.
 */

/** A mensagem que `lerErro` põe quando a API detalhou campos: sozinha, sem campo destacado, não diz nada. */
const GENERICA = "Confira os campos destacados.";

type Recusa = { mensagem: string; porCampo: Readonly<Record<string, string>> };

/** `geral` nulo: tudo o que a API disse já está embaixo dos campos. */
export function recusaDaApi(erro: Recusa, campos: readonly string[] = []): { porCampo: Record<string, string>; geral: string | null } {
  const porCampo: Record<string, string> = {};
  const soltos: string[] = [];
  for (const [campo, problema] of Object.entries(erro.porCampo)) {
    const nome = campo.replace(/^itens\.\d+\./, "");
    if (campos.includes(nome)) porCampo[nome] ??= problema;
    else soltos.push(problema);
  }
  const mostrados = new Set(Object.values(porCampo));
  const sobra = [...new Set(soltos)].filter((frase) => !mostrados.has(frase));
  if (mostrados.size) return { porCampo, geral: sobra.join(" ") || null };
  return { porCampo, geral: erro.mensagem === GENERICA && sobra.length ? sobra.join(" ") : erro.mensagem };
}

/** Para o aviso ou o pop-up sem campo nenhum: a frase da API. */
export const fraseDaRecusa = (erro: Recusa): string => recusaDaApi(erro).geral ?? erro.mensagem;
