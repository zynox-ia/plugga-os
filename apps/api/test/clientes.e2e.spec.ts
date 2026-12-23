import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  ClientContactInput,
  ClientDealsResponse,
  ClientDetail,
  ClientDocumentsResponse,
  ClientHistoryResponse,
  ClientDuplicateCandidatesResponse,
  ClientNote,
  ClientOwnersResponse,
  ClientSelectionQuery,
  ClientSelectionResponse,
  CreateClientNoteRequest,
  CreateClientRequest,
  CreateClientResponse,
  DuplicateCandidatesQuery,
  InactivateClientRequest,
  UpdateClientContactRequest,
  ListClientNotesResponse,
  ListClientsQuery,
  ListClientsResponse,
  UpdateClientRequest,
} from "@plugga/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "../src/app.module";
import { paraItemDeLista } from "../src/clientes/clientes.rules";
import { ClientesRepository } from "../src/clientes/clientes.repository";
import { AuthContext, type AuthPrincipal } from "../src/core/auth/auth.types";
import { exigeAcessoATela, exigeAtribuicaoPermitida, gerenciaRegistros } from "../src/core/auth/escopo-registros";
import { Conflito, NaoEncontrado } from "../src/common/errors/dominio";

// Documento da faixa sintética do projeto (scripts/dados-sinteticos.mjs), com dígito verificador válido.
const CNPJ = "99999001000159";
const DONO = { id: "00000000-0000-4000-8000-000000000001", name: "Ana" };

function cliente(dados: Partial<ClientDetail> & Pick<ClientDetail, "id" | "name">): ClientDetail {
  return {
    personType: "pj",
    legalName: null,
    document: null,
    phone: null,
    email: null,
    postalCode: null,
    street: null,
    addressComplement: null,
    district: null,
    city: null,
    state: null,
    owner: DONO,
    origin: null,
    notes: null,
    rg: null,
    rgIssuer: null,
    nationality: null,
    birthDate: null,
    registrationType: null,
    active: true,
    contacts: [],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...dados,
  };
}

const CLIENT_A = cliente({ id: "00000000-0000-4000-8000-000000000101", name: "Hotel Rio Negro", document: CNPJ, phone: "92900000000" });
const CLIENT_B = cliente({ id: "00000000-0000-4000-8000-000000000102", name: "Amazonas Clean", email: "contato@clean.example" });
const CLIENT_ALHEIO = cliente({ id: "00000000-0000-4000-8000-000000000103", name: "Cliente restrito", owner: { id: "00000000-0000-4000-8000-000000000099", name: "Outra pessoa" } });
const CONTATO_ID = "00000000-0000-4000-8000-000000000201";

const publica = (nota: ClientNote & { clientId: string }): ClientNote => ({ id: nota.id, body: nota.body, author: nota.author, createdAt: nota.createdAt });

/** Repositório em memória: o teste cobre rotas, papéis e validação; as regras de banco têm teste próprio. */
class InMemoryClientesRepository extends ClientesRepository {
  clients = [CLIENT_A, CLIENT_B, CLIENT_ALHEIO];
  notas: Array<ClientNote & { clientId: string }> = [];

  async selecaoNegocio(query: ClientSelectionQuery, principal: AuthPrincipal): Promise<ClientSelectionResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const termo = query.q.toLowerCase();
    const items = this.clients.filter((c) => c.active && (c.name.toLowerCase().includes(termo) || (c.document ?? "").includes(termo))).slice(0, 8);
    return { items: items.map((c) => {
      const item = paraItemDeLista({ ...c, updatedAt: new Date(c.updatedAt), contacts: c.contacts.map((ct) => ({ ...ct, createdAt: new Date(ct.createdAt) })) });
      return { id: item.id, name: item.name, documentDisplay: item.documentDisplay, primaryContactName: item.primaryContactName, city: item.city };
    }) };
  }

  async list(query: ListClientsQuery, principal: AuthPrincipal): Promise<ListClientsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const termo = query.q?.toLowerCase();
    const itens = this.clients.filter((c) => (!termo || c.name.toLowerCase().includes(termo) || (c.document ?? "").includes(termo)));
    return {
      items: itens.map((c) =>
        paraItemDeLista({ ...c, updatedAt: new Date(c.updatedAt), contacts: c.contacts.map((ct) => ({ ...ct, createdAt: new Date(ct.createdAt) })) }),
      ),
    };
  }

  async deals(id: string, principal: AuthPrincipal): Promise<ClientDealsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!this.clients.some((c) => c.id === id)) throw new NaoEncontrado("Cliente não encontrado.");
    return { deals: [], projects: [], proposals: [], failures: 0 };
  }

  async documents(clientId: string, principal: AuthPrincipal): Promise<ClientDocumentsResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!this.clients.some((c) => c.id === clientId)) throw new NaoEncontrado("Cliente não encontrado.");
    return { documents: [] };
  }

  async history(clientId: string, principal: AuthPrincipal): Promise<ClientHistoryResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!this.clients.some((c) => c.id === clientId)) throw new NaoEncontrado("Cliente não encontrado.");
    return { events: [] };
  }

  async listNotes(clientId: string, principal: AuthPrincipal): Promise<ListClientNotesResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!this.clients.some((c) => c.id === clientId)) throw new NaoEncontrado("Cliente não encontrado.");
    return { items: this.notas.filter((n) => n.clientId === clientId).map(publica).reverse() };
  }

  async addNote(clientId: string, input: CreateClientNoteRequest, principal: AuthPrincipal): Promise<ClientNote> {
    exigeAcessoATela(principal, "crm.clientes");
    if (!this.clients.some((c) => c.id === clientId)) throw new NaoEncontrado("Cliente não encontrado.");
    const nota = { id: `00000000-0000-4000-8000-0000000003${String(this.notas.length).padStart(2, "0")}`, clientId, body: input.body, author: DONO, createdAt: "2026-10-02T00:00:00.000Z" };
    this.notas.push(nota);
    return publica(nota);
  }

  async get(id: string, principal: AuthPrincipal): Promise<ClientDetail> {
    const encontrado = this.clients.find((c) => c.id === id);
    if (!encontrado) throw new NaoEncontrado("Cliente não encontrado.");
    exigeAcessoATela(principal, "crm.clientes");
    return encontrado;
  }

  async create(input: CreateClientRequest, principal: AuthPrincipal): Promise<CreateClientResponse> {
    exigeAtribuicaoPermitida(principal, input.ownerId ?? principal.id, "crm");
    if (input.document && this.clients.some((c) => c.document === input.document)) throw new Conflito("Já existe um cliente com este CNPJ.");
    const novo = cliente({ id: "00000000-0000-4000-8000-000000000199", name: input.name, document: input.document ?? null, phone: input.phone ?? null });
    const duplicateCandidates = input.phone === CLIENT_A.phone ? [{ id: CLIENT_A.id, name: CLIENT_A.name, personType: "pj" as const, matchedOn: ["phone" as const], city: CLIENT_A.city, state: CLIENT_A.state, active: CLIENT_A.active }] : [];
    return { client: novo, duplicateCandidates };
  }

  async update(id: string, input: UpdateClientRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    const atual = await this.get(id, principal);
    if (input.ownerId !== undefined && input.ownerId !== atual.owner?.id) exigeAtribuicaoPermitida(principal, input.ownerId, "crm");
    return { ...atual, ...(input.name ? { name: input.name } : {}) };
  }

  async activate(id: string, principal: AuthPrincipal): Promise<ClientDetail> {
    return { ...(await this.get(id, principal)), active: true };
  }

  async inactivate(id: string, _input: InactivateClientRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    return { ...(await this.get(id, principal)), active: false };
  }

  async duplicateCandidates(query: DuplicateCandidatesQuery, principal: AuthPrincipal): Promise<ClientDuplicateCandidatesResponse> {
    exigeAcessoATela(principal, "crm.clientes");
    const candidates = query.document && query.document.replace(/\D/g, "") === CNPJ
      ? [{ id: CLIENT_A.id, name: CLIENT_A.name, personType: "pj" as const, matchedOn: ["document" as const], city: CLIENT_A.city, state: CLIENT_A.state, active: CLIENT_A.active }]
      : [];
    return { candidates };
  }

  async owners(principal: AuthPrincipal): Promise<ClientOwnersResponse> {
    return { items: [DONO].filter((owner) => gerenciaRegistros(principal, "crm") || owner.id === principal.id)
      .map((owner) => ({ ...owner, isCurrentUser: owner.id === principal.id })) };
  }

  async addContact(clientId: string, input: ClientContactInput, principal: AuthPrincipal): Promise<ClientDetail> {
    const atual = await this.get(clientId, principal);
    const contato = {
      id: CONTATO_ID,
      name: input.name,
      jobTitle: input.jobTitle ?? null,
      role: input.role ?? null,
      phone: input.phone ?? null,
      phoneIsWhatsapp: input.phoneIsWhatsapp ?? false,
      email: input.email ?? null,
      isPrimary: true,
      cpf: input.cpf ?? null,
      rg: input.rg ?? null,
      createdAt: "2026-10-19T00:00:00.000Z",
      updatedAt: "2026-10-19T00:00:00.000Z",
    };
    return { ...atual, contacts: [contato] };
  }

  async updateContact(clientId: string, _contactId: string, _input: UpdateClientContactRequest, principal: AuthPrincipal): Promise<ClientDetail> {
    return this.get(clientId, principal);
  }

  async removeContact(clientId: string, _contactId: string, principal: AuthPrincipal): Promise<ClientDetail> {
    return this.get(clientId, principal);
  }
}

describe("clientes API (e2e)", () => {
  let app: INestApplication;

  const comercial = (r: request.Test) => r.set("x-dev-principal", DONO.id).set("x-dev-departamentos", "crm:membro");

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ClientesRepository)
      .useClass(InMemoryClientesRepository)
      .compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("requires authentication", async () => {
    await request(app.getHttpServer()).get("/clientes").expect(401);
  });

  it("Membro com Clientes ve e opera os registros da tela sem isolamento pelo responsavel", async () => {
    for (const caminho of ["/clientes", "/clientes/selecao-negocio?q=Cliente", "/clientes?active=true"]) {
      const resposta = await comercial(request(app.getHttpServer()).get(caminho)).expect(200);
      expect(resposta.body.items.map((item: { id: string }) => item.id)).toContain(CLIENT_ALHEIO.id);
    }
    await comercial(request(app.getHttpServer()).get(`/clientes/${CLIENT_ALHEIO.id}`)).expect(200);
    await comercial(request(app.getHttpServer()).get(`/clientes/${CLIENT_ALHEIO.id}/negocios`)).expect(200).expect((res) => expect(res.body).toEqual({ deals: [], projects: [], proposals: [], failures: 0 }));
    await comercial(request(app.getHttpServer()).get("/clientes/00000000-0000-4000-8000-0000000009ff/negocios")).expect(404);
    await comercial(request(app.getHttpServer()).get("/clientes/nao-e-uuid/negocios")).expect(400);
    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_ALHEIO.id}`)).send({ name: "Atualizado" }).expect(200);
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_ALHEIO.id}/activate`)).expect(200);
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_ALHEIO.id}/inactivate`)).send({}).expect(200);
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_ALHEIO.id}/contatos`)).send({ name: "Contato" }).expect(201);
    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_ALHEIO.id}/contatos/${CONTATO_ID}`)).send({ name: "Contato" }).expect(200);
    await comercial(request(app.getHttpServer()).delete(`/clientes/${CLIENT_ALHEIO.id}/contatos/${CONTATO_ID}`)).expect(200);
    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_A.id}`)).send({ ownerId: CLIENT_ALHEIO.owner!.id }).expect(403);
  });

  it("duplicatas da tela sao compartilhadas, mas opcoes de atribuicao continuam restritas", async () => {
    const outro = (r: request.Test) => r.set("x-dev-principal", CLIENT_ALHEIO.owner!.id).set("x-dev-departamentos", "crm:membro");
    await outro(request(app.getHttpServer()).get(`/clientes/duplicates?document=${CNPJ}`)).expect(200).expect((res) => expect(res.body.candidates.map((c: { id: string }) => c.id)).toContain(CLIENT_A.id));
    await outro(request(app.getHttpServer()).get("/clientes/responsaveis")).expect(200).expect((res) => expect(res.body.items).toEqual([]));
  });

  it("Pipelines sem Clientes nao le cadastro, seletor, duplicatas ou responsaveis", async () => {
    const resolver = vi.spyOn(app.get<AuthContext>(AuthContext), "resolve").mockResolvedValue({
      id: DONO.id, kind: "user", acesso: { plataforma: null, departamentos: [{ departamento: "crm", nivel: "membro", telas: ["crm.pipelines"] }] },
    });
    try {
      for (const caminho of ["/clientes", "/clientes/selecao-negocio?q=Cliente", "/clientes/duplicates?name=Cliente", "/clientes/responsaveis", `/clientes/${CLIENT_A.id}`, `/clientes/${CLIENT_A.id}/negocios`]) {
        await request(app.getHttpServer()).get(caminho).expect(403);
      }
    } finally {
      resolver.mockRestore();
    }
  });

  it("denies the cadastro to departments outside the client domain", async () => {
    for (const departamento of ["financeiro", "suprimentos", "engenharia-obras"]) {
      await request(app.getHttpServer())
        .get("/clientes")
        .set("x-dev-principal", `local-${departamento}`)
        .set("x-dev-departamentos", `${departamento}:membro`)
        .expect(403);
    }
  });

  it("lets comercial search and returns list rows with the CNPJ formatted and the phone masked", async () => {
    await comercial(request(app.getHttpServer()).get("/clientes?q=rio negro"))
      .expect(200)
      .expect((res) => {
        expect(res.body.items).toHaveLength(1);
        expect(res.body.items[0].documentDisplay).toBe("99.999.001/0001-59");
        expect(res.body.items[0].phoneDisplay).toBe("(92) 9••••-0000");
        expect(res.body.items[0]).not.toHaveProperty("phone");
      });
  });

  it("rejects an unknown query parameter", async () => {
    await comercial(request(app.getHttpServer()).get("/clientes?segment=opm")).expect(400);
  });

  it("returns the full ficha by id and 400 for a malformed id", async () => {
    await comercial(request(app.getHttpServer()).get(`/clientes/${CLIENT_A.id}`))
      .expect(200)
      .expect((res) => expect(res.body.document).toBe(CNPJ));
    await comercial(request(app.getHttpServer()).get("/clientes/nao-e-uuid")).expect(400);
  });

  it("lists possible owners without being captured by the :id route", async () => {
    await comercial(request(app.getHttpServer()).get("/clientes/responsaveis"))
      .expect(200)
      .expect((res) => expect(res.body.items).toEqual([{ ...DONO, isCurrentUser: true }]));
  });

  it("creates a prospect without document when a phone is given", async () => {
    await comercial(request(app.getHttpServer()).post("/clientes"))
      .send({ personType: "pj", name: "Logística Igarapé", phone: "(92) 99999-4120" })
      .expect(201)
      .expect((res) => expect(res.body.client.document).toBeNull());
  });

  it("asks for a phone or an e-mail", async () => {
    await comercial(request(app.getHttpServer()).post("/clientes"))
      .send({ personType: "pj", name: "Sem Contato" })
      .expect(400)
      .expect((res) => expect(res.body.detalhes.map((d: { campo: string }) => d.campo)).toContain("phone"));
  });

  it("rejects a CNPJ with a wrong check digit", async () => {
    await comercial(request(app.getHttpServer()).post("/clientes"))
      .send({ personType: "pj", name: "Documento Errado", email: "a@b.example", document: "99.999.001/0001-58" })
      .expect(400);
  });

  it("blocks a second client with the same document and reports it as a duplicate", async () => {
    await comercial(request(app.getHttpServer()).post("/clientes"))
      .send({ personType: "pj", name: "Hotel Rio Negro Filial", email: "a@b.example", document: "99.999.001/0001-59" })
      .expect(409)
      .expect((res) => expect(res.body.codigo).toBe("CONFLITO_UNICIDADE"));

    await comercial(request(app.getHttpServer()).get("/clientes/duplicates?document=99.999.001/0001-59"))
      .expect(200)
      .expect((res) => expect(res.body.candidates[0]).toMatchObject({ id: CLIENT_A.id, matchedOn: ["document"] }));
  });

  it("signals phone duplicates on create without blocking creation", async () => {
    await comercial(request(app.getHttpServer()).post("/clientes"))
      .send({ personType: "pj", name: "Hotel Rio Negro Ltda", phone: CLIENT_A.phone })
      .expect(201)
      .expect((res) => expect(res.body.duplicateCandidates[0].matchedOn).toEqual(["phone"]));
  });

  it("Energia sem Clientes nao acessa o cadastro completo", async () => {
    await request(app.getHttpServer()).get("/clientes").set("x-dev-principal", "local-opm").set("x-dev-departamentos", "energia-opm:membro").expect(403);
    await request(app.getHttpServer())
      .post("/clientes")
      .set("x-dev-principal", "local-opm")
      .set("x-dev-departamentos", "energia-opm:membro")
      .send({ personType: "pj", name: "Não pode", phone: "92999994120" })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/clientes/${CLIENT_A.id}/contatos`)
      .set("x-dev-principal", "local-tech")
      .set("x-dev-departamentos", "produto-tecnologia:membro")
      .send({ name: "Juliana" })
      .expect(403);
  });

  it("adds, edits and removes a contact of a PJ client", async () => {
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_A.id}/contatos`))
      .send({ name: "Juliana Prado", role: "decisor", phone: "92999994120", phoneIsWhatsapp: true })
      .expect(201)
      .expect((res) => expect(res.body.contacts[0]).toMatchObject({ name: "Juliana Prado", isPrimary: true }));

    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_A.id}/contatos/${CONTATO_ID}`))
      .send({ jobTitle: "Gerente administrativa" })
      .expect(200);

    await comercial(request(app.getHttpServer()).delete(`/clientes/${CLIENT_A.id}/contatos/${CONTATO_ID}`)).expect(200);
  });

  it("tipo de cadastro: aceito no cadastro e na edição de pessoa física, recusado em pessoa jurídica ou fora da lista", async () => {
    const base = { name: "Marta Souza", phone: "92911112222" };
    await comercial(request(app.getHttpServer()).post("/clientes")).send({ ...base, personType: "pf", registrationType: "residencial" }).expect(201);
    await comercial(request(app.getHttpServer()).post("/clientes")).send({ ...base, personType: "pj", registrationType: "comercial" }).expect(400);
    await comercial(request(app.getHttpServer()).post("/clientes")).send({ ...base, personType: "pf", registrationType: "outro" }).expect(400);
    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_A.id}`)).send({ registrationType: "poder_publico" }).expect(200);
    await comercial(request(app.getHttpServer()).patch(`/clientes/${CLIENT_A.id}`)).send({ registrationType: "x" }).expect(400);
  });

  it("anotações do cliente: cria com autor e data, lista a mais nova primeiro e valida o texto", async () => {
    const rota = `/clientes/${CLIENT_A.id}/anotacoes`;
    await request(app.getHttpServer()).get(rota).expect(401);
    await comercial(request(app.getHttpServer()).post(rota)).send({ body: "   " }).expect(400);
    await comercial(request(app.getHttpServer()).post(rota)).send({ body: "x".repeat(2001) }).expect(400);
    await comercial(request(app.getHttpServer()).post(rota)).send({ body: "Ligou pedindo revisão do contrato.", autor: "outra pessoa" }).expect(400);
    await comercial(request(app.getHttpServer()).post(rota)).send({ body: "  Ligou pedindo revisão do contrato.  " }).expect(201)
      .expect((res) => expect(res.body).toMatchObject({ body: "Ligou pedindo revisão do contrato.", author: { id: DONO.id, name: DONO.name } }));
    await comercial(request(app.getHttpServer()).post(rota)).send({ body: "Segunda anotação." }).expect(201);
    await comercial(request(app.getHttpServer()).get(rota)).expect(200)
      .expect((res) => expect(res.body.items.map((n: ClientNote) => n.body)).toEqual(["Segunda anotação.", "Ligou pedindo revisão do contrato."]));
    await comercial(request(app.getHttpServer()).get("/clientes/00000000-0000-4000-8000-0000000009ff/anotacoes")).expect(404);
    await comercial(request(app.getHttpServer()).get(`/clientes/${CLIENT_A.id}/historico`)).expect(200).expect((res) => expect(res.body).toEqual({ events: [] }));
    await comercial(request(app.getHttpServer()).get("/clientes/00000000-0000-4000-8000-0000000009ff/historico")).expect(404);
    await comercial(request(app.getHttpServer()).get("/clientes/nao-e-uuid/historico")).expect(400);
    await request(app.getHttpServer()).get(`/clientes/${CLIENT_A.id}/historico`).set("x-dev-principal", DONO.id).set("x-dev-departamentos", "suprimentos:membro").expect(403);
    await comercial(request(app.getHttpServer()).get(`/clientes/${CLIENT_A.id}/documentos`)).expect(200).expect((res) => expect(res.body).toEqual({ documents: [] }));
    await comercial(request(app.getHttpServer()).get("/clientes/00000000-0000-4000-8000-0000000009ff/documentos")).expect(404);
    await comercial(request(app.getHttpServer()).get("/clientes/nao-e-uuid/documentos")).expect(400);
    await request(app.getHttpServer()).get(`/clientes/${CLIENT_A.id}/documentos`).set("x-dev-principal", DONO.id).set("x-dev-departamentos", "suprimentos:membro").expect(403);
    await comercial(request(app.getHttpServer()).post("/clientes/nao-e-uuid/anotacoes")).send({ body: "x" }).expect(400);
    await request(app.getHttpServer()).get(rota).set("x-dev-principal", DONO.id).set("x-dev-departamentos", "crm:membro").expect(200);
    await request(app.getHttpServer()).get(rota).set("x-dev-principal", DONO.id).set("x-dev-departamentos", "suprimentos:membro").expect(403);
  });

  it("rejects an invalid CPF on a contact", async () => {
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_A.id}/contatos`))
      .send({ name: "Representante", role: "representante_legal", cpf: "111.111.111-11" })
      .expect(400);
  });

  it("inactivates and reactivates a client through explicit auditable actions", async () => {
    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_B.id}/inactivate`))
      .send({ reason: "cliente encerrou operação" })
      .expect(200)
      .expect((res) => expect(res.body.active).toBe(false));

    await comercial(request(app.getHttpServer()).post(`/clientes/${CLIENT_B.id}/activate`))
      .expect(200)
      .expect((res) => expect(res.body.active).toBe(true));
  });
});
