import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CompanyKey, EtapaDeCompra, NaturezaDeCategoria, TipoDeObra } from "@plugga/shared";

import { PrismaService } from "../prisma/prisma.service";
import { idsPorNome, SOMAS_ZERADAS, tiposQueCasam, type SomasDoProjeto } from "./centro-de-custo.rules";

/**
 * Leitura do Centro de custo (PLU-362). Só SELECT, na transação de quem pede (`comContexto`), e só por funções
 * SECURITY DEFINER de leitura (`plugga_security.centro_de_custo_*` e `nomes_do_centro_de_custo`): a tela não tem
 * política de SELECT em nenhuma tabela (as políticas das tabelas filhas decidem pela visibilidade da linha-mãe, e
 * abri-la ali daria à tela leitura e escrita em anexos, histórico, UCs e fila do OMIE). Cada função confere a tela
 * dentro dela e devolve só a projeção da tela; sem a tela, as linhas voltam vazias.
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
  ativa: boolean;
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
  /** A soma dos recebimentos, também na cobrança recebida em parte. */
  valorRecebido: Prisma.Decimal | null;
  saldoEmAberto: Prisma.Decimal;
  valorAbatido: Prisma.Decimal;
  observacao: string | null;
  fornecedorId: string | null;
  categoria: { id: string; codigo: string; nome: string; natureza: NaturezaDeCategoria } | null;
  pedidoNumero: number | null;
  /** A nota fiscal viva ligada ao lançamento. */
  notaId: string | null;
};

/**
 * O material de um item no projeto, líquido: o que saiu do estoque para ele menos o que voltou por devolução (uma linha por item; o item
 * totalmente devolvido não vem). `id` é o da saída mais recente; `data` e `registradaPorId`, os dessa saída.
 */
export type MaterialDoProjetoLinha = {
  id: string;
  itemCodigo: string;
  itemNome: string;
  unidade: string;
  quantidade: Prisma.Decimal;
  /** O custo médio do que saiu para o projeto (ponderado pelas quantidades das saídas). */
  custoMedioNoMomento: Prisma.Decimal | null;
  /** O valor líquido, ao centavo, calculado no banco. */
  valor: Prisma.Decimal;
  data: Date;
  registradaPorId: string | null;
  /** O item do Estoque, com a categoria (o enum do banco) e o saldo de agora: o que a aba Material precisa para devolver, pedir compra e abrir o item. */
  itemId: string;
  categoria: string | null;
  emEstoque: Prisma.Decimal;
  reservado: Prisma.Decimal;
  estoqueMinimo: Prisma.Decimal;
  /** O custo médio do item agora; nulo se nunca teve custo. */
  custoMedioDoItem: Prisma.Decimal | null;
};

/** Um lançamento aberto (a receber ou a pagar) de um projeto do cliente, para os "Próximos vencimentos". */
export type VencimentoAbertoDoCliente = {
  projetoId: string;
  projetoNome: string;
  tipo: "entrada" | "saida";
  id: string;
  descricao: string;
  vencimento: Date;
  valor: Prisma.Decimal;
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
        SELECT id, nome, empresa, cliente_id AS "clienteId", tipo, responsavel_id AS "responsavelId", inicio_em AS "inicioEm", orcamento,
               marcos_total AS "marcosTotal", marcos_feitos AS "marcosFeitos", recebido, a_receber AS "aReceber", pago, a_pagar AS "aPagar", material,
               n_entradas AS "nEntradas", n_saidas AS "nSaidas", n_material AS "nMaterial", n_compras AS "nCompras"
          FROM plugga_security.centro_de_custo_lista(${empresa}::text, ${clienteId}::text, ${termo}::text, ${clientesDaBusca}::text[], ${tiposDaBusca}::text[])`;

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

  /**
   * Os lançamentos abertos (entrada não recebida, saída não paga, nenhum cancelado) dos projetos ativos do cliente, do vencimento mais
   * antigo ao mais distante, até `limite`. Pelas mesmas funções de leitura da lista e da ficha: sem a tela, nenhuma linha volta.
   */
  async vencimentosDoCliente(clienteId: string, limite: number): Promise<VencimentoAbertoDoCliente[]> {
    return this.prisma.comContexto(async (tx) => {
      const linhas = await tx.$queryRaw<{ projetoId: string; projetoNome: string; tipo: "entrada" | "saida"; id: string; descricao: string; vencimento: Date; valor: Prisma.Decimal }[]>`
        SELECT o.id AS "projetoId", o.nome AS "projetoNome", l.tipo, l.id, l.descricao, l.vencimento, l.saldo_em_aberto AS valor
          FROM plugga_security.centro_de_custo_lista(NULL::text, ${clienteId}::text, NULL::text, ARRAY[]::text[], ARRAY[]::text[]) o
         CROSS JOIN LATERAL plugga_security.centro_de_custo_lancamentos(o.id) l
         WHERE l.cancelado_em IS NULL
           AND ((l.tipo = 'entrada' AND l.recebido_em IS NULL) OR (l.tipo = 'saida' AND l.pago_em IS NULL))
         ORDER BY l.vencimento, l.numero, l.id
         LIMIT ${limite}::int`;
      return linhas.map((l) => ({ ...l, valor: decimalOuZero(l.valor) }));
    });
  }

  /** O projeto (ativo ou não) com todas as linhas, inclusive as canceladas; nulo se não existe ou a sessão não o lê. */
  async obter(id: string): Promise<FichaDoCentro | null> {
    return this.prisma.comContexto(async (tx) => {
      const obras = await tx.$queryRaw<
        { id: string; nome: string; empresa: CompanyKey; clienteId: string | null; tipo: TipoDeObra; responsavelId: string | null; inicioEm: Date | null; orcamento: Prisma.Decimal | null; marcosTotal: number; marcosFeitos: number; ativa: boolean }[]
      >`
        SELECT id, nome, empresa, cliente_id AS "clienteId", tipo, responsavel_id AS "responsavelId", inicio_em AS "inicioEm", orcamento,
               marcos_total AS "marcosTotal", marcos_feitos AS "marcosFeitos", ativa
          FROM plugga_security.centro_de_custo_obra(${id}::uuid)`;
      const obra = obras[0];
      if (!obra) return null;

      const nomes = await tx.$queryRaw<LinhaDeNome[]>`SELECT tipo, id, nome FROM plugga_security.nomes_do_centro_de_custo(${id}::uuid)`;

      const lancamentos = await tx.$queryRaw<
        {
          id: string; tipo: "entrada" | "saida"; numero: number; descricao: string; vencimento: Date; pagoEm: Date | null; recebidoEm: Date | null; canceladoEm: Date | null;
          valor: Prisma.Decimal; valorRecebido: Prisma.Decimal | null; saldoEmAberto: Prisma.Decimal; valorAbatido: Prisma.Decimal; observacao: string | null; fornecedorId: string | null;
          categoriaId: string | null; categoriaCodigo: string | null; categoriaNome: string | null; categoriaNatureza: NaturezaDeCategoria | null; pedidoNumero: number | null; notaId: string | null;
        }[]
      >`
        SELECT id, tipo, numero, descricao, vencimento, pago_em AS "pagoEm", recebido_em AS "recebidoEm", cancelado_em AS "canceladoEm", valor,
               valor_recebido AS "valorRecebido", saldo_em_aberto AS "saldoEmAberto", valor_abatido AS "valorAbatido", observacao, fornecedor_id AS "fornecedorId", categoria_id AS "categoriaId", categoria_codigo AS "categoriaCodigo",
               categoria_nome AS "categoriaNome", categoria_natureza AS "categoriaNatureza", pedido_numero AS "pedidoNumero", nota_id AS "notaId"
          FROM plugga_security.centro_de_custo_lancamentos(${id}::uuid)
         ORDER BY vencimento DESC, numero DESC, id`;

      const material = await tx.$queryRaw<
        {
          id: string; itemCodigo: string; itemNome: string; unidade: string; quantidade: Prisma.Decimal; custoMedioNoMomento: Prisma.Decimal | null; valor: Prisma.Decimal; data: Date; registradaPorId: string | null;
          itemId: string; categoria: string | null; emEstoque: Prisma.Decimal; reservado: Prisma.Decimal; estoqueMinimo: Prisma.Decimal; custoMedioDoItem: Prisma.Decimal | null;
        }[]
      >`
        SELECT id, item_codigo AS "itemCodigo", item_nome AS "itemNome", unidade, quantidade, custo_medio_no_momento AS "custoMedioNoMomento", valor, data,
               registrada_por_id AS "registradaPorId", item_id AS "itemId", categoria, em_estoque AS "emEstoque", reservado, estoque_minimo AS "estoqueMinimo",
               custo_medio_do_item AS "custoMedioDoItem"
          FROM plugga_security.centro_de_custo_material(${id}::uuid)
         ORDER BY data DESC, registrada_em DESC, id`;

      const compras = await tx.$queryRaw<
        {
          id: string; numero: number; titulo: string; etapa: EtapaDeCompra; atendidoPeloEstoque: boolean;
          faturado: Prisma.Decimal | null; cotado: Prisma.Decimal | null; orcado: Prisma.Decimal | null; contaNumero: number | null; contaCancelada: boolean | null;
        }[]
      >`
        SELECT id, numero, titulo, etapa, atendido_pelo_estoque AS "atendidoPeloEstoque", faturado, cotado, orcado,
               conta_numero AS "contaNumero", conta_cancelada AS "contaCancelada"
          FROM plugga_security.centro_de_custo_compras(${id}::uuid)
         ORDER BY numero DESC`;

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
          ativa: obra.ativa,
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
          saldoEmAberto: decimalOuZero(l.saldoEmAberto),
          valorAbatido: decimalOuZero(l.valorAbatido),
          observacao: l.observacao,
          fornecedorId: l.fornecedorId,
          categoria: l.categoriaId && l.categoriaCodigo && l.categoriaNome && l.categoriaNatureza ? { id: l.categoriaId, codigo: l.categoriaCodigo, nome: l.categoriaNome, natureza: l.categoriaNatureza } : null,
          pedidoNumero: l.pedidoNumero,
          notaId: l.notaId,
        })),
        material: material.map<MaterialDoProjetoLinha>((m) => ({
          ...m,
          quantidade: decimalOuZero(m.quantidade),
          custoMedioNoMomento: decimal(m.custoMedioNoMomento),
          valor: decimalOuZero(m.valor),
          emEstoque: decimalOuZero(m.emEstoque),
          reservado: decimalOuZero(m.reservado),
          estoqueMinimo: decimalOuZero(m.estoqueMinimo),
          custoMedioDoItem: decimal(m.custoMedioDoItem),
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
