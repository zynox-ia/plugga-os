import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey, SituacaoDoRelatorio, TipoDeLancamento } from "@plugga/shared";
import { companyKeys, LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO } from "@plugga/shared";

import { PrismaService } from "../prisma/prisma.service";
import type { LancamentoDoBanco } from "./relatorios-exportacao.rules";
import type { ParametrosDoMotor } from "./relatorios.rules";

/**
 * A leitura dos lançamentos da exportação dos Relatórios (PLU-360, R5). Só SELECT, na transação de quem pede
 * (`comContexto`), e só pela função SECURITY DEFINER `plugga_security.relatorio_exportacao`: o mesmo caminho do motor,
 * sem política de SELECT em tabela-base. A função confere a tela dentro dela; sem a tela, devolve vazio. Nada do
 * usuário vira SQL: tudo vai por parâmetro (`= ANY(...)` nas listas).
 */

/** Os parâmetros do motor, mais o "só o que não foi liquidado" (Contas em aberto e vencidas), que o motor de tempo e situação acrescenta. */
export type ParametrosDaExportacao = ParametrosDoMotor & { soPendentes?: boolean };

export type LancamentosLidos = { linhas: LancamentoDoBanco[]; total: number };

export async function lancamentosDaExportacao(tx: Prisma.TransactionClient, p: ParametrosDaExportacao): Promise<LancamentosLidos> {
  if (p.vazio || p.lados.length === 0) return { linhas: [], total: 0 };
  const lidas = await tx.$queryRaw<
    { id: string; tipo: TipoDeLancamento; numero: number; empresa: string; descricao: string; favorecido: string | null; situacao: SituacaoDoRelatorio; dia: string;
      grupoCodigo: string | null; grupoNome: string | null; catCodigo: string | null; catNome: string | null; projeto: string | null; conta: string | null;
      valor: Prisma.Decimal; total: bigint }[]
  >`
    SELECT id, tipo, numero, empresa, descricao, favorecido, situacao, dia, grupo_codigo AS "grupoCodigo", grupo_nome AS "grupoNome",
           cat_codigo AS "catCodigo", cat_nome AS "catNome", projeto, conta, valor, total
      FROM plugga_security.relatorio_exportacao(
        ${[...p.lados]}::text[], ${[...p.empresas]}::text[], ${p.base}::text, ${p.desde}::timestamptz, ${p.antes}::timestamptz,
        ${p.mesDe}::text, ${p.mesAte}::text, ${p.inicioDeHoje}::timestamptz, ${p.situacao}::text,
        ${[...p.grupos]}::text[], ${[...p.categorias]}::text[], ${[...p.clientes]}::uuid[], ${[...p.fornecedores]}::uuid[], ${[...p.projetos]}::uuid[], ${[...p.contas]}::uuid[],
        ${p.natureza}::text, ${p.soComProjeto}::boolean, ${p.soPendentes ?? false}::boolean, ${LIMITE_DOS_LANCAMENTOS_DA_EXPORTACAO + 1}::integer)`;
  const conhecidas = lidas.filter((l) => (companyKeys as readonly string[]).includes(l.empresa));
  return {
    linhas: conhecidas.map((l) => ({ ...l, empresa: l.empresa as CompanyKey, valor: new Prisma.Decimal(l.valor ?? 0), total: Number(l.total) })),
    total: Number(lidas[0]?.total ?? 0),
  };
}

@Injectable()
export class PrismaRelatoriosExportacaoRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  lancamentos(p: ParametrosDaExportacao): Promise<LancamentosLidos> {
    return this.prisma.comContexto((tx) => lancamentosDaExportacao(tx, p));
  }
}
