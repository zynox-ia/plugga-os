import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey, EtapaDeCompra, NaturezaDeCategoria, TipoDeObra } from "@plugga/shared";

import { PrismaService } from "../prisma/prisma.service";
import { idsPorNome, SOMAS_ZERADAS, tiposQueCasam, type SomasDoProjeto } from "./centro-de-custo.rules";

/**
 * Leitura do Centro de custo (PLU-362). Só SELECT, na transação de quem pede (`comContexto`): as políticas da tela
 * `financeiro.centro-de-custo` deixam ler só os lançamentos com projeto, os pedidos e as saídas do estoque dos
 * projetos; os nomes vêm da função `plugga_security.nomes_do_centro_de_custo`. Sem a tela, as linhas voltam vazias.
 *
 * A lista é uma consulta só, com as somas por projeto agregadas em SQL (sem N+1), mais a dos nomes; a ficha são
 * seis consultas, todas pelo id do projeto.
 */

type Nome = { id: string; nome: string };

/** Um projeto da lista, ainda sem a situação nem o resumo (isso é das regras). */
export type ProjetoDaLista = {
  id: string;
  nome: string;
  empresa: CompanyKey;
  clienteId: string | null;
  tipo: TipoDeObra;
  responsavelId: string | null;
  inicioEm: Date | null;
  orcamento: Prisma.Decimal | null;
  marcos: { total: number; feitos: number };
  somas: SomasDoProjeto;
  contagens: { entradas: number; saidas: number; material: number; compras: number };
};

export type ListaDoCentro = { projetos: ProjetoDaLista[]; clientes: Nome[]; responsaveis: Nome[] };

export type ProjetoDaFicha = {
  id: string;
  nome: string;
  empresa: CompanyKey;
  clienteId: string | null;
  tipo: TipoDeObra;
  responsavelId: string | null;
  inicioEm: Date | null;
  orcamento: Prisma.Decimal | null;
  marcos: { total: number; feitos: number };
};

export type LancamentoDoProjeto = {
  id: string;
  tipo: "entrada" | "saida";
  numero: number;
  descricao: string;
  vencimento: Date;
  pagoEm: Date | null;
  recebidoEm: Date | null;
  canceladoEm: Date | null;
  valor: Prisma.Decimal;
  valorRecebido: Prisma.Decimal | null;
  observacao: string | null;
  fornecedorId: string | null;
  categoria: { id: string; codigo: string; nome: string; natureza: NaturezaDeCategoria } | null;
  pedidoNumero: number | null;
};

export type MaterialDoProjetoLinha = {
  id: string;
  itemCodigo: string;
  itemNome: string;
  unidade: string;
  quantidade: Prisma.Decimal;
  custoMedioNoMomento: Prisma.Decimal | null;
  /** Quantidade × custo, ao centavo, calculado no banco. */
  valor: Prisma.Decimal;
  data: Date;
  registradaPorId: string | null;
};

export type CompraDoProjetoLinha = {
  id: string;
  numero: number;
  titulo: string;
  etapa: EtapaDeCompra;
  atendidoPeloEstoque: boolean;
  faturado: Prisma.Decimal | null;
  cotado: Prisma.Decimal | null;
  orcado: Prisma.Decimal | null;
  conta: { numero: number; cancelada: boolean } | null;
};

export type FichaDoCentro = {
  projeto: ProjetoDaFicha;
  clientes: Nome[];
  responsaveis: Nome[];
  fornecedores: Nome[];
  fornecedoresDosPedidos: Nome[];
  lancamentos: LancamentoDoProjeto[];
  material: MaterialDoProjetoLinha[];
  compras: CompraDoProjetoLinha[];
};

export type FiltroDaLista = { empresa?: CompanyKey; clienteId?: string; termo: string | null };

const decimal = (v: Prisma.Decimal | string | number | null): Prisma.Decimal | null => (v === null ? null : new Prisma.Decimal(v));
const decimalOuZero = (v: Prisma.Decimal | string | number | null): Prisma.Decimal => decimal(v) ?? new Prisma.Decimal(0);

type LinhaDeNome = { tipo: string; id: string; nome: string };
const nomesDo = (linhas: readonly LinhaDeNome[], tipo: string): Nome[] => linhas.filter((l) => l.tipo === tipo).map(({ id, nome }) => ({ id, nome }));

@Injectable()
export class PrismaCentroDeCustoRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * Os projetos ativos do filtro, cada um com as somas e as contagens (cancelado fora). A situação e o corte do teto
   * ficam para o serviço: o filtro de situação nasce das regras (D1), uma só.
   */
  async listar(filtro: FiltroDaLista): Promise<ListaDoCentro> {
    return this.prisma.comContexto(async (tx) => {
      const nomes = await tx.$queryRaw<LinhaDeNome[]>`SELECT tipo, id, nome FROM plugga_security.nomes_do_centro_de_custo(NULL)`;
      const clientes = nomesDo(nomes, "cliente");
      const responsaveis = nomesDo(nomes, "pessoa");
      const { termo } = filtro;
      const clientesDaBusca = termo ? idsPorNome(clientes, termo) : [];
      const tiposDaBusca: string[] = termo ? tiposQueCasam(termo) : [];
      const empresa = filtro.empresa ?? null;
      const clienteId = filtro.clienteId ?? null;

      const linhas = await tx.$queryRaw<
        {
          id: string; nome: string; empresa: CompanyKey; clienteId: string | null; tipo: TipoDeObra; responsavelId: string | null; inicioEm: Date | null;
          orcamento: Prisma.Decimal | null; marcosTotal: number; marcosFeitos: number;
          recebido: Prisma.Decimal; aReceber: Prisma.Decimal; pago: Prisma.Decimal; aPagar: Prisma.Decimal; material: Prisma.Decimal;
          nEntradas: number; nSaidas: number; nMaterial: number; nCompras: number;
        }[]
      >`
        WITH alvo AS (
          SELECT o.id, o.company_id AS "empresa", o.nome, o.client_id AS "clienteId", o.tipo::text AS "tipo",
                 o.responsavel_id AS "responsavelId", o.inicio_em AS "inicioEm", o.orcamento
            FROM public.obras o
           WHERE o.ativa
             AND (${empresa}::text IS NULL OR o.company_id = ${empresa}::text)
             AND (${clienteId}::text IS NULL OR o.client_id::text = ${clienteId}::text)
             AND (${termo}::text IS NULL
               OR position(${termo}::text IN plugga_security.sem_acento(o.nome)) > 0
               OR o.client_id::text = ANY(${clientesDaBusca}::text[])
               OR o.tipo::text = ANY(${tiposDaBusca}::text[])
               OR EXISTS (SELECT 1 FROM public.lancamentos l WHERE l.obra_id = o.id
                    AND position(${termo}::text IN lower((CASE WHEN l.tipo = 'saida' THEN 'cp' ELSE 'cr' END) || '-' || lpad(l.numero::text, greatest(4, length(l.numero::text)), '0'))) > 0)
               OR EXISTS (SELECT 1 FROM public.pedidos_de_compra p WHERE p.obra_id = o.id
                    AND position(${termo}::text IN lower('pc-' || lpad(p.numero::text, greatest(4, length(p.numero::text)), '0'))) > 0)
               OR EXISTS (SELECT 1 FROM public.movimentacoes_de_estoque m JOIN public.itens_de_estoque i ON i.id = m.item_id
                    WHERE m.obra_id = o.id AND m.tipo = 'saida' AND position(${termo}::text IN lower(i.codigo)) > 0))
        ),
        lanc AS (
          SELECT l.obra_id,
                 sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NOT NULL THEN coalesce(l.valor_recebido, l.valor) ELSE 0 END) AS "recebido",
                 sum(CASE WHEN l.tipo = 'entrada' AND l.recebido_em IS NULL THEN l.valor ELSE 0 END) AS "aReceber",
                 sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NOT NULL THEN l.valor ELSE 0 END) AS "pago",
                 sum(CASE WHEN l.tipo = 'saida' AND l.pago_em IS NULL THEN l.valor ELSE 0 END) AS "aPagar",
                 count(*) FILTER (WHERE l.tipo = 'entrada')::int AS "nEntradas",
                 count(*) FILTER (WHERE l.tipo = 'saida')::int AS "nSaidas"
            FROM public.lancamentos l
           WHERE l.obra_id IN (SELECT id FROM alvo) AND l.cancelado_em IS NULL
           GROUP BY l.obra_id
        ),
        mat AS (
          SELECT m.obra_id, sum(round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2)) AS "material", count(*)::int AS "nMaterial"
            FROM public.movimentacoes_de_estoque m
           WHERE m.obra_id IN (SELECT id FROM alvo) AND m.tipo = 'saida'
           GROUP BY m.obra_id
        ),
        comp AS (
          SELECT p.obra_id, count(*)::int AS "nCompras"
            FROM public.pedidos_de_compra p
           WHERE p.obra_id IN (SELECT id FROM alvo) AND p.cancelado_em IS NULL
           GROUP BY p.obra_id
        ),
        marc AS (
          SELECT mo.obra_id, count(*)::int AS "marcosTotal", count(mo.feito_em)::int AS "marcosFeitos"
            FROM public.marcos_de_obra mo
           WHERE mo.obra_id IN (SELECT id FROM alvo)
           GROUP BY mo.obra_id
        )
        SELECT a.*,
               coalesce(marc."marcosTotal", 0) AS "marcosTotal", coalesce(marc."marcosFeitos", 0) AS "marcosFeitos",
               coalesce(lanc."recebido", 0) AS "recebido", coalesce(lanc."aReceber", 0) AS "aReceber",
               coalesce(lanc."pago", 0) AS "pago", coalesce(lanc."aPagar", 0) AS "aPagar", coalesce(mat."material", 0) AS "material",
               coalesce(lanc."nEntradas", 0) AS "nEntradas", coalesce(lanc."nSaidas", 0) AS "nSaidas",
               coalesce(mat."nMaterial", 0) AS "nMaterial", coalesce(comp."nCompras", 0) AS "nCompras"
          FROM alvo a
          LEFT JOIN lanc ON lanc.obra_id = a.id
          LEFT JOIN mat ON mat.obra_id = a.id
          LEFT JOIN comp ON comp.obra_id = a.id
          LEFT JOIN marc ON marc.obra_id = a.id`;

      const projetos = linhas.map<ProjetoDaLista>((l) => ({
        id: l.id,
        nome: l.nome,
        empresa: l.empresa,
        clienteId: l.clienteId,
        tipo: l.tipo,
        responsavelId: l.responsavelId,
        inicioEm: l.inicioEm,
        orcamento: decimal(l.orcamento),
        marcos: { total: l.marcosTotal, feitos: l.marcosFeitos },
        somas: {
          ...SOMAS_ZERADAS,
          recebido: decimalOuZero(l.recebido),
          aReceber: decimalOuZero(l.aReceber),
          pago: decimalOuZero(l.pago),
          aPagar: decimalOuZero(l.aPagar),
          material: decimalOuZero(l.material),
        },
        contagens: { entradas: l.nEntradas, saidas: l.nSaidas, material: l.nMaterial, compras: l.nCompras },
      }));
      return { projetos, clientes, responsaveis };
    });
  }

  /** O projeto (ativo ou não) com todas as linhas, inclusive as canceladas; nulo se não existe ou a sessão não o lê. */
  async obter(id: string): Promise<FichaDoCentro | null> {
    return this.prisma.comContexto(async (tx) => {
      const obras = await tx.$queryRaw<
        { id: string; nome: string; empresa: CompanyKey; clienteId: string | null; tipo: TipoDeObra; responsavelId: string | null; inicioEm: Date | null; orcamento: Prisma.Decimal | null; marcosTotal: number; marcosFeitos: number }[]
      >`
        SELECT o.id, o.nome, o.company_id AS "empresa", o.client_id AS "clienteId", o.tipo::text AS "tipo",
               o.responsavel_id AS "responsavelId", o.inicio_em AS "inicioEm", o.orcamento,
               (SELECT count(*)::int FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id) AS "marcosTotal",
               (SELECT count(mo.feito_em)::int FROM public.marcos_de_obra mo WHERE mo.obra_id = o.id) AS "marcosFeitos"
          FROM public.obras o WHERE o.id = ${id}::uuid`;
      const obra = obras[0];
      if (!obra) return null;

      const nomes = await tx.$queryRaw<LinhaDeNome[]>`SELECT tipo, id, nome FROM plugga_security.nomes_do_centro_de_custo(${id}::uuid)`;

      const lancamentos = await tx.$queryRaw<
        {
          id: string; tipo: "entrada" | "saida"; numero: number; descricao: string; vencimento: Date; pagoEm: Date | null; recebidoEm: Date | null; canceladoEm: Date | null;
          valor: Prisma.Decimal; valorRecebido: Prisma.Decimal | null; observacao: string | null; fornecedorId: string | null;
          categoriaId: string | null; categoriaCodigo: string | null; categoriaNome: string | null; categoriaNatureza: NaturezaDeCategoria | null; pedidoNumero: number | null;
        }[]
      >`
        SELECT l.id, l.tipo::text AS "tipo", l.numero, l.descricao, l.vencimento, l.pago_em AS "pagoEm", l.recebido_em AS "recebidoEm",
               l.cancelado_em AS "canceladoEm", l.valor, l.valor_recebido AS "valorRecebido", l.observacao, l.fornecedor_id AS "fornecedorId",
               c.id AS "categoriaId", c.codigo AS "categoriaCodigo", c.nome AS "categoriaNome", c.natureza::text AS "categoriaNatureza",
               p.numero AS "pedidoNumero"
          FROM public.lancamentos l
          LEFT JOIN public.categorias_financeiras c ON c.id = l.categoria_id
          LEFT JOIN public.pedidos_de_compra p ON p.id = l.pedido_de_compra_id
         WHERE l.obra_id = ${id}::uuid
         ORDER BY l.vencimento DESC, l.numero DESC, l.id`;

      const material = await tx.$queryRaw<
        { id: string; itemCodigo: string; itemNome: string; unidade: string; quantidade: Prisma.Decimal; custoMedioNoMomento: Prisma.Decimal | null; valor: Prisma.Decimal; data: Date; registradaPorId: string | null }[]
      >`
        SELECT m.id, i.codigo AS "itemCodigo", i.nome AS "itemNome", i.unidade, m.quantidade, m.custo_medio_no_momento AS "custoMedioNoMomento",
               round(m.quantidade * coalesce(m.custo_medio_no_momento, 0), 2) AS "valor", m.data, m.registrada_por_id AS "registradaPorId"
          FROM public.movimentacoes_de_estoque m
          JOIN public.itens_de_estoque i ON i.id = m.item_id
         WHERE m.obra_id = ${id}::uuid AND m.tipo = 'saida'
         ORDER BY m.data DESC, m.registrada_em DESC, m.id`;

      const compras = await tx.$queryRaw<
        {
          id: string; numero: number; titulo: string; etapa: EtapaDeCompra; atendidoPeloEstoque: boolean;
          faturado: Prisma.Decimal | null; cotado: Prisma.Decimal | null; orcado: Prisma.Decimal | null; contaNumero: number | null; contaCancelada: boolean | null;
        }[]
      >`
        SELECT p.id, p.numero, p.titulo, p.etapa::text AS "etapa",
               coalesce(p.origem_atendimento::text = 'estoque', false) AS "atendidoPeloEstoque",
               p.valor_faturado AS "faturado", p.valor_cotado AS "cotado", p.valor_orcado AS "orcado",
               l.numero AS "contaNumero", (l.cancelado_em IS NOT NULL) AS "contaCancelada"
          FROM public.pedidos_de_compra p
          LEFT JOIN public.lancamentos l ON l.pedido_de_compra_id = p.id
         WHERE p.obra_id = ${id}::uuid AND p.cancelado_em IS NULL
         ORDER BY p.numero DESC`;

      return {
        projeto: {
          id: obra.id,
          nome: obra.nome,
          empresa: obra.empresa,
          clienteId: obra.clienteId,
          tipo: obra.tipo,
          responsavelId: obra.responsavelId,
          inicioEm: obra.inicioEm,
          orcamento: decimal(obra.orcamento),
          marcos: { total: obra.marcosTotal, feitos: obra.marcosFeitos },
        },
        clientes: nomesDo(nomes, "cliente"),
        responsaveis: nomesDo(nomes, "pessoa"),
        fornecedores: nomesDo(nomes, "fornecedor"),
        fornecedoresDosPedidos: nomesDo(nomes, "fornecedor_do_pedido"),
        lancamentos: lancamentos.map<LancamentoDoProjeto>((l) => ({
          id: l.id,
          tipo: l.tipo,
          numero: l.numero,
          descricao: l.descricao,
          vencimento: l.vencimento,
          pagoEm: l.pagoEm,
          recebidoEm: l.recebidoEm,
          canceladoEm: l.canceladoEm,
          valor: decimalOuZero(l.valor),
          valorRecebido: decimal(l.valorRecebido),
          observacao: l.observacao,
          fornecedorId: l.fornecedorId,
          categoria: l.categoriaId && l.categoriaCodigo && l.categoriaNome && l.categoriaNatureza ? { id: l.categoriaId, codigo: l.categoriaCodigo, nome: l.categoriaNome, natureza: l.categoriaNatureza } : null,
          pedidoNumero: l.pedidoNumero,
        })),
        material: material.map<MaterialDoProjetoLinha>((m) => ({
          ...m,
          quantidade: decimalOuZero(m.quantidade),
          custoMedioNoMomento: decimal(m.custoMedioNoMomento),
          valor: decimalOuZero(m.valor),
        })),
        compras: compras.map<CompraDoProjetoLinha>((c) => ({
          id: c.id,
          numero: c.numero,
          titulo: c.titulo,
          etapa: c.etapa,
          atendidoPeloEstoque: c.atendidoPeloEstoque,
          faturado: decimal(c.faturado),
          cotado: decimal(c.cotado),
          orcado: decimal(c.orcado),
          conta: c.contaNumero === null ? null : { numero: c.contaNumero, cancelada: c.contaCancelada === true },
        })),
      };
    });
  }
}
