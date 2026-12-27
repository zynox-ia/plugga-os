import { Logger } from "@nestjs/common";

import { decifrar } from "../llm/cripto.js";

export type CredenciaisDeEmail = { chave: string; remetenteNome: string; remetenteEmail: string };
export type MaterialCifrado = { valorCifrado: string; iv: string; tag: string };

export abstract class EmailCofreService {
  private readonly logger: Logger;
  private cache: { valor: CredenciaisDeEmail | null; expiraEm: number } | null = null;
  private static readonly VALIDADE_MS = 5_000;

  constructor(
    private readonly provedor: string,
    /** Leitura do material cifrado para o envio, pelo pool de autenticação. */
    private readonly leitura: { lerCifrado(): Promise<MaterialCifrado | null> },
  ) {
    this.logger = new Logger(new.target.name);
  }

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
        `configuração do ${this.provedor} guardada não pôde ser lida: ${erro instanceof Error ? erro.message : String(erro)}`,
      );
    }

    this.cache = { valor, expiraEm: agora + EmailCofreService.VALIDADE_MS };
    return valor;
  }
}

function lerCredenciais(texto: string): CredenciaisDeEmail {
  const dados = JSON.parse(texto) as Partial<CredenciaisDeEmail>;
  if (!dados.chave || !dados.remetenteEmail || !dados.remetenteNome) throw new Error("conteúdo do segredo incompleto");
  return { chave: dados.chave, remetenteNome: dados.remetenteNome, remetenteEmail: dados.remetenteEmail };
}
