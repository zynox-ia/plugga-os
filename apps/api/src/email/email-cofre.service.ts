import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { EstadoDoProvedorDeEmail, EventName } from "@plugga/shared";

import type { AuditPort } from "../audit/audit.port";
import { cifrar, decifrar } from "../llm/cripto.js";
import type { SegredoRepository } from "../llm/segredo.repository.js";

export type CredenciaisDeEmail = { chave: string; remetenteNome: string; remetenteEmail: string };
export type MaterialCifrado = { valorCifrado: string; iv: string; tag: string };

/** O que muda de um provedor de e-mail para outro no cofre. */
export type ProvedorNoCofre = {
  /** Como aparece no log. */
  nome: string;
  /** Identificador lógico do segredo; uma linha no banco com chave, remetente e nome. */
  chaveLogica: string;
  /** Valor de `EMAIL_PROVIDER` e variável da chave que ligam o provedor pelo ambiente. */
  provedorDoAmbiente: "brevo" | "resend";
  variavelDaChave: string;
  eventoConectado: EventName;
  eventoDesconectado: EventName;
};

/**
 * Provedor de e-mail conectado pela tela: chave e remetente guardados cifrados no cofre.
 *
 * O cofre vem primeiro e o ambiente é reserva (mesma regra da chave de IA): quem
 * conecta pela tela espera que valha, e um `.env` esquecido não pode vencê-la.
 * A chave nunca volta numa resposta; a tela vê só os quatro últimos caracteres.
 */
export abstract class EmailCofreService {
  private readonly logger: Logger;
  private cache: { valor: CredenciaisDeEmail | null; expiraEm: number } | null = null;
  /** Curto de propósito: conectar ou trocar pela tela tem de valer quase na hora. */
  private static readonly VALIDADE_MS = 5_000;

  constructor(
    private readonly provedor: ProvedorNoCofre,
    private readonly segredos: SegredoRepository,
    /** Leitura do material cifrado para o envio, pelo pool de autenticação. */
    private readonly leitura: { lerCifrado(): Promise<MaterialCifrado | null> },
    private readonly auditoria: AuditPort,
    private readonly config: ConfigService,
  ) {
    this.logger = new Logger(new.target.name);
  }

  /** O que o envio usa agora. Nunca vai para resposta de rota. */
  async credenciais(): Promise<CredenciaisDeEmail | null> {
    const agora = Date.now();
    if (this.cache && this.cache.expiraEm > agora) return this.cache.valor;

    let valor: CredenciaisDeEmail | null = null;
    try {
      const linha = await this.leitura.lerCifrado();
      if (linha) valor = lerCredenciais(decifrar({ conteudo: linha.valorCifrado, iv: linha.iv, tag: linha.tag }));
    } catch (erro) {
      // Ilegível não derruba convite nem redefinição: cai para a próxima opção e grita no log.
      this.logger.error(
        `configuração do ${this.provedor.nome} guardada não pôde ser lida: ${erro instanceof Error ? erro.message : String(erro)}`,
      );
    }

    this.cache = { valor, expiraEm: agora + EmailCofreService.VALIDADE_MS };
    return valor;
  }

  /** O que a tela pode ver: existência, procedência, remetente e os quatro últimos dígitos. */
  async estado(): Promise<EstadoDoProvedorDeEmail> {
    const linha = await this.segredos.buscar(this.provedor.chaveLogica);
    const ambienteAtivo =
      this.config.get<string>("EMAIL_PROVIDER", "noop") === this.provedor.provedorDoAmbiente &&
      Boolean(this.config.get<string>(this.provedor.variavelDaChave));

    if (linha) {
      let lida: CredenciaisDeEmail | null = null;
      try {
        lida = lerCredenciais(decifrar({ conteudo: linha.valorCifrado, iv: linha.iv, tag: linha.tag }));
      } catch {
        // Linha que não abre mais: dizer "em uso" seria mentir exatamente onde o admin confere.
      }
      const base = { atualizadoEm: linha.atualizadoEm.toISOString(), atualizadoPor: linha.atualizadoPor };
      if (lida) {
        return {
          conectado: true,
          origem: "cofre",
          mascara: `••••${linha.ultimosQuatro}`,
          remetente: { nome: lida.remetenteNome, email: lida.remetenteEmail },
          ...base,
        };
      }
      return { conectado: ambienteAtivo, origem: "cofre_ilegivel", mascara: null, remetente: null, ...base };
    }

    if (ambienteAtivo) {
      return {
        conectado: true,
        origem: "ambiente",
        mascara: null,
        remetente: {
          nome: this.config.get<string>("EMAIL_FROM_NAME", "plugga-os"),
          email: this.config.get<string>("EMAIL_FROM_ADDRESS", "no-reply@plugga.local"),
        },
        atualizadoEm: null,
        atualizadoPor: null,
      };
    }

    return { conectado: false, origem: "nenhuma", mascara: null, remetente: null, atualizadoEm: null, atualizadoPor: null };
  }

  async gravar(entrada: CredenciaisDeEmail, quem: string): Promise<EstadoDoProvedorDeEmail> {
    const chave = entrada.chave.trim();
    const cifrada = cifrar(JSON.stringify({
      chave,
      remetenteNome: entrada.remetenteNome.trim(),
      remetenteEmail: entrada.remetenteEmail.trim(),
    } satisfies CredenciaisDeEmail));

    await this.segredos.gravar({
      chave: this.provedor.chaveLogica,
      valorCifrado: cifrada.conteudo,
      iv: cifrada.iv,
      tag: cifrada.tag,
      ultimosQuatro: chave.slice(-4),
      atualizadoPor: quem,
    });

    this.cache = null;
    await this.registrar(this.provedor.eventoConectado, quem);
    return this.estado();
  }

  async apagar(quem: string): Promise<EstadoDoProvedorDeEmail> {
    await this.segredos.apagar(this.provedor.chaveLogica);
    this.cache = null;
    await this.registrar(this.provedor.eventoDesconectado, quem);
    return this.estado();
  }

  /** Troca de credencial é auditoria: quem e quando. O valor nunca entra, nem cifrado. */
  private async registrar(evento: EventName, quem: string): Promise<void> {
    try {
      await this.auditoria.appendEvent({
        eventName: evento,
        entityType: "segredo",
        entityId: this.provedor.chaveLogica,
        actorType: "user",
        actorId: quem,
        payload: {},
        occurredAt: new Date(),
      });
    } catch (erro) {
      this.logger.error(`troca do ${this.provedor.nome} não auditada: ${erro instanceof Error ? erro.message : String(erro)}`);
    }
  }
}

function lerCredenciais(texto: string): CredenciaisDeEmail {
  const dados = JSON.parse(texto) as Partial<CredenciaisDeEmail>;
  if (!dados.chave || !dados.remetenteEmail || !dados.remetenteNome) throw new Error("conteúdo do segredo incompleto");
  return { chave: dados.chave, remetenteNome: dados.remetenteNome, remetenteEmail: dados.remetenteEmail };
}
