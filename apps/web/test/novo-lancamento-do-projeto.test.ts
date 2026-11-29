import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { criarCobrancaSchema, criarContaAPagarSchema } from "@plugga/shared";

import {
  corpoDaNovaEntrada,
  corpoDaNovaSaida,
  mensagemDaCobrancaRepetida,
  mensagemDoFormulario,
  novaEntradaVazia,
  novaSaidaVazia,
  type CamposDaNovaEntrada,
  type CamposDaNovaSaida,
} from "../app/lib/novo-lancamento-do-projeto.ts";

/**
 * Nova entrada e Nova saída do Centro de custo gravando de verdade (PLU-362, F7): o corpo que o formulário envia à
 * API, na validação dos formulários de Lançamentos, com o projeto e o que o Financeiro exige (B4). Dados sintéticos.
 */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HOJE = "2026-11-29";
const PROJETO = { id: id(1), empresa: "plugga" as const, cliente: { id: id(2), nome: "Cliente Sintético Alfa" } };
const INTERNO = { id: id(3), empresa: "waze" as const, cliente: null };

const entrada = (c: Partial<CamposDaNovaEntrada> = {}): CamposDaNovaEntrada => ({ ...novaEntradaVazia("2026-10"), categoriaId: id(10), descricao: "4ª parcela · comissionamento", valor: "1.234,56", vencimento: "2026-12-20", ...c });
const saida = (c: Partial<CamposDaNovaSaida> = {}): CamposDaNovaSaida => ({
  ...novaSaidaVazia(PROJETO.id), fornecedorId: id(20), categoriaId: id(21), contaCorrenteId: id(22), forma: "pix", descricao: "Ajudante na instalação dos módulos", valor: "1234.56", vencimento: "2026-12-05", ...c,
});

describe("nova entrada do projeto: a cobrança do Financeiro com o projeto", () => {
  it("o corpo leva o projeto, o cliente e a empresa do projeto, a categoria de receita e o valor em decimal", () => {
    const { corpo, porCampo } = corpoDaNovaEntrada(entrada({ observacao: "  combinado por WhatsApp " }), PROJETO, HOJE);
    assert.deepEqual(porCampo, {});
    assert.deepEqual(corpo, {
      empresa: "plugga", clientId: PROJETO.cliente.id, competencia: "2026-10", categoriaId: id(10), descricao: "4ª parcela · comissionamento", valor: "1234.56",
      vencimento: "2026-12-20", ucIds: [], observacao: "combinado por WhatsApp", projetoId: PROJETO.id,
    });
    assert.equal(criarCobrancaSchema.safeParse(corpo).success, true, "o contrato da API aceita o corpo");
  });

  it("sem categoria, descrição, valor ou vencimento, não envia e diz o campo", () => {
    const { corpo, porCampo } = corpoDaNovaEntrada(entrada({ categoriaId: "", descricao: " ", valor: "0", vencimento: "" }), PROJETO, HOJE);
    assert.equal(corpo, undefined);
    assert.deepEqual(Object.keys(porCampo).sort(), ["categoriaId", "descricao", "valor", "vencimento"]);
  });

  it("o vencimento não pode ser antes de hoje, como na cobrança de Lançamentos", () => {
    assert.match(corpoDaNovaEntrada(entrada({ vencimento: "2026-11-28" }), PROJETO, HOJE).porCampo.vencimento ?? "", /antes de hoje/);
    assert.equal(corpoDaNovaEntrada(entrada({ vencimento: HOJE }), PROJETO, HOJE).corpo !== undefined, true);
  });

  it("o projeto interno não tem cliente: a cobrança não sai, e o motivo é do cliente", () => {
    const { corpo, porCampo } = corpoDaNovaEntrada(entrada(), INTERNO, HOJE);
    assert.equal(corpo, undefined);
    assert.match(porCampo.clientId ?? "", /não tem cliente/);
  });

  it("a cobrança repetida (409) vira a frase com o código da existente; outro erro, nulo", () => {
    const texto = mensagemDaCobrancaRepetida({ existente: { codigo: "CR-0042", id: id(99) } }, PROJETO, "2026-10");
    assert.match(texto ?? "", /^Já existe a cobrança CR-0042 de Cliente Sintético Alfa em .*2026.* na Plugga\.$/);
    assert.equal(mensagemDaCobrancaRepetida({ mensagem: "outra coisa" }, PROJETO, "2026-10"), null);
  });
});

describe("nova saída do projeto: a conta a pagar do Financeiro com o projeto", () => {
  it("o corpo leva o projeto, o fornecedor do cadastro, a categoria real, a conta e a forma; não leva competência", () => {
    const { corpo, porCampo } = corpoDaNovaSaida(saida({ observacao: " pagar até o meio-dia " }), PROJETO);
    assert.deepEqual(porCampo, {});
    assert.deepEqual(corpo, {
      empresa: "plugga", fornecedorId: id(20), categoriaId: id(21), contaCorrenteId: id(22), descricao: "Ajudante na instalação dos módulos", valor: "1234.56",
      vencimento: "2026-12-05", forma: "pix", observacao: "pagar até o meio-dia", projetoId: PROJETO.id,
    });
    assert.equal("competencia" in corpo!, false);
    assert.equal(criarContaAPagarSchema.safeParse(corpo).success, true, "o contrato da API aceita o corpo");
  });

  it("o valor do campo de moeda ('25000') vira decimal de duas casas", () => {
    assert.equal(corpoDaNovaSaida(saida({ valor: "25000" }), PROJETO).corpo?.valor, "25000.00");
  });

  it("a categoria é obrigatória aqui (em Lançamentos é opcional), assim como fornecedor, conta, forma, valor e vencimento", () => {
    const { corpo, porCampo } = corpoDaNovaSaida(saida({ categoriaId: "", fornecedorId: "", contaCorrenteId: "", forma: "", valor: "", vencimento: "", descricao: "" }), PROJETO);
    assert.equal(corpo, undefined);
    assert.deepEqual(Object.keys(porCampo).sort(), ["categoriaId", "contaCorrenteId", "descricao", "forma", "fornecedorId", "valor", "vencimento"]);
  });

  it("sem projeto escolhido (o Nova despesa do topo) o que falta é o projeto, não a empresa", () => {
    const { corpo, porCampo } = corpoDaNovaSaida(novaSaidaVazia(), null);
    assert.equal(corpo, undefined);
    assert.equal(porCampo.projetoId, "escolha o projeto.");
    assert.equal(porCampo.empresa, undefined);
    assert.equal(porCampo.categoriaId, "escolha o projeto primeiro.");
    assert.equal(porCampo.contaCorrenteId, "escolha o projeto primeiro.");
  });

  it("a empresa do corpo é a do projeto escolhido", () => {
    assert.equal(corpoDaNovaSaida(saida({ projetoId: INTERNO.id }), INTERNO).corpo?.empresa, "waze");
  });
});

describe("a mensagem do alerta do formulário", () => {
  it("o erro de campo que não tem campo na tela (projeto, empresa, cliente) entra no alerta, com o nome", () => {
    const erro = { mensagem: "Confira os campos destacados.", porCampo: { projetoId: "o projeto não está ativo." } };
    assert.equal(mensagemDoFormulario(erro, ["projetoId", "empresa"]), "Projeto: o projeto não está ativo.");
  });

  it("com um campo da tela também com erro, o alerta manda conferir os destacados e acrescenta o do projeto", () => {
    const erro = { mensagem: "Confira os campos destacados.", porCampo: { projetoId: "de outra empresa.", valor: "informe o valor." } };
    assert.equal(mensagemDoFormulario(erro, ["projetoId"]), "Confira os campos destacados. Projeto: de outra empresa.");
  });

  it("sem erro de campo solto, a mensagem da API segue como veio", () => {
    assert.equal(mensagemDoFormulario({ mensagem: "Sem conexão com o servidor.", porCampo: {} }, ["projetoId"]), "Sem conexão com o servidor.");
    assert.equal(mensagemDoFormulario({ mensagem: "Confira os campos destacados.", porCampo: { valor: "x" } }, ["projetoId"]), "Confira os campos destacados.");
  });
});

describe("os formulários gravam na API e não guardam nada em memória", () => {
  const ler = (arquivo: string) => readFileSync(path.join(import.meta.dirname, "..", arquivo), "utf8");
  const ARQUIVOS = [
    "app/components/financeiro/nova-despesa.tsx", "app/components/financeiro/nova-entrada-do-projeto.tsx", "app/components/financeiro/ficha-do-projeto.tsx",
    "app/components/financeiro/pagina-do-projeto.tsx", "app/components/financeiro/centro-de-custo-view.tsx", "app/lib/centro-de-custo.ts",
  ];

  it("sem o armazém de entradas e saídas novas, sem as 'novas' nas linhas e sem aviso de que some ao recarregar", () => {
    for (const arquivo of ARQUIVOS) {
      assert.doesNotMatch(ler(arquivo), /useSyncExternalStore|useEntradasNovas|useSaidasNovas|comEntradasNovas|comSaidasNovas|totaisComNovas|em memória|ao recarregar/, arquivo);
    }
    assert.doesNotMatch(ler("app/components/financeiro/registros-do-projeto.tsx"), /nova\b/);
  });

  it("a entrada vai para o proxy das cobranças e a saída para o dos lançamentos", () => {
    assert.match(ler("app/components/financeiro/nova-entrada-do-projeto.tsx"), /fetch\("\/api\/financeiro\/cobrancas", \{ method: "POST"/);
    assert.match(ler("app/components/financeiro/nova-despesa.tsx"), /enviar<Lancamento>\("\/api\/financeiro\/lancamentos", "POST"/);
  });

  it("a saída não tem competência e o fornecedor vem do cadastro (opções do Financeiro)", () => {
    const codigo = ler("app/components/financeiro/nova-despesa.tsx");
    assert.doesNotMatch(codigo, /ompetência|competencia/);
    assert.match(codigo, /opcoes\?\.fornecedores/);
    assert.match(codigo, /useOpcoesDoFinanceiro/);
  });

  it("depois de criar, a ficha, a página e a lista lêem do servidor de novo", () => {
    assert.match(ler("app/components/financeiro/ficha-do-projeto.tsx"), /router\.refresh\(\)/);
    assert.match(ler("app/components/financeiro/pagina-do-projeto.tsx"), /router\.refresh\(\)/);
    assert.match(ler("app/components/financeiro/centro-de-custo-view.tsx"), /router\.refresh\(\)/);
  });
});
