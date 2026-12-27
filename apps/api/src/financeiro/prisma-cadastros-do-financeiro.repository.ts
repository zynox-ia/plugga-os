import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CategoriaEditada,
  CategoriaFinanceira,
  CompanyKey,
  ContaCorrente,
  CriarCategoriaFinanceira,
  CriarContaCorrente,
  EditarCategoriaFinanceira,
  EditarContaCorrente,
  CategoriasImportadas,
  ConferenciaDaImportacao,
  GrupoDeCategoria,
  NomeDeEventoDoCatalogo,
  SalvarGrupos,
} from "@plugga/shared";
import { proximoCodigoDeGrupo } from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";
import { travarSituacaoDaConta } from "./trava-da-conta-corrente";
import { PrismaService } from "../prisma/prisma.service";
import { conferirPlanilha, lerPlanilha, type LinhaConferida, type LinhaDaPlanilha } from "./planilha-de-categorias";

type LinhaDaCategoria = Prisma.CategoriaFinanceiraGetPayload<object>;
type LinhaDaConta = Prisma.ContaCorrenteGetPayload<object>;

export const paraCategoria = (c: LinhaDaCategoria): CategoriaFinanceira => ({
  id: c.id,
  empresa: c.companyId as CompanyKey,
  codigo: c.codigo,
  nome: c.nome,
  tipo: c.tipo,
  natureza: c.natureza,
  grupo: { codigo: prefixoDoGrupo(c.codigo), nome: c.grupoNome },
  ativa: c.ativa,
  tarifaBancaria: c.tarifaBancaria,
});

export const paraGrupo = (g: Prisma.GrupoDeCategoriasGetPayload<object>): GrupoDeCategoria => ({
  id: g.id, empresa: g.companyId as CompanyKey, tipo: g.tipo, codigo: g.codigo, nome: g.nome, ordem: g.ordem,
});

export const paraConta = (c: LinhaDaConta): ContaCorrente => ({
  id: c.id,
  empresa: c.companyId as CompanyKey,
  nome: c.nome,
  banco: c.banco,
  agencia: c.agencia,
  numero: c.numero,
  saldoInicial: c.saldoInicial?.toFixed(2) ?? null,
  saldoInicialEm: c.saldoInicialEm ? diaEmManaus(c.saldoInicialEm) : null,
  ativa: c.ativa,
});

/** O saldo inicial do contrato no formato do banco (o dia vira o início do dia de Manaus). */
const saldoInicialParaOBanco = (input: { saldoInicial?: string | null; saldoInicialEm?: string | null }) =>
  input.saldoInicial === undefined ? {}
    : input.saldoInicial === null ? { saldoInicial: null, saldoInicialEm: null }
    : { saldoInicial: new Prisma.Decimal(input.saldoInicial), saldoInicialEm: inicioDoDiaEmManaus(input.saldoInicialEm!) };

const soDespesaEDeTarifas = () => new RequisicaoInvalida("Só uma categoria de despesa pode ser a de tarifas bancárias.", [
  { campo: "tarifaBancaria", problema: "Só categoria de despesa." },
]);

/** O grupo é o prefixo de dois níveis do código ("2.01" de "2.01.07"). */
const prefixoDoGrupo = (codigo: string): string => codigo.split(".").slice(0, 2).join(".");

/** Os campos que mudaram, para o evento: nomes, nunca valores. */
const camposAlterados = <T extends object>(antes: T, depois: Partial<T>): string[] =>
  (Object.keys(depois) as (keyof T)[]).filter((k) => depois[k] !== undefined && depois[k] !== antes[k]).map(String);

/**
 * O plano de contas e as contas correntes do Plugga OS (PLU-342, S3b). Só a gerência do
 * Financeiro grava: o controller confere, e o RLS também (política de INSERT e UPDATE
 * com `tem_tela(..., true)`). Nada se apaga; desativar tira dos menus.
 */
@Injectable()
export class PrismaCadastrosDoFinanceiroRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {}

  async criarCategoria(input: CriarCategoriaFinanceira, principal: AuthPrincipal): Promise<CategoriaEditada> {
    const { tarifaBancaria, ...dados } = input;
    if (tarifaBancaria && dados.tipo !== "despesa") throw soDespesaEDeTarifas();
    try {
      return await this.prisma.comContexto(async (tx) => {
        // O grupo é o prefixo do código ("2.01"): a tela agrupa por ele, então o nome e o tipo são um só.
        await this.travarOPlano(tx, dados.empresa);
        const grupos = await tx.grupoDeCategorias.findMany({ where: { companyId: dados.empresa, codigo: prefixoDoGrupo(dados.codigo) }, orderBy: { nome: "asc" } });
        if (grupos.length > 0 && !grupos.some((g) => g.nome === dados.grupoNome)) {
          const problema = `O grupo ${prefixoDoGrupo(dados.codigo)} já se chama "${grupos[0]!.nome}".`;
          throw new RequisicaoInvalida(problema, [{ campo: "grupoNome", problema }]);
        }
        if (grupos.length > 0 && !grupos.some((g) => g.nome === dados.grupoNome && g.tipo === dados.tipo)) {
          const problema = `O grupo ${prefixoDoGrupo(dados.codigo)} é de ${grupos[0]!.tipo === "receita" ? "receitas" : "despesas"}.`;
          throw new RequisicaoInvalida(problema, [{ campo: "tipo", problema }]);
        }
        const desmarcada = tarifaBancaria ? await this.tirarAMarcaDeTarifas(tx, dados.empresa, principal) : undefined;
        const criada = await tx.categoriaFinanceira.create({
          data: { companyId: dados.empresa, codigo: dados.codigo, nome: dados.nome, tipo: dados.tipo, natureza: dados.natureza, grupoNome: dados.grupoNome, tarifaBancaria: tarifaBancaria ?? false },
        });
        await this.registrar(tx, "financeiro.categoria.created", "categoria_financeira", criada.id, criada.companyId, principal, { codigo: criada.codigo, tipo: criada.tipo, tarifaBancaria: criada.tarifaBancaria });
        return { ...paraCategoria(criada), ...(desmarcada ? { desmarcada } : {}) };
      });
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002") {
        throw new Conflito(`Já existe a categoria ${dados.codigo} nesta empresa.`, [{ campo: "codigo", problema: "Um código por empresa." }]);
      }
      throw erro;
    }
  }

  async editarCategoria(id: string, input: EditarCategoriaFinanceira, principal: AuthPrincipal): Promise<CategoriaEditada> {
    return this.prisma.comContexto(async (tx) => {
      const antes = await tx.categoriaFinanceira.findUnique({ where: { id } });
      if (!antes) throw new NaoEncontrado("Categoria não encontrada.");
      const ativa = input.ativa ?? antes.ativa;
      if (input.tarifaBancaria && antes.tipo !== "despesa") throw soDespesaEDeTarifas();
      if (input.tarifaBancaria && !ativa) {
        throw new EstadoInvalido("Categoria inativa não pode ser a de tarifas bancárias. Reative a categoria antes de marcar.");
      }
      // Inativar a categoria de tarifas tira a marca: o "Criar tarifa" passa a pedir a categoria.
      const dados = { ...input, ...(!ativa && antes.tarifaBancaria ? { tarifaBancaria: false } : {}) };
      const campos = camposAlterados({ nome: antes.nome, natureza: antes.natureza, grupoNome: antes.grupoNome, ativa: antes.ativa, tarifaBancaria: antes.tarifaBancaria }, dados);
      if (campos.length === 0) return paraCategoria(antes);
      if (campos.includes("grupoNome")) {
        // Pela categoria, o nome só muda quando ela está sozinha no grupo; o grupo inteiro se renomeia nos Grupos.
        if (antes.grupoId && (await tx.categoriaFinanceira.count({ where: { grupoId: antes.grupoId, id: { not: id } } })) > 0) {
          const problema = `O nome do grupo vale para todas as categorias do ${prefixoDoGrupo(antes.codigo)}; renomeie o grupo em Grupos.`;
          throw new RequisicaoInvalida(problema, [{ campo: "grupoNome", problema }]);
        }
        if (antes.grupoId) await tx.grupoDeCategorias.update({ where: { id: antes.grupoId }, data: { nome: dados.grupoNome! } });
      }
      const desmarcada = dados.tarifaBancaria && !antes.tarifaBancaria ? await this.tirarAMarcaDeTarifas(tx, antes.companyId, principal) : undefined;
      const depois = await tx.categoriaFinanceira.update({ where: { id }, data: dados });
      await this.registrar(tx, "financeiro.categoria.updated", "categoria_financeira", id, depois.companyId, principal, { codigo: depois.codigo, campos });
      return { ...paraCategoria(depois), ...(desmarcada ? { desmarcada } : {}) };
    });
  }

  /**
   * Tira a marca de tarifas da categoria da empresa que a tem, antes de pôr em outra. A trava
   * por empresa enfileira duas trocas ao mesmo tempo (o índice único é a última garantia).
   */
  private async tirarAMarcaDeTarifas(tx: Prisma.TransactionClient, empresa: string, principal: AuthPrincipal): Promise<CategoriaEditada["desmarcada"]> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`categoria.tarifa.${empresa}`}))`;
    const marcada = await tx.categoriaFinanceira.findFirst({ where: { companyId: empresa, tarifaBancaria: true }, select: { id: true, codigo: true, nome: true } });
    if (!marcada) return undefined;
    await tx.categoriaFinanceira.update({ where: { id: marcada.id }, data: { tarifaBancaria: false } });
    await this.registrar(tx, "financeiro.categoria.updated", "categoria_financeira", marcada.id, empresa, principal, { codigo: marcada.codigo, campos: ["tarifaBancaria"] });
    return marcada;
  }

  async criarConta(input: CriarContaCorrente, principal: AuthPrincipal): Promise<ContaCorrente> {
    return this.prisma.comContexto(async (tx) => {
      const criada = await tx.contaCorrente.create({
        data: {
          companyId: input.empresa, nome: input.nome, banco: input.banco ?? null, agencia: input.agencia ?? null, numero: input.numero ?? null,
          ...saldoInicialParaOBanco(input),
        },
      });
      // Sem o valor do saldo no evento: só se foi informado.
      await this.registrar(tx, "financeiro.conta_corrente.created", "conta_corrente", criada.id, criada.companyId, principal, { saldoInicial: criada.saldoInicial !== null });
      return paraConta(criada);
    });
  }

  async editarConta(id: string, input: EditarContaCorrente, principal: AuthPrincipal): Promise<ContaCorrente> {
    return this.prisma.comContexto(async (tx) => {
      if (input.ativa !== undefined) await travarSituacaoDaConta(tx, id, "alterar");
      const antes = await tx.contaCorrente.findUnique({ where: { id } });
      if (!antes) throw new NaoEncontrado("Conta corrente não encontrada.");
      // Comparado no formato do contrato: o saldo como string de 2 casas, o dia como AAAA-MM-DD.
      const atual = paraConta(antes);
      const campos = camposAlterados(
        { nome: atual.nome, banco: atual.banco, agencia: atual.agencia, numero: atual.numero, ativa: atual.ativa, saldoInicial: atual.saldoInicial ?? null, saldoInicialEm: atual.saldoInicialEm ?? null },
        { ...input, ...(typeof input.saldoInicial === "string" ? { saldoInicial: new Prisma.Decimal(input.saldoInicial).toFixed(2) } : {}) },
      );
      if (campos.length === 0) return atual;
      const { saldoInicial, saldoInicialEm, ...resto } = input;
      const depois = await tx.contaCorrente.update({ where: { id }, data: { ...resto, ...saldoInicialParaOBanco({ saldoInicial, saldoInicialEm }) } });
      await this.registrar(tx, "financeiro.conta_corrente.updated", "conta_corrente", id, depois.companyId, principal, { campos });
      return paraConta(depois);
    });
  }

  /** Enfileira quem mexe no plano de contas da empresa (grupos, categorias novas e importação). */
  async travarOPlano(tx: Prisma.TransactionClient, empresa: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plano.de.contas.${empresa}`}))`;
  }

  /**
   * O "Salvar alterações" dos grupos de uma empresa e um tipo (08J), numa transação: exclui os vazios pedidos, renomeia,
   * cria os novos com o próximo código e grava a ordem da lista. Código nunca muda; o nome novo vai também às categorias.
   */
  async salvarGrupos(input: SalvarGrupos, principal: AuthPrincipal): Promise<GrupoDeCategoria[]> {
    const { empresa, tipo } = input;
    return this.prisma.comContexto(async (tx) => {
      await this.travarOPlano(tx, empresa);
      const daEmpresa = await tx.grupoDeCategorias.findMany({ where: { companyId: empresa }, include: { _count: { select: { categorias: true } } } });
      const doTipo = new Map(daEmpresa.filter((g) => g.tipo === tipo).map((g) => [g.id, g]));
      const conhecido = (id: string) => {
        const grupo = doTipo.get(id);
        if (!grupo) throw new NaoEncontrado("Grupo não encontrado. Feche e abra os grupos de novo.");
        return grupo;
      };
      const codigos = daEmpresa.map((g) => ({ tipo: g.tipo, codigo: g.codigo }));
      for (const id of input.excluir) {
        const grupo = conhecido(id);
        if (grupo._count.categorias > 0) throw new EstadoInvalido(`O grupo ${grupo.codigo} tem categorias e não pode ser excluído.`);
        await tx.grupoDeCategorias.delete({ where: { id } });
        await this.registrar(tx, "financeiro.grupo_categoria.deleted", "grupo_de_categorias", id, empresa, principal, { codigo: grupo.codigo });
        doTipo.delete(id);
      }
      for (const [indice, item] of input.grupos.entries()) {
        const ordem = indice + 1;
        if (!item.id) {
          const codigo = proximoCodigoDeGrupo(codigos, tipo);
          if (!codigo) throw new EstadoInvalido("Não há código de grupo livre neste nível.");
          codigos.push({ tipo, codigo });
          const criado = await tx.grupoDeCategorias.create({ data: { companyId: empresa, tipo, codigo, nome: item.nome, ordem } });
          await this.registrar(tx, "financeiro.grupo_categoria.created", "grupo_de_categorias", criado.id, empresa, principal, { codigo, tipo });
          continue;
        }
        const antes = conhecido(item.id);
        const campos = camposAlterados({ nome: antes.nome, ordem: antes.ordem }, { nome: item.nome, ordem });
        if (campos.length === 0) continue;
        await tx.grupoDeCategorias.update({ where: { id: item.id }, data: { nome: item.nome, ordem } });
        if (campos.includes("nome")) await tx.categoriaFinanceira.updateMany({ where: { grupoId: item.id }, data: { grupoNome: item.nome } });
        await this.registrar(tx, "financeiro.grupo_categoria.updated", "grupo_de_categorias", item.id, empresa, principal, { codigo: antes.codigo, campos });
      }
      const depois = await tx.grupoDeCategorias.findMany({ where: { companyId: empresa }, orderBy: [{ ordem: "asc" }, { codigo: "asc" }] });
      return depois.map(paraGrupo);
    }, { timeout: 20_000 });
  }

  /** A conferência da planilha contra o plano da empresa. Não grava nada. */
  async conferirImportacao(empresa: CompanyKey, arquivo: Buffer): Promise<ConferenciaDaImportacao> {
    const linhas = lerPlanilha(arquivo);
    const conferidas = await this.prisma.comContexto((tx) => this.conferir(tx, empresa, linhas));
    return { linhas: conferidas.map((l) => ({ linha: l.linha, codigo: l.codigo, nome: l.nome, grupo: l.grupo, grupoNovo: l.grupoNovo, situacao: l.situacao, ...(l.problema ? { problema: l.problema } : {}) })) };
  }

  /** Grava as linhas novas numa transação só: confere tudo de novo, com o plano da empresa travado. */
  async importarCategorias(empresa: CompanyKey, arquivo: Buffer, principal: AuthPrincipal): Promise<CategoriasImportadas> {
    const linhas = lerPlanilha(arquivo);
    return this.prisma.comContexto(async (tx) => {
      await this.travarOPlano(tx, empresa);
      const novas = (await this.conferir(tx, empresa, linhas)).flatMap((l) => (l.dados ? [l.dados] : []));
      if (novas.length === 0) throw new EstadoInvalido("Nenhuma categoria nova na planilha.");
      const criadas = await tx.categoriaFinanceira.createManyAndReturn({ data: novas.map((d) => ({ companyId: empresa, ...d })) });
      for (const c of criadas) {
        await this.registrar(tx, "financeiro.categoria.created", "categoria_financeira", c.id, empresa, principal, { codigo: c.codigo, tipo: c.tipo, tarifaBancaria: false });
      }
      return { criadas: criadas.length };
      // Até 1.000 linhas com um evento de auditoria cada: passa do prazo padrão de 5 s de uma transação.
    }, { timeout: 30_000 });
  }

  private async conferir(tx: Prisma.TransactionClient, empresa: CompanyKey, linhas: LinhaDaPlanilha[]): Promise<LinhaConferida[]> {
    const [categorias, grupos] = await Promise.all([
      tx.categoriaFinanceira.findMany({ where: { companyId: empresa }, select: { codigo: true } }),
      tx.grupoDeCategorias.findMany({ where: { companyId: empresa }, select: { codigo: true, nome: true, tipo: true }, orderBy: [{ codigo: "asc" }, { nome: "asc" }] }),
    ]);
    return conferirPlanilha(linhas, { codigos: new Set(categorias.map((c) => c.codigo)), grupos });
  }

  private registrar(
    tx: Prisma.TransactionClient,
    eventName: NomeDeEventoDoCatalogo,
    entityType: string,
    entityId: string,
    companyId: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditoria.append(tx, {
      eventName,
      entityType,
      entityId,
      companyId,
      actorType: principal.kind === "user" ? "user" : "agent",
      actorId: principal.id,
      payload,
      occurredAt: new Date(),
    });
  }
}
