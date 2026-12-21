/**
 * O logotipo do banco de uma conta corrente (Figma "Plugga/Logo de banco" 378:291816). Os arquivos vêm do Figma, em `public/brand/bancos/`.
 * O cadastro da conta guarda o banco em texto livre ("Itaú", "Banco do Brasil", "BB"): a escolha é por palavras do nome, sem acento
 * e sem diferenciar maiúsculas. Banco sem logotipo devolve `null` (a tela mostra o ícone neutro).
 */

const LOGOS: readonly { arquivo: string; casa: RegExp }[] = [
  { arquivo: "banco-do-brasil", casa: /\b(banco do brasil|bb)\b/ },
  { arquivo: "itau", casa: /\bitau\b/ },
  { arquivo: "sicoob", casa: /\bsicoob\b/ },
  { arquivo: "bradesco", casa: /\bbradesco\b/ },
  { arquivo: "caixa", casa: /\b(caixa economica( federal)?|cef)\b|^caixa$/ },
  { arquivo: "santander", casa: /\bsantander\b/ },
  { arquivo: "inter", casa: /\b(banco inter|inter)\b/ },
  { arquivo: "nubank", casa: /\b(nubank|nu pagamentos)\b/ },
  { arquivo: "banco-da-amazonia", casa: /\b(banco da amazonia|basa)\b/ },
];

const semAcento = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();

/** O caminho do logotipo do banco, ou nulo quando não há. */
export function logoDoBanco(banco: string | null | undefined): string | null {
  if (!banco) return null;
  const texto = semAcento(banco);
  const achado = LOGOS.find((l) => l.casa.test(texto));
  return achado ? `/brand/bancos/${achado.arquivo}.svg` : null;
}

/** O banco a mostrar de uma conta: o campo Banco do cadastro e, sem ele, o nome da conta ("BB Obras"). */
export const bancoDaConta = (conta: { banco?: string | null; nome: string }): string => conta.banco?.trim() || conta.nome;

/** Para escolher o logotipo de uma conta: tenta o banco e, se não houver logotipo, o nome da conta. */
export function logoDaConta(conta: { banco?: string | null; nome: string }): string | null {
  const doNome = logoDoBanco(conta.nome);
  // "Caixa" sozinho no nome é o caixa da empresa (dinheiro em mãos), não a Caixa Econômica: só o campo Banco o aponta.
  return logoDoBanco(conta.banco) ?? (doNome === "/brand/bancos/caixa.svg" && semAcento(conta.nome) === "caixa" ? null : doNome);
}
