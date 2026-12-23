/**
 * As contas de energia de uma proposta (protótipo, PLU-315). Uma proposta tem uma ou várias contas (unidades
 * consumidoras); cada uma com grupo e subgrupo (por ora só o B convencional), fases, distribuidora, % do crédito,
 * tarifa, Fio B, consumo mínimo (custo de disponibilidade), consumo médio ou mês a mês e outras cobranças.
 * Lib pura: o consumo e a tarifa que as contas de dimensionamento usam saem daqui.
 */
export type FasesDaConta = "mono" | "bi" | "tri";
export const fasesPossiveis: readonly FasesDaConta[] = ["mono", "bi", "tri"];
export const ROTULO_DAS_FASES: Record<FasesDaConta, string> = { mono: "Monofásico", bi: "Bifásico", tri: "Trifásico" };
/** O custo de disponibilidade (consumo mínimo faturado) pelo padrão de entrada, em kWh por mês. */
export const CUSTO_DE_DISPONIBILIDADE_KWH: Record<FasesDaConta, number> = { mono: 30, bi: 50, tri: 100 };

export type TipoDeInstalacao = "residencial" | "comercial" | "industrial" | "rural";
export const tiposDeInstalacao: readonly TipoDeInstalacao[] = ["residencial", "comercial", "industrial", "rural"];
export const ROTULO_DA_INSTALACAO: Record<TipoDeInstalacao, string> = { residencial: "Residencial", comercial: "Comercial", industrial: "Industrial", rural: "Rural" };

export type ContaDeEnergia = {
  id: string;
  /** Como a equipe chama a conta ("UC principal", "Anexo"). */
  nome: string;
  grupo: "B";
  subgrupo: "convencional";
  fases: FasesDaConta;
  distribuidora: string;
  /** Parte do crédito gerado que vai para esta conta, em % (as contas somam 100). */
  creditoPct: number;
  /** R$ por kWh. */
  tarifa: number;
  /** Fio B em R$ por kWh. */
  fioB: number;
  consumoMinimoKwh: number;
  modoDeConsumo: "media" | "meses";
  consumoMedioKwh: number;
  consumoMeses: number[];
  /** Outras cobranças da fatura (iluminação pública etc.), em centavos por mês. */
  outrasCobrancas: number;
  /** Como a conta entra na proposta (Figma 07C): a principal ou uma beneficiária do crédito. Só rotula; não entra nas contas. */
  vinculo?: "principal" | "beneficiaria";
  /** O nome do arquivo da fatura anexada (só no protótipo; nada é enviado). */
  faturaNome?: string;
};

const doze = (n: number) => Array.from({ length: 12 }, () => n);
const soma = (v: readonly number[]) => v.reduce((s, x) => s + x, 0);

export function contaNova({ id, nome, distribuidora, tarifa, fioB }: Pick<ContaDeEnergia, "id" | "nome" | "distribuidora" | "tarifa" | "fioB">): ContaDeEnergia {
  return {
    id, nome, grupo: "B", subgrupo: "convencional", fases: "bi", distribuidora, creditoPct: 100, tarifa, fioB,
    consumoMinimoKwh: CUSTO_DE_DISPONIBILIDADE_KWH.bi, modoDeConsumo: "media", consumoMedioKwh: 0, consumoMeses: doze(0), outrasCobrancas: 0,
  };
}

/** Só as fases e o consumo mínimo que vem delas. */
export const fasesDaConta = (fases: FasesDaConta) => ({ fases, consumoMinimoKwh: CUSTO_DE_DISPONIBILIDADE_KWH[fases] });
export const trocarFases = (c: ContaDeEnergia, fases: FasesDaConta): ContaDeEnergia => ({ ...c, ...fasesDaConta(fases) });

export const consumoDaConta = (c: ContaDeEnergia): number[] => (c.modoDeConsumo === "meses" ? [...c.consumoMeses] : doze(c.consumoMedioKwh));

/** O consumo de todas as contas, mês a mês. */
export function consumoDasContas(contas: readonly ContaDeEnergia[]): number[] {
  return doze(0).map((_, mes) => soma(contas.map((c) => consumoDaConta(c)[mes] ?? 0)));
}

/** A tarifa de todas as contas, pesada pelo consumo anual de cada uma; sem consumo, a da primeira conta. */
export function tarifaMediaDasContas(contas: readonly ContaDeEnergia[]): number {
  const pesos = contas.map((c) => soma(consumoDaConta(c)));
  const total = soma(pesos);
  if (total > 0) return Math.round((soma(contas.map((c, i) => c.tarifa * (pesos[i] ?? 0))) / total) * 1e6) / 1e6;
  return contas[0]?.tarifa ?? 0;
}

export const consumoMinimoDasContas = (contas: readonly ContaDeEnergia[]) => soma(contas.map((c) => c.consumoMinimoKwh));

/** O crédito por igual entre `n` contas; a sobra da divisão fica na primeira. */
export function distribuirCreditos(n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? 100 - base * (n - 1) : base));
}

export type ErroDasContas = { campo: "contas" | "consumo" | "tarifa" | "creditos"; mensagem: string };

/** As contas podem seguir? Ao menos uma, cada uma com consumo e tarifa, e o crédito fechando em 100%. */
export function validarContas(contas: readonly ContaDeEnergia[]): ErroDasContas | null {
  if (contas.length === 0) return { campo: "contas", mensagem: "Adicione ao menos uma conta de energia." };
  for (const c of contas) {
    if (!(soma(consumoDaConta(c)) > 0)) return { campo: "consumo", mensagem: `Informe o consumo da conta ${c.nome}.` };
    if (!(c.tarifa > 0)) return { campo: "tarifa", mensagem: `Informe a tarifa da conta ${c.nome}.` };
  }
  const creditos = soma(contas.map((c) => c.creditoPct));
  if (Math.abs(creditos - 100) > 1e-9) return { campo: "creditos", mensagem: `O crédito das contas soma ${creditos}%; precisa fechar em 100%.` };
  return null;
}
