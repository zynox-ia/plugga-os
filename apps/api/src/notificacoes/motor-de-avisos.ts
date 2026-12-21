import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { diaEmManaus } from "../compras/dias-uteis";
import { EmailPort } from "../email/email.port";
import { GerarOcorrenciasDoDiaHandler } from "../tarefas/gerar-ocorrencias-do-dia.handler";
import { NotificacoesRepository, type EmailParaEnviar } from "./notificacoes.repository";

/**
 * De tempos em tempos olha o que mudou e avisa quem precisa. Roda no próprio processo da API, e não na fila:
 * a fila é opcional (JOBS_ENABLED), e uma volta por minuto encheria o histórico de rotinas. Com mais de uma
 * instância, a trava no banco deixa só uma trabalhar por vez.
 */
@Injectable()
export class MotorDeAvisos implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MotorDeAvisos.name);
  private relogio: NodeJS.Timeout | null = null;
  private emAndamento: Promise<void> | null = null;
  private tarefasGeradasEm: string | null = null;

  constructor(
    @Inject(NotificacoesRepository) private readonly repository: NotificacoesRepository,
    @Inject(EmailPort) private readonly email: EmailPort,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(GerarOcorrenciasDoDiaHandler) private readonly geracao: GerarOcorrenciasDoDiaHandler,
  ) {}

  onApplicationBootstrap(): void {
    const segundos = this.config.get<number>("AVISOS_INTERVALO_SEGUNDOS", 60);
    if (segundos === 0 || this.config.get<string>("NODE_ENV") === "test") return;
    this.relogio = setInterval(() => {
      // Uma volta demorada não se acumula com a seguinte.
      this.emAndamento ??= this.volta().catch((erro: unknown) => {
        this.logger.warn(`varredura de avisos falhou: ${erro instanceof Error ? erro.message.slice(0, 300) : "erro inesperado"}`);
      }).finally(() => { this.emAndamento = null; });
    }, segundos * 1_000);
    this.relogio.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.relogio) clearInterval(this.relogio);
    await this.emAndamento;
  }

  async volta(agora = new Date()): Promise<void> {
    await this.gerarTarefasDoDia(agora);
    const resultado = await this.repository.varrer(agora, await this.email.ativo());
    if (!resultado) return;
    if (resultado.criados > 0) this.logger.log(`avisos criados: ${resultado.criados}`);
    for (const envio of resultado.emails) await this.enviar(envio);
  }

  /** Sem a fila, a tarefa do dia só nasceria quando alguém abrisse a tela, e o atraso dela passaria sem aviso. */
  private async gerarTarefasDoDia(agora: Date): Promise<void> {
    const hoje = diaEmManaus(agora);
    if (this.tarefasGeradasEm === hoje || this.config.get<boolean>("JOBS_ENABLED", false) || !this.config.get<string>("JOBS_DATABASE_URL")) return;
    this.tarefasGeradasEm = hoje;
    await this.geracao.process().catch((erro: unknown) => {
      this.logger.warn(`geração das tarefas do dia falhou: ${erro instanceof Error ? erro.message.slice(0, 300) : "erro inesperado"}`);
    });
  }

  private async enviar({ nome, endereco, avisos }: EmailParaEnviar): Promise<void> {
    const base = this.config.get<string>("AUTH_APP_BASE_URL", "http://localhost:3000").replace(/\/$/, "");
    let saiu = true;
    try {
      await this.email.sendTransactional({
        to: endereco,
        template: "notices",
        variables: {
          name: nome,
          link: `${base}/configuracoes?aba=notificacoes`,
          notices: avisos.map((aviso) => ({ title: aviso.titulo, detail: aviso.texto, link: `${base}${aviso.link}` })),
        },
      });
    } catch {
      saiu = false;
      // Sem o endereço nem o texto: o log não guarda dado de pessoa.
      this.logger.warn(`e-mail com ${avisos.length} aviso(s) não saiu`);
    }
    await this.repository.concluirEmail(avisos.map((aviso) => aviso.id), saiu);
  }
}
