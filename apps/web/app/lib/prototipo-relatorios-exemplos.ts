import { filtrosIniciais, type Lancamento, type RelatorioSalvo } from "./prototipo-relatorios.ts";
import { periodoDoAtalho } from "./relatorios-do-financeiro.ts";

export function dadosDosRelatorios(hoje: string): { lancamentos: Lancamento[]; salvos: RelatorioSalvo[] } {
  const atual = hoje.slice(0, 7);
  const anterior = periodoDoAtalho("anterior", hoje).de.slice(0, 7);
  const lancamentos: Lancamento[] = [];
  for (const mes of [anterior, atual]) {
    const mesAtual = mes === atual;
    const registrar = (descricao: string, grupo: string, categoria: string, valor: number, dia: string, detalhes: Partial<Lancamento> = {}) => {
      const realizado = `${mes}-${dia}`;
      lancamentos.push({
        id: `FIN-${1041 + lancamentos.length}`, descricao, grupo, categoria, valor,
        empresa: "Plugga", tipo: "saida", realizado, vencimento: `${mes}-25`,
        competencia: `${mes}-01`, conta: "Conta operacional", ...detalhes,
      });
    };
    registrar("Parcela de instalação", "Receitas operacionais", "Instalação solar", mesAtual ? 5_840_000 : 4_320_000, "06", { tipo: "entrada", cliente: "Condomínio Alameda", projeto: "Usina Alameda" });
    registrar("Mensalidade de manutenção", "Receitas operacionais", "Manutenção", 2_160_000, "11", { tipo: "entrada", cliente: "Grupo Horizonte", projeto: "Operação Horizonte", empresa: "Waze Energia" });
    registrar("Projeto executivo", "Receitas operacionais", "Serviços técnicos", 1_432_000, "17", { tipo: "entrada", cliente: "Parque do Norte", projeto: "Usina Alameda" });
    registrar("Rendimento de conta", "Receitas financeiras", "Rendimentos", 85_600, "22", { tipo: "entrada", conta: "Conta de reserva" });
    registrar("Guia ICMS · Operações próprias", "Impostos", "ICMS", mesAtual ? 1_248_000 : 910_000, "09", { fornecedor: "Secretaria da Fazenda" });
    registrar("Guia ISS · Instalação", "Impostos", "ISS", 384_000, "10", { fornecedor: "Prefeitura de Manaus", projeto: "Usina Alameda" });
    registrar("Guia ISS · Manutenção", "Impostos", "ISS", 216_000, "18", { fornecedor: "Prefeitura de Manaus", projeto: "Operação Horizonte", empresa: "Waze Energia" });
    registrar("DARF · PIS e COFINS", "Impostos", "PIS e COFINS", 483_000, "20", { fornecedor: "Receita Federal" });
    registrar("Módulos fotovoltaicos", "Operação", "Materiais", mesAtual ? 1_820_000 : 2_053_000, "12", { fornecedor: "Aurora Equipamentos", projeto: "Usina Alameda" });
    registrar("Frete de equipamentos", "Operação", "Logística", 324_000, "15", { fornecedor: "Via Norte Logística", projeto: "Usina Alameda" });
    registrar("Serviços contábeis", "Administrativo", "Contabilidade", 445_000, "08", { fornecedor: "Prisma Contabilidade", empresa: "Waze Energia" });
    registrar("Licenças mensais", "Administrativo", "Software", 284_500, "14", { fornecedor: "Nuvem Sistemas" });
    registrar("Saldo de comissionamento", "Operação", "Serviços técnicos", 510_000, "01", { realizado: undefined, conta: undefined, vencimento: `${mes}-01`, fornecedor: "Aurora Equipamentos", projeto: "Usina Alameda" });
    registrar("Parcela de entrega", "Receitas operacionais", "Instalação solar", 1_340_000, "01", { tipo: "entrada", realizado: undefined, conta: undefined, vencimento: `${mes}-28`, cliente: "Condomínio Alameda", projeto: "Usina Alameda" });
  }
  return {
    lancamentos,
    salvos: [
      { id: "fechamento", nome: "Fechamento mensal", modelo: "categorias", filtros: filtrosIniciais("categorias", hoje), geradoEm: hoje },
      { id: "tributos", nome: "Tributos pagos no mês", modelo: "impostos", filtros: { ...filtrosIniciais("impostos", hoje), empresa: "Plugga" }, geradoEm: hoje },
    ],
  };
}
