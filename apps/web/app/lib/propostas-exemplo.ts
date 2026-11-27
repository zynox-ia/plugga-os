import { criarProposta, novaVersao, type CidadeDaProposta, type ClienteParaProposta, type Proposta } from "./propostas.ts";
import { dimensionar, kitSugerido, PREMISSAS_PADRAO, somarDias, type CondicaoDePagamento, type CotacaoDeFornecedor, type EntradasDaProposta } from "./propostas-solar.ts";

/**
 * DADOS DE EXEMPLO do protótipo das Propostas (PLU-315), todos inventados: clientes,
 * projetos, cidades da região Norte com irradiação plausível (média anual de cerca
 * de 4,7 a 5,3 kWh/m²/dia), tarifas, fornecedores e preços não existem em lugar nenhum
 * e não vêm da API. As datas contam a partir de hoje, para o protótipo não envelhecer.
 * Quando o desenho for aprovado, este módulo sai e a tela passa a ler a API.
 */

// A forma do ano: Manaus, Belém e a maior parte da Amazônia têm a chuva de janeiro a abril; Boa Vista, a de junho a agosto.
const FORMA_AMAZONICA = [0.91, 0.89, 0.91, 0.89, 0.93, 0.99, 1.05, 1.14, 1.18, 1.14, 1.03, 0.95];
const FORMA_DE_RORAIMA = [1.12, 1.15, 1.12, 1.0, 0.88, 0.82, 0.85, 0.95, 1.05, 1.08, 1.05, 1.0];
const curva = (media: number, forma: readonly number[]) => forma.map((f) => Math.round(media * f * 100) / 100);

export const CIDADES_DE_EXEMPLO: readonly CidadeDaProposta[] = [
  { id: "manaus", nome: "Manaus", uf: "AM", distribuidora: "Amazonas Energia", tarifa: 0.98, irradiacaoMensal: curva(4.74, FORMA_AMAZONICA) },
  { id: "belem", nome: "Belém", uf: "PA", distribuidora: "Equatorial Pará", tarifa: 0.94, irradiacaoMensal: curva(4.8, FORMA_AMAZONICA) },
  { id: "santarem", nome: "Santarém", uf: "PA", distribuidora: "Equatorial Pará", tarifa: 0.95, irradiacaoMensal: curva(5.0, FORMA_AMAZONICA) },
  { id: "porto-velho", nome: "Porto Velho", uf: "RO", distribuidora: "Energisa Rondônia", tarifa: 1.02, irradiacaoMensal: curva(4.9, FORMA_AMAZONICA) },
  { id: "rio-branco", nome: "Rio Branco", uf: "AC", distribuidora: "Energisa Acre", tarifa: 1.05, irradiacaoMensal: curva(4.8, FORMA_AMAZONICA) },
  { id: "boa-vista", nome: "Boa Vista", uf: "RR", distribuidora: "Roraima Energia", tarifa: 0.89, irradiacaoMensal: curva(5.3, FORMA_DE_RORAIMA) },
  { id: "macapa", nome: "Macapá", uf: "AP", distribuidora: "CEA Equatorial", tarifa: 0.92, irradiacaoMensal: curva(5.0, FORMA_DE_RORAIMA) },
];

export const CLIENTES_DE_EXEMPLO: readonly ClienteParaProposta[] = [
  { id: "cli-boavista", nome: "Mercado Boa Vista Ltda.", projetos: [{ id: "pr-cobertura", nome: "Cobertura do mercado", cidadeId: "manaus", tipoDeTelhado: "Telha metálica", consumoMedioKwh: 3200 }] },
  { id: "cli-aurora", nome: "Clínica Santa Aurora", projetos: [{ id: "pr-clinica", nome: "Clínica — sede", cidadeId: "belem", tipoDeTelhado: "Laje", consumoMedioKwh: 1850 }, { id: "pr-anexo", nome: "Clínica — anexo", cidadeId: "belem", tipoDeTelhado: "Telha cerâmica", consumoMedioKwh: 720 }] },
  { id: "cli-rionegro", nome: "Pousada Rio Negro", projetos: [{ id: "pr-pousada", nome: "Pousada — telhado principal", cidadeId: "manaus", tipoDeTelhado: "Telha cerâmica", consumoMedioKwh: 1400 }] },
  { id: "cli-futuro", nome: "Escola Futuro Verde", projetos: [{ id: "pr-escola", nome: "Escola — bloco A", cidadeId: "porto-velho", tipoDeTelhado: "Fibrocimento", consumoMedioKwh: 2600 }] },
  { id: "cli-almeida", nome: "Residência Almeida", projetos: [{ id: "pr-almeida", nome: "Residência Almeida", cidadeId: "rio-branco", tipoDeTelhado: "Telha cerâmica", consumoMedioKwh: 620 }] },
  { id: "cli-tapajos", nome: "Hotel Tapajós", projetos: [{ id: "pr-hotel", nome: "Hotel — cobertura e estacionamento", cidadeId: "santarem", tipoDeTelhado: "Laje", consumoMedioKwh: 5400 }] },
  { id: "cli-madeira", nome: "Armazém Rio Madeira", projetos: [{ id: "pr-armazem", nome: "Armazém — galpão 2", cidadeId: "porto-velho", tipoDeTelhado: "Telha metálica", consumoMedioKwh: 3900 }] },
  { id: "cli-nogueira", nome: "Residência Nogueira", projetos: [{ id: "pr-nogueira", nome: "Residência Nogueira", cidadeId: "macapa", tipoDeTelhado: "Telha cerâmica", consumoMedioKwh: 480 }] },
  { id: "cli-planalto", nome: "Supermercado Planalto", projetos: [{ id: "pr-super", nome: "Supermercado — loja 1", cidadeId: "boa-vista", tipoDeTelhado: "Telha metálica", consumoMedioKwh: 6800 }] },
];

/** Três cotações de fornecedor: a mais barata muda com o tamanho do kit (o frete pesa nos pequenos; o módulo, nos grandes). */
export const COTACOES_DE_EXEMPLO: readonly CotacaoDeFornecedor[] = [
  { id: "cot-solar-norte", fornecedor: "Solar Norte Distribuidora", prazoDias: 12, frete: 95_000, modulo: 63_000, inversorPorKw: 88_000, estrutura: 14_500, protecao: 142_000 },
  { id: "cot-amazonia", fornecedor: "Amazônia Energia & Cia", prazoDias: 7, frete: 140_000, modulo: 61_500, inversorPorKw: 91_000, estrutura: 15_000, protecao: 136_000 },
  { id: "cot-tapajos", fornecedor: "Tapajós Comercial Solar", prazoDias: 15, frete: 70_000, modulo: 64_500, inversorPorKw: 86_000, estrutura: 13_800, protecao: 150_000 },
];

const FORMA_DO_CONSUMO = [1.02, 1.03, 1.04, 1.02, 0.98, 0.95, 0.93, 0.94, 0.97, 1.0, 1.04, 1.08];

function entradasDe({ projetoId, cotacao, margemBp = 2500, condicao, ajusteDeModulos = 0 }: {
  projetoId: string; cotacao: string; margemBp?: number; condicao?: CondicaoDePagamento; ajusteDeModulos?: number;
}): EntradasDaProposta {
  const projeto = CLIENTES_DE_EXEMPLO.flatMap((c) => c.projetos).find((p) => p.id === projetoId)!;
  const cidade = CIDADES_DE_EXEMPLO.find((c) => c.id === projeto.cidadeId)!;
  const media = cidade.irradiacaoMensal.reduce((s, v) => s + v, 0) / 12;
  const premissas = { ...PREMISSAS_PADRAO, irradiacao: Math.round(media * 100) / 100 };
  const consumoMensalKwh = FORMA_DO_CONSUMO.map((f) => Math.round(projeto.consumoMedioKwh * f));
  const d = dimensionar({ consumoMedioKwh: projeto.consumoMedioKwh, irradiacao: premissas.irradiacao, rendimento: premissas.rendimento, potenciaDoModuloWp: premissas.potenciaDoModuloWp });
  const modulos = d.modulos + ajusteDeModulos;
  return {
    consumoMensalKwh, tarifa: cidade.tarifa, premissas, irradiacaoMensalDaCidade: cidade.irradiacaoMensal,
    kit: kitSugerido({ modulos, inversorKw: d.inversorKw }), cotacoes: COTACOES_DE_EXEMPLO, cotacaoVencedoraId: cotacao,
    maoDeObra: Math.round((modulos * premissas.potenciaDoModuloWp * 600) / 10), margemBp,
    condicao: condicao ?? { tipo: "parcelado", entradaBp: 3000, parcelas: 6 },
  };
}

type Esboco = {
  id: string; n: number; empresa: Proposta["empresa"]; clienteId: string; projetoId: string; cotacao: string; criadaHa: number; por: string;
  estado: Proposta["estado"]; acao: [string, number] | null; margemBp?: number; condicao?: CondicaoDePagamento;
};

/** As propostas de exemplo, da mais recente à mais antiga; as negociadas e a recusada têm duas versões. */
export function propostasDeExemplo(hoje: string): Proposta[] {
  const d = (dias: number) => somarDias(hoje, dias);
  const esbocos: Esboco[] = [
    { id: "pp-31", n: 31, empresa: "waze", clienteId: "cli-boavista", projetoId: "pr-cobertura", cotacao: "cot-amazonia", criadaHa: 9, por: "Rafaela Moura", estado: "negociacao", acao: ["Reunião para ajustar o parcelamento", 2], condicao: { tipo: "financiamento", entradaBp: 2000, parcelas: 48, taxaMensalBp: 149 } },
    { id: "pp-30", n: 30, empresa: "waze", clienteId: "cli-aurora", projetoId: "pr-clinica", cotacao: "cot-solar-norte", criadaHa: 6, por: "Diego Tavares", estado: "enviada", acao: ["Ligar para a responsável pela clínica", 1] },
    { id: "pp-29", n: 29, empresa: "waze", clienteId: "cli-rionegro", projetoId: "pr-pousada", cotacao: "cot-tapajos", criadaHa: 21, por: "Rafaela Moura", estado: "aceita", acao: ["Encaminhar o contrato para assinatura", 0], condicao: { tipo: "avista", descontoBp: 400 } },
    { id: "pp-28", n: 28, empresa: "waze", clienteId: "cli-futuro", projetoId: "pr-escola", cotacao: "cot-amazonia", criadaHa: 2, por: "Diego Tavares", estado: "rascunho", acao: ["Conferir o preço do inversor com o fornecedor", 0] },
    { id: "pp-27", n: 27, empresa: "waze", clienteId: "cli-almeida", projetoId: "pr-almeida", cotacao: "cot-tapajos", criadaHa: 12, por: "Rafaela Moura", estado: "enviada", acao: ["Enviar a simulação de financiamento", -1], margemBp: 2800, condicao: { tipo: "financiamento", entradaBp: 1000, parcelas: 60, taxaMensalBp: 159 } },
    { id: "pp-26", n: 26, empresa: "waze", clienteId: "cli-tapajos", projetoId: "pr-hotel", cotacao: "cot-amazonia", criadaHa: 34, por: "Diego Tavares", estado: "recusada", acao: null, margemBp: 2200 },
    { id: "pp-25", n: 25, empresa: "plugga", clienteId: "cli-madeira", projetoId: "pr-armazem", cotacao: "cot-solar-norte", criadaHa: 15, por: "Rafaela Moura", estado: "negociacao", acao: ["Revisar a proposta com o financeiro do cliente", 4] },
    { id: "pp-24", n: 24, empresa: "waze", clienteId: "cli-nogueira", projetoId: "pr-nogueira", cotacao: "cot-tapajos", criadaHa: 1, por: "Diego Tavares", estado: "rascunho", acao: ["Enviar ao cliente depois da visita técnica", 3], condicao: { tipo: "avista", descontoBp: 300 } },
    { id: "pp-23", n: 23, empresa: "waze", clienteId: "cli-planalto", projetoId: "pr-super", cotacao: "cot-amazonia", criadaHa: 5, por: "Rafaela Moura", estado: "enviada", acao: ["Agendar a apresentação com a diretoria", 5] },
  ];
  return esbocos.map((e) => {
    const cliente = CLIENTES_DE_EXEMPLO.find((c) => c.id === e.clienteId)!;
    const projeto = cliente.projetos.find((p) => p.id === e.projetoId)!;
    const cidade = CIDADES_DE_EXEMPLO.find((c) => c.id === projeto.cidadeId)!;
    const base = { projetoId: e.projetoId, cotacao: e.cotacao, ...(e.margemBp ? { margemBp: e.margemBp } : {}), ...(e.condicao ? { condicao: e.condicao } : {}) };
    const criada = d(-e.criadaHa);
    const comVersaoAnterior = e.estado === "negociacao" || e.estado === "recusada";
    // A primeira versão sempre nasce rascunho; o histórico conta o resto até o estado de hoje.
    let p = criarProposta({
      id: e.id, codigo: `PROP-${String(e.n).padStart(4, "0")}`, empresa: e.empresa, cliente: { id: cliente.id, nome: cliente.nome }, projeto: projeto.nome, projetoId: projeto.id, cidade: `${cidade.nome}/${cidade.uf}`, cidadeId: cidade.id, distribuidora: cidade.distribuidora, tipoDeTelhado: projeto.tipoDeTelhado,
      entradas: entradasDe({ ...base, ajusteDeModulos: comVersaoAnterior ? -2 : 0 }), validadeDias: 15, em: criada, por: e.por,
    });
    const passou = (estado: Proposta["estado"], em: string, nota?: string) => { p = { ...p, estado, historico: [...p.historico, { em, estado, por: e.por, ...(nota ? { nota } : {}) }] }; };
    if (e.estado !== "rascunho") passou("enviada", somarDias(criada, 1));
    if (comVersaoAnterior) {
      p = novaVersao(p, { entradas: entradasDe(base), validadeDias: 15, em: somarDias(criada, 3), por: e.por, nota: e.estado === "recusada" ? "Ajuste de módulos e de preço a pedido do cliente" : "Cliente pediu mais geração e outro parcelamento" });
      if (e.estado === "recusada") passou("recusada", somarDias(criada, 8), "Escolheu outro fornecedor, com preço menor");
    }
    if (e.estado === "aceita") passou("aceita", somarDias(criada, 6), "Aceite por e-mail");
    return { ...p, proximaAcao: e.acao ? { descricao: e.acao[0], em: d(e.acao[1]) } : null };
  });
}
