import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { categoriaDeNotificacaoSchema, escolhaPadrao, type Acesso, type CategoriaDeNotificacao, type EscolhaDeNotificacao } from "@plugga/shared";

import { mapAcesso } from "../core/auth/user-access.mapper";
import { PrismaAuthService } from "../prisma/prisma-auth.service";
import { avisoDoFato, chaveDoFato, interessa, TIPOS_EM_ABERTO, type Fato } from "./fatos";

const HORA = 3_600_000;
/** Só avisa o que aconteceu neste intervalo: ligar o motor, ou voltar de uma parada, não despeja o passado. */
export const JANELA_MS = 24 * HORA;
/** O primeiro e-mail sai na hora; os avisos seguintes se juntam e saem no máximo um e-mail por hora. */
export const INTERVALO_DE_EMAIL_MS = HORA;
const TENTATIVAS_DE_EMAIL = 5;
/** Um envio interrompido (a API caiu no meio) volta para a fila depois disto. */
const ENVIO_ABANDONADO_MS = 10 * 60_000;
const DIAS_GUARDADOS = 90;
const NO_SINO = 30;
/** Trava entre instâncias da API: uma varredura por vez. */
const TRAVA = 7_458_201;

export interface NotificacaoGravada {
  id: string;
  categoria: string;
  titulo: string;
  texto: string;
  link: string;
  criadaEm: Date;
  lidaEm: Date | null;
}
export interface EmailParaEnviar {
  userId: string;
  nome: string;
  endereco: string;
  avisos: { id: string; titulo: string; texto: string; link: string }[];
}

const doSino = { id: true, categoria: true, titulo: true, texto: true, link: true, criadaEm: true, lidaEm: true } satisfies Prisma.NotificacaoSelect;

@Injectable()
export class NotificacoesRepository {
  constructor(@Inject(PrismaAuthService) private readonly prisma: PrismaAuthService) {}

  async caixa(userId: string): Promise<{ itens: NotificacaoGravada[]; naoLidas: number }> {
    const minhas = { userId, noSistema: true };
    const [itens, naoLidas] = await Promise.all([
      this.prisma.notificacao.findMany({ where: minhas, select: doSino, orderBy: [{ criadaEm: "desc" }, { ocorridaEm: "desc" }], take: NO_SINO }),
      this.prisma.notificacao.count({ where: { ...minhas, lidaEm: null } }),
    ]);
    return { itens, naoLidas };
  }

  async marcarLidas(userId: string, ids: readonly string[] | undefined): Promise<void> {
    await this.prisma.notificacao.updateMany({ where: { userId, noSistema: true, lidaEm: null, ...(ids ? { id: { in: [...ids] } } : {}) }, data: { lidaEm: new Date() } });
  }

  async contato(userId: string): Promise<{ email: string; celular: string | null } | null> {
    return this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, celular: true } });
  }

  async escolhas(userId: string): Promise<Map<CategoriaDeNotificacao, EscolhaDeNotificacao>> {
    return porCategoria(await this.prisma.preferenciaDeNotificacao.findMany({ where: { userId }, select: campoDaEscolha }));
  }

  async gravarEscolhas(userId: string, escolhas: readonly EscolhaDeNotificacao[]): Promise<void> {
    await this.prisma.$transaction(escolhas.map(({ categoria, sistema, email }) => this.prisma.preferenciaDeNotificacao.upsert({
      where: { userId_categoria: { userId, categoria } },
      create: { userId, categoria, sistema, email },
      update: { sistema, email, atualizadaEm: new Date() },
    })));
  }

  /**
   * Uma volta do motor: cria os avisos novos, dá por lidos os que se resolveram e separa os e-mails que
   * podem sair agora. Devolve nulo se outra instância já estiver fazendo isso. O envio fica fora da transação.
   */
  varrer(agora: Date, emailAtivo: boolean): Promise<{ criados: number; emails: EmailParaEnviar[] } | null> {
    return this.prisma.$transaction(async (tx) => {
      const [trava] = await tx.$queryRaw<{ livre: boolean }[]>`SELECT pg_try_advisory_xact_lock(${TRAVA}) AS livre`;
      if (!trava?.livre) return null;
      const desde = new Date(agora.getTime() - JANELA_MS);
      const fatos = await tx.$queryRaw<Fato[]>`SELECT * FROM plugga_security.fatos_para_avisar(${desde}, ${agora})`;
      const criados = await this.criar(tx, fatos.filter((fato) => fato.momento >= desde), agora, emailAtivo);

      const abertos = new Set(fatos.filter((fato) => fato.em_aberto).map(chaveDoFato));
      const naoLidas = await tx.notificacao.findMany({ where: { lidaEm: null, OR: TIPOS_EM_ABERTO.map((tipo) => ({ chave: { startsWith: `${tipo}:` } })) }, select: { id: true, chave: true } });
      const resolvidas = naoLidas.filter((aviso) => !abertos.has(aviso.chave)).map((aviso) => aviso.id);
      if (resolvidas.length > 0) await tx.notificacao.updateMany({ where: { id: { in: resolvidas } }, data: { lidaEm: agora } });
      await tx.notificacao.updateMany({ where: { emailEstado: "pendente", lidaEm: { not: null } }, data: { emailEstado: "dispensado" } });
      await tx.notificacao.deleteMany({ where: { criadaEm: { lt: new Date(agora.getTime() - DIAS_GUARDADOS * 24 * HORA) } } });
      return { criados, emails: emailAtivo ? await this.separarEmails(tx, agora) : [] };
    }, { maxWait: 5_000, timeout: 30_000 });
  }

  async concluirEmail(ids: readonly string[], saiu: boolean): Promise<void> {
    const alvo = { id: { in: [...ids] }, emailEstado: "enviando" };
    if (saiu) {
      await this.prisma.notificacao.updateMany({ where: alvo, data: { emailEstado: "enviado", emailEm: new Date() } });
      return;
    }
    // Sem data de envio, a próxima volta tenta de novo, até esgotar as tentativas.
    await this.prisma.notificacao.updateMany({ where: { ...alvo, emailTentativas: { gte: TENTATIVAS_DE_EMAIL } }, data: { emailEstado: "falhou", emailEm: null } });
    await this.prisma.notificacao.updateMany({ where: alvo, data: { emailEstado: "pendente", emailEm: null } });
  }

  private async criar(tx: Prisma.TransactionClient, fatos: readonly Fato[], agora: Date, emailAtivo: boolean): Promise<number> {
    if (fatos.length === 0) return 0;
    const usuarios = await tx.user.findMany({
      where: { status: "active", agentIdentity: null },
      select: {
        id: true,
        platformRoles: { select: { role: { select: { key: true } } } },
        departamentos: { select: { departamento: true, nivel: true, telas: true, permissoes: true } },
        preferenciasDeNotificacao: { select: campoDaEscolha },
      },
    });
    const pessoas = usuarios.map((usuario) => ({ id: usuario.id, acesso: mapAcesso(usuario) as Acesso, escolhas: porCategoria(usuario.preferenciasDeNotificacao) }));
    const novas: Prisma.NotificacaoCreateManyInput[] = [];
    for (const fato of fatos) {
      const aviso = avisoDoFato(fato);
      for (const pessoa of pessoas) {
        if (!interessa(fato, pessoa)) continue;
        const escolha = pessoa.escolhas.get(aviso.categoria) ?? escolhaPadrao(aviso.categoria);
        if (!escolha.sistema && !escolha.email) continue;
        novas.push({
          userId: pessoa.id, chave: chaveDoFato(fato), ...aviso, ocorridaEm: fato.momento, criadaEm: agora,
          noSistema: escolha.sistema, emailEstado: escolha.email ? (emailAtivo ? "pendente" : "sem_canal") : null,
        });
      }
    }
    if (novas.length === 0) return 0;
    return (await tx.notificacao.createMany({ data: novas, skipDuplicates: true })).count;
  }

  private async separarEmails(tx: Prisma.TransactionClient, agora: Date): Promise<EmailParaEnviar[]> {
    await tx.notificacao.updateMany({
      where: { emailEstado: "enviando", emailEm: { lt: new Date(agora.getTime() - ENVIO_ABANDONADO_MS) } },
      data: { emailEstado: "pendente", emailEm: null },
    });
    const fila = await tx.user.findMany({
      where: {
        status: "active",
        notificacoes: {
          some: { emailEstado: "pendente" },
          none: { emailEm: { gt: new Date(agora.getTime() - INTERVALO_DE_EMAIL_MS) } },
        },
      },
      select: {
        id: true, name: true, email: true,
        notificacoes: { where: { emailEstado: "pendente" }, orderBy: { ocorridaEm: "desc" }, take: 50, select: { id: true, titulo: true, texto: true, link: true } },
      },
    });
    const ids = fila.flatMap((pessoa) => pessoa.notificacoes.map((aviso) => aviso.id));
    if (ids.length > 0) {
      await tx.notificacao.updateMany({ where: { id: { in: ids } }, data: { emailEstado: "enviando", emailEm: agora, emailTentativas: { increment: 1 } } });
    }
    return fila.map((pessoa) => ({ userId: pessoa.id, nome: pessoa.name, endereco: pessoa.email, avisos: pessoa.notificacoes }));
  }
}

const campoDaEscolha = { categoria: true, sistema: true, email: true } satisfies Prisma.PreferenciaDeNotificacaoSelect;

function porCategoria(linhas: readonly { categoria: string; sistema: boolean; email: boolean }[]): Map<CategoriaDeNotificacao, EscolhaDeNotificacao> {
  return new Map(linhas.map((linha) => {
    const categoria = categoriaDeNotificacaoSchema.parse(linha.categoria);
    return [categoria, { categoria, sistema: linha.sistema, email: linha.email }];
  }));
}
