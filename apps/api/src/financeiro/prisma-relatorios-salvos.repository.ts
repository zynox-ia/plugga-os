import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CriarRelatorio, EditarRelatorio, EspecieDeRelatorio, NomeDeEventoDoCatalogo, RelatorioSalvo } from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, NaoEncontrado } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { camposAlterados, colunasDaDefinicao, paraRelatorioSalvo, payloadDoRelatorio, type LinhaDoRelatorioSalvo } from "./relatorios-salvos.rules";

const SEM_NOME = "Sem nome";
const NAO_E_SEU = "Só quem criou o relatório ou a gerência do Financeiro pode alterá-lo ou excluí-lo.";
const NAO_ENCONTRADO = "Relatório não encontrado.";

/**
 * Relatórios e modelos da equipe do Financeiro (PLU-360, R4). Tudo na transação de quem pede (`comContexto`): quem
 * decide o que a sessão lê, edita e apaga é o RLS da tabela (a tela `financeiro.relatorios`; editar e apagar, ainda,
 * o autor ou a gerência), não este código. O que o repositório faz é traduzir a recusa do banco: um UPDATE ou DELETE
 * que não alcança a linha, quando ela existe e a sessão a lê, é "só o autor ou a gerência" (403).
 *
 * O Financeiro não lê `users`: o nome do autor vem de `plugga_security.nomes_dos_autores_de_relatorios`, que confere
 * a tela dentro dela. Só nomes de campos vão para a auditoria.
 */
@Injectable()
export class PrismaRelatoriosSalvosRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {}

  /** Os mais recentes (até `limite`), o mais novo primeiro, e quantos existem — só da espécie pedida, ou das duas sem ela. */
  async listar(limite: number, especie?: EspecieDeRelatorio): Promise<{ itens: RelatorioSalvo[]; total: number }> {
    const where = especie ? { especie } : {};
    return this.prisma.comContexto(async (tx) => {
      const [linhas, total] = await Promise.all([
        tx.relatorioDoFinanceiro.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: limite }),
        tx.relatorioDoFinanceiro.count({ where }),
      ]);
      const autores = await this.autoresDe(tx, linhas);
      return { itens: linhas.map((linha) => paraRelatorioSalvo(linha, autores.get(linha.criadoPorId) ?? SEM_NOME)), total };
    });
  }

  async obter(id: string): Promise<RelatorioSalvo> {
    return this.prisma.comContexto(async (tx) => this.ler(tx, id));
  }

  async criar(input: CriarRelatorio, principal: AuthPrincipal): Promise<RelatorioSalvo> {
    return this.prisma.comContexto(async (tx) => {
      const criada = await tx.relatorioDoFinanceiro.create({
        data: { criadoPorId: principal.id, especie: input.especie, ...this.dados(input) },
      });
      const relatorio = await this.comAutor(tx, criada);
      await this.registrar(tx, "financeiro.relatorio.created", criada.id, principal, payloadDoRelatorio(relatorio));
      return relatorio;
    });
  }

  async editar(id: string, input: EditarRelatorio, principal: AuthPrincipal): Promise<RelatorioSalvo> {
    return this.prisma.comContexto(async (tx) => {
      const antes = await this.ler(tx, id);
      const { count } = await tx.relatorioDoFinanceiro.updateMany({ where: { id }, data: this.dados(input) });
      // O RLS não deixou o UPDATE alcançar a linha que a sessão lê: não é dela e a sessão não é da gerência.
      if (count === 0) throw (await tx.relatorioDoFinanceiro.findUnique({ where: { id }, select: { id: true } })) ? new AcessoNegado(NAO_E_SEU) : new NaoEncontrado(NAO_ENCONTRADO);
      const depois = await this.ler(tx, id);
      const campos = camposAlterados(antes, input);
      if (campos.length > 0) await this.registrar(tx, "financeiro.relatorio.updated", id, principal, { ...payloadDoRelatorio(depois), campos });
      return depois;
    });
  }

  async apagar(id: string, principal: AuthPrincipal): Promise<void> {
    await this.prisma.comContexto(async (tx) => {
      const antes = await this.ler(tx, id);
      const { count } = await tx.relatorioDoFinanceiro.deleteMany({ where: { id } });
      if (count === 0) throw (await tx.relatorioDoFinanceiro.findUnique({ where: { id }, select: { id: true } })) ? new AcessoNegado(NAO_E_SEU) : new NaoEncontrado(NAO_ENCONTRADO);
      await this.registrar(tx, "financeiro.relatorio.deleted", id, principal, payloadDoRelatorio(antes));
    });
  }

  private dados(input: Pick<CriarRelatorio, "nome" | "modelo" | "filtros" | "periodo">) {
    const { filtros, ...colunas } = colunasDaDefinicao(input, input.nome);
    return { ...colunas, filtros: filtros as Prisma.InputJsonObject };
  }

  private async ler(tx: Prisma.TransactionClient, id: string): Promise<RelatorioSalvo> {
    const linha = await tx.relatorioDoFinanceiro.findUnique({ where: { id } });
    if (!linha) throw new NaoEncontrado(NAO_ENCONTRADO);
    return this.comAutor(tx, linha);
  }

  private async comAutor(tx: Prisma.TransactionClient, linha: LinhaDoRelatorioSalvo): Promise<RelatorioSalvo> {
    const autores = await this.autoresDe(tx, [linha]);
    return paraRelatorioSalvo(linha, autores.get(linha.criadoPorId) ?? SEM_NOME);
  }

  /** O nome de cada autor, numa consulta só, pela função de nomes (que confere a tela). */
  private async autoresDe(tx: Prisma.TransactionClient, linhas: readonly Pick<LinhaDoRelatorioSalvo, "criadoPorId">[]): Promise<ReadonlyMap<string, string>> {
    const ids = [...new Set(linhas.map((linha) => linha.criadoPorId))];
    if (ids.length === 0) return new Map();
    const nomes = await tx.$queryRaw<{ id: string; nome: string }[]>`SELECT id, nome FROM plugga_security.nomes_dos_autores_de_relatorios(${ids}::uuid[])`;
    return new Map(nomes.map((n) => [n.id, n.nome]));
  }

  private registrar(
    tx: Prisma.TransactionClient,
    eventName: NomeDeEventoDoCatalogo,
    entityId: string,
    principal: AuthPrincipal,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditoria.append(tx, {
      eventName,
      entityType: "relatorio_do_financeiro",
      entityId,
      actorType: principal.kind === "user" ? "user" : "agent",
      actorId: principal.id,
      payload,
      occurredAt: new Date(),
    });
  }
}
