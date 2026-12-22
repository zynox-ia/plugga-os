import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  type ArquivoDaNota,
  type BaixarArquivosDasNotas,
  type CompanyKey,
  type ContraparteDaNota,
  type CriarNota,
  type EditarNota,
  type EtapaDeLancamento,
  type ItemDoHistoricoDaNota,
  type ListaDasNotas,
  type ListarNotasQuery,
  type NotaFiscal,
  type NotaFiscalDetalhada,
  type OpcoesDasNotas,
  type OpcoesDasNotasQuery,
  type ResumoDoLadoDasNotas,
  type TipoDeLancamento,
} from "@plugga/shared";

import { AuditAppender } from "../audit/audit-appender";
import { AcessoNegado, Conflito, EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus, inicioDoDiaSeguinteEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { codigoDoLancamento } from "./financeiro.rules";
import {
  chaveDaTravaDaChaveDeAcesso,
  chaveDaTravaDaIdentidade,
  condicaoDaSituacaoDasNotas,
  cruzarComANota,
  diferencasDosCampos,
  etapaImpedeBaixaDaNota,
  mensagemDoNumeroRepetido,
  motivosDeCancelamentoDistintos,
  nomeDoArquivoDaNotaNoZip,
  ordemDasNotas,
  problemaDaDataDaNota,
  registraLado,
  tiposDeArquivoDoZip,
  veLado,
  type CriterioDeOrdemDasNotas,
  type IdentidadeDoXml,
  type IdentidadeFiscal,
  type PapelNasNotas,
} from "./notas-fiscais.rules";

/**
 * Notas fiscais do Financeiro (PLU-361). SQL tipado: o client do Prisma é regenerado numa etapa
 * à parte, e o desenho das tabelas e das funções do banco (RLS por tela, vínculo por chave
 * composta, unicidade parcial) é o que decide, não o mapeamento. Toda leitura e escrita passa
 * pela sessão da pessoa (`comContexto`): quem não tem a tela não vê a linha.
 */

/** O arquivo de uma nota no armazenamento. */
export type ArquivoGuardadoDaNota = {
  chave: string;
  nome: string;
  tamanho: number;
  tipo: "application/pdf" | "application/xml";
  /** O que o XML de NF-e diz (número, série e chave); guardado para conferir as correções e as trocas seguintes. */
  identidade?: IdentidadeDoXml | null;
};

/** A nota como ficará, para o arquivo conferir a identidade. */
export type NotaParaConferir = { numero: string; serie: string | null; chaveDeAcesso: string | null };

/**
 * Um arquivo novo para uma nota que já existe (troca ou correção com o arquivo). `conferir` roda DENTRO da transação, com
 * a nota travada, contra os valores que ela terá: uma correção que acabou de passar não deixa o arquivo antigo valer.
 */
export type TrocaDeArquivo = { arquivo: ArquivoGuardadoDaNota; avisos: string[]; conferir: (nota: NotaParaConferir) => void };

type LinhaDaNota = {
  id: string;
  tipo: TipoDeLancamento;
  company_id: CompanyKey;
  modelo: "nfe" | "nfse" | "outra";
  numero: string;
  serie: string | null;
  chave_acesso: string | null;
  emitida_em: Date;
  valor: string;
  client_id: string | null;
  fornecedor_id: string | null;
  fornecedor_nome: string | null;
  fornecedor_cidade: string | null;
  fornecedor_uf: string | null;
  lancamento_id: string | null;
  arquivo_nome: string | null;
  arquivo_tamanho: number | null;
  arquivo_tipo: string | null;
  xml_numero: string | null;
  xml_serie: string | null;
  xml_chave: string | null;
  estado: "viva" | "cancelada" | "excluida";
  cancelada_em: Date | null;
  cancelamento_motivo: string | null;
  cancelada_por_id: string | null;
  cancelada_por_nome: string | null;
  registrada_em: Date;
  registrada_por_id: string;
  registrada_por_nome: string | null;
};

type LinhaDoLancamento = {
  id: string;
  tipo: TipoDeLancamento;
  numero: number;
  company_id: CompanyKey;
  descricao: string;
  valor: Prisma.Decimal;
  vencimento: Date;
  etapa: EtapaDeLancamento;
  client_id: string | null;
  fornecedor_id: string | null;
  cancelado: boolean;
  nota_numero: string | null;
};

type LinhaDeCliente = { id: string; name: string; city: string | null; state: string | null; active: boolean };

const SELECT_DA_NOTA = Prisma.sql`
  SELECT n.id, n.tipo, n.company_id, n.modelo, n.numero, n.serie, n.chave_acesso, n.emitida_em, n.valor::text AS valor,
    n.client_id, n.fornecedor_id, f.nome AS fornecedor_nome, f.cidade AS fornecedor_cidade, f.uf AS fornecedor_uf,
    n.lancamento_id, n.arquivo_nome, n.arquivo_tamanho, n.arquivo_tipo, n.xml_numero, n.xml_serie, n.xml_chave, n.estado,
    n.cancelada_em, n.cancelamento_motivo, n.cancelada_por_id, cu.name AS cancelada_por_nome,
    n.registrada_em, n.registrada_por_id, ru.name AS registrada_por_nome
  FROM public.notas_fiscais n
  LEFT JOIN public.fornecedores f ON f.id = n.fornecedor_id
  LEFT JOIN public.users ru ON ru.id = n.registrada_por_id
  LEFT JOIN public.users cu ON cu.id = n.cancelada_por_id`;

const pessoa = (id: string | null, nome: string | null) => (id && nome ? { id, nome } : null);
const dinheiro = (v: Prisma.Decimal | string) => new Prisma.Decimal(v).toFixed(2);

/** Os campos que a correção compara e o histórico guarda: o texto que a pessoa leria. */
type CamposComparaveis = { modelo: string; numero: string; serie: string | null; chaveDeAcesso: string | null; emitidaEm: string; valor: string; contraparte: string };

@Injectable()
export class PrismaNotasFiscaisRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditAppender) private readonly auditoria: AuditAppender,
  ) {}

  // ------------------------------------------------------------ leitura

  async listar(query: ListarNotasQuery, papel: PapelNasNotas): Promise<ListaDasNotas> {
    if (!veLado(papel, query.lado)) throw new AcessoNegado("Você não alcança as notas deste lado.");
    return this.prisma.comContexto(async (tx) => {
      const recorte = recorteDoPeriodo(query);
      const busca = query.busca?.trim() ?? "";
      const porNumero = /^[\d.\s/-]+$/.test(busca) ? busca.replace(/\D/g, "").replace(/^0+/, "") : null;
      const filtroDaBusca = !busca
        ? Prisma.empty
        : porNumero !== null
          ? porNumero === "" ? Prisma.sql`AND false` : Prisma.sql`AND n.numero LIKE ${`%${porNumero}%`}`
          : query.lado === "entrada"
            ? Prisma.sql`AND n.client_id IN (SELECT id FROM plugga_security.clientes_para_notas(${busca}, NULL::uuid[], false))`
            : Prisma.sql`AND f.nome ILIKE ${`%${busca.replace(/[\\%_]/g, "\\$&")}%`}`;
      const situacao = condicaoDaSituacaoDasNotas(query.situacao);
      const filtroDaSituacao = Prisma.sql`AND n.estado = ANY(${[...situacao.estados]}::public.nota_fiscal_estado[]) ${situacao.semLancamento ? Prisma.sql`AND n.lancamento_id IS NULL` : Prisma.empty} ${situacao.semArquivo ? Prisma.sql`AND n.arquivo_chave IS NULL` : Prisma.empty}`;
      // A contagem e a página têm os MESMOS filtros (lado, empresa, período, busca e situação): o total é o da paginação.
      const base = Prisma.sql`WHERE n.estado <> 'excluida' AND n.tipo = ${query.lado}::public.financeiro_tipo_lancamento ${recorte.empresaEPeriodo} ${filtroDaBusca} ${filtroDaSituacao}`;
      const [contagem] = await tx.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total FROM public.notas_fiscais n LEFT JOIN public.fornecedores f ON f.id = n.fornecedor_id ${base}`;
      const linhas = await tx.$queryRaw<LinhaDaNota[]>`${SELECT_DA_NOTA} ${base}
        ORDER BY ${ordemEmSql(ordemDasNotas(query.ordenar, query.ordem))}, n.id LIMIT ${query.limite} OFFSET ${query.deslocamento}`;
      const itens = await this.montar(tx, linhas, papel);

      // O resumo dos dois lados no recorte de empresa e período (sem a busca); a nota cancelada não conta.
      const somas = await tx.$queryRaw<{ tipo: TipoDeLancamento; quantidade: number; total: string; sem_lancamento: number; sem_arquivo: number }[]>`
        SELECT n.tipo, count(*)::int AS quantidade, coalesce(sum(n.valor), 0)::text AS total,
          (count(*) FILTER (WHERE n.lancamento_id IS NULL))::int AS sem_lancamento,
          (count(*) FILTER (WHERE n.arquivo_chave IS NULL))::int AS sem_arquivo
        FROM public.notas_fiscais n
        WHERE n.estado = 'viva' ${recorte.empresaEPeriodo}
        GROUP BY n.tipo`;
      const doLado = (tipo: TipoDeLancamento): ResumoDoLadoDasNotas | null => {
        if (!veLado(papel, tipo)) return null;
        const s = somas.find((x) => x.tipo === tipo);
        return { quantidade: s?.quantidade ?? 0, total: dinheiro(s?.total ?? "0"), semLancamento: s?.sem_lancamento ?? 0, semArquivo: s?.sem_arquivo ?? 0 };
      };
      const entradas = doLado("entrada");
      const saidas = doLado("saida");
      return { itens, total: contagem?.total ?? 0, resumo: { entradas, saidas, saldo: entradas && saidas ? dinheiro(new Prisma.Decimal(entradas.total).minus(saidas.total)) : null } };
    });
  }

  async obter(id: string, papel: PapelNasNotas): Promise<NotaFiscalDetalhada> {
    return this.prisma.comContexto(async (tx) => {
      const linha = await this.linha(tx, id);
      if (!linha || !veLado(papel, linha.tipo)) throw new NaoEncontrado("Nota fiscal não encontrada.");
      const [nota] = await this.montar(tx, [linha], papel);
      return { ...nota!, historico: await this.historico(tx, id) };
    });
  }

  /** O arquivo da nota no armazenamento, se a nota for visível para a pessoa. */
  async arquivoDaNota(id: string, papel: PapelNasNotas): Promise<ArquivoGuardadoDaNota> {
    return this.prisma.comContexto(async (tx) => {
      const [a] = await tx.$queryRaw<{ tipo: TipoDeLancamento; chave: string | null; nome: string | null; tamanho: number | null; arquivo_tipo: ArquivoGuardadoDaNota["tipo"] | null }[]>`
        SELECT tipo, arquivo_chave AS chave, arquivo_nome AS nome, arquivo_tamanho AS tamanho, arquivo_tipo FROM public.notas_fiscais WHERE id = ${id}::uuid AND estado <> 'excluida'`;
      if (!a || !veLado(papel, a.tipo)) throw new NaoEncontrado("Nota fiscal não encontrada.");
      if (!a.chave || !a.nome || !a.tamanho || !a.arquivo_tipo) throw new NaoEncontrado("Esta nota não tem arquivo.");
      return { chave: a.chave, nome: a.nome, tamanho: a.tamanho, tipo: a.arquivo_tipo };
    });
  }

  /**
   * Os arquivos das notas escolhidas para o .zip, só dos lados que a pessoa alcança (o RLS confere de novo): nota que não existe, excluída,
   * de lado que a pessoa não vê, sem arquivo ou de outro formato que o pedido fica de fora, sem aviso de qual. Do dia de emissão mais antigo
   * ao mais recente, com o nome já pronto para dentro do .zip.
   */
  async arquivosParaZip(ids: string[], formato: BaixarArquivosDasNotas["formato"], papel: PapelNasNotas): Promise<(ArquivoGuardadoDaNota & { nomeNoZip: string; data: Date })[]> {
    const lados = (["entrada", "saida"] as const).filter((t) => veLado(papel, t));
    if (lados.length === 0 || ids.length === 0) return [];
    return this.prisma.comContexto(async (tx) => {
      const linhas = await tx.$queryRaw<{ tipo: TipoDeLancamento; numero: string; emitida_em: Date; client_id: string | null; fornecedor_nome: string | null; arquivo_chave: string; arquivo_nome: string; arquivo_tamanho: number; arquivo_tipo: ArquivoGuardadoDaNota["tipo"] }[]>`
        SELECT n.tipo, n.numero, n.emitida_em, n.client_id, f.nome AS fornecedor_nome, n.arquivo_chave, n.arquivo_nome, n.arquivo_tamanho, n.arquivo_tipo
        FROM public.notas_fiscais n LEFT JOIN public.fornecedores f ON f.id = n.fornecedor_id
        WHERE n.id = ANY(${ids}::uuid[]) AND n.estado <> 'excluida' AND n.tipo = ANY(${lados}::public.financeiro_tipo_lancamento[])
          AND n.arquivo_chave IS NOT NULL AND n.arquivo_tipo = ANY(${tiposDeArquivoDoZip(formato)}::text[])
        ORDER BY n.emitida_em, n.numero::int, n.id`;
      const clientesIds = [...new Set(linhas.map((l) => l.client_id).filter((v): v is string => v !== null))];
      const clientes = clientesIds.length
        ? await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(NULL, ${clientesIds}::uuid[], false)`
        : [];
      const nomeDoCliente = new Map(clientes.map((c) => [c.id, c.name]));
      return linhas.map((l) => ({
        chave: l.arquivo_chave, nome: l.arquivo_nome, tamanho: l.arquivo_tamanho, tipo: l.arquivo_tipo, data: l.emitida_em,
        nomeNoZip: nomeDoArquivoDaNotaNoZip({
          emitidaEm: diaEmManaus(l.emitida_em), numero: l.numero, tipoDoArquivo: l.arquivo_tipo,
          contraparte: l.tipo === "entrada" ? (l.client_id && nomeDoCliente.get(l.client_id)) || "Cliente" : l.fornecedor_nome ?? "Fornecedor",
        }),
      }));
    });
  }

  async opcoes(query: OpcoesDasNotasQuery, papel: PapelNasNotas): Promise<OpcoesDasNotas> {
    if (!veLado(papel, query.tipo)) throw new AcessoNegado("Você não alcança as notas deste lado.");
    return this.prisma.comContexto(async (tx) => {
      const busca = query.busca?.trim() ?? "";
      let contrapartes: ContraparteDaNota[];
      if (query.tipo === "entrada") {
        const clientes = busca.length >= 2 ? await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(${busca}, NULL::uuid[], true)` : [];
        contrapartes = clientes.slice(0, 50).map(deCliente);
      } else {
        const fornecedores = await tx.$queryRaw<{ id: string; nome: string; cidade: string | null; uf: string | null }[]>`
          SELECT id, nome, cidade, uf FROM public.fornecedores WHERE ativo
            ${busca ? Prisma.sql`AND nome ILIKE ${`%${busca.replace(/[\\%_]/g, "\\$&")}%`}` : Prisma.empty}
          ORDER BY nome LIMIT 200`;
        contrapartes = fornecedores.map((f) => ({ id: f.id, nome: f.nome, papel: "fornecedor", cidade: f.cidade, uf: f.uf }));
      }
      const lancamentos = await tx.$queryRaw<LinhaDoLancamento[]>`
        SELECT id, tipo, numero, company_id, descricao, valor, vencimento, etapa, client_id, fornecedor_id, cancelado, nota_numero
        FROM plugga_security.lancamentos_para_notas(NULL::uuid[], NULL, ${query.tipo}::public.financeiro_tipo_lancamento, ${query.empresa ?? null}, ${query.contraparteId ?? null}::uuid)`;
      // O cliente ou fornecedor dos lançamentos oferecidos vem à parte (`referenciadas`): a tela mostra o nome de quem a pessoa escolhe
      // ao partir do lançamento, sem misturar com o resultado da busca (que só tem o que casa com ela).
      const doLancamento = [...new Set(lancamentos.map((l) => l.client_id ?? l.fornecedor_id).filter((id): id is string => id !== null))];
      let referenciadas: ContraparteDaNota[] = [];
      if (doLancamento.length > 0) {
        referenciadas = query.tipo === "entrada"
          ? (await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(NULL, ${doLancamento}::uuid[], false)`).map(deCliente)
          : (await tx.$queryRaw<{ id: string; nome: string; cidade: string | null; uf: string | null }[]>`SELECT id, nome, cidade, uf FROM public.fornecedores WHERE id = ANY(${doLancamento}::uuid[])`)
            .map((f) => ({ id: f.id, nome: f.nome, papel: "fornecedor" as const, cidade: f.cidade, uf: f.uf }));
      }
      // Os motivos já usados ao cancelar uma nota, do uso mais recente ao mais antigo: o texto exato mais recente de cada um (a regra pura
      // tira a repetição por maiúscula, acento e espaço). Só dos lados que a pessoa alcança (o RLS confere de novo).
      const lados = (["entrada", "saida"] as const).filter((t) => veLado(papel, t));
      const motivos = await tx.$queryRaw<{ motivo: string }[]>`
        SELECT n.cancelamento_motivo AS motivo FROM public.notas_fiscais n
        WHERE n.estado = 'cancelada' AND n.cancelamento_motivo IS NOT NULL AND n.tipo = ANY(${lados}::public.financeiro_tipo_lancamento[])
        GROUP BY n.cancelamento_motivo ORDER BY max(n.cancelada_em) DESC LIMIT 300`;
      return {
        motivosDeCancelamento: motivosDeCancelamentoDistintos(motivos.map((m) => m.motivo)),
        contrapartes,
        referenciadas,
        lancamentos: lancamentos.map((l) => ({
          id: l.id, codigo: codigoDoLancamento(l.tipo, l.numero), empresa: l.company_id, contraparteId: l.client_id ?? l.fornecedor_id,
          descricao: l.descricao, valor: dinheiro(l.valor), vencimento: diaEmManaus(l.vencimento), etapa: l.etapa, notaNumero: l.nota_numero,
        })),
      };
    });
  }

  /**
   * A nota (já gravada, de qualquer estado) referencia este arquivo? É a releitura de quem não sabe se o COMMIT chegou: o objeto no
   * armazenamento só pode sair se nenhuma nota o referencia.
   */
  async arquivoEstaNaNota(notaId: string, chave: string): Promise<boolean> {
    return this.prisma.comContexto(async (tx) => {
      const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.notas_fiscais WHERE id = ${notaId}::uuid AND arquivo_chave = ${chave} LIMIT 1`;
      return linhas.length > 0;
    });
  }

  /** O CNPJ da empresa (só algarismos), para o aviso de um XML de outra empresa; nulo se não cadastrado. */
  async cnpjDaEmpresa(empresa: CompanyKey): Promise<string | null> {
    return this.prisma.comContexto(async (tx) => {
      const [e] = await tx.$queryRaw<{ cnpj: string | null }[]>`SELECT cnpj FROM public.companies WHERE id = ${empresa}`;
      return e?.cnpj ?? null;
    });
  }

  // ------------------------------------------------------------ escrita

  /** Registra a nota. `id` e o arquivo (já no armazenamento) vêm do serviço; o resto é conferido aqui, dentro da transação. */
  async criar(
    id: string,
    dados: CriarNota,
    arquivo: ArquivoGuardadoDaNota | null,
    avisos: string[],
    principal: AuthPrincipal,
    papel: PapelNasNotas,
    agora: Date,
  ): Promise<string> {
    if (!registraLado(papel, dados.tipo)) throw new AcessoNegado(dados.tipo === "entrada" ? "Registrar nota de entrada é de quem tem a tela Fiscal ou Contas a receber." : "Registrar nota de saída é de quem tem a tela Fiscal.");
    const problemaDaData = problemaDaDataDaNota(dados.emitidaEm, diaEmManaus(agora));
    if (problemaDaData) throw new RequisicaoInvalida(problemaDaData, [{ campo: "emitidaEm", problema: problemaDaData }]);
    // Com XML de NF-e anexado, a série da nota É a do XML: vazia, vem dele (com aviso no marco de registro); diferente, é recusada.
    const identidade = arquivo?.identidade ?? null;
    let serie = dados.serie ?? null;
    if (identidade) {
      if (serie && serie !== identidade.serie) {
        const problema = `A série informada (${serie}) é diferente da do XML da NF-e (${identidade.serie}).`;
        throw new RequisicaoInvalida(problema, [{ campo: "serie", problema }]);
      }
      if (!serie) {
        serie = identidade.serie;
        avisos = [...avisos, `A série ${serie} foi preenchida a partir do XML da NF-e.`];
      }
    }
    return this.prisma.comContexto(async (tx) => {
      const [empresa] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.companies WHERE id = ${dados.empresa}`;
      if (!empresa) throw new RequisicaoInvalida("Empresa não encontrada.", [{ campo: "empresa", problema: "Empresa não encontrada." }]);
      await this.conferirContraparte(tx, dados.tipo, dados.contraparteId);
      if (dados.lancamentoId) await this.conferirLancamento(tx, dados.lancamentoId, { tipo: dados.tipo, empresa: dados.empresa, contraparteId: dados.contraparteId, daNota: null });
      await this.conferirRepetida(tx, { id: null, tipo: dados.tipo, empresa: dados.empresa, modelo: dados.modelo, serie, numero: dados.numero, contraparteId: dados.contraparteId, chave: dados.chaveDeAcesso ?? null });
      const [inserida] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO public.notas_fiscais (id, tipo, company_id, modelo, numero, serie, chave_acesso, emitida_em, valor, client_id, fornecedor_id, lancamento_id,
          arquivo_chave, arquivo_nome, arquivo_tamanho, arquivo_tipo, xml_numero, xml_serie, xml_chave, avisos_do_registro, registrada_em, registrada_por_id, atualizada_em)
        VALUES (${id}::uuid, ${dados.tipo}::public.financeiro_tipo_lancamento, ${dados.empresa}, ${dados.modelo}::public.nota_fiscal_modelo, ${dados.numero}, ${serie},
          ${dados.chaveDeAcesso ?? null}, ${inicioDoDiaEmManaus(dados.emitidaEm)}, ${dados.valor}::numeric,
          ${dados.tipo === "entrada" ? dados.contraparteId : null}::uuid, ${dados.tipo === "saida" ? dados.contraparteId : null}::uuid, ${dados.lancamentoId ?? null}::uuid,
          ${arquivo?.chave ?? null}, ${arquivo?.nome ?? null}, ${arquivo?.tamanho ?? null}::integer, ${arquivo?.tipo ?? null},
          ${arquivo?.identidade?.numero ?? null}, ${arquivo?.identidade?.serie ?? null}, ${arquivo?.identidade?.chave ?? null},
          ${avisos}::text[], ${agora}, ${principal.id}::uuid, ${agora})
        RETURNING id`;
      // O marco "registrada" nasce no gatilho da nota, com o autor e o instante da própria linha.
      await this.registrar(tx, "financeiro.nota_fiscal.registrada", id, dados.empresa, principal, { tipo: dados.tipo, modelo: dados.modelo, comArquivo: arquivo !== null, comLancamento: Boolean(dados.lancamentoId) });
      // O id que o INSERT devolveu: o da nota criada nesta transação.
      return inserida!.id;
    });
  }

  /** A correção, com motivo: o antes e o depois de cada campo vão ao histórico; o vínculo muda com entrada própria. */
  async corrigir(id: string, dados: EditarNota, principal: AuthPrincipal, papel: PapelNasNotas, agora: Date, troca?: TrocaDeArquivo): Promise<void> {
    if (!papel.gerencia) throw new AcessoNegado("Só a gerência do Financeiro corrige uma nota fiscal.");
    const { motivo, ...mudancas } = dados;
    await this.prisma.comContexto(async (tx) => {
      // Ordem única das travas (ver notas-fiscais.rules): a identidade que a nota terá vem ANTES da linha da nota. Como ela se calcula da
      // nota, que ainda não está travada, calcula-se de uma leitura prévia e confere-se, sob o lock, que a nota não mudou no meio do caminho.
      const previa = await this.linha(tx, id);
      if (!previa || !veLado(papel, previa.tipo)) throw new NaoEncontrado("Nota fiscal não encontrada.");
      const identidadePrevia = this.identidadeDaCorrecao(previa, mudancas, troca);
      if (previa.estado === "viva") await this.travarIdentidade(tx, identidadePrevia);
      const atual = await this.travar(tx, id, papel);
      if (atual.estado !== "viva") throw new EstadoInvalido("A nota está cancelada: não se corrige.");
      const contraparteId = mudancas.contraparteId ?? atual.client_id ?? atual.fornecedor_id!;
      if (mudancas.contraparteId && mudancas.contraparteId !== (atual.client_id ?? atual.fornecedor_id)) await this.conferirContraparte(tx, atual.tipo, mudancas.contraparteId);
      const lancamentoNovo = mudancas.lancamentoId === undefined ? atual.lancamento_id : mudancas.lancamentoId;
      const trocouVinculo = lancamentoNovo !== atual.lancamento_id;
      let anterior: LinhaDoLancamento | null = null;
      if (atual.lancamento_id && trocouVinculo) {
        anterior = await this.lancamento(tx, atual.lancamento_id);
        if (anterior && etapaImpedeBaixaDaNota(anterior.etapa)) {
          throw new EstadoInvalido(`${codigoDoLancamento(anterior.tipo, anterior.numero)} já passou da etapa da NF: a nota não pode sair dele.`);
        }
      }
      let novo: LinhaDoLancamento | null = null;
      if (lancamentoNovo && trocouVinculo) novo = await this.conferirLancamento(tx, lancamentoNovo, { tipo: atual.tipo, empresa: atual.company_id, contraparteId, daNota: id });
      else if (lancamentoNovo && mudancas.contraparteId) await this.conferirLancamento(tx, lancamentoNovo, { tipo: atual.tipo, empresa: atual.company_id, contraparteId, daNota: id });

      const depois = {
        modelo: mudancas.modelo ?? atual.modelo,
        numero: mudancas.numero ?? atual.numero,
        serie: mudancas.serie === undefined ? atual.serie : mudancas.serie,
        chave: mudancas.chaveDeAcesso === undefined ? atual.chave_acesso : mudancas.chaveDeAcesso,
        emitidaEm: mudancas.emitidaEm ?? diaEmManaus(atual.emitida_em),
        valor: mudancas.valor === undefined ? atual.valor : dinheiro(mudancas.valor),
      };
      // Com XML de NF-e anexado (o novo, se veio; o atual, se não), a série da nota É a série do XML: apagá-la ou trocá-la é recusado;
      // a nota que ainda não a tem (cadastrada sem série) a recebe do XML na primeira correção que não a toca.
      const identidadeFinal = troca
        ? (troca.arquivo.identidade ?? null)
        : atual.xml_numero && atual.xml_chave && atual.xml_serie ? { numero: atual.xml_numero, serie: atual.xml_serie, chave: atual.xml_chave } : null;
      if (identidadeFinal) {
        if (mudancas.serie !== undefined) {
          if (depois.serie !== identidadeFinal.serie) {
            const problema = `A série da nota é a do XML da NF-e (${identidadeFinal.serie}): não se apaga nem se troca por outra.`;
            throw new RequisicaoInvalida(problema, [{ campo: "serie", problema }]);
          }
        } else if (atual.serie === null) {
          depois.serie = identidadeFinal.serie;
        }
      }
      if (mudancas.emitidaEm) {
        const problema = problemaDaDataDaNota(mudancas.emitidaEm, diaEmManaus(agora));
        if (problema) throw new RequisicaoInvalida(problema, [{ campo: "emitidaEm", problema }]);
      }
      const identidadeFinal2 = { empresa: atual.company_id, tipo: atual.tipo, modelo: depois.modelo, serie: depois.serie, fornecedorId: atual.tipo === "saida" ? contraparteId : null, numero: depois.numero, chave: depois.chave };
      if (chaveDaTravaDaIdentidade(identidadeFinal2) !== chaveDaTravaDaIdentidade(identidadePrevia) || identidadeFinal2.chave !== identidadePrevia.chave) {
        throw new EstadoInvalido("A nota mudou enquanto a correção esperava a vez. Abra a nota de novo e repita a correção.");
      }
      await this.conferirRepetida(tx, { id, tipo: atual.tipo, empresa: atual.company_id, modelo: depois.modelo, serie: depois.serie, numero: depois.numero, contraparteId, chave: depois.chave });

      const nomeAntes = await this.nomeDaContraparte(tx, atual.tipo, atual.client_id ?? atual.fornecedor_id!);
      const nomeDepois = contraparteId === (atual.client_id ?? atual.fornecedor_id) ? nomeAntes : await this.nomeDaContraparte(tx, atual.tipo, contraparteId);
      const antesTexto: CamposComparaveis = { modelo: atual.modelo, numero: atual.numero, serie: atual.serie, chaveDeAcesso: atual.chave_acesso, emitidaEm: diaEmManaus(atual.emitida_em), valor: dinheiro(atual.valor), contraparte: nomeAntes };
      const depoisTexto: CamposComparaveis = { modelo: depois.modelo, numero: depois.numero, serie: depois.serie, chaveDeAcesso: depois.chave, emitidaEm: depois.emitidaEm, valor: depois.valor, contraparte: nomeDepois };
      const campos = diferencasDosCampos({ ...antesTexto }, { ...depoisTexto });
      if (Object.keys(campos).length === 0 && !trocouVinculo && !troca) throw new RequisicaoInvalida("Nada mudou.", [{ campo: "motivo", problema: "Nada para corrigir." }]);

      // O arquivo tem de bater com a nota como ela ficará: o XML novo vem junto, ou o XML que já está anexado (de NF-e) já diz o mesmo.
      const comoFicara: NotaParaConferir = { numero: depois.numero, serie: depois.serie, chaveDeAcesso: depois.chave };
      if (troca) {
        this.exigirXmlDeNfeSeHouver(atual, troca);
        troca.conferir(comoFicara);
      }
      else if (atual.xml_numero && atual.xml_chave) {
        const problemas = cruzarComANota({ numero: atual.xml_numero, serie: atual.xml_serie ?? "", chave: atual.xml_chave }, comoFicara, { serieObrigatoria: Boolean(atual.xml_serie) });
        if (problemas.length) {
          throw new RequisicaoInvalida(`O XML anexado é da nota nº ${atual.xml_numero}: envie o XML da nota corrigida junto com a correção. ${problemas.map((p) => p.problema).join(" ")}`, problemas);
        }
      }

      await tx.$executeRaw`
        UPDATE public.notas_fiscais SET modelo = ${depois.modelo}::public.nota_fiscal_modelo, numero = ${depois.numero}, serie = ${depois.serie}, chave_acesso = ${depois.chave},
          emitida_em = ${inicioDoDiaEmManaus(depois.emitidaEm)}, valor = ${depois.valor}::numeric,
          client_id = ${atual.tipo === "entrada" ? contraparteId : null}::uuid, fornecedor_id = ${atual.tipo === "saida" ? contraparteId : null}::uuid,
          lancamento_id = ${lancamentoNovo}::uuid, atualizada_em = ${agora}
        WHERE id = ${id}::uuid`;
      if (troca) await this.gravarArquivo(tx, id, atual, troca, principal, agora);
      if (Object.keys(campos).length > 0) await this.historia(tx, id, "corrigida", principal, agora, { campos }, motivo);
      if (trocouVinculo) {
        const de = anterior ? codigoDoLancamento(anterior.tipo, anterior.numero) : null;
        const para = novo ? codigoDoLancamento(novo.tipo, novo.numero) : null;
        await this.historia(tx, id, para ? "vinculada" : "desvinculada", principal, agora, { campos: { lancamento: { de, para } } }, motivo);
      }
      await this.registrar(tx, "financeiro.nota_fiscal.corrigida", id, atual.company_id, principal, { campos: Object.keys(campos), vinculo: trocouVinculo, comArquivo: Boolean(troca) });
    });
  }

  /**
   * O arquivo novo da nota; o antigo fica no armazenamento (nada se apaga) e a troca vai ao histórico. A conferência da identidade
   * (número, série e chave do XML contra a nota) roda aqui, sob o lock da nota: vale a nota como ela está agora, não como estava
   * quando o arquivo foi lido.
   */
  async trocarArquivo(id: string, troca: TrocaDeArquivo, principal: AuthPrincipal, papel: PapelNasNotas, agora: Date): Promise<void> {
    if (!papel.gerencia) throw new AcessoNegado("Só a gerência do Financeiro troca o arquivo de uma nota fiscal.");
    await this.prisma.comContexto(async (tx) => {
      // A série do XML só entra na identidade se a nota ainda não a tem; a leitura prévia diz se há identidade a travar antes da nota.
      const previa = await this.linha(tx, id);
      if (!previa || !veLado(papel, previa.tipo)) throw new NaoEncontrado("Nota fiscal não encontrada.");
      const identidadePrevia = this.identidadeDaTroca(previa, troca);
      // Toda troca por XML de NF-e pega a identidade antes da nota (a identidade que o XML confirma é a da nota, com a série dele).
      if (previa.estado === "viva" && troca.arquivo.identidade) await this.travarIdentidade(tx, identidadePrevia);
      const atual = await this.travar(tx, id, papel);
      if (atual.estado !== "viva") throw new EstadoInvalido("A nota está cancelada: não se altera.");
      // A chave canônica COMPLETA (empresa, tipo, modelo, série, emitente e número) e a chave de acesso: nenhuma pode ter mudado.
      const identidadeAgora = this.identidadeDaTroca(atual, troca);
      if (chaveDaTravaDaIdentidade(identidadeAgora) !== chaveDaTravaDaIdentidade(identidadePrevia) || identidadeAgora.chave !== identidadePrevia.chave) {
        throw new EstadoInvalido("A nota mudou enquanto a troca do arquivo esperava a vez. Abra a nota de novo e repita a troca.");
      }
      this.exigirXmlDeNfeSeHouver(atual, troca);
      troca.conferir({ numero: atual.numero, serie: atual.serie, chaveDeAcesso: atual.chave_acesso });
      // A nota sem série que ganha um XML de NF-e recebe a série dele, com marco no histórico (a mesma regra da correção).
      const serieDoXml = troca.arquivo.identidade?.serie ?? null;
      if (serieDoXml && atual.serie === null) {
        await this.conferirRepetida(tx, { id, tipo: atual.tipo, empresa: atual.company_id, modelo: atual.modelo, serie: serieDoXml, numero: atual.numero, contraparteId: atual.client_id ?? atual.fornecedor_id!, chave: atual.chave_acesso });
        await tx.$executeRaw`UPDATE public.notas_fiscais SET serie = ${serieDoXml} WHERE id = ${id}::uuid`;
        await this.historia(tx, id, "corrigida", principal, agora, { campos: { serie: { de: null, para: serieDoXml } } }, "Série preenchida a partir do XML da NF-e.");
      }
      await tx.$executeRaw`UPDATE public.notas_fiscais SET atualizada_em = ${agora} WHERE id = ${id}::uuid`;
      await this.gravarArquivo(tx, id, atual, troca, principal, agora);
    });
  }

  /** A identidade da nota ao trocar o arquivo: a atual, com a série do XML de NF-e quando a nota ainda não a tem. */
  private identidadeDaTroca(n: LinhaDaNota, troca: TrocaDeArquivo): IdentidadeFiscal & { chave: string | null } {
    return {
      empresa: n.company_id,
      tipo: n.tipo,
      modelo: n.modelo,
      serie: n.serie ?? troca.arquivo.identidade?.serie ?? null,
      fornecedorId: n.tipo === "saida" ? n.fornecedor_id : null,
      numero: n.numero,
      chave: n.chave_acesso,
    };
  }

  /**
   * A identidade fiscal que a nota terá depois da correção, calculada da nota como está agora (leitura sem trava): o que a correção
   * muda, e a série do XML de NF-e que fica (o novo, se veio; o atual, se não) quando a nota ainda não tem série.
   */
  private identidadeDaCorrecao(n: LinhaDaNota, mudancas: Omit<EditarNota, "motivo">, troca: TrocaDeArquivo | undefined): IdentidadeFiscal & { chave: string | null } {
    const serieDoXml = troca ? (troca.arquivo.identidade?.serie ?? null) : n.xml_numero && n.xml_chave ? n.xml_serie : null;
    return {
      empresa: n.company_id,
      tipo: n.tipo,
      modelo: mudancas.modelo ?? n.modelo,
      serie: mudancas.serie !== undefined ? mudancas.serie : n.serie === null && serieDoXml ? serieDoXml : n.serie,
      fornecedorId: n.tipo === "saida" ? (mudancas.contraparteId ?? n.fornecedor_id) : null,
      numero: mudancas.numero ?? n.numero,
      chave: mudancas.chaveDeAcesso === undefined ? n.chave_acesso : mudancas.chaveDeAcesso,
    };
  }

  /**
   * A nota que tem um XML de NF-e anexado só troca de arquivo por outro XML de NF-e (cuja identidade a conferência cruza com a nota):
   * um PDF ou um XML de outro tipo apagaria a identidade guardada e deixaria o número, a série e a chave sem o XML que os sustenta.
   */
  private exigirXmlDeNfeSeHouver(atual: Pick<LinhaDaNota, "xml_numero">, troca: TrocaDeArquivo): void {
    if (atual.xml_numero && !troca.arquivo.identidade) {
      throw new RequisicaoInvalida(
        "Esta nota tem o XML da NF-e anexado: o arquivo novo precisa ser o XML da NF-e (um PDF ou um XML de outro tipo não vale). Anexe o XML da NF-e correta.",
        [{ campo: "arquivo", problema: "Envie o XML da NF-e." }],
      );
    }
  }

  private async gravarArquivo(tx: Prisma.TransactionClient, id: string, atual: Pick<LinhaDaNota, "company_id" | "arquivo_nome">, troca: TrocaDeArquivo, principal: AuthPrincipal, agora: Date): Promise<void> {
    const { arquivo } = troca;
    const nomeAntes = atual.arquivo_nome;
    await tx.$executeRaw`
      UPDATE public.notas_fiscais SET arquivo_chave = ${arquivo.chave}, arquivo_nome = ${arquivo.nome}, arquivo_tamanho = ${arquivo.tamanho}::integer, arquivo_tipo = ${arquivo.tipo},
        xml_numero = ${arquivo.identidade?.numero ?? null}, xml_serie = ${arquivo.identidade?.serie ?? null}, xml_chave = ${arquivo.identidade?.chave ?? null}, atualizada_em = ${agora}
      WHERE id = ${id}::uuid`;
    await this.historia(tx, id, "arquivo_substituido", principal, agora, { campos: { arquivo: { de: nomeAntes, para: arquivo.nome } }, avisos: troca.avisos });
    await this.registrar(tx, "financeiro.nota_fiscal.arquivo_substituido", id, atual.company_id, principal, { primeiro: nomeAntes === null });
  }

  /** Cancela com motivo: a nota fica na lista, com selo, fora dos totais e sem vínculo. */
  async cancelar(id: string, motivo: string, principal: AuthPrincipal, papel: PapelNasNotas, agora: Date): Promise<void> {
    await this.encerrar(id, "cancelada", motivo, principal, papel, agora);
  }

  /** "Excluir", só para o registro por engano: some da lista, fica no histórico e libera o número. */
  async excluir(id: string, motivo: string, principal: AuthPrincipal, papel: PapelNasNotas, agora: Date): Promise<void> {
    await this.encerrar(id, "excluida", motivo, principal, papel, agora);
  }

  private async encerrar(id: string, como: "cancelada" | "excluida", motivo: string, principal: AuthPrincipal, papel: PapelNasNotas, agora: Date): Promise<void> {
    if (!papel.gerencia) throw new AcessoNegado(como === "cancelada" ? "Só a gerência do Financeiro cancela uma nota fiscal." : "Só a gerência do Financeiro exclui uma nota fiscal.");
    await this.prisma.comContexto(async (tx) => {
      const atual = await this.travar(tx, id, papel);
      if (atual.estado !== "viva") throw new EstadoInvalido(atual.estado === "cancelada" ? "A nota já está cancelada." : "A nota já foi excluída.");
      let codigo: string | null = null;
      if (atual.lancamento_id) {
        const l = await this.lancamento(tx, atual.lancamento_id);
        if (l) {
          codigo = codigoDoLancamento(l.tipo, l.numero);
          if (etapaImpedeBaixaDaNota(l.etapa)) {
            throw new EstadoInvalido(`${codigo} já passou da etapa da NF (boleto, envio ou recebimento): a nota não pode ser ${como === "cancelada" ? "cancelada" : "excluída"}.`);
          }
        }
      }
      if (como === "cancelada") {
        await tx.$executeRaw`
          UPDATE public.notas_fiscais SET estado = 'cancelada', cancelada_em = ${agora}, cancelada_por_id = ${principal.id}::uuid, cancelamento_motivo = ${motivo}, lancamento_id = NULL, atualizada_em = ${agora}
          WHERE id = ${id}::uuid`;
      } else {
        await tx.$executeRaw`
          UPDATE public.notas_fiscais SET estado = 'excluida', excluida_em = ${agora}, excluida_por_id = ${principal.id}::uuid, exclusao_motivo = ${motivo}, lancamento_id = NULL, atualizada_em = ${agora}
          WHERE id = ${id}::uuid`;
      }
      await this.historia(tx, id, como === "cancelada" ? "cancelada" : "excluida", principal, agora, codigo ? { campos: { lancamento: { de: codigo, para: null } } } : {}, motivo);
      await this.registrar(tx, como === "cancelada" ? "financeiro.nota_fiscal.cancelada" : "financeiro.nota_fiscal.excluida", id, atual.company_id, principal, { comLancamento: codigo !== null });
    });
  }

  // ------------------------------------------------------------ apoio

  private async linha(tx: Prisma.TransactionClient, id: string): Promise<LinhaDaNota | null> {
    const [l] = await tx.$queryRaw<LinhaDaNota[]>`${SELECT_DA_NOTA} WHERE n.id = ${id}::uuid AND n.estado <> 'excluida'`;
    return l ?? null;
  }

  /** A nota, travada para a alteração; inexistente, excluída ou de lado que a pessoa não vê é "não encontrada". */
  private async travar(tx: Prisma.TransactionClient, id: string, papel: PapelNasNotas): Promise<LinhaDaNota> {
    const visivel = await this.linha(tx, id);
    if (!visivel || !veLado(papel, visivel.tipo)) throw new NaoEncontrado("Nota fiscal não encontrada.");
    const travada = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.notas_fiscais WHERE id = ${id}::uuid FOR UPDATE`;
    if (travada.length === 0) throw new AcessoNegado("Você não pode alterar esta nota fiscal.");
    return (await this.linha(tx, id))!;
  }

  private async lancamento(tx: Prisma.TransactionClient, id: string): Promise<LinhaDoLancamento | null> {
    const [l] = await tx.$queryRaw<LinhaDoLancamento[]>`
      SELECT id, tipo, numero, company_id, descricao, valor, vencimento, etapa, client_id, fornecedor_id, cancelado, nota_numero
      FROM plugga_security.lancamentos_para_notas(${[id]}::uuid[], NULL, NULL, NULL, NULL)`;
    return l ?? null;
  }

  private async nomeDaContraparte(tx: Prisma.TransactionClient, tipo: TipoDeLancamento, id: string): Promise<string> {
    if (tipo === "saida") {
      const [f] = await tx.$queryRaw<{ nome: string }[]>`SELECT nome FROM public.fornecedores WHERE id = ${id}::uuid`;
      return f?.nome ?? "";
    }
    const [c] = await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(NULL, ${[id]}::uuid[], false)`;
    return c?.name ?? "";
  }

  /** O cliente (entrada) ou o fornecedor (saída) existe, está ativo e a pessoa o alcança. */
  private async conferirContraparte(tx: Prisma.TransactionClient, tipo: TipoDeLancamento, id: string): Promise<void> {
    const mensagem = tipo === "entrada" ? "Escolha o cliente da nota." : "Escolha o fornecedor que emitiu a nota.";
    const ativo = tipo === "entrada"
      ? (await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(NULL, ${[id]}::uuid[], false)`)[0]?.active
      : (await tx.$queryRaw<{ ativo: boolean }[]>`SELECT ativo FROM public.fornecedores WHERE id = ${id}::uuid`)[0]?.ativo;
    if (ativo === undefined) throw new RequisicaoInvalida(mensagem, [{ campo: "contraparteId", problema: mensagem }]);
    if (!ativo) throw new RequisicaoInvalida(`${tipo === "entrada" ? "O cliente" : "O fornecedor"} está inativo.`, [{ campo: "contraparteId", problema: "Cadastro inativo." }]);
  }

  /** O lançamento é da mesma empresa e do mesmo sentido, não está cancelado, é do mesmo cliente ou fornecedor e ainda não tem outra nota. */
  private async conferirLancamento(
    tx: Prisma.TransactionClient,
    id: string,
    esperado: { tipo: TipoDeLancamento; empresa: CompanyKey; contraparteId: string; daNota: string | null },
  ): Promise<LinhaDoLancamento> {
    const campo = (problema: string) => new RequisicaoInvalida(problema, [{ campo: "lancamentoId", problema }]);
    const l = await this.lancamento(tx, id);
    if (!l) throw campo("Lançamento não encontrado.");
    const codigo = codigoDoLancamento(l.tipo, l.numero);
    if (l.tipo !== esperado.tipo || l.company_id !== esperado.empresa) throw campo("O lançamento precisa ser da mesma empresa e do mesmo sentido da nota.");
    if (l.cancelado) throw campo(`${codigo} está cancelado.`);
    const dono = l.client_id ?? l.fornecedor_id;
    if (dono && dono !== esperado.contraparteId) throw campo(`O lançamento é de outro ${esperado.tipo === "entrada" ? "cliente" : "fornecedor"}.`);
    if (l.nota_numero) {
      const [propria] = esperado.daNota ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public.notas_fiscais WHERE id = ${esperado.daNota}::uuid AND lancamento_id = ${id}::uuid` : [];
      if (!propria) throw new Conflito(`${codigo} já tem a nota nº ${l.nota_numero}.`, [{ campo: "lancamentoId", problema: `${codigo} já tem a nota nº ${l.nota_numero}.` }]);
    }
    return l;
  }

  /** Número já registrado para o mesmo emitente, ou chave de acesso já usada: recusa com a mensagem clara. */
  /**
   * A trava da identidade fiscal (o número e, se houver, a chave de acesso), por transação: a PRIMEIRA da ordem única das travas.
   * A ficha da cobrança a pega antes de travar a cobrança; a tela a pega antes do INSERT, que faz o gatilho travar a cobrança.
   */
  async travarIdentidade(tx: Prisma.TransactionClient, n: IdentidadeFiscal & { chave: string | null }): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaIdentidade(n)}))`;
    if (n.chave) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${chaveDaTravaDaChaveDeAcesso(n.chave)}))`;
  }

  private async conferirRepetida(
    tx: Prisma.TransactionClient,
    n: { id: string | null; tipo: TipoDeLancamento; empresa: CompanyKey; modelo: string; serie: string | null; numero: string; contraparteId: string; chave: string | null },
  ): Promise<void> {
    // Serializa duas gravações da mesma nota: a segunda espera a primeira e a enxerga. É a primeira trava da ordem única (ver as regras).
    await this.travarIdentidade(tx, { empresa: n.empresa, tipo: n.tipo, modelo: n.modelo, serie: n.serie, fornecedorId: n.tipo === "saida" ? n.contraparteId : null, numero: n.numero, chave: n.chave });
    const semEla = n.id ? Prisma.sql`AND n.id <> ${n.id}::uuid` : Prisma.empty;
    const [repetida] = await tx.$queryRaw<{ id: string; tipo: TipoDeLancamento; company_id: CompanyKey; numero: string; emitida_em: Date; cliente: string | null; fornecedor: string | null; por: string | null }[]>`
      SELECT n.id, n.tipo, n.company_id, n.numero, n.emitida_em,
        (SELECT c.name FROM plugga_security.clientes_para_notas(NULL, ARRAY[n.client_id], false) c LIMIT 1) AS cliente, f.nome AS fornecedor, u.name AS por
      FROM public.notas_fiscais n
      LEFT JOIN public.fornecedores f ON f.id = n.fornecedor_id
      LEFT JOIN public.users u ON u.id = n.registrada_por_id
      WHERE n.estado <> 'excluida' ${semEla} AND n.company_id = ${n.empresa} AND n.tipo = ${n.tipo}::public.financeiro_tipo_lancamento
        AND n.modelo = ${n.modelo}::public.nota_fiscal_modelo AND coalesce(n.serie, '') = ${n.serie ?? ""} AND n.numero = ${n.numero}
        ${n.tipo === "saida" ? Prisma.sql`AND n.fornecedor_id = ${n.contraparteId}::uuid` : Prisma.empty}
      LIMIT 1`;
    if (repetida) {
      const mensagem = mensagemDoNumeroRepetido({ tipo: repetida.tipo, empresa: repetida.company_id, numero: repetida.numero, emitidaEm: diaEmManaus(repetida.emitida_em), contraparte: repetida.cliente ?? repetida.fornecedor ?? "", registradaPor: repetida.por });
      throw new Conflito(mensagem, [{ campo: "numero", problema: mensagem }]);
    }
    if (n.chave) {
      const [usada] = await tx.$queryRaw<{ numero: string; company_id: string }[]>`SELECT n.numero, n.company_id FROM public.notas_fiscais n WHERE n.estado <> 'excluida' ${semEla} AND n.chave_acesso = ${n.chave} LIMIT 1`;
      if (usada) {
        // A nota de outra empresa não se descreve (nem número, nem empresa, nem data): só a da mesma empresa, que a pessoa enxerga.
        const mensagem = usada.company_id === n.empresa ? `Esta chave de acesso já está registrada na nota nº ${usada.numero}.` : "Esta chave de acesso já está registrada.";
        throw new Conflito(mensagem, [{ campo: "chaveDeAcesso", problema: mensagem }]);
      }
    }
  }

  private async historia(tx: Prisma.TransactionClient, notaId: string, tipo: string, principal: AuthPrincipal, em: Date, dados: Record<string, unknown>, texto: string | null = null): Promise<void> {
    await tx.$executeRaw`
      INSERT INTO public.historico_de_nota_fiscal (nota_fiscal_id, tipo, em, por_id, dados, texto)
      VALUES (${notaId}::uuid, ${tipo}, ${em}, ${principal.id}::uuid, ${JSON.stringify(dados)}::jsonb, ${texto})`;
  }

  private async historico(tx: Prisma.TransactionClient, id: string): Promise<ItemDoHistoricoDaNota[]> {
    const linhas = await tx.$queryRaw<{ id: string; tipo: ItemDoHistoricoDaNota["tipo"]; em: Date; por_id: string | null; por_nome: string | null; dados: { campos?: ItemDoHistoricoDaNota["campos"]; avisos?: string[] }; texto: string | null }[]>`
      SELECT h.id, h.tipo, h.em, h.por_id, u.name AS por_nome, h.dados, h.texto
      FROM public.historico_de_nota_fiscal h LEFT JOIN public.users u ON u.id = h.por_id
      WHERE h.nota_fiscal_id = ${id}::uuid ORDER BY h.em DESC, h.seq DESC`;
    return linhas.map((h) => ({ id: h.id, tipo: h.tipo, em: h.em.toISOString(), por: pessoa(h.por_id, h.por_nome), texto: h.texto, avisos: h.dados.avisos ?? [], campos: h.dados.campos ?? {} }));
  }

  /**
   * O nome da categoria de cada lançamento (a ficha da nota mostra). A função do banco que dá ao Fiscal o mínimo do lançamento
   * (`lancamentos_para_notas`) não devolve a categoria: aqui ela vem da leitura do lançamento sob o RLS (Contas a pagar e Contas a receber
   * leem o do seu lado), e quem só tem a tela Fiscal fica sem ela (nulo) até a função passar a devolvê-la.
   */
  private async categoriasDosLancamentos(tx: Prisma.TransactionClient, ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const linhas = await tx.$queryRaw<{ id: string; categoria: string }[]>`
      SELECT l.id, c.nome AS categoria FROM public.lancamentos l JOIN public.categorias_financeiras c ON c.id = l.categoria_id
      WHERE l.id = ANY(${ids}::uuid[])`;
    return new Map(linhas.map((l) => [l.id, l.categoria]));
  }

  /** As notas no formato do contrato: os clientes e os lançamentos vêm das funções do banco (o Fiscal não os lê direto). */
  private async montar(tx: Prisma.TransactionClient, linhas: LinhaDaNota[], papel: PapelNasNotas): Promise<NotaFiscal[]> {
    if (linhas.length === 0) return [];
    const clientesIds = [...new Set(linhas.map((l) => l.client_id).filter((v): v is string => v !== null))];
    const lancamentosIds = [...new Set(linhas.map((l) => l.lancamento_id).filter((v): v is string => v !== null))];
    const clientes = clientesIds.length
      ? await tx.$queryRaw<LinhaDeCliente[]>`SELECT id, name, city, state, active FROM plugga_security.clientes_para_notas(NULL, ${clientesIds}::uuid[], false)`
      : [];
    const lancamentos = lancamentosIds.length
      ? await tx.$queryRaw<LinhaDoLancamento[]>`
          SELECT id, tipo, numero, company_id, descricao, valor, vencimento, etapa, client_id, fornecedor_id, cancelado, nota_numero
          FROM plugga_security.lancamentos_para_notas(${lancamentosIds}::uuid[], NULL, NULL, NULL, NULL)`
      : [];
    const categoriaPorLancamento = await this.categoriasDosLancamentos(tx, lancamentosIds);
    const clientePorId = new Map(clientes.map((c) => [c.id, c]));
    const lancamentoPorId = new Map(lancamentos.map((l) => [l.id, l]));
    return linhas.map((l): NotaFiscal => {
      const contraparte: ContraparteDaNota = l.client_id
        ? (clientePorId.has(l.client_id) ? deCliente(clientePorId.get(l.client_id)!) : { id: l.client_id, nome: "Cliente", papel: "cliente", cidade: null, uf: null })
        : { id: l.fornecedor_id!, nome: l.fornecedor_nome ?? "Fornecedor", papel: "fornecedor", cidade: l.fornecedor_cidade, uf: l.fornecedor_uf };
      const lanc = l.lancamento_id ? lancamentoPorId.get(l.lancamento_id) : undefined;
      const arquivo: ArquivoDaNota | null = l.arquivo_nome && l.arquivo_tamanho && l.arquivo_tipo
        ? { nome: l.arquivo_nome, formato: l.arquivo_tipo === "application/pdf" ? "pdf" : "xml", tamanho: l.arquivo_tamanho }
        : null;
      const viva = l.estado === "viva";
      return {
        id: l.id, tipo: l.tipo, empresa: l.company_id, modelo: l.modelo, numero: l.numero, serie: l.serie, chaveDeAcesso: l.chave_acesso,
        emitidaEm: diaEmManaus(l.emitida_em), valor: l.valor, contraparte,
        lancamento: lanc ? { id: lanc.id, codigo: codigoDoLancamento(lanc.tipo, lanc.numero), descricao: lanc.descricao, valor: dinheiro(lanc.valor), vencimento: diaEmManaus(lanc.vencimento), etapa: lanc.etapa, cancelado: lanc.cancelado, categoria: categoriaPorLancamento.get(lanc.id) ?? null } : null,
        arquivo,
        estado: viva ? "viva" : "cancelada",
        registrada: { em: l.registrada_em.toISOString(), por: pessoa(l.registrada_por_id, l.registrada_por_nome) },
        cancelada: l.cancelada_em && l.cancelamento_motivo ? { em: l.cancelada_em.toISOString(), por: pessoa(l.cancelada_por_id, l.cancelada_por_nome), motivo: l.cancelamento_motivo } : null,
        pode: { corrigir: papel.gerencia && viva, cancelar: papel.gerencia && viva, excluir: papel.gerencia && viva },
      };
    });
  }

  private registrar(tx: Prisma.TransactionClient, eventName: Parameters<AuditAppender["append"]>[1]["eventName"], entityId: string, companyId: string, principal: AuthPrincipal, payload: Record<string, unknown>): Promise<void> {
    return this.auditoria.append(tx, {
      eventName,
      entityType: "nota_fiscal",
      entityId,
      companyId,
      actorType: principal.kind === "user" ? "user" : "agent",
      actorId: principal.id,
      payload,
      occurredAt: new Date(),
    });
  }
}

const deCliente = (c: LinhaDeCliente): ContraparteDaNota => ({ id: c.id, nome: c.name, papel: "cliente", cidade: c.city, uf: c.state });

/** A ordem da lista em SQL: só colunas conhecidas e o sentido da regra, nunca texto da requisição. */
const COLUNA_DA_ORDEM: Record<CriterioDeOrdemDasNotas["coluna"], string> = { emitida_em: "n.emitida_em", numero: "n.numero::int", valor: "n.valor" };
const ordemEmSql = (criterios: CriterioDeOrdemDasNotas[]): Prisma.Sql => Prisma.raw(criterios.map((c) => `${COLUNA_DA_ORDEM[c.coluna]} ${c.sentido}`).join(", "));

/** Empresa e período de emissão (dias inclusivos de Manaus) como condição SQL sobre `n`. */
function recorteDoPeriodo(query: Pick<ListarNotasQuery, "empresa" | "de" | "ate">): { empresaEPeriodo: Prisma.Sql } {
  const partes = [
    query.empresa ? Prisma.sql`AND n.company_id = ${query.empresa}` : Prisma.empty,
    query.de ? Prisma.sql`AND n.emitida_em >= ${inicioDoDiaEmManaus(query.de)}` : Prisma.empty,
    query.ate ? Prisma.sql`AND n.emitida_em < ${inicioDoDiaSeguinteEmManaus(query.ate)}` : Prisma.empty,
  ];
  return { empresaEPeriodo: Prisma.join(partes, " ") };
}
