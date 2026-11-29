import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import type { Acesso, Tela } from "@plugga/shared";

import { fechadaPeloPortaoDoFinanceiro, podeAbrirPagina } from "../app/lib/acesso-paginas.ts";
import {
  anelDoOrcamento,
  barraDoOrcamento,
  centavosDoDecimal,
  centavosDoTexto,
  comEntradasNovas,
  comSaidasNovas,
  contagemDasCompras,
  entradaNova,
  etapaDaCompra,
  filtrarProjetos,
  notasDosTotais,
  notasDoResumo,
  prazoDoVencimento,
  problemasDaNovaDespesa,
  problemasDaNovaEntrada,
  saidaNova,
  hrefDosProjetos,
  iniciais,
  lerFiltrosDosProjetos,
  projetosPorCliente,
  projetoVazio,
  reais,
  reaisNaNota,
  resumoDoProjeto,
  saidasPorCategoria,
  totalDaSaidaDoEstoque,
  usoDoMaterial,
  vencimentosDoProjeto,
  type Projeto,
} from "../app/lib/prototipo-centro-de-custo.ts";
import { clientesDeExemplo, projetoDeExemplo, PROJETOS_DE_EXEMPLO } from "../app/lib/prototipo-centro-de-custo-exemplos.ts";
import { itemDoCentroDeCusto, prototipoDoCentroDeCustoHabilitado } from "../app/lib/recursos.ts";

const so = (...telas: Tela[]): Acesso => ({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "membro", telas }] });
const ROTA = "/financeiro/centro-de-custo";

describe("protótipo do Centro de custo só fora da produção (PLU-362)", () => {
  it("abre no desenvolvimento e nos testes, só com a tela Centro de custo (PLU-362, F2)", () => {
    assert.equal(prototipoDoCentroDeCustoHabilitado({ NODE_ENV: "development" }), true);
    assert.equal(prototipoDoCentroDeCustoHabilitado({ NODE_ENV: "test" }), true);
    assert.deepEqual(itemDoCentroDeCusto({ NODE_ENV: "development" }), { rota: ROTA, status: "parcial" });
    for (const caminho of [ROTA, `${ROTA}/usina-solar-residencial-joao`]) {
      assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), caminho, { NODE_ENV: "development" }), true, caminho);
      assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), caminho, { NODE_ENV: "test" }), true, caminho);
      // As outras telas do Financeiro (inclusive o editor completo do acesso sem a nova) não abrem mais o Centro de custo.
      for (const tela of ["financeiro.pagar", "financeiro.receber", "financeiro.conciliacao", "financeiro.fiscal", "financeiro.relatorios"] as const) {
        assert.equal(podeAbrirPagina(so(tela), caminho, { NODE_ENV: "development" }), false, `${tela} ${caminho}`);
      }
      assert.equal(podeAbrirPagina(so(), caminho, { NODE_ENV: "development" }), false);
    }
    // Gerente do Financeiro (todas as telas do catálogo) e admin da plataforma abrem.
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "financeiro", nivel: "gerente" }] }, ROTA, { NODE_ENV: "development" }), true);
    assert.equal(podeAbrirPagina({ plataforma: "admin", departamentos: [] }, ROTA, { NODE_ENV: "development" }), true);
    assert.equal(podeAbrirPagina({ plataforma: null, departamentos: [{ departamento: "crm", nivel: "gerente" }] }, ROTA, { NODE_ENV: "development" }), false);
  });

  it("na produção a rota é 404 no middleware e o item do menu fica em breve, sem rota", () => {
    const producao = { NODE_ENV: "production" };
    assert.equal(prototipoDoCentroDeCustoHabilitado(producao), false);
    assert.deepEqual(itemDoCentroDeCusto(producao), { status: "em-breve" });
    assert.equal(fechadaPeloPortaoDoFinanceiro(ROTA, producao), true);
    assert.equal(podeAbrirPagina(so("financeiro.pagar"), ROTA, producao), false);
    assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), ROTA, producao), false);
  });

  it("nem o build da CI, com o Financeiro ligado pela variável, abre o protótipo; o resto do Financeiro segue aberto", () => {
    const daCi = { NODE_ENV: "production", NEXT_PUBLIC_FINANCEIRO_HABILITADO: "true" };
    assert.equal(prototipoDoCentroDeCustoHabilitado(daCi), false);
    assert.deepEqual(itemDoCentroDeCusto(daCi), { status: "em-breve" });
    for (const caminho of [ROTA, `${ROTA}/usina-solar-residencial-joao`, "/financeiro/%63entro-de-custo", "/financeiro/Centro-de-Custo/", "/financeiro//centro-de-custo"]) {
      assert.equal(fechadaPeloPortaoDoFinanceiro(caminho, daCi), true, caminho);
      assert.equal(podeAbrirPagina(so("financeiro.pagar"), caminho, daCi), false, caminho);
      assert.equal(podeAbrirPagina(so("financeiro.centro-de-custo"), caminho, daCi), false, caminho);
    }
    assert.equal(fechadaPeloPortaoDoFinanceiro("/financeiro/lancamentos", daCi), false);
    assert.equal(podeAbrirPagina(so("financeiro.pagar"), "/financeiro/lancamentos", daCi), true);
  });

  it("sem NODE_ENV conhecido, fica fechado (falha fechada)", () => {
    assert.equal(prototipoDoCentroDeCustoHabilitado({}), false);
    assert.equal(prototipoDoCentroDeCustoHabilitado({ NODE_ENV: "" }), false);
    assert.equal(prototipoDoCentroDeCustoHabilitado({ NODE_ENV: "staging" }), false);
  });
});

const projeto = (id: string): Projeto => projetoDeExemplo(id)!;
const soma = (valores: number[]) => valores.reduce((t, v) => t + v, 0);

describe("números do centro de custo de exemplo (PLU-362)", () => {
  it("os totais batem com a soma das linhas; cancelado não entra", () => {
    for (const p of PROJETOS_DE_EXEMPLO) {
      const r = resumoDoProjeto(p);
      const entradas = p.entradas.filter((e) => e.situacao !== "cancelada");
      const saidas = p.saidas.filter((s) => s.situacao !== "cancelada");
      assert.equal(r.recebido + r.aReceber, soma(entradas.map((e) => e.valor)), p.id);
      assert.equal(r.pago + r.aPagar, soma(saidas.map((s) => s.valor)), p.id);
      assert.equal(r.material, soma(p.material.map(totalDaSaidaDoEstoque)), p.id);
      assert.equal(r.gasto, r.pago + r.material, p.id);
      assert.equal(r.resultado, r.recebido - r.gasto, p.id);
      assert.equal(r.resultadoPrevisto, r.recebido + r.aReceber - r.pago - r.aPagar - r.material, p.id);
      // As saídas por categoria somam o mesmo que o resumo.
      assert.equal(soma(saidasPorCategoria(p).map((g) => g.total)), r.pago + r.aPagar, p.id);
    }
    const solar = resumoDoProjeto(projeto("usina-solar-residencial-joao"));
    // CP-0238 (frete em dobro, 620,00) está cancelada: não soma.
    assert.equal(solar.pago, 3_253_314);
    assert.equal(solar.material, 362_400);
    const clinica = resumoDoProjeto(projeto("gestao-de-energia-vida-plena"));
    assert.equal(clinica.aReceber, 210_000, "a cobrança emitida em dobro está cancelada");
  });

  it("o pedido de compra não soma de novo: o custo dele está na conta a pagar ou no material do estoque", () => {
    for (const p of PROJETOS_DE_EXEMPLO) {
      for (const c of p.compras) {
        if (c.custo.tipo !== "conta") continue;
        const codigo = c.custo.codigo;
        const conta = p.saidas.find((s) => s.codigo === codigo);
        assert.ok(conta, `${c.codigo} → ${codigo}`);
        assert.deepEqual(conta.origem, { tipo: "pedido_de_compra", codigo: c.codigo });
      }
    }
  });

  it("orçamento: consumido conta o pago, o a pagar e o material; estourado acima de 100%", () => {
    const condominio = resumoDoProjeto(projeto("usina-solar-condominio"));
    assert.equal(condominio.orcamento?.estourou, true);
    assert.equal(condominio.orcamento?.percentual, 108);
    const solar = resumoDoProjeto(projeto("usina-solar-residencial-joao"));
    assert.deepEqual(solar.orcamento, { valor: 6_800_000, percentual: 70, estourou: false });
    assert.equal(resumoDoProjeto(projeto("operacao-manutencao-joao")).orcamento, null);
  });

  it("projeto novo, vazio: tudo zero, orçamento a 0%", () => {
    const novo = projeto("carport-solar-joao");
    assert.equal(projetoVazio(novo), true);
    const r = resumoDoProjeto(novo);
    assert.deepEqual([r.recebido, r.aReceber, r.pago, r.aPagar, r.material, r.resultado], [0, 0, 0, 0, 0, 0]);
    assert.equal(r.orcamento?.percentual, 0);
    assert.deepEqual(saidasPorCategoria(novo), []);
  });

  it("um cliente com vários projetos: o João tem três, nas duas empresas, e a soma é a dos três", () => {
    const joao = projetosPorCliente(PROJETOS_DE_EXEMPLO).find((g) => g.cliente.id === "cli-joao")!;
    assert.equal(joao.projetos.length, 3);
    assert.deepEqual([...joao.empresas].sort(), ["plugga", "waze"]);
    assert.equal(joao.resultado, soma(joao.projetos.map((p) => resumoDoProjeto(p).resultado)));
    // Quem tem mais projetos vem primeiro.
    assert.equal(projetosPorCliente(PROJETOS_DE_EXEMPLO)[0]!.cliente.id, "cli-joao");
  });

  it("filtros: empresa, cliente, situação e busca sem acento, inclusive pelo código de origem", () => {
    const ids = (f: Parameters<typeof filtrarProjetos>[1]) => filtrarProjetos(PROJETOS_DE_EXEMPLO, f).map((p) => p.id);
    assert.ok(ids({ visao: "cards", empresa: "waze" }).every((id) => projeto(id).empresa === "waze"));
    assert.deepEqual(ids({ visao: "cards", cliente: "cli-joao", situacao: "nao_iniciado" }), ["carport-solar-joao"]);
    assert.deepEqual(ids({ visao: "cards", busca: "condominio" }), ["usina-solar-condominio"]);
    assert.deepEqual(ids({ visao: "cards", busca: "pc-0061" }), ["eletroposto-ponto-certo"]);
    assert.deepEqual(ids({ visao: "cards", busca: "nada assim" }), []);
  });

  it("o endereço guarda os filtros e descarta o que não é válido", () => {
    const filtros = lerFiltrosDosProjetos({ visao: "clientes", empresa: "waze", cliente: "cli-joao", situacao: "em_andamento", busca: "  usina " }, clientesDeExemplo().map((c) => c.id));
    assert.deepEqual(filtros, { visao: "clientes", empresa: "waze", cliente: "cli-joao", situacao: "em_andamento", busca: "usina" });
    assert.equal(hrefDosProjetos(filtros), "/financeiro/centro-de-custo?visao=clientes&empresa=waze&cliente=cli-joao&situacao=em_andamento&busca=usina");
    assert.deepEqual(lerFiltrosDosProjetos({ visao: "quadro", empresa: "outra", cliente: "x", situacao: "toString" }, ["cli-joao"]), { visao: "cards" });
    assert.equal(lerFiltrosDosProjetos({ visao: "lista" }, []).visao, "lista");
    // A ficha em modal vai no endereço, com os filtros da lista por baixo.
    assert.equal(hrefDosProjetos({ visao: "cards", empresa: "plugga" }, "carport-solar-joao"), "/financeiro/centro-de-custo?empresa=plugga&projeto=carport-solar-joao");
    assert.equal(hrefDosProjetos({ visao: "cards" }), "/financeiro/centro-de-custo");
  });

  it("valores em reais, com o sinal de menos no negativo", () => {
    assert.equal(reais(123_456).replace(/\s/g, " "), "R$ 1.234,56");
    assert.equal(reais(-5_000).replace(/\s/g, " "), "− R$ 50,00");
  });
});

describe("os exemplos do Centro de custo não vão ao navegador (PLU-362)", () => {
  // Grafo dos imports relativos de app/: a partir de cada módulo "use client", nenhum caminho chega ao módulo de exemplos.
  const raiz = path.resolve(import.meta.dirname, "../app");
  const EXEMPLOS = path.join(raiz, "lib", "prototipo-centro-de-custo-exemplos.ts");
  const arquivos = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? arquivos(path.join(dir, e.name)) : /\.(tsx?|mjs|js)$/.test(e.name) ? [path.join(dir, e.name)] : []);
  const resolver = (de: string, especificador: string): string | null => {
    const base = path.resolve(path.dirname(de), especificador);
    for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
      if (existsSync(c) && statSync(c).isFile()) return c;
    }
    return null;
  };
  const imports = (arquivo: string): string[] => {
    const texto = readFileSync(arquivo, "utf8");
    const especificadores = [...texto.matchAll(/(?:import|export)\s[^"';]*?from\s*["'](\.[^"']+)["']|import\s*\(\s*["'](\.[^"']+)["']\s*\)|import\s*["'](\.[^"']+)["']/g)]
      .map((m) => m[1] ?? m[2] ?? m[3]!);
    return especificadores.flatMap((e) => { const r = resolver(arquivo, e); return r ? [r] : []; });
  };
  const ehCliente = (arquivo: string) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(readFileSync(arquivo, "utf8"));

  function caminhoAteOsExemplos(inicio: string): string[] | null {
    const vindo = new Map<string, string | null>([[inicio, null]]);
    const fila = [inicio];
    while (fila.length) {
      const atual = fila.shift()!;
      if (atual === EXEMPLOS) {
        const caminho = [];
        for (let a: string | null = atual; a; a = vindo.get(a) ?? null) caminho.unshift(path.relative(raiz, a));
        return caminho;
      }
      for (const proximo of imports(atual)) if (!vindo.has(proximo)) { vindo.set(proximo, atual); fila.push(proximo); }
    }
    return null;
  }

  it("nenhum módulo \"use client\" importa os exemplos, nem por outro módulo", () => {
    const clientes = arquivos(raiz).filter(ehCliente);
    // Sanidade: o detector acha os componentes cliente do Centro de custo.
    assert.ok(clientes.some((c) => c.endsWith(path.join("financeiro", "centro-de-custo-view.tsx"))));
    for (const cliente of clientes) assert.equal(caminhoAteOsExemplos(cliente), null, path.relative(raiz, cliente));
  });

  it("o detector pega um import indireto (prova do teste)", () => {
    // A página do servidor chega aos exemplos: se o detector não visse isso, o teste acima passaria à toa.
    assert.deepEqual(caminhoAteOsExemplos(path.join(raiz, "financeiro", "centro-de-custo", "page.tsx")), [path.join("financeiro", "centro-de-custo", "page.tsx"), path.join("lib", "prototipo-centro-de-custo-exemplos.ts")]);
  });
});

describe("nova entrada a partir do centro de custo (PLU-362)", () => {
  const campos = { descricao: "4ª parcela · comissionamento", competencia: "2026-11", valor: "1.234,56", vencimento: "2026-12-20", observacao: "" };

  it("o valor digitado vira centavos; vazio, zero ou inválido não serve", () => {
    assert.equal(centavosDoTexto("1.234,56"), 123_456);
    assert.equal(centavosDoTexto("890"), 89_000);
    assert.equal(centavosDoTexto("0,5"), 50);
    for (const ruim of ["", "0", "0,00", "abc", "1,234", "-5"]) assert.equal(centavosDoTexto(ruim), null, ruim);
  });

  it("pede descrição, competência, valor e vencimento, sem vencimento no passado", () => {
    assert.deepEqual(problemasDaNovaEntrada(campos, "2026-11-27"), {});
    const vazia = problemasDaNovaEntrada({ descricao: " ", competencia: "", valor: "", vencimento: "", observacao: "" }, "2026-11-27");
    assert.deepEqual(Object.keys(vazia).sort(), ["competencia", "descricao", "valor", "vencimento"]);
    assert.equal(problemasDaNovaEntrada({ ...campos, vencimento: "2026-11-26" }, "2026-11-27").vencimento, "o vencimento não pode ser antes de hoje.");
  });

  it("a entrada nasce a receber, marcada como nova, e entra nos números do projeto", () => {
    const nova = entradaNova(campos, 1);
    assert.equal(nova.situacao, "a_receber");
    assert.equal(nova.valor, 123_456);
    assert.equal(nova.nova, true);
    const p = projeto("usina-solar-residencial-joao");
    const antes = resumoDoProjeto(p);
    const depois = resumoDoProjeto(comEntradasNovas(p, [nova]));
    assert.equal(depois.aReceber, antes.aReceber + 123_456);
    assert.equal(depois.recebido, antes.recebido, "a receber não muda o recebido");
    assert.equal(depois.resultadoPrevisto, antes.resultadoPrevisto + 123_456);
    assert.equal(comEntradasNovas(p, []), p, "sem novas, o mesmo projeto");
    // O projeto vazio deixa de ser vazio com a primeira entrada.
    assert.equal(projetoVazio(comEntradasNovas(projeto("carport-solar-joao"), [nova])), false);
  });
});

describe("barra do orçamento no estilo do Estoque (PLU-362)", () => {
  it("sólido o que saiu, hachurado o a pagar, traço no limite; estouro depois do traço", () => {
    const solar = barraDoOrcamento(resumoDoProjeto(projeto("usina-solar-residencial-joao")))!;
    assert.equal(solar.tom, "normal");
    assert.ok(solar.saiu < solar.comprometido && solar.comprometido < solar.limite);
    assert.equal(solar.legenda.replace(/\s/g, " "), "Orçamento R$ 68.000,00 · 70% consumido");
    const condominio = barraDoOrcamento(resumoDoProjeto(projeto("usina-solar-condominio")))!;
    assert.equal(condominio.tom, "estourado");
    assert.ok(condominio.limite < condominio.comprometido && condominio.comprometido <= 100, "o estouro aparece depois do traço do limite");
    // Estouro maior que a folga de 15%: o comprometido ocupa o trilho todo e o traço recua.
    const muito = barraDoOrcamento({ ...resumoDoProjeto(projeto("usina-solar-condominio")), comprometido: 62_000_000, orcamento: { valor: 31_000_000, percentual: 200, estourou: true } })!;
    assert.deepEqual([muito.comprometido, muito.limite], [100, 50]);
    assert.equal(condominio.legenda.replace(/\s/g, " "), "Orçamento R$ 310.000,00 · R$ 25.488,00 acima");
    assert.equal(barraDoOrcamento(resumoDoProjeto(projeto("eletroposto-ponto-certo")))!.tom, "atencao", "92% fica em atenção");
    assert.equal(barraDoOrcamento(resumoDoProjeto(projeto("operacao-manutencao-joao"))), null, "sem orçamento, sem barra");
  });
});

describe("próximos vencimentos do projeto (PLU-362)", () => {
  it("o que falta receber e pagar, em ordem de data, com o prazo no tom da Visão geral", () => {
    const v = vencimentosDoProjeto(projeto("usina-solar-residencial-joao"), "2026-11-27");
    assert.deepEqual(v.map((l) => [l.codigo, l.tipo, l.prazo]), [
      ["CP-0263", "saida", "vence amanhã"],
      ["CP-0247", "saida", "vence em 7 dias"],
      ["CR-0172", "entrada", "vence em 21 dias"],
    ]);
    // A cobrança cancelada (emitida em dobro) não entra; a vencida vem primeiro, em perigo.
    const clinica = vencimentosDoProjeto(projeto("gestao-de-energia-vida-plena"), "2026-11-27");
    assert.deepEqual(clinica.map((l) => [l.codigo, l.prazo, l.tom]), [["CR-0152", "vencida há 12 dias", "perigo"]]);
    assert.deepEqual(vencimentosDoProjeto(projeto("eletroposto-ponto-certo"), "2026-11-27"), [], "tudo recebido e pago");
    assert.deepEqual([prazoDoVencimento(0), prazoDoVencimento(-1).prazo], [{ prazo: "vence hoje", tom: "alerta" }, "vencida há 1 dia"]);
  });
});

describe("os exemplos do Centro de custo não existem no build de produção, nem no servidor (PLU-362)", () => {
  const WEB = path.resolve(import.meta.dirname, "..");
  // Fins de linha normalizados: num checkout com CRLF, "\n  }\n  notFound();" não casaria.
  const ler = (relativo: string) => readFileSync(path.join(WEB, relativo), "utf8").replace(/\r\n/g, "\n");
  const RAMO = 'if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {';

  for (const [pagina, especificador] of [
    ["app/financeiro/centro-de-custo/page.tsx", 'import("../../lib/prototipo-centro-de-custo-exemplos")'],
    ["app/financeiro/centro-de-custo/[projeto]/page.tsx", 'import("../../../lib/prototipo-centro-de-custo-exemplos")'],
  ] as const) {
    it(`${pagina}: os exemplos só por import() dentro do ramo do NODE_ENV escrito por extenso`, () => {
      const codigo = ler(pagina);
      assert.doesNotMatch(codigo, /^import[^\n]*prototipo-centro-de-custo-exemplos/m, "sem import estático dos exemplos");
      const inicio = codigo.indexOf(RAMO);
      assert.ok(inicio >= 0, "a condição vai literal, para o webpack avaliá-la no build e descartar o ramo em produção");
      const importDinamico = codigo.indexOf(especificador);
      const fimDoRamo = codigo.indexOf("\n  }\n  notFound();", inicio);
      assert.ok(fimDoRamo > inicio, "fora do ramo, 404");
      assert.ok(importDinamico > inicio && importDinamico < fimDoRamo, "o import() fica dentro do ramo");
      assert.equal(codigo.split("prototipo-centro-de-custo-exemplos").length - 1, 1, "um único caminho até os exemplos");
    });
  }

  it("a condição literal é a mesma da trava do protótipo", () => {
    for (const NODE_ENV of ["development", "test", "production", "", "staging", undefined]) {
      assert.equal(prototipoDoCentroDeCustoHabilitado({ NODE_ENV }), NODE_ENV === "development" || NODE_ENV === "test", String(NODE_ENV));
    }
  });
});

describe("nova despesa a partir do centro de custo (PLU-362)", () => {
  const campos = { projetoId: "usina-solar-residencial-joao", categoria: "servicos" as const, favorecido: "Laudos & Cia", competencia: "2026-11", vencimento: "2026-12-05", descricao: "Laudo de aterramento", valor: "1234.56", observacao: "" };
  const ids = PROJETOS_DE_EXEMPLO.map((p) => p.id);

  it("o valor do campo de moeda (decimal em reais) vira centavos; vazio, zero ou inválido não serve", () => {
    assert.equal(centavosDoDecimal("1234.56"), 123_456);
    assert.equal(centavosDoDecimal("890.00"), 89_000);
    assert.equal(centavosDoDecimal("0.50"), 50);
    assert.equal(centavosDoDecimal("25000"), 2_500_000);
    for (const ruim of ["", "0", "0.00", "abc", "1,234", "-5.00", "1.234.56"]) assert.equal(centavosDoDecimal(ruim), null, ruim);
  });

  it("pede projeto, categoria, fornecedor, competência, vencimento, descrição e valor", () => {
    assert.deepEqual(problemasDaNovaDespesa(campos, ids), {});
    const vazia = problemasDaNovaDespesa({ projetoId: "", categoria: "", favorecido: " ", competencia: "", vencimento: "", descricao: " ", valor: "", observacao: "" }, ids);
    assert.deepEqual(Object.keys(vazia).sort(), ["categoria", "competencia", "descricao", "favorecido", "projetoId", "valor", "vencimento"]);
    assert.equal(problemasDaNovaDespesa({ ...campos, projetoId: "nao-existe" }, ids).projetoId, "escolha um projeto da lista.");
    assert.equal(problemasDaNovaDespesa({ ...campos, vencimento: "2026-02-30" }, ids).vencimento, "escolha um vencimento válido.");
  });

  it("o vencimento no passado vale (a conta nasce vencida), como na conta a pagar do Financeiro", () => {
    assert.deepEqual(problemasDaNovaDespesa({ ...campos, vencimento: "2026-01-10" }, ids), {});
  });

  it("a despesa nasce a pagar, avulsa e marcada como nova, e entra nos números e nos vencimentos do projeto", () => {
    const nova = saidaNova(campos, 7);
    assert.equal(nova.situacao, "a_pagar");
    assert.equal(nova.valor, 123_456);
    assert.equal(nova.categoria, "servicos");
    assert.equal(nova.favorecido, "Laudos & Cia");
    assert.deepEqual(nova.origem, { tipo: "avulsa" });
    assert.equal(nova.nova, true);
    const p = projeto("usina-solar-residencial-joao");
    const antes = resumoDoProjeto(p);
    const depois = resumoDoProjeto(comSaidasNovas(p, [nova]));
    assert.equal(depois.aPagar, antes.aPagar + 123_456);
    assert.equal(depois.gasto, antes.gasto, "a pagar não muda o que já saiu");
    assert.equal(depois.comprometido, antes.comprometido + 123_456);
    assert.equal(depois.resultadoPrevisto, antes.resultadoPrevisto - 123_456);
    assert.equal(saidasPorCategoria(comSaidasNovas(p, [nova])).find((g) => g.categoria === "servicos")?.saidas[0]?.id, nova.id);
    assert.equal(vencimentosDoProjeto(comSaidasNovas(p, [nova]), "2026-11-27").some((v) => v.tipo === "saida" && v.nova === true && v.descricao === "Laudo de aterramento"), true);
    assert.equal(comSaidasNovas(p, []), p, "sem novas, o mesmo projeto");
    assert.equal(projetoVazio(comSaidasNovas(projeto("carport-solar-joao"), [nova])), false);
  });
});

describe("notas curtas dos cartões de resumo: no máximo duas linhas (PLU-362)", () => {
  const nbsp = (t: string) => t.split(String.fromCharCode(160)).join(" ");
  type L = { base: string; extra?: string };
  const txt = (linhas: readonly L[]) => linhas.map((l) => nbsp(l.base + (l.extra ?? "")));
  it("o valor na nota não tem centavos a partir de R$ 1.000 e os tem abaixo disso", () => {
    assert.equal(nbsp(reaisNaNota(3_253_314)), "R$ 32.533");
    assert.equal(nbsp(reaisNaNota(100_000)), "R$ 1.000");
    assert.equal(nbsp(reaisNaNota(99_999)), "R$ 999,99");
    assert.equal(nbsp(reaisNaNota(0)), "R$ 0,00");
    assert.equal(nbsp(reaisNaNota(-1_348_800)), "− R$ 13.488");
  });

  it("o Gasto tem uma linha só, simétrica ao Recebido: o que falta pagar", () => {
    const r = resumoDoProjeto(projeto("usina-solar-residencial-joao"));
    const n = notasDoResumo(r);
    assert.deepEqual(txt(n.gasto), ["+ R$ 11.600 a pagar"]);
    assert.deepEqual(txt(n.recebido), ["+ R$ 25.500 a receber"]);
    assert.deepEqual(txt(n.resultado), ["recebido − gasto", "previsto R$ 37.243"]);
  });

  it("sem a pagar ou sem a receber, a nota diz que não há nada, em vez de deixar texto vazio", () => {
    const r = resumoDoProjeto(projeto("operacao-manutencao-joao"));
    assert.deepEqual(txt(notasDoResumo({ ...r, aPagar: 0 }).gasto), ["nada a pagar"]);
    assert.deepEqual(txt(notasDoResumo({ ...r, aReceber: 0 }).recebido), ["nada a receber"]);
    assert.deepEqual(txt(notasDoResumo({ ...r, aReceber: 0, aPagar: 0 }).resultado), ["recebido − gasto"]);
  });

  it("Recebido e Gasto têm uma linha só; nenhuma nota passa de duas, e cada linha cabe em ~38 letras", () => {
    for (const p of PROJETOS_DE_EXEMPLO) {
      const n = notasDoResumo(resumoDoProjeto(p));
      for (const linhas of [n.recebido, n.gasto, n.resultado]) {
        assert.ok(linhas.length >= 1 && linhas.length <= 2, p.id);
        if (linhas !== n.resultado) assert.equal(linhas.length, 1, p.id);
        for (const l of txt(linhas)) assert.ok(l.length <= 38, `${p.id}: "${l}" (${l.length})`);
        for (const l of linhas) assert.ok(l.base.length <= 24, `${p.id}: base "${l.base}" (${l.base.length})`);
      }
    }
  });

  it("os cartões da lista usam a mesma regra", () => {
    const t = notasDosTotais({ aReceber: 10_849_000, aPagar: 3_395_000 });
    assert.deepEqual(txt(t.recebido), ["+ R$ 108.490 a receber"]);
    assert.deepEqual(txt(t.gasto), ["pago e material", "+ R$ 33.950 a pagar"]);
    assert.deepEqual(txt(t.resultado), ["recebido − gasto"]);
  });
});

describe("identidade da ficha do projeto: avatar, material, compras e orçamento (PLU-362, direção B)", () => {
  it("as iniciais de quem não tem avatar: as duas primeiras palavras, com acento e espaços sobrando", () => {
    assert.equal(iniciais("João Ferreira"), "JF");
    assert.equal(iniciais("  clínica   vida plena "), "CV");
    assert.equal(iniciais("Rafael"), "R");
    assert.equal(iniciais(""), "");
  });

  it("nos exemplos, só o João tem avatar, e ele é uma ilustração", () => {
    const comAvatar = clientesDeExemplo().filter((c) => c.avatar);
    assert.deepEqual(comAvatar.map((c) => [c.id, c.avatar]), [["cli-joao", "ilustracao-1"]]);
  });

  it("o material mostra quanto do previsto já saiu; sem previsto, a parte do item no custo do material", () => {
    const p = projeto("usina-solar-residencial-joao");
    const total = resumoDoProjeto(p).material;
    assert.deepEqual(usoDoMaterial(p.material[0]!, total), { percentual: 80, barra: 80, texto: "120 de 150 m previstos" });
    assert.deepEqual(usoDoMaterial({ ...p.material[0]!, quantidade: 180 }, total).barra, 100, "passou do previsto: a barra para em 100%");
    assert.equal(usoDoMaterial({ ...p.material[0]!, quantidade: 180 }, total).percentual, 120);
    const semPrevisto = { ...p.material[3]!, previsto: undefined };
    assert.deepEqual(usoDoMaterial(semPrevisto, total), { percentual: 31, barra: 31, texto: "do custo do material" });
    for (const q of PROJETOS_DE_EXEMPLO) for (const m of q.material) assert.ok(m.previsto && m.previsto >= m.quantidade, `${q.id} ${m.item}`);
  });

  it("as compras estão nas 7 etapas reais do pedido, com a posição e o rótulo", () => {
    assert.deepEqual(etapaDaCompra({ etapa: "pedido_gerado" }), { posicao: 1, total: 7, rotulo: "Pedido gerado", concluida: false });
    assert.deepEqual(etapaDaCompra({ etapa: "concluido" }), { posicao: 7, total: 7, rotulo: "Concluído", concluida: true });
    const solar = projeto("usina-solar-residencial-joao").compras;
    assert.deepEqual(solar.map((c) => etapaDaCompra(c).rotulo), ["Concluído", "Retirada", "Cotações"]);
    assert.deepEqual(contagemDasCompras(solar), { concluidos: 1, emAndamento: 1, emCotacao: 1 });
    assert.deepEqual(contagemDasCompras([]), { concluidos: 0, emAndamento: 0, emCotacao: 0 });
  });

  it("o anel do orçamento: o que saiu e o comprometido em % do orçamento, até 100; azul escuro em atenção e vermelho só no estouro", () => {
    const solar = anelDoOrcamento(resumoDoProjeto(projeto("usina-solar-residencial-joao")))!;
    assert.deepEqual(solar, { saiu: 53.2, comprometido: 70.2, tom: "normal", livre: 2_024_286 });
    const condominio = anelDoOrcamento(resumoDoProjeto(projeto("usina-solar-condominio")))!;
    assert.deepEqual([condominio.comprometido, condominio.tom, condominio.livre], [100, "estourado", 0]);
    assert.equal(anelDoOrcamento(resumoDoProjeto(projeto("eletroposto-ponto-certo")))!.tom, "atencao");
    assert.equal(anelDoOrcamento(resumoDoProjeto(projeto("operacao-manutencao-joao"))), null);
  });
});

describe("a ficha do projeto não leva a outras telas (PLU-362)", () => {
  const lerFonte = (arquivo: string) => readFileSync(path.join(import.meta.dirname, "..", "app", "components", "financeiro", arquivo), "utf8");

  it("o código do registro de origem e o nome do cliente são texto: sem link nem rota de origem", () => {
    for (const arquivo of ["registros-do-projeto.tsx", "capa-do-projeto.tsx", "visao-geral-do-projeto.tsx"]) {
      const fonte = lerFonte(arquivo);
      assert.equal(/ROTA_DA_ORIGEM|TelasDeOrigem|\babre\b/.test(fonte), false, `${arquivo}: sem rota de origem`);
      assert.equal(/Cadastro em Projetos/.test(fonte), false, `${arquivo}: sem o link de cadastro`);
    }
    assert.equal(/next\/link/.test(lerFonte("registros-do-projeto.tsx")), false, "registros-do-projeto não usa Link");
    // Na capa, o Link é só o do botão "Abrir em página inteira"; o nome do cliente é um <span>.
    assert.match(lerFonte("capa-do-projeto.tsx"), /<span className=\{styles\.cliente\}>\{p\.cliente\.nome\}<\/span>/);
    // A Visão geral não tem Link nenhum: o cliente está só na capa e os dados do projeto são texto.
    const visao = lerFonte("visao-geral-do-projeto.tsx");
    assert.equal((visao.match(/<Link\b/g) ?? []).length, 0);
    assert.equal(/next\/link|\boutros\b|hrefDe\b|AvatarDoCliente/.test(visao), false, "a Visão geral não repete o cliente nem lista outros projetos");
    assert.match(visao, /aria-label="Dados do projeto"/);
  });
});
