import type { CompanyKey, DadosDaNfe } from "@plugga/shared";

import type { CampoDaNota, CamposDaNota, ContraparteDaNota, TipoDaNota } from "./notas-fiscais.ts";

/**
 * Notas fiscais (PLU-361): ao soltar o XML de uma NF-e, os dados da nota preenchem o
 * formulário, no navegador. A leitura do XML (`dadosDaNfe`) é do pacote compartilhado, que a
 * API também usa para conferir o arquivo; aqui fica o que decide o que entra no formulário.
 */

/** A empresa do grupo pelo nome na NF-e (a conferência pelo CNPJ é da API, que avisa quando não bate). */
export function empresaPeloNome(nome: string | null): CompanyKey | null {
  const n = (nome ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/\bplugga\b/.test(n)) return "plugga";
  if (/\bwaze\b/.test(n)) return "waze";
  return null;
}

/** O campo pode receber o dado do XML: não foi mexido e está vazio (ou só tem o valor que a tela pôs de partida). */
const COM_VALOR_DE_PARTIDA: readonly (CampoDaNota | "tipo")[] = ["tipo", "empresa", "emitidaEm"];

/**
 * Preenche o formulário com a NF-e, sem sobrescrever o que a pessoa digitou
 * (`tocados`) nem um campo já preenchido. Tipo, empresa e emissão começam com
 * um valor de partida (o lado da tela, o filtro, hoje): esses o XML troca, se a
 * pessoa não os mexeu. O tipo sai da empresa: emitente do grupo é entrada;
 * destinatário do grupo é saída; e só muda sem cliente, fornecedor ou
 * lançamento escolhidos. Cliente ou fornecedor só com o nome exatamente igual.
 */
export function preencherComANfe(
  campos: CamposDaNota,
  dados: DadosDaNfe | null,
  contexto: { contrapartes: readonly ContraparteDaNota[]; tocados: ReadonlySet<CampoDaNota | "tipo"> },
): { campos: CamposDaNota; preenchidos: (CampoDaNota | "tipo")[] } {
  if (!dados) return { campos, preenchidos: [] };
  const novo: CamposDaNota = { ...campos };
  const preenchidos: (CampoDaNota | "tipo")[] = [];
  const pode = (campo: CampoDaNota | "tipo") => !contexto.tocados.has(campo) && (COM_VALOR_DE_PARTIDA.includes(campo) || !novo[campo as keyof CamposDaNota]);
  const por = <K extends keyof CamposDaNota & (CampoDaNota | "tipo")>(campo: K, valor: CamposDaNota[K] | null) => {
    if (valor === null || valor === "" || !pode(campo) || novo[campo] === valor) return;
    novo[campo] = valor;
    preenchidos.push(campo);
  };

  const doEmitente = empresaPeloNome(dados.emitente);
  const doDestinatario = empresaPeloNome(dados.destinatario);
  const tipo: TipoDaNota | null = doEmitente && !doDestinatario ? "entrada" : doDestinatario && !doEmitente ? "saida" : null;
  if (tipo && !novo.contraparteId && !novo.lancamento) por("tipo", tipo);
  por("empresa", novo.tipo === "entrada" ? doEmitente : doDestinatario);
  por("numero", dados.numero);
  por("emitidaEm", dados.emitidaEm);
  por("valor", dados.valor);
  // Uma NF-e inteira (número, série e chave): o modelo, a série e a chave vão com a nota, que a API confere com o arquivo.
  if (dados.numero !== null && dados.serie !== null && dados.chave !== null) {
    novo.modelo = "nfe";
    novo.serie = dados.serie;
    novo.chaveDeAcesso = dados.chave;
  }
  const nome = novo.tipo === "entrada" ? dados.destinatario : dados.emitente;
  const papel = novo.tipo === "entrada" ? "cliente" : "fornecedor";
  por("contraparteId", contexto.contrapartes.find((c) => c.papel === papel && c.nome === nome)?.id ?? null);
  return { campos: novo, preenchidos };
}

/**
 * Aplica o que a leitura do XML preencheu sobre o formulário COMO ESTÁ AGORA. A leitura pode terminar depois de a pessoa digitar (a
 * busca do cliente ou fornecedor do XML é assíncrona): o formulário que ela viu já não é o de agora, então só os campos que ela
 * preencheu (`preenchidos`) entram, e só os que a pessoa não mexeu (`tocados`) nem preencheu por conta própria. O que depende do tipo
 * (empresa, cliente ou fornecedor) só entra se o tipo é o que a leitura viu: cliente, fornecedor ou lançamento escolhidos impedem a
 * troca de tipo. O arquivo do formulário não é tocado; o modelo, a série e a chave são do arquivo e vão junto.
 */
export function aplicarPreenchimento(
  atuais: CamposDaNota,
  feito: { campos: CamposDaNota; preenchidos: readonly (CampoDaNota | "tipo")[] },
  tocados: ReadonlySet<CampoDaNota | "tipo">,
): CamposDaNota {
  const novo: CamposDaNota = { ...atuais };
  const trocaOTipo = feito.preenchidos.includes("tipo") && !tocados.has("tipo") && !atuais.contraparteId && !atuais.lancamento;
  if (trocaOTipo) novo.tipo = feito.campos.tipo;
  for (const campo of feito.preenchidos) {
    if (campo === "tipo" || campo === "arquivo" || tocados.has(campo)) continue;
    if ((campo === "empresa" || campo === "contraparteId") && feito.campos.tipo !== novo.tipo) continue;
    if (!COM_VALOR_DE_PARTIDA.includes(campo) && atuais[campo]) continue;
    (novo as Record<string, unknown>)[campo] = feito.campos[campo];
  }
  if (feito.campos.modelo !== undefined) novo.modelo = feito.campos.modelo;
  if (feito.campos.serie !== undefined) novo.serie = feito.campos.serie;
  if (feito.campos.chaveDeAcesso !== undefined) novo.chaveDeAcesso = feito.campos.chaveDeAcesso;
  return novo;
}
