import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey, SituacaoDoRelatorio, TipoDeLancamento } from "@plugga/shared";
import { companyKeys } from "@plugga/shared";

import { PrismaService } from "../prisma/prisma.service";
import type { LancamentoDoBanco } from "./relatorios-exportacao.rules";
import type { ParametrosDoMotor, ParteDoRelatorio } from "./relatorios.rules";

/**
 * A leitura dos lançamentos da exportação dos Relatórios (PLU-360, R5). Só SELECT, na transação de quem pede
 * (`comContexto`), e só pela função SECURITY DEFINER `plugga_security.relatorio_exportacao`: o mesmo caminho do motor,
 * sem política de SELECT em tabela-base. A função confere a tela dentro dela; sem a tela, devolve vazio. Nada do
 * usuário vira SQL: tudo vai por parâmetro (`= ANY(...)` nas listas).
 */

/** `abatimentos`: quantas das linhas de `total` são desconto ou imposto retido (o relatório completo não as lista). */
export type LancamentosLidos = { linhas: LancamentoDoBanco[]; total: number; abatimentos?: number };

/** Lê até `limite` linhas (a função corta em 20.001, o teto absoluto); `total` é quantas existem, antes do corte. */
export async function lancamentosDaExportacao(tx: Prisma.TransactionClient, p: ParametrosDoMotor, limite: number): Promise<LancamentosLidos> {
  if (p.vazio || p.lados.length === 0) return { linhas: [], total: 0 };
  const lidas = await tx.$queryRaw<
    { id: string; tipo: TipoDeLancamento; numero: number; empresa: string; descricao: string; favorecido: string | null; situacao: SituacaoDoRelatorio; dia: string;
      grupoCodigo: string | null; grupoNome: string | null; catCodigo: string | null; catNome: string | null; projeto: string | null; conta: string | null;
      valor: Prisma.Decimal; total: bigint; parte: ParteDoRelatorio; abatimentos: bigint }[]
  >`
    SELECT id, tipo, numero, empresa, descricao, favorecido, situacao, dia, grupo_codigo AS "grupoCodigo", grupo_nome AS "grupoNome",
           cat_codigo AS "catCodigo", cat_nome AS "catNome", projeto, conta, valor, total, parte, abatimentos
      FROM plugga_security.relatorio_exportacao(
        ${[...p.lados]}::text[], ${[...p.empresas]}::text[], ${p.base}::text, ${p.desde}::timestamptz, ${p.antes}::timestamptz,
        ${p.mesDe}::text, ${p.mesAte}::text, ${p.inicioDeHoje}::timestamptz, ${p.situacao}::text,
        ${[...p.grupos]}::text[], ${[...p.categorias]}::text[], ${[...p.clientes]}::uuid[], ${[...p.fornecedores]}::uuid[], ${[...p.projetos]}::uuid[], ${[...p.contas]}::uuid[],
        ${p.natureza}::text, ${p.soComProjeto}::boolean, ${p.soPendentes}::boolean, ${limite}::integer)`;
  const conhecidas = lidas.filter((l) => (companyKeys as readonly string[]).includes(l.empresa));
  return {
    linhas: conhecidas.map((l) => ({ ...l, empresa: l.empresa as CompanyKey, valor: new Prisma.Decimal(l.valor ?? 0), total: Number(l.total) })),
    total: Number(lidas[0]?.total ?? 0),
    abatimentos: Number(lidas[0]?.abatimentos ?? 0),
  };
}

@Injectable()
export class PrismaRelatoriosExportacaoRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  lancamentos(p: ParametrosDoMotor, limite: number): Promise<LancamentosLidos> {
    return this.prisma.comContexto((tx) => lancamentosDaExportacao(tx, p, limite));
  }
}
