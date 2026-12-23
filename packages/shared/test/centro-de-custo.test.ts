import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO,
  classeETipoDoProjeto,
  compraDoProjetoSchema,
  entradaDoProjetoSchema,
  grupoDaSaidaPelaNatureza,
  gruposDaSaida,
  listarProjetosDoCentroQuerySchema,
  listarProjetosDoCentroRespostaSchema,
  materialDoProjetoSchema,
  projetoDoCentroRespostaSchema,
  projetoDoCentroResumoSchema,
  rotulosDoGrupoDaSaida,
  saidaDoProjetoSchema,
} from "../dist/centro-de-custo.js";
import { naturezasDeCategoria } from "../dist/financeiro.js";
import { tiposDeObra } from "../dist/obras.js";

const ID = "6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const OUTRO = "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const ZERO = "0.00";

const resumo = {
  recebido: "150000.00",
  aReceber: "50000.00",
  pago: "80000.00",
  aPagar: "20000.00",
  material: "12345.68",
  gasto: "92345.68",
  resultado: "57654.32",
  resultadoPrevisto: "87654.32",
  comprometido: "112345.68",
  orcamentoConsumido: { percentual: 94, estourou: false },
};
const projeto = {
  id: ID,
  nome: "Usina Solar Clínica Vida Plena",
  empresa: "plugga",
  cliente: { id: OUTRO, nome: "Clínica Vida Plena" },
  classe: "fisico",
  tipo: "Energia solar",
  situacao: "em_andamento",
  responsavel: { id: OUTRO, nome: "Marcos Ribeiro" },
  inicio: "2026-08-03",
  orcamento: "120000.00",
  resumo,
  contagens: { entradas: 2, saidas: 5, material: 3, compras: 1 },
};
const entrada = { id: ID, codigo: "CR-0001", descricao: "Sinal", vencimento: "2026-09-01", recebidaEm: "2026-09-02", situacao: "recebida", valor: "50000.00", cobrado: "50000.00", observacao: null };
const saida = {
  id: ID,
  codigo: "CP-0001",
  descricao: "Módulos",
  favorecido: "Solar Distribuidora",
  grupo: "material",
  categoria: { id: OUTRO, codigo: "2.01.01", nome: "Material elétrico" },
  vencimento: "2026-09-10",
  pagaEm: null,
  situacao: "a_pagar",
  valor: "8000.00",
  origem: { tipo: "pedido_de_compra", codigo: "PC-0007" },
  observacao: null,
  notaId: null,
};
const material = { id: ID, item: "EST-0003", nome: "Cabo 6 mm", quantidade: "120.500", unidade: "m", custoUnitario: "3.4567", valor: "416.50", data: "2026-10-05", registradaPor: "Ana Paula", itemId: ID, categoria: "Material elétrico", disponivel: "1250.000", minimo: "20", situacaoDoEstoque: "normal" as const, custoMedioDoItem: "3.5" };
const compra = { id: ID, codigo: "PC-0007", titulo: "Módulos fotovoltaicos", fornecedor: "Solar Distribuidora", etapa: "pagamento", valor: "8000.00", custo: { tipo: "conta", codigo: "CP-0001" } };

describe("lista do Centro de custo (PLU-362)", () => {
  it("a query aceita os quatro filtros e nenhum outro", () => {
    assert.deepEqual(listarProjetosDoCentroQuerySchema.parse({}), {});
    assert.deepEqual(listarProjetosDoCentroQuerySchema.parse({ empresa: "waze", clienteId: ID, situacao: "concluido", busca: "  CP-0412 " }), {
      empresa: "waze",
      clienteId: ID,
      situacao: "concluido",
      busca: "CP-0412",
    });
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ empresa: "outra" }).success, false);
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ clienteId: "x" }).success, false);
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ situacao: "atrasado" }).success, false);
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ inativos: "incluir" }).success, false);
  });

  it("a busca tem teto de 120 letras e a lista, de 300 projetos", () => {
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ busca: "a".repeat(120) }).success, true);
    assert.equal(listarProjetosDoCentroQuerySchema.safeParse({ busca: "a".repeat(121) }).success, false);
    assert.equal(LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO, 300);
  });

  it("o projeto da lista leva cabeçalho, resumo em decimal e contagens", () => {
    assert.equal(projetoDoCentroResumoSchema.safeParse(projeto).success, true);
  });

  it("o projeto interno não tem cliente, e o sem orçamento nem inicio nem responsável", () => {
    const interno = { ...projeto, cliente: null, classe: "servico", tipo: "Interno", responsavel: null, inicio: null, orcamento: null, resumo: { ...resumo, orcamentoConsumido: null } };
    assert.equal(projetoDoCentroResumoSchema.safeParse(interno).success, true);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, cliente: undefined }).success, false);
  });

  it("dinheiro é string decimal: número, vírgula e mais de 2 casas são recusados", () => {
    for (const recebido of [150000, "150000,00", "150000.001", "-1.00", "R$ 1,00", ""]) {
      assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: { ...resumo, recebido } }).success, false, String(recebido));
    }
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, orcamento: 120000 }).success, false);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, orcamento: "120000.5" }).success, true);
  });

  it("o resultado pode ser negativo; o gasto não", () => {
    const no_vermelho = { ...resumo, resultado: "-12345.67", resultadoPrevisto: "-100.00" };
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: no_vermelho }).success, true);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: { ...resumo, resultado: "1" } }).success, false);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: { ...resumo, gasto: "-1.00" } }).success, false);
  });

  it("o percentual consumido é inteiro e passa de 100 no estouro", () => {
    const estourado = { ...resumo, orcamentoConsumido: { percentual: 135, estourou: true } };
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: estourado }).success, true);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, resumo: { ...resumo, orcamentoConsumido: { percentual: 94.5, estourou: false } } }).success, false);
  });

  it("situação, classe e empresa fora da lista são recusadas", () => {
    for (const mudanca of [{ situacao: "atrasado" }, { classe: "obra" }, { empresa: "outra" }]) {
      assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, ...mudanca }).success, false, JSON.stringify(mudanca));
    }
  });

  it("as contagens não são negativas nem quebradas", () => {
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, contagens: { ...projeto.contagens, saidas: -1 } }).success, false);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, contagens: { ...projeto.contagens, material: 1.5 } }).success, false);
    assert.equal(projetoDoCentroResumoSchema.safeParse({ ...projeto, contagens: { entradas: 0, saidas: 0, material: 0 } }).success, false);
  });

  it("a resposta da lista leva hoje, itens, total, totais e clientes", () => {
    const resposta = {
      hoje: "2026-11-29",
      itens: [projeto],
      total: 1,
      totais: { recebido: "150000.00", aReceber: "50000.00", gasto: "92345.68", aPagar: "20000.00", resultado: "57654.32", acimaDoOrcamento: 0 },
      clientes: [{ id: OUTRO, nome: "Clínica Vida Plena" }],
    };
    assert.equal(listarProjetosDoCentroRespostaSchema.safeParse(resposta).success, true);
    assert.equal(listarProjetosDoCentroRespostaSchema.safeParse({ ...resposta, itens: [], total: 0, clientes: [], totais: { ...resposta.totais, recebido: ZERO } }).success, true);
    assert.equal(listarProjetosDoCentroRespostaSchema.safeParse({ ...resposta, hoje: "2026-02-30" }).success, false);
    assert.equal(listarProjetosDoCentroRespostaSchema.safeParse({ ...resposta, total: -1 }).success, false);
    const { clientes, ...semClientes } = resposta;
    assert.ok(clientes.length);
    assert.equal(listarProjetosDoCentroRespostaSchema.safeParse(semClientes).success, false);
  });
});

describe("detalhe do projeto (PLU-362)", () => {
  it("a entrada: situação e valor decimal", () => {
    assert.equal(entradaDoProjetoSchema.safeParse(entrada).success, true);
    assert.equal(entradaDoProjetoSchema.safeParse({ ...entrada, recebidaEm: null, situacao: "a_receber" }).success, true);
    assert.equal(entradaDoProjetoSchema.safeParse({ ...entrada, situacao: "cancelada" }).success, true);
    assert.equal(entradaDoProjetoSchema.safeParse({ ...entrada, situacao: "paga" }).success, false);
    assert.equal(entradaDoProjetoSchema.safeParse({ ...entrada, valor: 50000 }).success, false);
    assert.equal(entradaDoProjetoSchema.safeParse({ ...entrada, cobrado: undefined }).success, false);
  });

  it("a saída: grupo válido, inclusive 'outras' e 'a classificar', categoria nula e origem", () => {
    assert.equal(saidaDoProjetoSchema.safeParse(saida).success, true);
    for (const grupo of gruposDaSaida) assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, grupo }).success, true, grupo);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, grupo: "a_classificar", categoria: null, origem: { tipo: "avulsa" } }).success, true);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, grupo: "outras", categoria: { id: OUTRO, codigo: "3.09", nome: "Diversos" } }).success, true);
    // A nota fiscal viva da conta: o id, ou nulo sem nota (o campo é obrigatório).
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, notaId: ID }).success, true);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, notaId: "nota" }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, notaId: undefined }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, grupo: "frete" }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, grupo: "" }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, situacao: "recebida" }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, origem: { tipo: "pedido_de_compra" } }).success, false);
    assert.equal(saidaDoProjetoSchema.safeParse({ ...saida, origem: { tipo: "agente" } }).success, false);
  });

  it("o grupo vem da natureza da categoria (D3), e todo grupo tem rótulo", () => {
    assert.equal(grupoDaSaidaPelaNatureza("material"), "material");
    assert.equal(grupoDaSaidaPelaNatureza("pessoal"), "mao_de_obra");
    assert.equal(grupoDaSaidaPelaNatureza("servico"), "servicos");
    assert.equal(grupoDaSaidaPelaNatureza("locacao"), "locacao");
    assert.equal(grupoDaSaidaPelaNatureza("aluguel"), "locacao");
    assert.equal(grupoDaSaidaPelaNatureza("imposto"), "impostos");
    assert.equal(grupoDaSaidaPelaNatureza("tarifa"), "impostos");
    assert.equal(grupoDaSaidaPelaNatureza("telecom"), "outras");
    assert.equal(grupoDaSaidaPelaNatureza("outros"), "outras");
    assert.equal(grupoDaSaidaPelaNatureza(null), "a_classificar");
    for (const natureza of naturezasDeCategoria) assert.ok(gruposDaSaida.includes(grupoDaSaidaPelaNatureza(natureza)), natureza);
    for (const grupo of gruposDaSaida) assert.ok(rotulosDoGrupoDaSaida[grupo], grupo);
    assert.equal(rotulosDoGrupoDaSaida.a_classificar, "A classificar");
  });

  it("o tipo da obra dá a classe e o tipo da tela (D2), e o interno é serviço", () => {
    for (const tipo of tiposDeObra) assert.ok(classeETipoDoProjeto[tipo].tipo, tipo);
    assert.deepEqual(classeETipoDoProjeto.obra_solar, { classe: "fisico", tipo: "Energia solar" });
    assert.deepEqual(classeETipoDoProjeto.projeto, { classe: "fisico", tipo: "Projeto" });
    assert.deepEqual(classeETipoDoProjeto.manutencao, { classe: "servico", tipo: "Operação e manutenção" });
    assert.deepEqual(classeETipoDoProjeto.gestao_de_energia, { classe: "servico", tipo: "Gestão de energia" });
    assert.deepEqual(classeETipoDoProjeto.interno, { classe: "servico", tipo: "Interno" });
  });

  it("o material: quantidade com 3 casas, custo com 4 e o valor já em centavos", () => {
    assert.equal(materialDoProjetoSchema.safeParse(material).success, true);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, custoUnitario: "0", quantidade: "1", valor: "0.00", registradaPor: null }).success, true);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, quantidade: "1.0005" }).success, false);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, custoUnitario: "3.45678" }).success, false);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, valor: "416.505" }).success, false);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, quantidade: 120 }).success, false);
    // O custo médio do item agora: até 4 casas, ou nulo se o item nunca teve custo.
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, custoMedioDoItem: null }).success, true);
    assert.equal(materialDoProjetoSchema.safeParse({ ...material, custoMedioDoItem: "3.45678" }).success, false);
  });

  it("a compra: uma das 7 etapas e o custo em conta, estoque ou ainda sem conta", () => {
    assert.equal(compraDoProjetoSchema.safeParse(compra).success, true);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, custo: { tipo: "estoque" }, valor: null, fornecedor: null }).success, true);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, custo: { tipo: "ainda_sem_conta" }, etapa: "pedido_gerado" }).success, true);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, etapa: "cancelado" }).success, false);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, custo: { tipo: "conta" } }).success, false);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, custo: { tipo: "nenhum" } }).success, false);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, valor: "8000" }).success, true);
    assert.equal(compraDoProjetoSchema.safeParse({ ...compra, valor: "8.000,00" }).success, false);
  });

  it("a resposta do detalhe junta o resumo e as quatro listas, sem lado sem acesso (B1)", () => {
    const detalhe = { ...projeto, ativo: true };
    const resposta = { hoje: "2026-11-29", projeto: { ...detalhe, entradas: [entrada], saidas: [saida], material: [material], compras: [compra] } };
    assert.equal(projetoDoCentroRespostaSchema.safeParse(resposta).success, true);
    assert.equal(projetoDoCentroRespostaSchema.safeParse({ ...resposta, projeto: { ...detalhe, entradas: [], saidas: [], material: [], compras: [] } }).success, true);
    assert.equal(projetoDoCentroRespostaSchema.safeParse({ ...resposta, projeto: { ...resposta.projeto, entradas: null } }).success, false);
    assert.equal(projetoDoCentroRespostaSchema.safeParse({ ...resposta, projeto: { ...projeto, entradas: [entrada], saidas: [saida], material: [material], compras: [compra] } }).success, false);
    assert.equal(projetoDoCentroRespostaSchema.safeParse({ hoje: "2026-11-29", projeto: detalhe }).success, false);
  });
});
