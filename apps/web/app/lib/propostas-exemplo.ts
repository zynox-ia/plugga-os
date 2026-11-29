import { criarProposta, etapaPorEstado, mudarEstado, novaVersao, type CidadeDaProposta, type LeadParaProposta, type Proposta } from "./propostas.ts";
import { consumoDasContas, contaNova, trocarFases, type ContaDeEnergia, type FasesDaConta, type TipoDeInstalacao } from "./propostas-contas.ts";
import { dimensionar, kitSugerido, PREMISSAS_PADRAO, somarDias, type CondicaoDePagamento, type CotacaoDeFornecedor, type EntradasDaProposta } from "./propostas-solar.ts";
import { itensComMargemTotal } from "./propostas-preco.ts";
import { SIMULTANEIDADE_PADRAO } from "./propostas-premissas.ts";

/**
 * DADOS DE EXEMPLO do protótipo das Propostas (PLU-315), todos inventados: leads, contas de
 * energia, cidades da região Norte com irradiação plausível (média anual de cerca de 4,7 a
 * 5,3 kWh/m²/dia), tarifas, Fio B, fornecedores e preços não existem em lugar nenhum e não
 * vêm da API. As datas contam a partir de hoje, para o protótipo não envelhecer. Quando o
 * desenho for aprovado, este módulo sai e a tela passa a ler a API e o CRM.
 */

// A forma do ano: Manaus, Belém e a maior parte da Amazônia têm a chuva de janeiro a abril; Boa Vista, a de junho a agosto.
const FORMA_AMAZONICA = [0.91, 0.89, 0.91, 0.89, 0.93, 0.99, 1.05, 1.14, 1.18, 1.14, 1.03, 0.95];
const FORMA_DE_RORAIMA = [1.12, 1.15, 1.12, 1.0, 0.88, 0.82, 0.85, 0.95, 1.05, 1.08, 1.05, 1.0];
const curva = (media: number, forma: readonly number[]) => forma.map((f) => Math.round(media * f * 100) / 100);

export const CIDADES_DE_EXEMPLO: readonly CidadeDaProposta[] = [
  { id: "manaus", nome: "Manaus", uf: "AM", distribuidora: "Amazonas Energia", tarifa: 0.98, fioB: 0.31, irradiacaoMensal: curva(4.74, FORMA_AMAZONICA) },
  { id: "belem", nome: "Belém", uf: "PA", distribuidora: "Equatorial Pará", tarifa: 0.94, fioB: 0.29, irradiacaoMensal: curva(4.8, FORMA_AMAZONICA) },
  { id: "santarem", nome: "Santarém", uf: "PA", distribuidora: "Equatorial Pará", tarifa: 0.95, fioB: 0.29, irradiacaoMensal: curva(5.0, FORMA_AMAZONICA) },
  { id: "porto-velho", nome: "Porto Velho", uf: "RO", distribuidora: "Energisa Rondônia", tarifa: 1.02, fioB: 0.33, irradiacaoMensal: curva(4.9, FORMA_AMAZONICA) },
  { id: "rio-branco", nome: "Rio Branco", uf: "AC", distribuidora: "Energisa Acre", tarifa: 1.05, fioB: 0.34, irradiacaoMensal: curva(4.8, FORMA_AMAZONICA) },
  { id: "boa-vista", nome: "Boa Vista", uf: "RR", distribuidora: "Roraima Energia", tarifa: 0.89, fioB: 0.27, irradiacaoMensal: curva(5.3, FORMA_DE_RORAIMA) },
  { id: "macapa", nome: "Macapá", uf: "AP", distribuidora: "CEA Equatorial", tarifa: 0.92, fioB: 0.28, irradiacaoMensal: curva(5.0, FORMA_DE_RORAIMA) },
];

const FORMA_DO_CONSUMO = [1.02, 1.03, 1.04, 1.02, 0.98, 0.95, 0.93, 0.94, 0.97, 1.0, 1.04, 1.08];

/** Uma conta do lead: a distribuidora, a tarifa e o Fio B vêm da cidade; o consumo vai mês a mês, no desenho do ano. */
function conta(cidadeId: string, id: string, nome: string, consumoMedioKwh: number, fases: FasesDaConta, creditoPct = 100): ContaDeEnergia {
  const cidade = CIDADES_DE_EXEMPLO.find((c) => c.id === cidadeId)!;
  const base = trocarFases(contaNova({ id, nome, distribuidora: cidade.distribuidora, tarifa: cidade.tarifa, fioB: cidade.fioB }), fases);
  return { ...base, creditoPct, consumoMedioKwh, modoDeConsumo: "meses", consumoMeses: FORMA_DO_CONSUMO.map((f) => Math.round(consumoMedioKwh * f)), outrasCobrancas: 1_850 };
}

type EsbocoDeLead = { id: string; nome: string; empresa: LeadParaProposta["empresa"]; projeto: string; cidadeId: string; tipoDeInstalacao: TipoDeInstalacao; tipoDeTelhado: string; contas: ContaDeEnergia[]; etapa?: LeadParaProposta["etapa"] };

const ESBOCOS_DE_LEADS: readonly EsbocoDeLead[] = [
  { id: "lead-boavista", nome: "Mercado Boa Vista Ltda.", empresa: "waze", projeto: "Cobertura do mercado", cidadeId: "manaus", tipoDeInstalacao: "comercial", tipoDeTelhado: "Telha metálica", contas: [conta("manaus", "c-bv1", "Loja", 2400, "tri", 75), conta("manaus", "c-bv2", "Câmara fria", 800, "tri", 25)] },
  { id: "lead-aurora", nome: "Clínica Santa Aurora", empresa: "waze", projeto: "Clínica — sede", cidadeId: "belem", tipoDeInstalacao: "comercial", tipoDeTelhado: "Laje", contas: [conta("belem", "c-au1", "Sede", 1850, "tri")] },
  { id: "lead-rionegro", nome: "Pousada Rio Negro", empresa: "waze", projeto: "Pousada — telhado principal", cidadeId: "manaus", tipoDeInstalacao: "comercial", tipoDeTelhado: "Telha cerâmica", contas: [conta("manaus", "c-rn1", "Recepção e quartos", 1400, "tri")] },
  { id: "lead-futuro", nome: "Escola Futuro Verde", empresa: "waze", projeto: "Escola — bloco A", cidadeId: "porto-velho", tipoDeInstalacao: "comercial", tipoDeTelhado: "Fibrocimento", contas: [conta("porto-velho", "c-fv1", "Bloco A", 1700, "tri", 65), conta("porto-velho", "c-fv2", "Quadra", 900, "bi", 35)] },
  { id: "lead-almeida", nome: "Residência Almeida", empresa: "waze", projeto: "Residência Almeida", cidadeId: "rio-branco", tipoDeInstalacao: "residencial", tipoDeTelhado: "Telha cerâmica", contas: [conta("rio-branco", "c-al1", "Casa", 620, "bi")] },
  { id: "lead-tapajos", nome: "Hotel Tapajós", empresa: "waze", projeto: "Hotel — cobertura e estacionamento", cidadeId: "santarem", tipoDeInstalacao: "comercial", tipoDeTelhado: "Laje", contas: [conta("santarem", "c-ta1", "Hotel", 5400, "tri")] },
  { id: "lead-madeira", nome: "Armazém Rio Madeira", empresa: "plugga", projeto: "Armazém — galpão 2", cidadeId: "porto-velho", tipoDeInstalacao: "industrial", tipoDeTelhado: "Telha metálica", contas: [conta("porto-velho", "c-rm1", "Galpão 2", 3900, "tri")] },
  { id: "lead-nogueira", nome: "Residência Nogueira", empresa: "waze", projeto: "Residência Nogueira", cidadeId: "macapa", tipoDeInstalacao: "residencial", tipoDeTelhado: "Telha cerâmica", contas: [conta("macapa", "c-no1", "Casa", 480, "mono")] },
  { id: "lead-planalto", nome: "Supermercado Planalto", empresa: "waze", projeto: "Supermercado — loja 1", cidadeId: "boa-vista", tipoDeInstalacao: "comercial", tipoDeTelhado: "Telha metálica", contas: [conta("boa-vista", "c-pl1", "Loja 1", 6800, "tri")] },
  // Leads ainda sem proposta, para escolher na Nova proposta.
  { id: "lead-padaria", nome: "Padaria Pão Dourado", empresa: "waze", projeto: "Padaria — loja", cidadeId: "manaus", tipoDeInstalacao: "comercial", tipoDeTelhado: "Telha metálica", etapa: "qualificacao", contas: [conta("manaus", "c-pd1", "Loja", 1250, "tri")] },
  { id: "lead-chacara", nome: "Chácara Boa Esperança", empresa: "waze", projeto: "Chácara — casa e irrigação", cidadeId: "santarem", tipoDeInstalacao: "rural", tipoDeTelhado: "Solo", etapa: "qualificacao", contas: [conta("santarem", "c-ch1", "Casa", 540, "bi", 60), conta("santarem", "c-ch2", "Bomba de irrigação", 760, "tri", 40)] },
];

/** Os leads que a Nova proposta oferece: os com proposta têm a etapa que o estado dela pede; os outros, a Qualificação. */
export function leadsDeExemplo(propostas: readonly Proposta[]): LeadParaProposta[] {
  return ESBOCOS_DE_LEADS.map(({ etapa, ...l }) => ({ ...l, etapa: propostas.find((p) => p.lead.id === l.id)?.lead.etapa ?? etapa ?? "qualificacao" }));
}

/** Três cotações de fornecedor: a mais barata muda com o tamanho do kit (o frete pesa nos pequenos; o módulo, nos grandes). */
export const COTACOES_DE_EXEMPLO: readonly CotacaoDeFornecedor[] = [
  { id: "cot-solar-norte", fornecedor: "Solar Norte Distribuidora", prazoDias: 12, frete: 95_000, modulo: 63_000, inversorPorKw: 88_000, estrutura: 14_500, protecao: 142_000 },
  { id: "cot-amazonia", fornecedor: "Amazônia Energia & Cia", prazoDias: 7, frete: 140_000, modulo: 61_500, inversorPorKw: 91_000, estrutura: 15_000, protecao: 136_000 },
  { id: "cot-tapajos", fornecedor: "Tapajós Comercial Solar", prazoDias: 15, frete: 70_000, modulo: 64_500, inversorPorKw: 86_000, estrutura: 13_800, protecao: 150_000 },
];

function entradasDe({ leadId, cotacao, margemBp = 2500, condicao, ajusteDeModulos = 0 }: {
  leadId: string; cotacao: string; margemBp?: number; condicao?: CondicaoDePagamento; ajusteDeModulos?: number;
}): EntradasDaProposta {
  const lead = ESBOCOS_DE_LEADS.find((l) => l.id === leadId)!;
  const cidade = CIDADES_DE_EXEMPLO.find((c) => c.id === lead.cidadeId)!;
  const media = cidade.irradiacaoMensal.reduce((s, v) => s + v, 0) / 12;
  const consumoMensalKwh = consumoDasContas(lead.contas);
  const premissas = { ...PREMISSAS_PADRAO, irradiacao: Math.round(media * 100) / 100, simultaneidade: SIMULTANEIDADE_PADRAO[lead.tipoDeInstalacao] };
  const d = dimensionar({ consumoMedioKwh: consumoMensalKwh.reduce((s, v) => s + v, 0) / 12, irradiacao: premissas.irradiacao, rendimento: 1 - premissas.perdas, potenciaDoModuloWp: premissas.potenciaDoModuloWp });
  const modulos = d.modulos + ajusteDeModulos;
  return {
    contas: lead.contas, tipoDeInstalacao: lead.tipoDeInstalacao, premissas, irradiacaoMensalDaCidade: cidade.irradiacaoMensal,
    kit: kitSugerido({ modulos, inversorKw: d.inversorKw, inversores: d.inversores }), cotacoes: COTACOES_DE_EXEMPLO, cotacaoVencedoraId: cotacao,
    maoDeObra: Math.round((modulos * premissas.potenciaDoModuloWp * 600) / 10), itensDePreco: itensComMargemTotal(margemBp),
    condicao: condicao ?? { tipo: "parcelado", entradaBp: 3000, parcelas: 6 },
  };
}

type Esboco = {
  id: string; n: number; leadId: string; cotacao: string; criadaHa: number; por: string;
  estado: Proposta["estado"]; acao: [string, number] | null; margemBp?: number; condicao?: CondicaoDePagamento;
};

/** As propostas de exemplo, da mais recente à mais antiga; as negociadas e a recusada têm duas versões. */
export function propostasDeExemplo(hoje: string): Proposta[] {
  const d = (dias: number) => somarDias(hoje, dias);
  const esbocos: Esboco[] = [
    { id: "pp-31", n: 31, leadId: "lead-boavista", cotacao: "cot-amazonia", criadaHa: 9, por: "Rafaela Moura", estado: "negociacao", acao: ["Reunião para ajustar o parcelamento", 2], condicao: { tipo: "financiamento", entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 } },
    { id: "pp-30", n: 30, leadId: "lead-aurora", cotacao: "cot-solar-norte", criadaHa: 6, por: "Diego Tavares", estado: "enviada", acao: ["Ligar para a responsável pela clínica", 1] },
    { id: "pp-29", n: 29, leadId: "lead-rionegro", cotacao: "cot-tapajos", criadaHa: 21, por: "Rafaela Moura", estado: "aceita", acao: ["Encaminhar o contrato para assinatura", 0], condicao: { tipo: "avista", descontoBp: 400 } },
    { id: "pp-28", n: 28, leadId: "lead-futuro", cotacao: "cot-amazonia", criadaHa: 2, por: "Diego Tavares", estado: "rascunho", acao: ["Conferir o preço do inversor com o fornecedor", 0] },
    { id: "pp-27", n: 27, leadId: "lead-almeida", cotacao: "cot-tapajos", criadaHa: 12, por: "Rafaela Moura", estado: "enviada", acao: ["Enviar a simulação de financiamento", -1], margemBp: 2800, condicao: { tipo: "financiamento", entradaBp: 1000, parcelas: 60, taxaMensalBp: 159 } },
    { id: "pp-26", n: 26, leadId: "lead-tapajos", cotacao: "cot-amazonia", criadaHa: 34, por: "Diego Tavares", estado: "recusada", acao: null, margemBp: 2200 },
    { id: "pp-25", n: 25, leadId: "lead-madeira", cotacao: "cot-solar-norte", criadaHa: 15, por: "Rafaela Moura", estado: "negociacao", acao: ["Revisar a proposta com o financeiro do cliente", 4] },
    { id: "pp-24", n: 24, leadId: "lead-nogueira", cotacao: "cot-tapajos", criadaHa: 1, por: "Diego Tavares", estado: "rascunho", acao: ["Enviar ao cliente depois da visita técnica", 3], condicao: { tipo: "avista", descontoBp: 300 } },
    { id: "pp-23", n: 23, leadId: "lead-planalto", cotacao: "cot-amazonia", criadaHa: 5, por: "Rafaela Moura", estado: "enviada", acao: ["Agendar a apresentação com a diretoria", 5] },
  ];
  return esbocos.map((e) => {
    const lead = ESBOCOS_DE_LEADS.find((l) => l.id === e.leadId)!;
    const cidade = CIDADES_DE_EXEMPLO.find((c) => c.id === lead.cidadeId)!;
    const base = { leadId: e.leadId, cotacao: e.cotacao, ...(e.margemBp ? { margemBp: e.margemBp } : {}), ...(e.condicao ? { condicao: e.condicao } : {}) };
    const criada = d(-e.criadaHa);
    const comVersaoAnterior = e.estado === "negociacao" || e.estado === "recusada";
    // A primeira versão sempre nasce rascunho; o histórico conta o resto até o estado de hoje.
    let p = criarProposta({
      id: e.id, codigo: `PROP-${String(e.n).padStart(4, "0")}`, empresa: lead.empresa, lead: { id: lead.id, nome: lead.nome, etapa: etapaPorEstado("rascunho") }, projeto: lead.projeto, tipoDeInstalacao: lead.tipoDeInstalacao,
      cidade: `${cidade.nome}/${cidade.uf}`, cidadeId: cidade.id, distribuidora: cidade.distribuidora, tipoDeTelhado: lead.tipoDeTelhado,
      entradas: entradasDe({ ...base, ajusteDeModulos: comVersaoAnterior ? -2 : 0 }), validadeDias: 15, em: criada, por: e.por,
    });
    if (e.estado !== "rascunho") p = mudarEstado(p, "enviada", { em: somarDias(criada, 1), por: e.por });
    if (comVersaoAnterior) {
      p = novaVersao(p, { entradas: entradasDe(base), validadeDias: 15, em: somarDias(criada, 3), por: e.por, nota: e.estado === "recusada" ? "Ajuste de módulos e de preço a pedido do cliente" : "Cliente pediu mais geração e outro parcelamento" });
      if (e.estado === "recusada") p = mudarEstado(p, "recusada", { em: somarDias(criada, 8), por: e.por, nota: "Escolheu outro fornecedor, com preço menor" });
    }
    if (e.estado === "aceita") p = mudarEstado(p, "aceita", { em: somarDias(criada, 6), por: e.por, nota: "Aceite por e-mail" });
    return { ...p, proximaAcao: e.acao ? { descricao: e.acao[0], em: d(e.acao[1]) } : null };
  });
}
