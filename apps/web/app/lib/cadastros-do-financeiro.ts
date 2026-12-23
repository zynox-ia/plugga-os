import {
  alcancaDepartamento,
  alcancaTela,
  proximoCodigoDeCategoria,
  type Acesso,
  type CategoriaEditada,
  type CategoriaFinanceira,
  type CompanyKey,
  type ContaCorrente,
  type CriarCategoriaFinanceira,
  type CriarContaCorrente,
  type GrupoDeCategoria,
  type EditarCategoriaFinanceira,
  type EditarContaCorrente,
  type NaturezaDeCategoria,
  type Tela,
  type TipoDeCategoria,
} from "@plugga/shared";

/**
 * O cadastro das contas correntes e das categorias nas Configurações do Financeiro
 * (PLU-340, fatia 6), sobre a API local da PLU-342. Só a gerência do Financeiro grava;
 * a API confere de novo (controller e RLS). Nada se apaga: inativar tira dos menus.
 */

/** As telas do `@Tela` do `CadastrosDoFinanceiroController`: basta uma. */
const TELAS_DO_FINANCEIRO: readonly Tela[] = ["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal"];

/** Gerência do Financeiro com alguma tela do módulo, ou a plataforma: a mesma exigência do controller. */
export function podeCadastrarNoFinanceiro(acesso: Acesso | null | undefined): boolean {
  if (!acesso) return false;
  return alcancaDepartamento(acesso, "financeiro", "gerente") && TELAS_DO_FINANCEIRO.some((tela) => alcancaTela(acesso, tela));
}

/** O nome da natureza no formulário; ela dá o ícone da categoria. */
export const ROTULO_DA_NATUREZA: Record<NaturezaDeCategoria, string> = {
  receita: "Receita",
  material: "Material",
  servico: "Serviço",
  telecom: "Telecomunicações",
  aluguel: "Aluguel",
  locacao: "Locação",
  imposto: "Imposto",
  pessoal: "Pessoal",
  tarifa: "Tarifa bancária",
  outros: "Outros",
};

export type ErrosDe<T> = Partial<Record<keyof T, string>>;
export type Corpo<T, C> = { ok: true; corpo: C } | { ok: false; erros: ErrosDe<T> };

const MAXIMO_DO_SALDO = 12;

/**
 * O saldo inicial digitado em reais: "1.234,56", "R$ 1500", "1500.25" ou negativo
 * ("-200,00", o cheque especial). Vazio é `null`; o que não deu para ler é `undefined`.
 */
export function saldoDigitado(texto: string): string | null | undefined {
  const limpo = texto.replace(/\s|R\$/g, "");
  if (!limpo) return null;
  const negativo = /^[-−]/.test(limpo);
  const numero = limpo.replace(/^[-−]/, "");
  let inteiro: string;
  let fracao = "";
  if (numero.includes(",")) {
    const m = /^(\d{1,3}(?:\.\d{3})+|\d+),(\d{1,2})?$/.exec(numero);
    if (!m) return undefined;
    inteiro = m[1]!.replace(/\./g, "");
    fracao = m[2] ?? "";
  } else if (/^\d{1,3}(\.\d{3})+$/.test(numero)) {
    inteiro = numero.replace(/\./g, "");
  } else {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(numero);
    if (!m) return undefined;
    inteiro = m[1]!;
    fracao = m[2] ?? "";
  }
  inteiro = inteiro.replace(/^0+(?=\d)/, "");
  if (inteiro.length > MAXIMO_DO_SALDO) return undefined;
  const valor = `${inteiro}.${fracao.padEnd(2, "0")}`;
  return negativo && /[1-9]/.test(valor) ? `-${valor}` : valor;
}

/** "-1234.5" → "-1.234,50", para o campo de texto. */
export function saldoParaDigitar(valor: string | null | undefined): string {
  if (!valor) return "";
  const negativo = valor.startsWith("-");
  const [inteiro = "0", fracao = ""] = valor.replace(/^-/, "").split(".");
  const comMilhar = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negativo ? "-" : ""}${comMilhar},${fracao.padEnd(2, "0").slice(0, 2)}`;
}

/** O dia do calendário anterior a `dia` ("2027-01-01" → "2026-12-31"). */
const vesperaDe = (dia: string): string => new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

const nomeValido = (v: string) => v.trim().length >= 2;
const opcional = (v: string): string | null => v.trim() || null;

// ---------------------------------------------------------------- conta corrente

export type CamposDaConta = {
  empresa: CompanyKey | "";
  nome: string;
  banco: string;
  /** Em reais, como a pessoa digita ("1.500,00"). */
  saldoInicial: string;
  ativa: boolean;
};

/** O formulário vazio (com a empresa do filtro, se houver) ou o da conta em edição. */
export function camposDaConta(conta?: ContaCorrente, empresa?: CompanyKey | null): CamposDaConta {
  return {
    empresa: conta?.empresa ?? empresa ?? "",
    nome: conta?.nome ?? "",
    banco: conta?.banco ?? "",
    saldoInicial: saldoParaDigitar(conta?.saldoInicial),
    ativa: conta?.ativa ?? true,
  };
}

/**
 * O corpo do `POST` (nova) ou do `PATCH` (edição, só o que mudou; `{}` quando nada mudou) de `financeiro/contas-correntes`.
 * A tela não pede o dia do saldo: o saldo vale antes dos movimentos de hoje, então o dia gravado é o anterior a `hoje` (o dia de
 * Manaus). Na edição o dia já gravado fica; só a conta que não tinha saldo ganha a véspera. Agência e número não estão na tela, e o que já está gravado não se apaga.
 */
export function corpoDaConta(campos: CamposDaConta, hoje: string, original?: ContaCorrente): Corpo<CamposDaConta, CriarContaCorrente | EditarContaCorrente> {
  const erros: ErrosDe<CamposDaConta> = {};
  if (!original && !campos.empresa) erros.empresa = "escolha a empresa da conta.";
  if (!nomeValido(campos.nome)) erros.nome = "informe o nome da conta, com ao menos 2 letras.";
  const saldo = saldoDigitado(campos.saldoInicial);
  if (saldo === undefined) erros.saldoInicial = "use um valor como 1.500,00 ou -200,00.";
  if (Object.keys(erros).length > 0) return { ok: false, erros };

  const dados = { nome: campos.nome.trim(), banco: opcional(campos.banco) };
  if (!original) {
    return { ok: true, corpo: { empresa: campos.empresa as CompanyKey, ...dados, ...(saldo ? { saldoInicial: saldo, saldoInicialEm: vesperaDe(hoje) } : {}) } };
  }
  const corpo: EditarContaCorrente = {};
  if (dados.nome !== original.nome) corpo.nome = dados.nome;
  if (dados.banco !== original.banco) corpo.banco = dados.banco;
  if (campos.ativa !== original.ativa) corpo.ativa = campos.ativa;
  if (saldo !== (original.saldoInicial ?? null)) {
    corpo.saldoInicial = saldo!;
    corpo.saldoInicialEm = saldo === null ? null : original.saldoInicialEm ?? vesperaDe(hoje);
  }
  return { ok: true, corpo };
}

// ---------------------------------------------------------------- categoria

export type CamposDaCategoria = {
  empresa: CompanyKey | "";
  grupoId: string;
  nome: string;
  tipo: TipoDeCategoria;
  natureza: NaturezaDeCategoria;
  ativa: boolean;
  tarifaBancaria: boolean;
};

/** O formulário vazio (despesa, natureza "outros") ou o da categoria em edição. */
export function camposDaCategoria(c?: CategoriaFinanceira, empresa?: CompanyKey | null): CamposDaCategoria {
  return {
    empresa: c?.empresa ?? empresa ?? "",
    grupoId: "",
    nome: c?.nome ?? "",
    tipo: c?.tipo ?? "despesa",
    natureza: c?.natureza ?? "outros",
    ativa: c?.ativa ?? true,
    tarifaBancaria: c?.tarifaBancaria ?? false,
  };
}

/** O código que a categoria nova ganha no grupo escolhido ("" sem grupo ou com o grupo cheio). */
export function codigoDaNova(campos: CamposDaCategoria, categorias: readonly CategoriaFinanceira[], grupos: readonly GrupoDeCategoria[]): string {
  const grupo = grupos.find((g) => g.id === campos.grupoId);
  return grupo ? proximoCodigoDeCategoria(categorias.filter((c) => c.empresa === grupo.empresa).map((c) => c.codigo), grupo.codigo) ?? "" : "";
}

/**
 * O corpo do `POST` (nova) ou do `PATCH` (edição: nome, natureza, situação e a marca das tarifas, só o que mudou) de
 * `financeiro/categorias`. Código, tipo, empresa e grupo não mudam depois. Marcar a das tarifas desmarca a anterior (na API).
 */
export function corpoDaCategoria(
  campos: CamposDaCategoria,
  categorias: readonly CategoriaFinanceira[],
  grupos: readonly GrupoDeCategoria[],
  original?: CategoriaFinanceira,
): Corpo<CamposDaCategoria, CriarCategoriaFinanceira | EditarCategoriaFinanceira> {
  const erros: ErrosDe<CamposDaCategoria> = {};
  const grupo = grupos.find((g) => g.id === campos.grupoId && g.empresa === campos.empresa && g.tipo === campos.tipo);
  const codigo = codigoDaNova(campos, categorias, grupos);
  if (!original) {
    if (!campos.empresa) erros.empresa = "escolha a empresa da categoria.";
    if (!grupo) erros.grupoId = "escolha o grupo da categoria.";
    else if (!codigo) erros.grupoId = `o grupo ${grupo.codigo} não tem mais código livre.`;
  }
  if (!nomeValido(campos.nome)) erros.nome = "informe o nome da categoria, com ao menos 2 letras.";
  const tipo = original?.tipo ?? campos.tipo;
  if (campos.tarifaBancaria && tipo !== "despesa") erros.tarifaBancaria = "só uma categoria de despesa pode ser a das tarifas bancárias.";
  else if (campos.tarifaBancaria && !campos.ativa) erros.tarifaBancaria = "categoria inativa não pode ser a das tarifas bancárias.";
  if (Object.keys(erros).length > 0) return { ok: false, erros };

  const nome = campos.nome.trim();
  if (!original) {
    return { ok: true, corpo: {
      empresa: campos.empresa as CompanyKey, codigo, nome, tipo: campos.tipo, natureza: campos.natureza, grupoNome: grupo!.nome,
      ...(campos.tarifaBancaria ? { tarifaBancaria: true } : {}),
    } };
  }
  const corpo: EditarCategoriaFinanceira = {};
  if (nome !== original.nome) corpo.nome = nome;
  if (campos.natureza !== original.natureza) corpo.natureza = campos.natureza;
  if (campos.ativa !== original.ativa) corpo.ativa = campos.ativa;
  // Inativar a marcada já tira a marca na API: a tela não manda as duas coisas.
  const marcada = original.tarifaBancaria ?? false;
  if (campos.tarifaBancaria !== marcada && !(corpo.ativa === false && !campos.tarifaBancaria)) corpo.tarifaBancaria = campos.tarifaBancaria;
  return { ok: true, corpo };
}

/** A categoria do "Criar tarifa" da Conciliação na empresa, se houver. */
export function categoriaDasTarifas(categorias: readonly CategoriaFinanceira[], empresa: CompanyKey): CategoriaFinanceira | null {
  return categorias.find((c) => c.empresa === empresa && c.tarifaBancaria) ?? null;
}

// ---------------------------------------------------------------- a lista depois de salvar

/** A categoria salva no lugar dela (ou no fim); a que perdeu a marca das tarifas fica sem ela. */
export function comCategoriaSalva(categorias: readonly CategoriaFinanceira[], salva: CategoriaEditada): CategoriaFinanceira[] {
  const { desmarcada, ...categoria } = salva;
  const lista = categorias.map((c) => {
    if (c.id === categoria.id) return categoria;
    if (c.id === desmarcada?.id || (categoria.tarifaBancaria && c.empresa === categoria.empresa && c.tarifaBancaria)) return { ...c, tarifaBancaria: false };
    return c;
  });
  return lista.some((c) => c.id === categoria.id) ? lista : [...lista, categoria];
}

/**
 * A conta salva no lugar dela (ou no fim). A resposta do cadastro não traz o saldo
 * calculado: ele fica o mesmo se o saldo inicial não mudou e some se mudou, até a
 * próxima leitura das opções.
 */
export function comContaSalva(contas: readonly ContaCorrente[], salva: ContaCorrente): ContaCorrente[] {
  const anterior = contas.find((c) => c.id === salva.id);
  if (!anterior) return [...contas, salva];
  const mesmoSaldo = (anterior.saldoInicial ?? null) === (salva.saldoInicial ?? null) && (anterior.saldoInicialEm ?? null) === (salva.saldoInicialEm ?? null);
  const conta: ContaCorrente = { ...salva, saldoCalculado: mesmoSaldo ? anterior.saldoCalculado ?? null : null, saldoConciliado: mesmoSaldo ? anterior.saldoConciliado ?? null : null };
  return contas.map((c) => (c.id === salva.id ? conta : c));
}
