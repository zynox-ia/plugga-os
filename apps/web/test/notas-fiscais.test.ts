import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NotaFiscal as NotaDaApi } from "@plugga/shared";

import {
  avisoDoValor,
  consultaDasNotas,
  corpoDaCorrecao,
  corpoDoRegistro,
  enfileirarGravacao,
  errosDoFormularioDaApi,
  estadoDoEnderecoDasNotas,
  formatoPeloConteudo,
  INICIO_DO_ARQUIVO_DA_NOTA_BYTES,
  depoisDaLeitura,
  depoisDaMaisNotas,
  intervaloDasNotas,
  lerInicioDoArquivo,
  ofertaDaBusca,
  notaApareceNosFiltros,
  localDaContraparte,
  notaDaApi,
  numeroNormalizado,
  ORDEM_DOS_CAMPOS,
  problemaDoArquivo,
  quantasNotas,
  reconhecerGravacao,
  temFiltroNasNotas,
  validarCampos,
  visaoDasNotas,
  visoesDasNotas,
  type CamposDaNota,
  type LancamentoParaNota,
} from "../app/lib/notas-fiscais.ts";

const HOJE = "2026-11-27";
const bytes = (texto: string) => new TextEncoder().encode(texto);
const CONTRAPARTE = "5f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const OUTRA = "6f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const LANCAMENTO = "7f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b";
const campos = (parcial: Partial<CamposDaNota> = {}): CamposDaNota => ({
  tipo: "entrada", empresa: "plugga", numero: "1290", emitidaEm: HOJE, valor: "2640.00", contraparteId: CONTRAPARTE, lancamento: "", arquivo: null, ...parcial,
});
const lancamento = (parcial: Partial<LancamentoParaNota> = {}): LancamentoParaNota => ({
  id: LANCAMENTO, codigo: "CR-0916", empresa: "plugga", contraparteId: CONTRAPARTE, descricao: "Auditoria", valor: "2640.00", vencimento: "2026-12-07", situacao: "Gerada", notaNumero: null, ...parcial,
});
const daApi = (parcial: Partial<NotaDaApi> = {}): NotaDaApi => ({
  id: "8f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: "1287", serie: null, chaveDeAcesso: null, emitidaEm: "2026-11-25", valor: "12500.00",
  contraparte: { id: CONTRAPARTE, nome: "Condomínio Residencial Alameda", papel: "cliente", cidade: "Manaus", uf: "AM" },
  lancamento: { id: LANCAMENTO, codigo: "CR-0912", descricao: "Gestão de energia", valor: "12500.00", vencimento: "2026-12-05", etapa: "nf_emitida", cancelado: false },
  arquivo: { nome: "NF-1287.pdf", formato: "pdf", tamanho: 2048 },
  estado: "viva",
  registrada: { em: "2026-11-26T02:30:00.000Z", por: { id: "9f0c2a9e-3b1d-4f64-9a5e-1c2d3e4f5a6b", nome: "Marina Costa" } },
  cancelada: null,
  pode: { corrigir: true, cancelar: true, excluir: true },
  ...parcial,
});

describe("a nota da API no formato da tela (PLU-361)", () => {
  it("traz o rótulo da etapa do lançamento e o dia do registro em Manaus (UTC−4), com quem registrou", () => {
    const nota = notaDaApi(daApi());
    assert.equal(nota.lancamento?.situacao, "NF emitida");
    assert.equal(nota.lancamento?.codigo, "CR-0912");
    // 02:30 UTC de 26/11 ainda é 25/11 em Manaus.
    assert.equal(nota.registradaEm, "2026-11-25");
    assert.equal(nota.registradaPor, "Marina Costa");
    assert.equal(nota.cancelada, undefined);
    assert.deepEqual(nota.pode, { corrigir: true, cancelar: true, excluir: true });
    assert.equal(nota.contraparte.cidade, "Manaus");
  });

  it("a nota cancelada leva o dia, o motivo e quem cancelou; quem não é conhecido vira \"alguém da equipe\"", () => {
    const nota = notaDaApi(daApi({ estado: "cancelada", lancamento: null, registrada: { em: "2026-11-26T14:00:00.000Z", por: null },
      cancelada: { em: "2026-11-27T01:00:00.000Z", por: null, motivo: "Emitida em duplicidade" }, pode: { corrigir: false, cancelar: false, excluir: true } }));
    assert.deepEqual(nota.cancelada, { em: "2026-11-26", motivo: "Emitida em duplicidade", por: "alguém da equipe" });
    assert.equal(nota.registradaPor, "alguém da equipe");
    assert.equal(nota.lancamento, null);
  });

  it("um lançamento cancelado aparece como Cancelado, e a contraparte sem cidade não leva cidade nem UF", () => {
    const nota = notaDaApi(daApi({ contraparte: { id: OUTRA, nome: "Provedor Conecta Net", papel: "fornecedor", cidade: null, uf: null },
      lancamento: { id: LANCAMENTO, codigo: "CP-0925", descricao: "Internet", valor: "349.90", vencimento: "2026-11-25", etapa: "aberta", cancelado: true } }));
    assert.equal(nota.lancamento?.situacao, "Cancelado");
    assert.equal("cidade" in nota.contraparte, false);
    assert.equal(localDaContraparte(nota.contraparte), "");
  });
});

describe("a consulta da lista à API", () => {
  it("o lado e o limite vão sempre; o resto só quando há filtro", () => {
    assert.deepEqual(consultaDasNotas("entrada", {}, HOJE), { lado: "entrada", limite: "100" });
    assert.deepEqual(consultaDasNotas("saida", { empresa: "waze", busca: "  cabos " }, HOJE), { lado: "saida", limite: "100", empresa: "waze", busca: "cabos" });
  });

  it("o atalho de período vira de e até, e o período personalizado vale mais que ele", () => {
    assert.deepEqual(consultaDasNotas("entrada", { periodo: "mes" }, HOJE), { lado: "entrada", limite: "100", de: "2026-11-01", ate: HOJE });
    assert.deepEqual(consultaDasNotas("entrada", { periodo: "mes", intervalo: { de: "2026-10-10", ate: "2026-10-20" } }, HOJE), { lado: "entrada", limite: "100", de: "2026-10-10", ate: "2026-10-20" });
  });

  it("pedir mais manda o deslocamento; sem ele, nada", () => {
    assert.equal(consultaDasNotas("entrada", {}, HOJE, 100).deslocamento, "100");
    assert.equal("deslocamento" in consultaDasNotas("entrada", {}, HOJE, 0), false);
  });

  it("período: este mês, mês passado, 90 dias e este ano, em dias de Manaus", () => {
    assert.deepEqual(intervaloDasNotas("mes", HOJE), { de: "2026-11-01", ate: HOJE });
    assert.deepEqual(intervaloDasNotas("mes-anterior", HOJE), { de: "2026-10-01", ate: "2026-10-31" });
    assert.deepEqual(intervaloDasNotas("90d", HOJE), { de: "2026-08-30", ate: HOJE });
    assert.deepEqual(intervaloDasNotas("ano", HOJE), { de: "2026-01-01", ate: HOJE });
    assert.deepEqual(intervaloDasNotas("mes-anterior", "2027-01-15"), { de: "2026-12-01", ate: "2026-12-31" });
  });

  it("qualquer filtro conta como filtro ativo (o Limpar aparece); a busca só de espaços, não", () => {
    assert.equal(temFiltroNasNotas({ intervalo: { de: "2026-11-10", ate: "2026-11-20" } }), true);
    assert.equal(temFiltroNasNotas({ empresa: "plugga" }), true);
    assert.equal(temFiltroNasNotas({ periodo: "ano" }), true);
    assert.equal(temFiltroNasNotas({ busca: "x" }), true);
    assert.equal(temFiltroNasNotas({ busca: "   " }), false);
    assert.equal(temFiltroNasNotas({}), false);
  });

  it("a quantidade de notas no singular com nenhuma e uma, no plural com mais", () => {
    assert.equal(quantasNotas(0), "Nenhuma nota");
    assert.equal(quantasNotas(1), "1 nota");
    assert.equal(quantasNotas(2), "2 notas");
    assert.equal(quantasNotas(3, "saida"), "3 notas de saída");
  });

  it("o número perde pontos e zeros à esquerda", () => {
    assert.equal(numeroNormalizado("000.001.287"), "1287");
    assert.equal(numeroNormalizado("0"), "");
  });
});

describe("o que a tela guarda depois de ler a lista (PLU-361)", () => {
  const nota = (id: string) => ({ ...notaDaApi(daApi()), id });
  const lista = (itens: string[]) => ({ itens: [], total: itens.length, resumo: { entradas: null, saidas: null, saldo: null } });
  /** A chave de uma leitura é o filtro (lado, empresa, período, busca) mais a sequência: uma resposta só vale para a chave que a tela quer AGORA. */
  const A = JSON.stringify(["entrada", {}, 0]);
  const B = JSON.stringify(["saida", {}, 0]);
  const anterior = { chave: A, lista: lista(["a", "b"]), notas: [nota("a"), nota("b")], erro: null };

  it("leitura que deu certo troca tudo pelo que chegou e limpa o erro", () => {
    const nova = { chave: A, lista: lista(["c"]), notas: [nota("c")] };
    assert.deepEqual(depoisDaLeitura({ ...anterior, erro: "falhou antes" }, { ok: true, ...nova }, false, A), { ...nova, erro: null });
  });

  it("leitura que FALHOU sob um filtro novo não deixa a lista anterior valer: nada de lista, nada de totais, e o erro aparece", () => {
    const r = depoisDaLeitura(anterior, { ok: false, chave: B, mensagem: "Não foi possível carregar as notas fiscais." }, false, B);
    assert.deepEqual(r, { chave: B, lista: null, notas: [], erro: "Não foi possível carregar as notas fiscais." });
  });

  it("a atualização por baixo (depois de salvar, cancelar ou excluir) que falha mantém a lista, que é do mesmo filtro, e não mostra erro", () => {
    const depois = JSON.stringify(["entrada", {}, 1]);
    assert.deepEqual(depoisDaLeitura(anterior, { ok: false, chave: depois, mensagem: "x" }, true, depois), { ...anterior, chave: depois });
  });

  it("a resposta de uma leitura que não é mais a vigente é descartada, de sucesso ou de falha", () => {
    assert.equal(depoisDaLeitura(anterior, { ok: true, chave: A, lista: lista(["z"]), notas: [nota("z")] }, false, B), anterior);
    assert.equal(depoisDaLeitura(anterior, { ok: false, chave: A, mensagem: "x" }, false, B), anterior);
  });

  it("\"Ver mais\" soma as notas novas às que a tela já tem, sem repetir, e leva o total novo", () => {
    const r = depoisDaMaisNotas(anterior, { chave: A, lista: lista(["a", "b", "c"]), novas: [nota("b"), nota("c")] }, A);
    assert.deepEqual(r.notas.map((n) => n.id), ["a", "b", "c"]);
    assert.equal(r.lista?.total, 3);
    assert.equal(r.erro, null);
    assert.equal(r.chave, A);
  });

  it("a ordem das respostas: o filtro novo falha e, DEPOIS, chega o \"Ver mais\" do filtro antigo: ele é ignorado e o erro fica", () => {
    // 1. A tela está no filtro A, com notas, e pede "Ver mais" (em voo, com a chave A).
    const vermais = { chave: A, lista: lista(["a", "b", "c"]), novas: [nota("c")] };
    // 2. A pessoa troca para o filtro B, que falha.
    const falhou = depoisDaLeitura(anterior, { ok: false, chave: B, mensagem: "Não foi possível carregar as notas fiscais." }, false, B);
    assert.equal(falhou.lista, null);
    // 3. A resposta tardia do "Ver mais" do filtro A não reassenta a lista antiga nem apaga o erro.
    const depois = depoisDaMaisNotas(falhou, vermais, B);
    assert.deepEqual(depois, falhou);
    assert.equal(depois.erro, "Não foi possível carregar as notas fiscais.");
  });

  it("\"Ver mais\" também é descartado se a leitura de agora já é de outra chave (ainda sem resposta, ou recarregada por baixo)", () => {
    const vermais = { chave: A, lista: lista(["a", "b", "c"]), novas: [nota("c")] };
    // A chave vigente mudou (outro filtro ou nova sequência) e a leitura ainda é a antiga.
    assert.equal(depoisDaMaisNotas(anterior, vermais, B), anterior);
    const outra = { ...anterior, chave: B };
    assert.deepEqual(depoisDaMaisNotas(outra, vermais, A), outra);
  });
});

describe("a nota salva aparece com os filtros da tela?", () => {
  const nota = notaDaApi(daApi());
  it("empresa, período e busca (número ou nome, sem acento) decidem; sem filtro, sempre", () => {
    assert.equal(notaApareceNosFiltros(nota, {}, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { empresa: "plugga" }, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { empresa: "waze" }, HOJE), false);
    assert.equal(notaApareceNosFiltros(nota, { periodo: "mes" }, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { periodo: "mes-anterior" }, HOJE), false);
    assert.equal(notaApareceNosFiltros(nota, { intervalo: { de: "2026-11-25", ate: "2026-11-25" } }, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { intervalo: { de: "2026-11-26", ate: "2026-11-27" } }, HOJE), false);
    assert.equal(notaApareceNosFiltros(nota, { busca: "1287" }, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { busca: "CONDOMINIO resid" }, HOJE), true);
    assert.equal(notaApareceNosFiltros(nota, { busca: "999" }, HOJE), false);
    assert.equal(notaApareceNosFiltros(nota, { busca: "   " }, HOJE), true);
  });
});

describe("lançamento vinculado", () => {
  it("valor diferente do lançamento é aviso, não erro", () => {
    assert.equal(avisoDoValor("2600.00", { valor: "2640.00" }), true);
    assert.equal(avisoDoValor("2640.00", { valor: "2640.00" }), false);
    assert.equal(avisoDoValor("2640.0", { valor: "2640.00" }), false);
    assert.equal(avisoDoValor("2640.00", null), false);
  });
});

describe("arquivo conferido pelo conteúdo", () => {
  it("PDF pelo %PDF-, XML pelo <?xml ou por uma tag (com BOM e espaços); o resto não", () => {
    assert.equal(formatoPeloConteudo(bytes("%PDF-1.7\n")), "pdf");
    assert.equal(formatoPeloConteudo(bytes("<?xml version=\"1.0\"?>")), "xml");
    assert.equal(formatoPeloConteudo(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("\n  <nfeProc>")])), "xml");
    assert.equal(formatoPeloConteudo(bytes("PK\u0003\u0004")), null);
    assert.equal(formatoPeloConteudo(bytes("< não é tag")), null);
    assert.equal(formatoPeloConteudo(new Uint8Array()), null);
  });

  it("vazio, grande demais ou de outro formato é recusado; sem arquivo, tudo bem", () => {
    assert.equal(problemaDoArquivo(null), null);
    assert.equal(problemaDoArquivo({ tamanho: 0, formato: "pdf" }), "O arquivo está vazio.");
    assert.equal(problemaDoArquivo({ tamanho: 26 * 1024 * 1024, formato: "pdf" }), "O arquivo passa de 25 MB.");
    assert.match(problemaDoArquivo({ tamanho: 10, formato: null })!, /PDF \(DANFE\) ou o XML/);
    assert.equal(problemaDoArquivo({ tamanho: 10, formato: "xml" }), null);
    assert.match(problemaDoArquivo({ tamanho: 3 * 1024 * 1024, formato: "xml" })!, /passa de 2 MB/);
  });
});

describe("o trecho inicial que decide o formato é o mesmo da API", () => {
  it("o navegador lê o mesmo trecho que a API (64 KiB), não só os primeiros bytes", async () => {
    assert.equal(INICIO_DO_ARQUIVO_DA_NOTA_BYTES, 65_536);
    // Um XML que começa por um comentário de 1 KB (o prólogo tem espaço de sobra): a primeira marca só aparece depois dos 64 primeiros bytes.
    const xml = new Blob([`<!-- ${"x".repeat(1000)} -->
<NFe/>`]);
    assert.equal(formatoPeloConteudo(new Uint8Array(await xml.slice(0, 64).arrayBuffer())), "xml", "o comentário já abre o XML");
    const comEspacos = new Blob([" ".repeat(200), "<NFe/>"]);
    assert.equal(formatoPeloConteudo(new Uint8Array(await comEspacos.slice(0, 64).arrayBuffer())), null, "com 64 bytes só se vê espaço");
    assert.equal(formatoPeloConteudo(await lerInicioDoArquivo(comEspacos)), "xml");
    assert.equal((await lerInicioDoArquivo(new Blob([new Uint8Array(100_000)]))).length, 65_536);
    assert.equal((await lerInicioDoArquivo(new Blob(["%PDF-1.7"]))).length, 8);
  });
});

describe("o que o menu de cliente ou fornecedor oferece depois de uma busca", () => {
  const contraparte = (id: string) => ({ id, nome: id, papel: "cliente" as const, cidade: null, uf: null });
  it("a busca que responde oferece só o que casou, e as referenciadas só dão o nome (não entram na oferta)", () => {
    const r = ofertaDaBusca({ ok: true, dados: { contrapartes: [contraparte("a"), contraparte("b")], referenciadas: [contraparte("z")] } });
    assert.deepEqual(r, { ids: ["a", "b"], conhecidas: [contraparte("a"), contraparte("b"), contraparte("z")], falhou: false });
  });
  it("a busca que falha NÃO deixa a lista antiga valer para o termo novo: a oferta fica vazia e a falha é avisada", () => {
    assert.deepEqual(ofertaDaBusca({ ok: false, erro: { mensagem: "Sem conexão", porCampo: {} } }), { ids: [], conhecidas: [], falhou: true });
  });
  it("resposta de uma API antiga, sem referenciadas, também serve", () => {
    assert.deepEqual(ofertaDaBusca({ ok: true, dados: { contrapartes: [contraparte("a")] } }).ids, ["a"]);
  });
});

describe("a conferência rápida do formulário", () => {
  it("o foco do primeiro erro segue a ordem visual do modal: arquivo, empresa, lançamento, cliente ou fornecedor, número, emissão, valor", () => {
    assert.deepEqual([...ORDEM_DOS_CAMPOS], ["arquivo", "empresa", "lancamento", "contraparteId", "numero", "emitidaEm", "valor"]);
    const erros = validarCampos(campos({ empresa: "", numero: "", emitidaEm: "", valor: "", contraparteId: "" }), { hoje: HOJE, lancamento: null });
    assert.equal(ORDEM_DOS_CAMPOS.find((c) => erros[c]), "empresa");
    const semCliente = validarCampos(campos({ contraparteId: "", numero: "" }), { hoje: HOJE, lancamento: null });
    assert.equal(ORDEM_DOS_CAMPOS.find((c) => semCliente[c]), "contraparteId", "o cliente vem antes do número");
  });

  it("campos obrigatórios com mensagem em português", () => {
    const erros = validarCampos(campos({ empresa: "", numero: "", emitidaEm: "", valor: "", contraparteId: "" }), { hoje: HOJE, lancamento: null });
    assert.deepEqual(erros, {
      empresa: "Escolha a empresa da nota.",
      numero: "Informe o número da nota.",
      emitidaEm: "Informe a data de emissão.",
      valor: "Informe o valor da nota.",
      contraparteId: "Escolha o cliente da nota.",
    });
    assert.equal(validarCampos(campos({ tipo: "saida", contraparteId: "" }), { hoje: HOJE, lancamento: null }).contraparteId, "Escolha o fornecedor que emitiu a nota.");
  });

  it("número só com algarismos, a partir de 1 e com até 9; emissão até hoje; valor positivo", () => {
    const erro = (parcial: Partial<CamposDaNota>) => validarCampos(campos(parcial), { hoje: HOJE, lancamento: null });
    assert.equal(erro({ numero: "12A" }).numero, "Use só algarismos no número, como 1287.");
    assert.equal(erro({ numero: "000" }).numero, "O número da nota começa em 1.");
    assert.equal(erro({ numero: "1234567890" }).numero, "O número da nota tem até 9 algarismos.");
    assert.equal(erro({ numero: "001.290" }).numero, undefined);
    assert.equal(erro({ emitidaEm: "2026-11-28" }).emitidaEm, "A data de emissão não pode ser depois de hoje.");
    assert.equal(erro({ valor: "0.00" }).valor, "O valor da nota precisa ser maior que zero.");
  });

  it("o lançamento tem de ser da mesma empresa, do mesmo cliente e sem outra nota", () => {
    const contra = (l: LancamentoParaNota, parcial: Partial<CamposDaNota> = {}) => validarCampos(campos({ lancamento: l.id, ...parcial }), { hoje: HOJE, lancamento: l }).lancamento;
    assert.equal(contra(lancamento()), undefined);
    assert.equal(contra(lancamento({ empresa: "waze" })), "O lançamento precisa ser da mesma empresa e do mesmo sentido da nota.");
    assert.equal(contra(lancamento({ contraparteId: OUTRA })), "O lançamento é de outro cliente.");
    assert.equal(contra(lancamento({ contraparteId: OUTRA }), { tipo: "saida" }), "O lançamento é de outro fornecedor.");
    assert.equal(contra(lancamento({ notaNumero: "1287" })), "CR-0916 já tem a nota nº 1287.");
  });

  it("o arquivo recusado aparece no campo do arquivo", () => {
    const erros = validarCampos(campos({ arquivo: { nome: "a.zip", formato: null, tamanho: 10 } }), { hoje: HOJE, lancamento: null });
    assert.match(erros.arquivo!, /PDF \(DANFE\) ou o XML/);
  });
});

describe("o corpo que o formulário manda à API", () => {
  it("o registro leva o número só com algarismos, o modelo padrão do lado e o lançamento por id; sem lançamento, sem o campo", () => {
    assert.deepEqual(corpoDoRegistro(campos({ numero: "0001.290" })), {
      tipo: "entrada", empresa: "plugga", modelo: "nfse", numero: "1290", emitidaEm: HOJE, valor: "2640.00", contraparteId: CONTRAPARTE,
    });
    const saida = corpoDoRegistro(campos({ tipo: "saida", lancamento: LANCAMENTO }));
    assert.equal(saida.modelo, "nfe");
    assert.equal(saida.lancamentoId, LANCAMENTO);
  });

  it("o XML de NF-e leva o modelo, a série e a chave que ele disse", () => {
    const chave = "13261100000000000191550010000459011000459019";
    const corpo = corpoDoRegistro(campos({ modelo: "nfe", serie: "1", chaveDeAcesso: chave }));
    assert.equal(corpo.modelo, "nfe");
    assert.equal(corpo.serie, "1");
    assert.equal(corpo.chaveDeAcesso, chave);
  });

  it("a correção leva só o que mudou, com o motivo; sem mudança, nada", () => {
    const original = notaDaApi(daApi());
    const igual = campos({ numero: "1287", emitidaEm: "2026-11-25", valor: "12500.0", lancamento: LANCAMENTO });
    assert.equal(corpoDaCorrecao(original, igual, "motivo"), null);
    assert.deepEqual(corpoDaCorrecao(original, { ...igual, valor: "12400.00", numero: "1288" }, "  digitado errado "), { numero: "1288", valor: "12400.00", motivo: "digitado errado" });
    assert.deepEqual(corpoDaCorrecao(original, { ...igual, lancamento: "" }, "sem vínculo"), { lancamentoId: null, motivo: "sem vínculo" });
    assert.deepEqual(corpoDaCorrecao(original, { ...igual, contraparteId: OUTRA, emitidaEm: "2026-11-24" }, "m"), { emitidaEm: "2026-11-24", contraparteId: OUTRA, motivo: "m" });
  });

  it("só o arquivo trocado também é uma correção: a API pede ao menos um campo, e o número igual leva a troca", () => {
    const original = notaDaApi(daApi());
    const igual = campos({ numero: "1287", emitidaEm: "2026-11-25", valor: "12500.0", lancamento: LANCAMENTO });
    assert.equal(corpoDaCorrecao(original, igual, "m", true)?.numero, "1287");
    assert.deepEqual(corpoDaCorrecao(original, igual, " trocou o PDF ", true), { numero: "1287", motivo: "trocou o PDF" });
    // Com campo mudado, o arquivo novo não acrescenta nada ao corpo.
    assert.deepEqual(corpoDaCorrecao(original, { ...igual, valor: "1.00" }, "m", true), { valor: "1.00", motivo: "m" });
  });
});

describe("o que a API recusou, nos campos do formulário", () => {
  it("lançamento e cliente ou fornecedor mudam de nome; o que não é campo vira o aviso geral", () => {
    const { campos: porCampo, geral } = errosDoFormularioDaApi({ lancamentoId: "Já tem nota.", contraparteId: "Outro cliente.", numero: "Repetido.", serie: "A série não bate.", motivo: "Informe o motivo." });
    assert.deepEqual(porCampo, { lancamento: "Já tem nota.", contraparteId: "Outro cliente.", numero: "Repetido." });
    assert.equal(geral, "A série não bate.");
    assert.deepEqual(errosDoFormularioDaApi({}), { campos: {}, geral: null });
  });
});

describe("visão das Notas fiscais (Cards ou Lista)", () => {
  it("as visões são Cards e Lista, nessa ordem, como em Lançamentos", () => {
    assert.deepEqual([...visoesDasNotas], ["cards", "lista"]);
  });
  it("a Lista é a padrão; Cards só quando escolhida no endereço", () => {
    assert.equal(visaoDasNotas(undefined), "lista");
    assert.equal(visaoDasNotas(null), "lista");
    assert.equal(visaoDasNotas(""), "lista");
    assert.equal(visaoDasNotas("lista"), "lista");
    assert.equal(visaoDasNotas("cards"), "cards");
  });
  it("valor desconhecido, com outra caixa ou com espaço volta à Lista", () => {
    assert.equal(visaoDasNotas("quadro"), "lista");
    assert.equal(visaoDasNotas("Cards"), "lista");
    assert.equal(visaoDasNotas(" cards"), "lista");
    assert.equal(visaoDasNotas("cards,lista"), "lista");
  });
});

describe("estado das Notas fiscais no endereço (?lado, ?visao, ?de e ?ate)", () => {
  it("lê o lado, a visão e o intervalo de uma vez", () => {
    const estado = estadoDoEnderecoDasNotas(new URLSearchParams("lado=saidas&visao=cards&de=2026-11-01&ate=2026-11-15"));
    assert.deepEqual(estado, { lado: "saida", visao: "cards", intervalo: { de: "2026-11-01", ate: "2026-11-15" } });
  });
  it("sem parâmetros: Entradas, Lista e sem intervalo", () => {
    assert.deepEqual(estadoDoEnderecoDasNotas(new URLSearchParams("")), { lado: "entrada", visao: "lista", intervalo: null });
  });
  it("valores inválidos voltam ao padrão, sem derrubar o resto", () => {
    const estado = estadoDoEnderecoDasNotas(new URLSearchParams("lado=x&visao=quadro&de=2026-11-20&ate=2026-11-10"));
    assert.deepEqual(estado, { lado: "entrada", visao: "lista", intervalo: null });
    assert.deepEqual(estadoDoEnderecoDasNotas(new URLSearchParams("de=2026-11-01")).intervalo, null);
  });
});

describe("gravações da tela no endereço: a fila de chaves que voltam pelo useSearchParams", () => {
  it("gravar a mesma query que já está no endereço não enfileira nada (não haveria nova execução do efeito)", () => {
    assert.deepEqual(enfileirarGravacao([], "visao=cards", "visao=cards"), []);
    assert.deepEqual(enfileirarGravacao(["a=1"], "visao=cards", "visao=cards"), ["a=1"]);
  });
  it("uma query nova entra no fim da fila", () => {
    assert.deepEqual(enfileirarGravacao([], "", "visao=cards"), ["visao=cards"]);
    assert.deepEqual(enfileirarGravacao(["visao=cards"], "visao=cards", "lado=saidas"), ["visao=cards", "lado=saidas"]);
  });
  it("a chave da própria tela é reconhecida e some da fila, junto com as anteriores", () => {
    assert.deepEqual(reconhecerGravacao(["a=1", "b=2", "c=3"], "b=2"), { propria: true, fila: ["c=3"] });
    assert.deepEqual(reconhecerGravacao(["a=1"], "a=1"), { propria: true, fila: [] });
  });
  it("uma chave que não está na fila é navegação de fora: a fila obsoleta é descartada", () => {
    assert.deepEqual(reconhecerGravacao(["a=1", "b=2"], "x=9"), { propria: false, fila: [] });
    assert.deepEqual(reconhecerGravacao([], "x=9"), { propria: false, fila: [] });
  });
  it("A→B→A agrupado antes de o hook observar: ao reconhecer a atual, tudo o que veio antes dela sai da fila", () => {
    let fila = enfileirarGravacao([], "x", "a");
    fila = enfileirarGravacao(fila, "a", "b");
    fila = enfileirarGravacao(fila, "b", "a");
    assert.deepEqual(fila, ["a", "b", "a"]);
    const visto = reconhecerGravacao(fila, "a", "a");
    assert.deepEqual(visto, { propria: true, fila: [] });
    assert.equal(reconhecerGravacao(visto.fila, "b", "b").propria, false);
  });

  it("se a chave vista ainda não é a do endereço (o endereço andou mais), vale a primeira ocorrência e o resto espera", () => {
    assert.deepEqual(reconhecerGravacao(["a", "b", "a"], "a", "b"), { propria: true, fila: ["b", "a"] });
    assert.deepEqual(reconhecerGravacao(["a", "b"], "b", "b"), { propria: true, fila: [] });
  });

  it("gravou X, alguém navegou para Y e depois voltou para X: a volta é sincronizada, não ignorada", () => {
    let fila = enfileirarGravacao([], "", "visao=cards");
    const paraY = reconhecerGravacao(fila, "lado=saidas");
    assert.equal(paraY.propria, false);
    fila = paraY.fila;
    assert.equal(reconhecerGravacao(fila, "visao=cards").propria, false);
  });
});

describe("o local do cliente ou fornecedor na lista (Cidade – UF)", () => {
  it("mostra cidade e UF, com travessão", () => {
    assert.equal(localDaContraparte({ cidade: "Manaus", uf: "AM" }), "Manaus – AM");
    assert.equal(localDaContraparte({ cidade: "  São Paulo ", uf: " SP " }), "São Paulo – SP");
  });
  it("sem UF, só a cidade; sem cidade, nada (a UF sozinha não aparece)", () => {
    assert.equal(localDaContraparte({ cidade: "Manaus" }), "Manaus");
    assert.equal(localDaContraparte({ uf: "AM" }), "");
    assert.equal(localDaContraparte({}), "");
    assert.equal(localDaContraparte({ cidade: "   ", uf: "AM" }), "");
  });
});
