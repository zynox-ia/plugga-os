import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  classeETipoDoProjeto,
  grupoDaSaidaPelaNatureza,
  LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO,
  LIMITE_DE_VENCIMENTOS_DO_CLIENTE,
  listarProjetosDoCentroRespostaSchema,
  projetoDoCentroRespostaSchema,
  vencimentosDoClienteRespostaSchema,
  type CompraDoProjeto,
  type EntradaDoProjeto,
  type ListarProjetosDoCentroQuery,
  type ListarProjetosDoCentroResposta,
  type MaterialDoProjeto,
  type ProjetoDoCentroResposta,
  type ProjetoDoCentroResumo,
  type SaidaDoProjeto,
  type VencimentosDoClienteResposta,
} from "@plugga/shared";

import { NaoEncontrado } from "../common/errors/dominio";
import { diaEmManaus } from "../compras/dias-uteis";
import {
  codigoDoPedido,
  compararProjetos,
  custoDaCompra,
  decimalCurto,
  origemDaSaida,
  resumoDasSomas,
  saldoDoMaterial,
  situacaoDaEntrada,
  situacaoDaSaida,
  situacaoDoProjeto,
  somasDasLinhas,
  termoDaBusca,
  totaisDosProjetos,
  valorDaCompra,
  valorDaEntrada,
} from "./centro-de-custo.rules";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { codigoDoLancamento } from "./financeiro.rules";
import { PrismaCentroDeCustoRepository, type ProjetoDaFicha } from "./prisma-centro-de-custo.repository";

type Nome = { id: string; nome: string };
const SEM_NOME = "Sem nome";
const SEM_FORNECEDOR = "Sem fornecedor";

const porId = (nomes: readonly Nome[]): ReadonlyMap<string, string> => new Map(nomes.map((n) => [n.id, n.nome]));
const pessoaDe = (id: string | null, nomes: ReadonlyMap<string, string>): Nome | null => (id === null ? null : { id, nome: nomes.get(id) ?? SEM_NOME });

/**
 * Centro de custo por projeto (PLU-362): a lista com o resumo de cada projeto e a ficha com as linhas das quatro
 * abas. Só leitura. O banco recorta o que a sessão lê (a tela dá a leitura dos lançamentos com projeto); aqui se
 * aplicam as regras do centro de custo e se valida a resposta contra o contrato.
 */
@Injectable()
export class CentroDeCustoService {
  constructor(
    @Inject(PrismaCentroDeCustoRepository) private readonly repositorio: PrismaCentroDeCustoRepository,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
  ) {}

  async listar(query: ListarProjetosDoCentroQuery): Promise<ListarProjetosDoCentroResposta> {
    const { projetos, clientes } = await this.projetosDoFiltro(query);
    return listarProjetosDoCentroRespostaSchema.parse({
      hoje: diaEmManaus(this.agora()),
      itens: projetos.slice(0, LIMITE_DA_LISTA_DO_CENTRO_DE_CUSTO),
      total: projetos.length,
      totais: totaisDosProjetos(projetos.map((p) => p.resumo)),
      clientes: [...clientes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id)),
    });
  }

  /** Todos os projetos do filtro, com o resumo, na ordem da lista e sem o teto: é o que a lista corta e a exportação do resumo escolhe. */
  async projetosDoFiltro(query: ListarProjetosDoCentroQuery): Promise<{ projetos: ProjetoDoCentroResumo[]; clientes: { id: string; nome: string }[] }> {
    const lista = await this.repositorio.listar({ empresa: query.empresa, clienteId: query.clienteId, termo: termoDaBusca(query.busca) });
    const clientes = porId(lista.clientes);
    const responsaveis = porId(lista.responsaveis);
    const projetos = lista.projetos
      .map<ProjetoDoCentroResumo>((p) => ({
        ...cabecalhoDoProjeto(p, clientes, responsaveis),
        resumo: resumoDasSomas(p.somas, p.orcamento),
        contagens: p.contagens,
      }))
      .filter((p) => !query.situacao || p.situacao === query.situacao)
      .sort(compararProjetos);
    return { projetos, clientes: lista.clientes };
  }

  /**
   * Os próximos vencimentos do cliente (a receber e a pagar ainda abertos dos projetos ativos dele), do mais antigo ao mais distante,
   * até quatro. Inclui o vencido, que é o mais urgente. Sem a tela, ou cliente sem projeto, a lista vem vazia.
   */
  async vencimentosDoCliente(clienteId: string): Promise<VencimentosDoClienteResposta> {
    const linhas = await this.repositorio.vencimentosDoCliente(clienteId, LIMITE_DE_VENCIMENTOS_DO_CLIENTE);
    return vencimentosDoClienteRespostaSchema.parse({
      itens: linhas.map((l) => ({
        projetoId: l.projetoId,
        projetoNome: l.projetoNome,
        tipo: l.tipo,
        id: l.id,
        descricao: l.descricao,
        vencimento: diaEmManaus(l.vencimento),
        valor: l.valor.toFixed(2),
      })),
    });
  }

  async obter(id: string): Promise<ProjetoDoCentroResposta> {
    const ficha = await this.repositorio.obter(id);
    if (!ficha) throw new NaoEncontrado("Projeto não encontrado.");
    const clientes = porId(ficha.clientes);
    const responsaveis = porId(ficha.responsaveis);
    const fornecedores = porId(ficha.fornecedores);
    const fornecedoresDosPedidos = porId(ficha.fornecedoresDosPedidos);

    const entradas = ficha.lancamentos
      .filter((l) => l.tipo === "entrada")
      .map<EntradaDoProjeto>((l) => ({
        id: l.id,
        codigo: codigoDoLancamento("entrada", l.numero),
        descricao: l.descricao,
        vencimento: diaEmManaus(l.vencimento),
        recebidaEm: l.recebidoEm ? diaEmManaus(l.recebidoEm) : null,
        situacao: situacaoDaEntrada(l),
        valor: valorDaEntrada(l).toFixed(2),
        recebido: (l.valorRecebido ?? new Prisma.Decimal(0)).toFixed(2),
        abatido: l.valorAbatido.toFixed(2),
        observacao: l.observacao,
      }));

    const saidas = ficha.lancamentos
      .filter((l) => l.tipo === "saida")
      .map<SaidaDoProjeto>((l) => ({
        id: l.id,
        codigo: codigoDoLancamento("saida", l.numero),
        descricao: l.descricao,
        favorecido: (l.fornecedorId ? fornecedores.get(l.fornecedorId) : undefined) ?? SEM_FORNECEDOR,
        grupo: grupoDaSaidaPelaNatureza(l.categoria?.natureza ?? null),
        categoria: l.categoria ? { id: l.categoria.id, codigo: l.categoria.codigo, nome: l.categoria.nome } : null,
        vencimento: diaEmManaus(l.vencimento),
        pagaEm: l.pagoEm ? diaEmManaus(l.pagoEm) : null,
        situacao: situacaoDaSaida(l),
        valor: l.valor.toFixed(2),
        origem: origemDaSaida(l.pedidoNumero),
        observacao: l.observacao,
        notaId: l.notaId,
      }));

    const material = ficha.material.map<MaterialDoProjeto>((m) => ({
      id: m.id,
      item: m.itemCodigo,
      nome: m.itemNome,
      quantidade: decimalCurto(m.quantidade),
      unidade: m.unidade,
      custoUnitario: decimalCurto(m.custoMedioNoMomento ?? new Prisma.Decimal(0)),
      valor: m.valor.toFixed(2),
      data: diaEmManaus(m.data),
      registradaPor: m.registradaPorId ? (responsaveis.get(m.registradaPorId) ?? null) : null,
      itemId: m.itemId,
      ...saldoDoMaterial(m),
      custoMedioDoItem: m.custoMedioDoItem ? decimalCurto(m.custoMedioDoItem) : null,
    }));

    const compras = ficha.compras.map<CompraDoProjeto>((c) => ({
      id: c.id,
      codigo: codigoDoPedido(c.numero),
      titulo: c.titulo,
      fornecedor: fornecedoresDosPedidos.get(c.id) ?? null,
      etapa: c.etapa,
      valor: valorDaCompra(c),
      custo: custoDaCompra({
        atendidoPeloEstoque: c.atendidoPeloEstoque,
        conta: c.conta ? { codigo: codigoDoLancamento("saida", c.conta.numero), cancelada: c.conta.cancelada } : null,
      }),
    }));

    return projetoDoCentroRespostaSchema.parse({
      hoje: diaEmManaus(this.agora()),
      projeto: {
        ...cabecalhoDoProjeto(ficha.projeto, clientes, responsaveis),
        ativo: ficha.projeto.ativa,
        resumo: resumoDasSomas(somasDasLinhas({ entradas, saidas, material }), ficha.projeto.orcamento),
        contagens: {
          entradas: entradas.filter((e) => e.situacao !== "cancelada").length,
          saidas: saidas.filter((s) => s.situacao !== "cancelada").length,
          material: material.length,
          compras: compras.length,
        },
        entradas,
        saidas,
        material,
        compras,
      },
    });
  }
}

/** O cabeçalho do projeto: a lista e a ficha o montam igual. */
function cabecalhoDoProjeto(p: Pick<ProjetoDaFicha, "id" | "nome" | "empresa" | "clienteId" | "tipo" | "responsavelId" | "inicioEm" | "orcamento" | "marcos">, clientes: ReadonlyMap<string, string>, responsaveis: ReadonlyMap<string, string>) {
  return {
    id: p.id,
    nome: p.nome,
    empresa: p.empresa,
    cliente: pessoaDe(p.clienteId, clientes),
    ...classeETipoDoProjeto[p.tipo],
    situacao: situacaoDoProjeto(p.marcos),
    responsavel: pessoaDe(p.responsavelId, responsaveis),
    inicio: p.inicioEm ? diaEmManaus(p.inicioEm) : null,
    orcamento: p.orcamento ? p.orcamento.toFixed(2) : null,
  };
}
