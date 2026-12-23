import { describe, expect, it } from "vitest";
import type { Acesso } from "@plugga/shared";

import {
  PROBLEMA_DO_XML_ILEGIVEL,
  avisosDoXml,
  conferirArquivoDaNota,
  condicaoDaSituacaoDasNotas,
  cruzarComANota,
  diferencasDosCampos,
  etapaImpedeBaixaDaNota,
  mensagemDoNumeroRepetido,
  motivoDaExclusao,
  motivosDeCancelamentoDistintos,
  nomeDoArquivoDaNotaNoZip,
  ordemDasNotas,
  papelNasNotas,
  problemaDaDataDaNota,
  tiposDeArquivoDoZip,
} from "./notas-fiscais.rules";

const acesso = (telas: string[], nivel: "membro" | "gerente" = "membro"): Acesso => ({
  plataforma: null,
  departamentos: [{ departamento: "financeiro", nivel, telas: telas as never }],
});

describe("o papel nas notas fiscais (PLU-361)", () => {
  it("a tela Fiscal vê e registra as duas listas; corrigir é da gerência", () => {
    expect(papelNasNotas(acesso(["financeiro.fiscal"]))).toEqual({ entradas: true, saidas: true, registraEntradas: true, registraSaidas: true, gerencia: false });
    expect(papelNasNotas(acesso(["financeiro.fiscal"], "gerente")).gerencia).toBe(true);
  });
  it("Contas a receber vê e registra só as entradas; Contas a pagar vê só as saídas e não registra", () => {
    expect(papelNasNotas(acesso(["financeiro.receber"]))).toEqual({ entradas: true, saidas: false, registraEntradas: true, registraSaidas: false, gerencia: false });
    expect(papelNasNotas(acesso(["financeiro.pagar"]))).toEqual({ entradas: false, saidas: true, registraEntradas: false, registraSaidas: false, gerencia: false });
  });
  it("a gerência do Financeiro sem a tela Fiscal não altera notas, como o RLS exige", () => {
    expect(papelNasNotas(acesso(["financeiro.receber"], "gerente")).gerencia).toBe(false);
  });
  it("a plataforma (admin) faz tudo; sem acesso, nada", () => {
    expect(papelNasNotas({ plataforma: "admin", departamentos: [] })).toEqual({ entradas: true, saidas: true, registraEntradas: true, registraSaidas: true, gerencia: true });
    expect(papelNasNotas(undefined)).toEqual({ entradas: false, saidas: false, registraEntradas: false, registraSaidas: false, gerencia: false });
  });
});

describe("a data de emissão (PLU-361)", () => {
  it("não pode ser depois de hoje", () => {
    expect(problemaDaDataDaNota("2026-11-27", "2026-11-27")).toBeNull();
    expect(problemaDaDataDaNota("2026-11-28", "2026-11-27")).toBe("A data de emissão não pode ser depois de hoje.");
  });
});

describe("as diferenças da correção (PLU-361)", () => {
  it("só entram os campos que mudaram, com o antes e o depois", () => {
    expect(diferencasDosCampos(
      { numero: "10", valor: "5.00", serie: null, contraparte: "Alameda" },
      { numero: "11", valor: "5.00", serie: "1", contraparte: "Alameda" },
    )).toEqual({ numero: { de: "10", para: "11" }, serie: { de: null, para: "1" } });
  });
  it("sem mudança, vazio", () => {
    expect(diferencasDosCampos({ numero: "10" }, { numero: "10" })).toEqual({});
  });
});

describe("a etapa que impede cancelar ou excluir (PLU-361)", () => {
  it("do boleto em diante a nota já sustenta uma cobrança emitida", () => {
    for (const etapa of ["boleto_gerado", "enviada", "recebida", "conciliada"] as const) expect(etapaImpedeBaixaDaNota(etapa, false)).toBe(true);
  });
  it("antes disso, e na saída, a nota se cancela", () => {
    for (const etapa of ["aberta", "aprovada", "paga", "gerada", "nf_emitida"] as const) expect(etapaImpedeBaixaDaNota(etapa, false)).toBe(false);
    // A cobrança cancelada não sustenta nada.
    for (const etapa of ["boleto_gerado", "enviada"] as const) expect(etapaImpedeBaixaDaNota(etapa, true)).toBe(false);
  });
});

describe("o número repetido (PLU-361)", () => {
  it("na entrada, cita a empresa, o dia e o cliente", () => {
    expect(mensagemDoNumeroRepetido({ tipo: "entrada", empresa: "plugga", numero: "1287", emitidaEm: "2026-11-20", contraparte: "Mercado Ponte Nova", registradaPor: "Ana" }))
      .toBe("A Plugga já emitiu a nota nº 1287, em 20/11/2026, para Mercado Ponte Nova.");
  });
  it("na saída, cita o fornecedor", () => {
    expect(mensagemDoNumeroRepetido({ tipo: "saida", empresa: "waze", numero: "45901", emitidaEm: "2026-11-20", contraparte: "Solar Peças", registradaPor: "Ana" }))
      .toBe("A nota nº 45901 de Solar Peças já está registrada na Waze Energia, emitida em 20/11/2026.");
  });
});

const NS = "http://www.portalfiscal.inf.br/nfe";
const CHAVE = "13261199999001000159550010000459011000459019";
const xml = (chave = CHAVE, numero = "45901", emitente = "99999001000159", serie = "1") =>
  `<?xml version="1.0"?><nfeProc xmlns="${NS}"><NFe><infNFe Id="NFe${chave}"><ide><serie>${serie}</serie><nNF>${numero}</nNF></ide><emit><CNPJ>${emitente}</CNPJ></emit></infNFe></NFe></nfeProc>`;
const pdf = Buffer.from("%PDF-1.7\n%conteudo");

describe("conferir o arquivo da nota (PLU-361)", () => {
  const esperado = { numero: "45901", serie: "1" as string | null, chaveDeAcesso: CHAVE as string | null };
  it("PDF: o formato sai do conteúdo, o nome não conta", () => {
    expect(conferirArquivoDaNota(pdf, "qualquer.xml", esperado)).toMatchObject({ formato: "pdf", tipo: "application/pdf", problemas: [], avisos: [], identidade: null });
  });
  it("XML da NF-e que bate com o informado passa, e devolve o que leu e a identidade para guardar", () => {
    const r = conferirArquivoDaNota(Buffer.from(xml()), "nota.pdf", esperado);
    expect(r).toMatchObject({ formato: "xml", tipo: "application/xml", problemas: [], avisos: [], identidade: { numero: "45901", serie: "1", chave: CHAVE } });
    expect(r.dados?.emitenteDocumento).toBe("99999001000159");
  });
  it("XML com chave, número ou série diferentes do informado é recusado, por campo", () => {
    const r = conferirArquivoDaNota(Buffer.from(xml(CHAVE.replace(/9$/, "8"), "7", undefined, "2")), "n.xml", esperado);
    expect(r.problemas.map((p) => p.campo).sort()).toEqual(["chaveDeAcesso", "numero", "serie"]);
  });
  it("sem chave ou série informadas, não há o que cruzar com elas", () => {
    expect(conferirArquivoDaNota(Buffer.from(xml()), "n.xml", { numero: "45901", serie: null, chaveDeAcesso: null }).problemas).toEqual([]);
  });
  it("o XML com raiz de NF-e e sem os campos é recusado, e não passa por municipal", () => {
    const r = conferirArquivoDaNota(Buffer.from(xml("123")), "n.xml", esperado);
    expect(r.formato).toBe("xml");
    expect(r.problemas).toEqual([{ campo: "arquivo", problema: "O XML se declara NF-e, mas não foi possível lê-lo (sem o número, a série ou a chave). Envie o XML original da NF-e ou o PDF." }]);
  });
  it("o XML de NF-e sem a série (obrigatória no leiaute) é recusado, e a série 0 passa", () => {
    const semSerie = Buffer.from(xml().replace("<serie>1</serie>", ""));
    expect(conferirArquivoDaNota(semSerie, "n.xml", esperado).problemas).toEqual([{ campo: "arquivo", problema: PROBLEMA_DO_XML_ILEGIVEL }]);
    expect(conferirArquivoDaNota(semSerie, "n.xml", null).problemas).toHaveLength(1);
    expect(conferirArquivoDaNota(Buffer.from(xml(CHAVE, "45901", undefined, "0")), "n.xml", { numero: "45901", serie: "0", chaveDeAcesso: null })).toMatchObject({ problemas: [], identidade: { serie: "0" } });
    expect(conferirArquivoDaNota(Buffer.from(xml(CHAVE, "45901", undefined, "0")), "n.xml", { numero: "45901", serie: "1", chaveDeAcesso: null }).problemas.map((p) => p.campo)).toEqual(["serie"]);
  });
  it("o XML que começa por comentário, instrução, BOM ou muitos espaços chega ao leitor", () => {
    const corpo = xml().replace('<?xml version="1.0"?>', "");
    for (const inicio of ["<!-- emissor -->", '<?xml-stylesheet href="a.xsl"?>', " ".repeat(300), "\uFEFF<!-- c -->"]) {
      expect(conferirArquivoDaNota(Buffer.from(inicio + corpo), "n.xml", esperado), JSON.stringify(inicio.slice(0, 20))).toMatchObject({ formato: "xml", problemas: [], identidade: { numero: "45901" } });
    }
  });
  it("o XML malformado, com DTD ou acima dos tetos do leitor é recusado, qualquer que seja o tipo", () => {
    const comDtd = xml().replace("<nfeProc", '<!DOCTYPE x [<!ENTITY a "b">]><nfeProc');
    for (const ruim of [xml().slice(0, 150), xml().replace("</ide>", "</emit>"), comDtd, "<CompNfse><Nfse></CompNfse>"]) {
      const r = conferirArquivoDaNota(Buffer.from(ruim), "n.xml", esperado);
      expect(r.problemas).toEqual([{ campo: "arquivo", problema: "O XML está malformado, tem DTD ou passa dos limites de leitura. Envie o XML original da nota ou o PDF." }]);
    }
  });
  it("o prólogo grande antes da raiz não faz um XML de NF-e passar por outro tipo", () => {
    const grande = xml().replace('<?xml version="1.0"?>', `<?xml version="1.0"?><!-- ${"x".repeat(6000)} -->`);
    expect(conferirArquivoDaNota(Buffer.from(grande), "n.xml", esperado)).toMatchObject({ identidade: { numero: "45901" }, problemas: [], avisos: [] });
    const semCampos = `<?xml version="1.0"?><!-- ${"x".repeat(6000)} --><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe/></nfeProc>`;
    expect(conferirArquivoDaNota(Buffer.from(semCampos), "n.xml", esperado).problemas).toHaveLength(1);
  });
  it("XML de outro tipo (uma NFS-e municipal) é aceito sem cruzar nada, com aviso", () => {
    expect(conferirArquivoDaNota(Buffer.from('<?xml version="1.0"?><CompNfse><Numero>7</Numero></CompNfse>'), "n.xml", esperado))
      .toMatchObject({ formato: "xml", problemas: [], dados: null, identidade: null, avisos: ["O XML não é de NF-e: não foi conferido com o número, a série e a chave informados."] });
  });
  it("o que não é PDF nem XML, vazio ou grande demais não passa", () => {
    expect(conferirArquivoDaNota(Buffer.from("MZ\u0090\u0000bin"), "n.pdf", esperado).formato).toBeNull();
    expect(conferirArquivoDaNota(Buffer.alloc(0), "n.pdf", esperado).formato).toBeNull();
    expect(conferirArquivoDaNota(Buffer.alloc(25 * 1024 * 1024 + 1, 0x20), "n.pdf", esperado).grande).toBe(true);
  });
  it("o XML tem de caber nos 2 MB do leitor: acima disso é recusado, nunca guardado sem leitura", () => {
    const grande = Buffer.from(xml() + " ".repeat(2 * 1024 * 1024));
    expect(conferirArquivoDaNota(grande, "n.xml", esperado)).toMatchObject({ formato: "xml", xmlGrande: true, identidade: null });
  });
  it("o PDF pode ter até 25 MB", () => {
    expect(conferirArquivoDaNota(Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(24 * 1024 * 1024)]), "n.pdf", esperado)).toMatchObject({ formato: "pdf", grande: false });
  });
});

describe("a identidade do XML contra a nota que o guarda (PLU-361)", () => {
  const identidade = { numero: "45901", serie: "1", chave: CHAVE };
  it("bate quando número, série e chave são os mesmos", () => {
    expect(cruzarComANota(identidade, { numero: "45901", serie: "1", chaveDeAcesso: CHAVE })).toEqual([]);
  });
  it("série e chave não informadas na nota não contradizem o XML; o número sim", () => {
    expect(cruzarComANota(identidade, { numero: "45901", serie: null, chaveDeAcesso: null })).toEqual([]);
    expect(cruzarComANota(identidade, { numero: "45902", serie: null, chaveDeAcesso: null }).map((p) => p.campo)).toEqual(["numero"]);
  });
  it("com a série do XML, apagar a série da nota é recusado quando se exige a série", () => {
    expect(cruzarComANota(identidade, { numero: "45901", serie: null, chaveDeAcesso: null }, { serieObrigatoria: true }).map((p) => p.campo)).toEqual(["serie"]);
    expect(cruzarComANota(identidade, { numero: "45901", serie: "1", chaveDeAcesso: null }, { serieObrigatoria: true })).toEqual([]);
  });
  it("diz qual campo diverge", () => {
    expect(cruzarComANota(identidade, { numero: "1", serie: "2", chaveDeAcesso: CHAVE.replace(/9$/, "8") }).map((p) => p.campo).sort()).toEqual(["chaveDeAcesso", "numero", "serie"]);
  });
});

describe("os avisos do XML (PLU-361)", () => {
  const dados = (emitenteDocumento: string | null, destinatarioDocumento: string | null) => ({ numero: "1", serie: null, chave: null, emitidaEm: null, valor: null, emitente: null, emitenteDocumento, destinatario: null, destinatarioDocumento });
  it("na entrada, quem emitiu é a empresa: CNPJ diferente é aviso, não recusa", () => {
    expect(avisosDoXml(dados("99999002000101", null), "entrada", "99999001000159")).toEqual(["O CNPJ do emitente do XML não é o da empresa da nota."]);
    expect(avisosDoXml(dados("99999001000159", null), "entrada", "99999001000159")).toEqual([]);
  });
  it("na saída, quem recebeu é a empresa", () => {
    expect(avisosDoXml(dados(null, "99999002000101"), "saida", "99999001000159")).toEqual(["O CNPJ do destinatário do XML não é o da empresa da nota."]);
  });
  it("sem CNPJ da empresa ou no XML, nada a avisar", () => {
    expect(avisosDoXml(dados("99999002000101", null), "entrada", null)).toEqual([]);
    expect(avisosDoXml(dados(null, null), "entrada", "99999001000159")).toEqual([]);
    expect(avisosDoXml(null, "entrada", "99999001000159")).toEqual([]);
  });
});

describe("a situação da lista de notas (Figma 05A)", () => {
  it("todas traz a viva e a cancelada; canceladas, só a cancelada; sem lançamento e sem arquivo, só a viva", () => {
    expect(condicaoDaSituacaoDasNotas("todas")).toEqual({ estados: ["viva", "cancelada"], semLancamento: false, semArquivo: false });
    expect(condicaoDaSituacaoDasNotas("canceladas")).toEqual({ estados: ["cancelada"], semLancamento: false, semArquivo: false });
    expect(condicaoDaSituacaoDasNotas("sem_lancamento")).toEqual({ estados: ["viva"], semLancamento: true, semArquivo: false });
    expect(condicaoDaSituacaoDasNotas("sem_arquivo")).toEqual({ estados: ["viva"], semLancamento: false, semArquivo: true });
  });
});

describe("a ordem da lista de notas", () => {
  it("a coluna escolhida vem primeiro, no sentido pedido, e as outras desempatam do mais recente ao mais antigo", () => {
    expect(ordemDasNotas("emissao", "desc")).toEqual([{ coluna: "emitida_em", sentido: "DESC" }, { coluna: "numero", sentido: "DESC" }]);
    expect(ordemDasNotas("emissao", "asc")).toEqual([{ coluna: "emitida_em", sentido: "ASC" }, { coluna: "numero", sentido: "DESC" }]);
    expect(ordemDasNotas("numero", "asc")).toEqual([{ coluna: "numero", sentido: "ASC" }, { coluna: "emitida_em", sentido: "DESC" }]);
    expect(ordemDasNotas("valor", "desc")).toEqual([{ coluna: "valor", sentido: "DESC" }, { coluna: "emitida_em", sentido: "DESC" }, { coluna: "numero", sentido: "DESC" }]);
  });
});

describe("o motivo da exclusão e os motivos de cancelamento oferecidos", () => {
  it("sem motivo (ou só espaços), a exclusão grava o texto padrão; com motivo, o dele sem espaços nas pontas", () => {
    expect(motivoDaExclusao(undefined)).toBe("Registrada por engano.");
    expect(motivoDaExclusao("   ")).toBe("Registrada por engano.");
    expect(motivoDaExclusao("  Nota de outro cliente. ")).toBe("Nota de outro cliente.");
  });

  it("os motivos vêm sem repetição por maiúscula, acento e espaço (vale a grafia mais recente) e sem o texto padrão da exclusão", () => {
    expect(motivosDeCancelamentoDistintos([
      "Emitida em duplicidade.", "  emitida   EM duplicidade. ", null, "", "Registrada por engano.", "registrada POR engano.", "Serviço não prestado", "servico nao prestado",
    ])).toEqual(["Emitida em duplicidade.", "Serviço não prestado"]);
    expect(motivosDeCancelamentoDistintos([])).toEqual([]);
  });

  it("devolve até 30 motivos, os mais recentes", () => {
    const textos = Array.from({ length: 45 }, (_, i) => `Motivo ${i + 1}`);
    const motivos = motivosDeCancelamentoDistintos(textos);
    expect(motivos).toHaveLength(30);
    expect(motivos[0]).toBe("Motivo 1");
    expect(motivos[29]).toBe("Motivo 30");
  });
});

describe("o .zip dos arquivos das notas", () => {
  it("o formato escolhe os tipos de arquivo que entram", () => {
    expect(tiposDeArquivoDoZip("todos")).toEqual(["application/pdf", "application/xml"]);
    expect(tiposDeArquivoDoZip("pdf")).toEqual(["application/pdf"]);
    expect(tiposDeArquivoDoZip("xml")).toEqual(["application/xml"]);
  });

  it("o nome dentro do .zip leva o dia, o número e a contraparte, sem barra nem caractere que o sistema de arquivos não aceita", () => {
    expect(nomeDoArquivoDaNotaNoZip({ emitidaEm: "2026-11-20", numero: "1287", contraparte: "Fulano / Beltrano: S.A.", tipoDoArquivo: "application/pdf" })).toBe("2026-11-20 · NF nº 1287 · Fulano - Beltrano- S.A..pdf");
    expect(nomeDoArquivoDaNotaNoZip({ emitidaEm: "2026-11-20", numero: "5", contraparte: "../../x", tipoDoArquivo: "application/xml" })).not.toMatch(/[\\/]/);
    expect(nomeDoArquivoDaNotaNoZip({ emitidaEm: "2026-11-20", numero: "5", contraparte: "  ", tipoDoArquivo: "application/xml" })).toBe("2026-11-20 · NF nº 5 · Sem nome.xml");
  });
});
