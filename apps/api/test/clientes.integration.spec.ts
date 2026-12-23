import { randomInt, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { clientContactInputSchema, createClientRequestSchema, updateClientRequestSchema } from "@plugga/shared";

import { AuditAppender } from "../src/audit/audit-appender.js";
import { PrismaClientesRepository } from "../src/clientes/prisma-clientes.repository.js";
import { AcessoNegado, Conflito, NaoEncontrado, RequisicaoInvalida } from "../src/common/errors/dominio.js";
import type { AuthPrincipal } from "../src/core/auth/auth.types.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

/**
 * Cadastro único de clientes (PLU-268) contra o Postgres de verdade: índice
 * único do documento, contato principal, busca por dígitos e máscara da lista.
 *
 *     pnpm --filter @plugga/api test:clientes
 *
 * Os documentos são da faixa sintética do projeto (CNPJ 99999…, CPF 999999…),
 * gerados a cada execução com dígito verificador válido.
 */
const HABILITADO = process.env.RUN_CLIENTES_INTEGRATION_TESTS === "true";
const PRAZO_MS = 60_000;

function digitoVerificador(base: number[], pesos: number[]): number {
  const resto = base.reduce((soma, d, i) => soma + d * pesos[i]!, 0) % 11;
  return resto < 2 ? 0 : 11 - resto;
}

function gerarCnpj(): string {
  const base = [9, 9, 9, 9, 9, ...Array.from({ length: 7 }, () => randomInt(10))];
  const d1 = digitoVerificador(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digitoVerificador([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}

function gerarCpf(): string {
  const base = [9, 9, 9, 9, 9, 9, ...Array.from({ length: 3 }, () => randomInt(10))];
  const d1 = digitoVerificador(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digitoVerificador([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}

const telefoneAleatorio = () => `92${9}${randomInt(10_000_000, 99_999_999)}`;

describe.skipIf(!HABILITADO)("clientes: cadastro único no Postgres", () => {
  const prisma = new PrismaService();
  const repositorio = new PrismaClientesRepository(prisma, new AuditAppender());
  const marca = `cli-${randomUUID().slice(0, 8)}`;
  let principal: AuthPrincipal;
  let semPapelId: string;

  // Mesma validação e normalização que o controller aplica antes do repositório.
  const criar = (dados: unknown) => repositorio.create(createClientRequestSchema.parse(dados), principal);
  const editar = (id: string, dados: unknown) => repositorio.update(id, updateClientRequestSchema.parse(dados), principal);
  const adicionarContato = (id: string, dados: unknown) => repositorio.addContact(id, clientContactInputSchema.parse(dados), principal);

  beforeAll(async () => {
    await prisma.$connect();
    // Banco de teste recém-migrado não tem o seed: o papel é garantido aqui.
    const admin = await prisma.role.upsert({ where: { key: "admin" }, create: { key: "admin", name: "Admin" }, update: {} });
    const dono = await prisma.user.create({
      data: { email: `${marca}-dono@teste.local`, name: `${marca} Dono`, platformRoles: { create: { roleId: admin.id } } },
    });
    const semPapel = await prisma.user.create({ data: { email: `${marca}-sem-papel@teste.local`, name: `${marca} Sem papel` } });
    principal = { id: dono.id, kind: "user", acesso: { plataforma: "admin", departamentos: [] } };
    semPapelId = semPapel.id;
  }, PRAZO_MS);

  afterAll(async () => {
    // O event_log é só de inserção: o rastro fica, apontando para ids únicos.
    await prisma.leadDocument.deleteMany({ where: { deal: { title: { startsWith: marca } } } });
    await prisma.deal.deleteMany({ where: { title: { startsWith: marca } } });
    await prisma.pipeline.deleteMany({ where: { name: { startsWith: marca } } });
    await prisma.client.deleteMany({ where: { name: { startsWith: marca } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: marca } } });
    await prisma.$disconnect();
  }, PRAZO_MS);

  it(
    "cadastra prospect sem documento, com quem cadastra como responsável e auditoria sem dado pessoal",
    async () => {
      const { client } = await criar({ personType: "pj", name: `${marca} Logística`, phone: telefoneAleatorio(), document: null });

      expect(client.document).toBeNull();
      expect(client.owner?.id).toBe(principal.id);
      const eventos = await prisma.eventLog.findMany({ where: { eventName: "clientes.client_created", entityId: client.id } });
      expect(eventos).toHaveLength(1);
      expect(JSON.stringify(eventos[0]?.payload)).not.toContain(client.phone!);
    },
    PRAZO_MS,
  );

  it(
    "bloqueia o mesmo CNPJ num segundo cliente e o aponta como duplicata",
    async () => {
      const cnpj = gerarCnpj();
      const { client } = await criar({ personType: "pj", name: `${marca} Hotel`, email: `${marca}-h@teste.local`, document: cnpj });

      await expect(
        criar({ personType: "pj", name: `${marca} Hotel Filial`, email: `${marca}-f@teste.local`, document: cnpj }),
      ).rejects.toBeInstanceOf(Conflito);

      const { candidates } = await repositorio.duplicateCandidates({ document: cnpj }, principal);
      expect(candidates[0]).toMatchObject({ id: client.id, matchedOn: expect.arrayContaining(["document"]) });
    },
    PRAZO_MS,
  );

  it(
    "avisa, sem bloquear, quando o telefone já é de um contato de outro cliente",
    async () => {
      const telefone = telefoneAleatorio();
      const { client } = await criar({ personType: "pj", name: `${marca} Supermercado`, email: `${marca}-s@teste.local` });
      await adicionarContato(client.id, { name: "Patrícia", phone: telefone });

      const resposta = await criar({ personType: "pf", name: `${marca} Patrícia Souza`, phone: `+55 ${telefone}` });

      expect(resposta.client.id).not.toBe(client.id);
      expect(resposta.duplicateCandidates).toContainEqual(expect.objectContaining({ id: client.id, matchedOn: expect.arrayContaining(["phone"]) }));
    },
    PRAZO_MS,
  );

  it(
    "recusa responsável sem papel comercial, de diretoria ou admin",
    async () => {
      await expect(
        criar({ personType: "pj", name: `${marca} Sem dono`, phone: telefoneAleatorio(), ownerId: semPapelId }),
      ).rejects.toBeInstanceOf(RequisicaoInvalida);
    },
    PRAZO_MS,
  );

  it(
    "mantém um contato principal: o primeiro assume, outro pode tomar o lugar e o mais antigo herda na remoção",
    async () => {
      const { client } = await criar({ personType: "pj", name: `${marca} Condomínio`, email: `${marca}-c@teste.local`, primaryContact: { name: "Jorge" } });
      const jorge = client.contacts[0]!;
      expect(jorge.isPrimary).toBe(true);

      let ficha = await adicionarContato(client.id, { name: "Marta" });
      expect(ficha.contacts.find((c) => c.name === "Marta")?.isPrimary).toBe(false);

      const marta = ficha.contacts.find((c) => c.name === "Marta")!;
      ficha = await repositorio.updateContact(client.id, marta.id, { isPrimary: true }, principal);
      expect(ficha.contacts.filter((c) => c.isPrimary).map((c) => c.name)).toEqual(["Marta"]);

      ficha = await repositorio.removeContact(client.id, marta.id, principal);
      expect(ficha.contacts).toEqual([expect.objectContaining({ id: jorge.id, isPrimary: true })]);
    },
    PRAZO_MS,
  );

  it(
    "não aceita contato em cliente pessoa física",
    async () => {
      const { client } = await criar({ personType: "pf", name: `${marca} Rafael`, phone: telefoneAleatorio() });
      await expect(adicionarContato(client.id, { name: "Alguém" })).rejects.toBeInstanceOf(RequisicaoInvalida);
    },
    PRAZO_MS,
  );

  it(
    "acha pelo CNPJ formatado e pelo nome do contato, e mascara CPF e telefone na lista",
    async () => {
      const cnpj = gerarCnpj();
      const cpf = gerarCpf();
      await criar({ personType: "pj", name: `${marca} Clínica`, phone: "9230007700", document: cnpj, primaryContact: { name: `${marca} Dra Helena` } });
      await criar({ personType: "pf", name: `${marca} Marcos`, email: `${marca}-m@teste.local`, document: cpf });

      const formatado = `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
      const peloCnpj = await repositorio.list({ q: formatado }, principal);
      expect(peloCnpj.items.map((i) => i.name)).toEqual([`${marca} Clínica`]);
      expect(peloCnpj.items[0]?.phoneDisplay).toBe("(92) 3•••-7700");

      const peloContato = await repositorio.list({ q: `${marca} Dra Helena` }, principal);
      expect(peloContato.items.map((i) => i.name)).toEqual([`${marca} Clínica`]);

      const pf = await repositorio.list({ q: `${marca} Marcos` }, principal);
      expect(pf.items[0]?.documentDisplay).toBe(`•••.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-••`);
    },
    PRAZO_MS,
  );

  it(
    "na edição, guarda a data de nascimento sem deslocar o dia e não deixa apagar o último canal",
    async () => {
      const { client } = await criar({ personType: "pf", name: `${marca} Joana`, phone: telefoneAleatorio() });

      const editado = await editar(client.id, { birthDate: "1985-03-07", nationality: "brasileira" });
      expect(editado.birthDate).toBe("1985-03-07");

      await expect(editar(client.id, { phone: null })).rejects.toBeInstanceOf(RequisicaoInvalida);
    },
    PRAZO_MS,
  );
  it("Clientes permite cadastros e contatos de todos; atribuir a terceiros continua reservado a gestao", async () => {
    const usuario = await prisma.user.create({
      data: { email: `${marca}-membro@teste.local`, name: `${marca} Membro`, departamentos: { create: { departamento: "crm", nivel: "membro", telas: ["crm.clientes"] } } },
    });
    const membro: AuthPrincipal = { id: usuario.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.clientes"] }] } };
    const telefone = telefoneAleatorio();
    const { client: alheio } = await criar({ personType: "pj", name: `${marca} Restrito`, email: `${marca}-restrito@teste.local`, primaryContact: { name: `${marca} Contato restrito`, phone: telefone } });
    const { client: proprio, duplicateCandidates } = await repositorio.create(createClientRequestSchema.parse({ personType: "pj", name: `${marca} Próprio`, phone: telefone }), membro);

    expect(proprio.owner?.id).toBe(membro.id);
    expect(duplicateCandidates).toContainEqual(expect.objectContaining({ id: alheio.id }));
    expect((await repositorio.list({ q: `${marca} Contato restrito` }, membro)).items.map((item) => item.id)).toEqual([alheio.id]);
    expect((await repositorio.list({ q: marca }, membro)).items.map((item) => item.id)).toEqual(expect.arrayContaining([proprio.id, alheio.id]));
    expect((await repositorio.duplicateCandidates({ phone: telefone }, membro)).candidates.map((item) => item.id).sort()).toEqual([proprio.id, alheio.id].sort());
    expect((await repositorio.owners(membro)).items.map((item) => item.id)).toEqual([membro.id]);
    const contatoId = alheio.contacts[0]!.id;
    expect((await repositorio.get(alheio.id, membro)).contacts[0]?.id).toBe(contatoId);
    expect((await repositorio.update(alheio.id, { name: `${marca} Editado pelo membro` }, membro)).owner?.id).toBe(principal.id);
    expect((await repositorio.inactivate(alheio.id, {}, membro)).active).toBe(false);
    expect((await repositorio.activate(alheio.id, membro)).active).toBe(true);
    const comNovoContato = await repositorio.addContact(alheio.id, { name: `${marca} Novo contato` }, membro);
    expect(comNovoContato.contacts).toHaveLength(2);
    expect((await repositorio.updateContact(alheio.id, contatoId, { name: `${marca} Contato editado` }, membro)).contacts)
      .toContainEqual(expect.objectContaining({ id: contatoId, name: `${marca} Contato editado` }));
    expect((await repositorio.removeContact(alheio.id, contatoId, membro)).contacts).not.toContainEqual(expect.objectContaining({ id: contatoId }));
    await expect(repositorio.update(proprio.id, { ownerId: principal.id }, membro)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(repositorio.create(createClientRequestSchema.parse({ personType: "pj", name: `${marca} Atribuição`, phone: telefoneAleatorio(), ownerId: principal.id }), membro)).rejects.toBeInstanceOf(AcessoNegado);

    const semClientes = await prisma.user.create({ data: {
      email: `${marca}-pipeline@teste.local`, name: `${marca} Sem Clientes`,
      departamentos: { create: { departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] } },
    } });
    const pipelineOnly: AuthPrincipal = { id: semClientes.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] } };
    const eventosAntes = await prisma.eventLog.count({ where: { entityId: alheio.id } });
    for (const acao of [
      () => repositorio.get(alheio.id, pipelineOnly),
      () => repositorio.list({ q: marca }, pipelineOnly),
      () => repositorio.duplicateCandidates({ phone: telefone }, pipelineOnly),
      () => repositorio.owners(pipelineOnly),
      () => repositorio.update(alheio.id, { name: `${marca} Bloqueado` }, pipelineOnly),
      () => repositorio.inactivate(alheio.id, {}, pipelineOnly),
      () => repositorio.addContact(alheio.id, { name: `${marca} Bloqueado` }, pipelineOnly),
    ]) await expect(acao()).rejects.toBeInstanceOf(AcessoNegado);
    expect((await repositorio.get(alheio.id, principal)).name).toBe(`${marca} Editado pelo membro`);
    expect(await prisma.eventLog.count({ where: { entityId: alheio.id } })).toBe(eventosAntes);
  }, PRAZO_MS);

  it(
    "candidato duplicado traz cidade, UF e situação do cadastro",
    async () => {
      const phone = telefoneAleatorio();
      const { client } = await criar({ personType: "pj", name: `${marca} Gêmeo`, phone, city: "Parintins", state: "AM" });
      await repositorio.inactivate(client.id, {}, principal);
      const { candidates } = await repositorio.duplicateCandidates({ phone }, principal);
      expect(candidates.find((c) => c.id === client.id)).toMatchObject({ city: "Parintins", state: "AM", active: false, matchedOn: ["phone"] });
    },
    PRAZO_MS,
  );

  it(
    "tipo de cadastro: grava no cadastro e na edição da pessoa física e some quando vira pessoa jurídica",
    async () => {
      const { client } = await criar({ personType: "pf", name: `${marca} Tipo`, phone: telefoneAleatorio(), registrationType: "residencial" });
      expect(client.registrationType).toBe("residencial");
      expect((await editar(client.id, { registrationType: "rural" })).registrationType).toBe("rural");
      expect((await repositorio.list({ q: `${marca} Tipo` }, principal)).items[0]?.registrationType).toBe("rural");
      expect((await editar(client.id, { personType: "pj" })).registrationType).toBeNull();
      await expect(editar(client.id, { registrationType: "comercial" })).rejects.toBeInstanceOf(RequisicaoInvalida);
      // O banco também recusa, para quem escrever por fora do repositório.
      await expect(prisma.client.update({ where: { id: client.id }, data: { registrationType: "comercial" } })).rejects.toThrow();
    },
    PRAZO_MS,
  );

  it(
    "documentos do cliente: reúne os prontos e não arquivados de todos os negócios dele, e só para quem opera o comercial",
    async () => {
      const { client: cliente } = await criar({ personType: "pj", name: `${marca} Docs`, phone: telefoneAleatorio() });
      const { client: outroCliente } = await criar({ personType: "pj", name: `${marca} Docs de outro`, phone: telefoneAleatorio() });
      const pipeline = await prisma.pipeline.create({
        data: { companyId: "plugga", name: `${marca} docs`, color: "#0077FF", valueLabel: "Valor", wonLabel: "Ganho", lostLabel: "Perdido", stages: { create: { name: "Etapa", color: "#0077FF", position: 0 } } },
        include: { stages: true },
      });
      const negocio = (clientId: string, title: string) => prisma.deal.create({ data: { pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, clientId, ownerId: principal.id, title: `${marca} ${title}`, position: 0 } });
      const [a, b, deOutro] = [await negocio(cliente.id, "Projeto A"), await negocio(cliente.id, "Projeto B"), await negocio(outroCliente.id, "Projeto C")];
      const documento = (dealId: string, nome: string, extra: Record<string, unknown> = {}) => prisma.leadDocument.create({
        data: {
          dealId, category: "procuracao_contrato", originalName: nome, safeName: nome, detectedMime: "application/pdf", sizeBytes: 10, storageBucket: "teste",
          storageKey: `${marca}/${randomUUID()}`, sha256: randomUUID().replace(/-/g, "").repeat(2), uploadState: "ready", uploadedById: principal.id, ...extra,
        },
      });
      const maisAntigo = await documento(a.id, "a.pdf", { createdAt: new Date("2026-01-01T10:00:00Z") });
      const maisNovo = await documento(b.id, "b.pdf", { createdAt: new Date("2026-02-01T10:00:00Z") });
      await documento(a.id, "arquivado.pdf", { archivedAt: new Date(), archivedById: principal.id });
      await documento(a.id, "pendente.pdf", { uploadState: "pending" });
      await documento(deOutro.id, "de-outro.pdf");

      const lista = await repositorio.documents(cliente.id, principal);
      expect(lista.documents.map((d) => d.id)).toEqual([maisNovo.id, maisAntigo.id]);
      expect(lista.documents[0]).toMatchObject({ dealId: b.id, originalName: "b.pdf", canPreview: true, archivedAt: null, negocio: { id: b.id, title: `${marca} Projeto B` } });
      expect(lista.documents[0]!.uploadedBy?.id).toBe(principal.id);
      expect((await repositorio.documents(outroCliente.id, principal)).documents).toHaveLength(1);

      const soClientes = await prisma.user.create({ data: { email: `${marca}-so-clientes@teste.local`, name: `${marca} Só clientes`, departamentos: { create: { departamento: "crm", nivel: "membro", telas: ["crm.clientes"] } } } });
      const principalSoClientes: AuthPrincipal = { id: soClientes.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.clientes"] }] } };
      expect((await repositorio.documents(cliente.id, principalSoClientes)).documents).toEqual([]);
      await expect(repositorio.documents("00000000-0000-4000-8000-0000000009ff", principal)).rejects.toBeInstanceOf(NaoEncontrado);
      await expect(repositorio.documents(cliente.id, { id: semPapelId, kind: "user", acesso: { plataforma: null, departamentos: [] } })).rejects.toBeInstanceOf(AcessoNegado);

    },
    PRAZO_MS,
  );

  it(
    "negócios do cliente: o arquivado vem marcado, para a ficha não gravar nele",
    async () => {
      const { client: cliente } = await criar({ personType: "pj", name: `${marca} Arquivo`, phone: telefoneAleatorio() });
      const pipeline = await prisma.pipeline.create({
        data: { companyId: "plugga", name: `${marca} arquivo`, color: "#0077FF", valueLabel: "Valor", wonLabel: "Ganho", lostLabel: "Perdido", stages: { create: { name: "Etapa", color: "#0077FF", position: 0 } } },
        include: { stages: true },
      });
      const negocio = (title: string, archivedAt: Date | null) => prisma.deal.create({ data: { pipelineId: pipeline.id, stageId: pipeline.stages[0]!.id, clientId: cliente.id, ownerId: principal.id, title: `${marca} ${title}`, position: 0, archivedAt } });
      const ativo = await negocio("Ativo", null);
      const arquivado = await negocio("Arquivado", new Date());

      const { deals } = await repositorio.deals(cliente.id, principal);

      expect(deals.map((d) => [d.id, d.archived])).toEqual([[arquivado.id, true], [ativo.id, false]]);
    },
    PRAZO_MS,
  );
});
