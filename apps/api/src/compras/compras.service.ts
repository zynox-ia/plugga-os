import { randomUUID, createHash } from "node:crypto";

import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  ARQUIVO_DE_COMPRA_MAX_BYTES,
  alcancaTela,
  atendimentoPeloEstoqueSchema,
  type AtendimentoPeloEstoque,
  type VincularItensAoEstoque,
  LIMITE_DA_LISTA_DE_PEDIDOS,
  buscarClientesDeCompraRespostaSchema,
  listarPedidosDeCompraRespostaSchema,
  opcoesDeCompraRespostaSchema,
  pedidoDeCompraSchema,
  quadroDeComprasRespostaSchema,
  tiposDeArquivoDeCompra,
  type AcaoDoPedido,
  type BuscarClientesDeCompraQuery,
  type BuscarClientesDeCompraResposta,
  type CriarPedidoDeCompra,
  type EditarPedidoDeCompra,
  type ListarPedidosDeCompraQuery,
  type ListarPedidosDeCompraResposta,
  type OpcoesDeCompraResposta,
  type PedidoDeCompra,
  type QuadroDeComprasQuery,
  type QuadroDeComprasResposta,
  type RegistrarCotacao,
} from "@plugga/shared";

import { AcessoNegado, ArquivoRecusado, EstadoInvalido, LimiteExcedido, RequisicaoInvalida, TipoNaoPermitido } from "../common/errors/dominio";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { ArmazenamentoDeDocumentos } from "../lead-documentos/armazenamento-de-documentos";
import { detectarTipo } from "../lead-documentos/deteccao-de-tipo";
import { nomeSeguro } from "../lead-documentos/lead-documentos.rules";
import { montarQuadro, paraDetalhe } from "./compras.mapeamento";
import { situacaoFinanceira } from "./pagamento-da-compra";
import { aceitaComprovante, aceitaCotacao, papelEmCompras, podeExecutar, podeVerCompras, type PapelEmCompras } from "./compras.rules";
import { PrismaComprasRepository, type ArquivoGuardado } from "./prisma-compras.repository";

export const RELOGIO_DE_COMPRAS = Symbol("RELOGIO_DE_COMPRAS");
export type Relogio = () => Date;

export type ArquivoRecebido = { buffer: Buffer; nomeOriginal: string };
export type ArquivoParaBaixar = { arquivo: ArquivoGuardado; stream: NodeJS.ReadableStream; encerrar: () => void };

/**
 * Regras de acesso e arquivos de Compras (PLU-327). O controller garante que a
 * pessoa é de Compras ou do Financeiro; aqui se decide o que cada papel faz:
 * operar é de Compras, aprovar e revisar do gerente do Financeiro, pagar de
 * quem é do Financeiro. Sem segregação de função: a mesma pessoa pode tudo
 * que os papéis dela alcançam.
 */
@Injectable()
export class ComprasService {
  private readonly logger = new Logger(ComprasService.name);

  constructor(
    @Inject(PrismaComprasRepository) private readonly repositorio: PrismaComprasRepository,
    @Inject(ArmazenamentoDeDocumentos) private readonly armazenamento: ArmazenamentoDeDocumentos,
    @Inject(RELOGIO_DE_COMPRAS) private readonly agora: Relogio,
  ) {}

  async quadro(query: QuadroDeComprasQuery, principal: AuthPrincipal): Promise<QuadroDeComprasResposta> {
    const leitor = this.leitor(principal);
    const agora = this.agora();
    const { itens } = await this.repositorio.resumos(this.repositorio.filtroDoQuadro(query, agora), leitor, agora);
    return quadroDeComprasRespostaSchema.parse(montarQuadro(itens));
  }

  async listar(query: ListarPedidosDeCompraQuery, principal: AuthPrincipal): Promise<ListarPedidosDeCompraResposta> {
    const resposta = await this.repositorio.resumos(this.repositorio.filtroDaLista(query), this.leitor(principal), this.agora(), LIMITE_DA_LISTA_DE_PEDIDOS);
    return listarPedidosDeCompraRespostaSchema.parse(resposta);
  }

  async obter(id: string, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    const { papel, cadastros } = this.leitor(principal);
    const { linha, clientes, contaAPagar } = await this.repositorio.detalhe(id);
    const detalhe = paraDetalhe(linha, clientes, papel, this.agora(), cadastros);
    const dados = contaAPagar && !contaAPagar.cancelado && !linha.canceladoEm && podeExecutar(papel, "registrar_pagamento")
      ? await this.repositorio.dadosDoPagamento(linha) : {};
    const situacao = situacaoFinanceira(linha, contaAPagar, detalhe.acoesPermitidas, "opcoesPagamento" in dados && Boolean(dados.opcoesPagamento?.contas.length));
    return pedidoDeCompraSchema.parse({ ...detalhe, ...situacao, ...dados, contaAPagar, pagamento: situacao.pagamentoPendente ? null : detalhe.pagamento });
  }

  async opcoes(principal: AuthPrincipal): Promise<OpcoesDeCompraResposta> {
    this.exigirLeitura(principal);
    return opcoesDeCompraRespostaSchema.parse(await this.repositorio.opcoes(principal));
  }

  async buscarClientes(query: BuscarClientesDeCompraQuery, principal: AuthPrincipal): Promise<BuscarClientesDeCompraResposta> {
    this.exigirOperacao(principal);
    return buscarClientesDeCompraRespostaSchema.parse({ itens: await this.repositorio.buscarClientes(query.busca) });
  }

  async criar(input: CriarPedidoDeCompra, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    this.exigirOperacao(principal);
    const id = await this.repositorio.criar(input, principal, this.agora());
    return this.obter(id, principal);
  }

  /**
   * "Pedir material" de uma O.S. (PLU-345): as mesmas validações e a mesma
   * numeração global do pedido, com quem pediu como solicitante. Quem chama (a
   * Engenharia) confere o acesso à O.S.; o RLS confere de novo.
   */
  criarDaOrdemDeServico(input: CriarPedidoDeCompra, ordemDeServicoId: string, principal: AuthPrincipal): Promise<string> {
    return this.repositorio.criar(input, principal, this.agora(), { ordemDeServicoId });
  }

  async editar(id: string, input: EditarPedidoDeCompra, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    this.exigirOperacao(principal);
    await this.repositorio.editar(id, input, principal, this.agora());
    return this.obter(id, principal);
  }

  async executarAcao(id: string, acao: AcaoDoPedido, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    const papel = this.exigirLeitura(principal);
    if (!podeExecutar(papel, acao.acao)) throw new AcessoNegado("Esta ação não está entre as suas no processo de compras.");
    const pagamento = await this.repositorio.executarAcao(id, acao, principal, this.agora());
    const pedido = await this.obter(id, principal);
    return pagamento === "reconhecimento" ? { ...pedido, pagamentoJaRegistrado: true } : pedido;
  }

  async receberComArquivo(id: string, acao: Extract<AcaoDoPedido, { acao: "confirmar_recebimento" }>, arquivo: ArquivoRecebido, principal: AuthPrincipal) {
    this.exigirOperacao(principal);
    await this.repositorio.estado(id);
    const guardado = await this.guardar(id, "notas", arquivo);
    const anexo = { ...guardado, sha256: createHash("sha256").update(arquivo.buffer).digest("hex") };
    try {
      const resultado = await this.repositorio.executarAcao(id, acao, principal, this.agora(), anexo);
      if (resultado === "repetida") await this.descartar(guardado.chave);
    } catch (erro) {
      // Um erro de conexão no commit não garante rollback. Só remova se o arquivo não foi registrado.
      if (await this.repositorio.notaSemReferencia(guardado.chave).catch(() => false)) await this.descartar(guardado.chave);
      throw erro;
    }
    return this.obter(id, principal);
  }

  async baixarNota(id: string, notaId: string, principal: AuthPrincipal) {
    this.exigirLeitura(principal);
    return this.abrir(await this.repositorio.arquivoDaNota(id, notaId));
  }

  async registrarCotacao(id: string, dados: RegistrarCotacao, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    this.exigirOperacao(principal);
    // Confere a etapa antes de subir o arquivo; o repositório confere de novo com o pedido travado.
    if (!aceitaCotacao(await this.repositorio.estado(id))) throw new EstadoInvalido("Cotação só é registrada na etapa de cotações de um pedido em andamento.");
    const guardado = await this.guardar(id, "cotacoes", arquivo);
    try {
      await this.repositorio.registrarCotacao(id, dados, guardado, principal);
    } catch (erro) {
      await this.descartar(guardado.chave);
      throw erro;
    }
    return this.obter(id, principal);
  }

  async registrarComprovante(id: string, arquivo: ArquivoRecebido | undefined, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    const papel = this.exigirLeitura(principal);
    if (!podeExecutar(papel, "registrar_pagamento")) throw new AcessoNegado("O comprovante é de quem registra o pagamento.");
    if (!aceitaComprovante(await this.repositorio.estado(id))) throw new EstadoInvalido("O comprovante é enviado na etapa de pagamento, antes de registrá-lo.");
    const guardado = await this.guardar(id, "comprovantes", arquivo);
    let enviado: string;
    try {
      // O comprovante anterior continua guardado: o repositório só o marca como substituído.
      enviado = await this.repositorio.registrarComprovante(id, guardado, principal, this.agora());
    } catch (erro) {
      await this.descartar(guardado.chave);
      throw erro;
    }
    const atualizado = await this.obter(id, principal);
    if (atualizado.comprovantePendente?.id !== enviado) throw new EstadoInvalido("O comprovante mudou. Atualize o pedido.");
    return atualizado;
  }

  async atendimento(id: string, principal: AuthPrincipal): Promise<AtendimentoPeloEstoque> {
    this.exigirLeitura(principal);
    return atendimentoPeloEstoqueSchema.parse(await this.repositorio.atendimento(id));
  }

  async vincularItensAoEstoque(id: string, input: VincularItensAoEstoque, principal: AuthPrincipal): Promise<PedidoDeCompra> {
    this.exigirOperacao(principal);
    await this.repositorio.vincularItens(id, input, principal);
    return this.obter(id, principal);
  }

  async baixarAnexoDaCotacao(id: string, cotacaoId: string, principal: AuthPrincipal): Promise<ArquivoParaBaixar> {
    this.exigirLeitura(principal);
    return this.abrir(await this.repositorio.arquivoDaCotacao(id, cotacaoId));
  }

  async baixarComprovante(id: string, principal: AuthPrincipal): Promise<ArquivoParaBaixar> {
    this.exigirLeitura(principal);
    return this.abrir(await this.repositorio.comprovante(id));
  }

  // ------------------------------------------------------------ apoio

  private exigirLeitura(principal: AuthPrincipal): PapelEmCompras {
    const papel = papelEmCompras(principal.acesso);
    if (!podeVerCompras(papel)) throw new AcessoNegado("Você não tem acesso a Compras.");
    return papel;
  }

  /** Quem lê Compras, com o que ela alcança nos cadastros ao lado (Fornecedores e Estoque). */
  private leitor(principal: AuthPrincipal) {
    const papel = this.exigirLeitura(principal);
    const ve = (tela: "suprimentos.fornecedores" | "suprimentos.estoque") => Boolean(principal.acesso && alcancaTela(principal.acesso, tela));
    return { papel, cadastros: { fornecedores: ve("suprimentos.fornecedores"), estoque: ve("suprimentos.estoque") } };
  }

  private exigirOperacao(principal: AuthPrincipal): PapelEmCompras {
    const papel = this.exigirLeitura(principal);
    if (!papel.operaCompras) throw new AcessoNegado("Só quem opera Compras faz esta ação.");
    return papel;
  }

  /** Confere o conteúdo do arquivo. Somente notas aceitam XML. */
  private async guardar(pedidoId: string, pasta: "cotacoes" | "comprovantes" | "notas", arquivo: ArquivoRecebido | undefined): Promise<ArquivoGuardado> {
    if (!arquivo) throw new RequisicaoInvalida("Envie o arquivo.", [{ campo: "arquivo", problema: "Anexe um PDF ou uma imagem." }]);
    if (arquivo.buffer.length === 0) throw new TipoNaoPermitido("O arquivo está vazio.");
    if (arquivo.buffer.length > ARQUIVO_DE_COMPRA_MAX_BYTES) throw new LimiteExcedido("O arquivo é maior que o limite de 25 MiB.", "ARQUIVO_GRANDE_DEMAIS");
    const nome = arquivo.nomeOriginal.trim().slice(0, 200) || "arquivo";
    const chave = `suprimentos/compras/${pedidoId}/${pasta}/${randomUUID()}-${nomeSeguro(nome)}`;
    if (pasta === "notas" && /\.xml$/i.test(nome)) {
      let xml: string;
      try { xml = new TextDecoder("utf-8", { fatal: true }).decode(arquivo.buffer); }
      catch { throw new TipoNaoPermitido("Envie XML em UTF-8."); }
      if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml) || xml.includes(String.fromCharCode(0)) || !await this.repositorio.validarXml(xml)) {
        throw new TipoNaoPermitido("Envie um XML válido, sem DTD ou folhas de estilo.");
      }
      await this.armazenamento.enviar(chave, arquivo.buffer, "application/xml");
      return { chave, nome, tamanho: arquivo.buffer.length, tipo: "application/xml" };
    }
    const deteccao = detectarTipo(arquivo.buffer);
    if (deteccao.status === "arquivo_recusado") throw new ArquivoRecusado("O arquivo está corrompido ou truncado.");
    if (deteccao.status !== "aceito" || !(tiposDeArquivoDeCompra as readonly string[]).includes(deteccao.tipo)) {
      throw new TipoNaoPermitido("Envie um PDF, JPEG ou PNG.");
    }
    await this.armazenamento.enviar(chave, arquivo.buffer, deteccao.tipo);
    return { chave, nome, tamanho: arquivo.buffer.length, tipo: deteccao.tipo };
  }

  /**
   * Limpeza de melhor esforço do arquivo recém-enviado cuja gravação falhou. Um
   * objeto órfão não é motivo para falhar a requisição. Nunca apaga arquivo já
   * registrado: anexo de cotação e comprovante são evidência.
   */
  private async descartar(chave: string): Promise<void> {
    try {
      await this.armazenamento.excluir(chave);
    } catch {
      this.logger.warn("arquivo de compras não pôde ser removido do armazenamento");
    }
  }

  private async abrir(arquivo: ArquivoGuardado): Promise<ArquivoParaBaixar> {
    const { objeto, cliente } = await this.armazenamento.ler(arquivo.chave);
    return { arquivo, stream: objeto.corpo, encerrar: () => cliente.destroy() };
  }
}
