import { filtrosIniciais, type CategoriaDoPlano, type Lancamento, type RelatorioSalvo } from "./prototipo-relatorios.ts";
import { periodoDoAtalho } from "./relatorios-do-financeiro.ts";

/**
 * Os lançamentos sintéticos dos Relatórios (PLU-360), gerados sobre as categorias do cadastro do Financeiro: a
 * árvore de grupos e categorias nunca vive aqui. Quando a lista padrão entrar no banco, a tela já a mostra. Os
 * valores saem de um hash da empresa, do código da categoria e do mês, então a tela não muda a cada carga.
 */

type Natureza = CategoriaDoPlano["natureza"];

/** Faixa de valor por natureza, em centavos: [mínimo, amplitude]. */
const faixa: Record<Natureza, [number, number]> = {
  receita: [1_200_000, 4_800_000], material: [380_000, 1_900_000], servico: [120_000, 520_000],
  telecom: [32_000, 110_000], aluguel: [420_000, 380_000], locacao: [180_000, 720_000],
  imposto: [140_000, 1_250_000], pessoal: [28_000, 240_000], tarifa: [4_500, 42_000], outros: [60_000, 380_000],
};
const descricoes: Record<Natureza, readonly string[]> = {
  receita: ["Parcela de contrato", "Mensalidade de gestão", "Medição de serviço"],
  material: ["Compra de material", "Reposição de estoque", "Frete de material"],
  servico: ["Serviço contratado", "Honorários do mês"],
  telecom: ["Fatura de internet", "Plano de telefonia"],
  aluguel: ["Aluguel do escritório", "Condomínio"],
  locacao: ["Locação de equipamento", "Diárias de locação"],
  imposto: ["Guia de recolhimento", "Guia mensal"],
  pessoal: ["Reembolso de viagem", "Reembolso de combustível"],
  tarifa: ["Tarifa de manutenção de conta", "Tarifas de PIX"],
  outros: ["Pagamento avulso"],
};
const clientes = ["Condomínio Alameda", "Grupo Horizonte", "Parque do Norte", "Residencial Ponta Negra"];
const fornecedores: Record<Natureza, readonly string[]> = {
  receita: [], imposto: ["Secretaria da Fazenda", "Prefeitura de Manaus", "Receita Federal"],
  material: ["Aurora Equipamentos", "Via Norte Logística"], servico: ["Prisma Contabilidade", "Norte Engenharia"],
  telecom: ["Conecta Telecom"], aluguel: ["Imobiliária Rio Negro"], locacao: ["Locadora Amazonas"],
  pessoal: ["Equipe de campo"], tarifa: ["Banco da conta operacional"], outros: ["Fornecedores diversos"],
};
const projetos = ["Usina Alameda", "Operação Horizonte", "Parque do Norte"];

/** FNV-1a: o mesmo texto dá sempre o mesmo número. */
function hash(texto: string) {
  let h = 2166136261;
  for (const letra of texto) h = Math.imul(h ^ letra.charCodeAt(0), 16777619);
  return h >>> 0;
}
const escolher = <T,>(lista: readonly T[], semente: number) => lista[semente % lista.length]!;
const dois = (n: number) => String(n).padStart(2, "0");

export function dadosDosRelatorios(hoje: string, categorias: readonly CategoriaDoPlano[]): { lancamentos: Lancamento[]; salvos: RelatorioSalvo[] } {
  const atual = hoje.slice(0, 7);
  const anterior = periodoDoAtalho("anterior", hoje).de.slice(0, 7);
  const ativas = categorias.filter(({ ativa }) => ativa)
    .sort((a, b) => a.empresa.localeCompare(b.empresa) || a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  const lancamentos: Lancamento[] = [];

  function registrar(c: CategoriaDoPlano, mes: string, semente: number, aberto?: { vencimento: string }) {
    const entrada = c.tipo === "receita";
    const [minimo, amplitude] = faixa[c.natureza];
    const dia = mes === atual ? Math.min(2 + (semente % 26), Number(hoje.slice(8, 10))) : 2 + (semente % 26);
    const quando = `${mes}-${dois(dia)}`;
    lancamentos.push({
      id: `FIN-${1041 + lancamentos.length}`,
      descricao: escolher(descricoes[c.natureza], semente >>> 3),
      tipo: entrada ? "entrada" : "saida",
      valor: Math.round((minimo + ((semente >>> 5) % amplitude)) / 10) * 10,
      empresa: c.empresa, grupo: c.grupo.nome, codigoDoGrupo: c.grupo.codigo, categoria: c.nome, codigoDaCategoria: c.codigo, natureza: c.natureza,
      ...(entrada ? { cliente: escolher(clientes, semente >>> 7) } : { fornecedor: escolher(fornecedores[c.natureza], semente >>> 7) }),
      ...(aberto || (["receita", "material", "locacao"].includes(c.natureza) && semente % 3) ? { projeto: escolher(projetos, semente >>> 9) } : {}),
      ...(aberto ? { vencimento: aberto.vencimento } : { realizado: quando, vencimento: quando, conta: c.natureza === "tarifa" || semente % 4 ? "Conta operacional" : "Conta de reserva" }),
      competencia: `${mes}-01`,
    });
  }

  for (const mes of [anterior, atual]) {
    for (const c of ativas) {
      const semente = hash(`${c.empresa}|${c.codigo}|${mes}`);
      const quantos = c.tipo === "receita" ? 2 + (semente % 2) : 1 + (semente % 3);
      for (let i = 0; i < quantos; i++) registrar(c, mes, hash(`${semente}|${i}`));
    }
    // Contas em aberto: uma saída vencida no dia 1º e uma entrada a vencer no dia 28 de cada empresa.
    for (const empresa of new Set(ativas.map((c) => c.empresa))) {
      const despesa = ativas.find((c) => c.empresa === empresa && c.tipo === "despesa" && c.natureza !== "imposto");
      const receita = ativas.find((c) => c.empresa === empresa && c.tipo === "receita");
      if (despesa) registrar(despesa, mes, hash(`${empresa}|aberta|${mes}`), { vencimento: `${mes}-01` });
      if (receita) registrar(receita, mes, hash(`${empresa}|a-receber|${mes}`), { vencimento: `${mes}-28` });
    }
  }
  return {
    lancamentos,
    salvos: [
      { id: "fechamento", nome: "Fechamento mensal", modelo: "categorias", filtros: filtrosIniciais("categorias", hoje), geradoEm: hoje },
      { id: "tributos", nome: "Tributos pagos no mês", modelo: "impostos", filtros: { ...filtrosIniciais("impostos", hoje), empresa: "plugga" }, geradoEm: hoje },
      { id: "comparativo", nome: "Resultado dos últimos dois meses", modelo: "comparativo", filtros: filtrosIniciais("comparativo", hoje), geradoEm: hoje },
    ],
  };
}
