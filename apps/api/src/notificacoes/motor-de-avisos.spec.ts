import { describe, expect, it, vi } from "vitest";
import type { ConfigService } from "@nestjs/config";

import { renderTemplate } from "../email/email.templates";
import type { EmailPort, TransactionalEmail } from "../email/email.port";
import type { GerarOcorrenciasDoDiaHandler } from "../tarefas/gerar-ocorrencias-do-dia.handler";
import { MotorDeAvisos } from "./motor-de-avisos";
import type { EmailParaEnviar, NotificacoesRepository } from "./notificacoes.repository";

const ENVIO: EmailParaEnviar = {
  userId: "u1", nome: "Ana", endereco: "ana@plugga.test",
  avisos: [{ id: "n1", titulo: "Compra aprovada", texto: "PC-0001 · Cabo <6 mm>", link: "/suprimentos/compras?pedido=p1" }, { id: "n2", titulo: "Tarefa atrasada", texto: "Conferir", link: "/financeiro/tarefas" }],
};

function montar({ emails = [ENVIO], falha = false, ambiente = {} }: { emails?: EmailParaEnviar[] | null; falha?: boolean; ambiente?: Record<string, unknown> } = {}) {
  const enviados: TransactionalEmail[] = [];
  const repository = { varrer: vi.fn(async () => (emails ? { criados: 1, emails } : null)), concluirEmail: vi.fn(async () => undefined) };
  const email = { ativo: async () => true, sendTransactional: async (e: TransactionalEmail) => { if (falha) throw new Error("fora"); enviados.push(e); } };
  const valores: Record<string, unknown> = { AUTH_APP_BASE_URL: "https://os.test/", ...ambiente };
  const config = { get: (chave: string, padrao?: unknown) => valores[chave] ?? padrao };
  const geracao = { process: vi.fn(async () => ({})) };
  const motor = new MotorDeAvisos(repository as unknown as NotificacoesRepository, email as unknown as EmailPort, config as unknown as ConfigService, geracao as unknown as GerarOcorrenciasDoDiaHandler);
  return { motor, repository, enviados, geracao };
}

describe("motor de avisos", () => {
  it("junta os avisos da pessoa num e-mail só, com endereços completos", async () => {
    const { motor, repository, enviados } = montar();
    await motor.volta();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ to: "ana@plugga.test", template: "notices", variables: { link: "https://os.test/configuracoes?aba=notificacoes" } });
    expect(repository.concluirEmail).toHaveBeenCalledWith(["n1", "n2"], true);
    const { subject, html, text } = renderTemplate(enviados[0]!);
    expect(subject).toBe("2 avisos no plugga-os");
    expect(html).toContain('href="https://os.test/suprimentos/compras?pedido=p1"');
    expect(html).toContain("Cabo &lt;6 mm&gt;");
    expect(text).toContain("https://os.test/financeiro/tarefas");
  });

  it("um aviso só: o assunto é o próprio aviso", () => {
    expect(renderTemplate({ to: "a@b.test", template: "notices", variables: { link: "https://os.test", notices: [{ title: "Compra aprovada", detail: "PC-0001", link: "https://os.test/x" }] } }).subject).toBe("Compra aprovada");
  });

  it("se o provedor falha, o aviso volta para a fila e o motor segue", async () => {
    const { motor, repository } = montar({ falha: true });
    await expect(motor.volta()).resolves.toBeUndefined();
    expect(repository.concluirEmail).toHaveBeenCalledWith(["n1", "n2"], false);
  });

  it("sem a fila de rotinas, gera as tarefas do dia uma vez por dia", async () => {
    const { motor, geracao } = montar({ emails: null, ambiente: { JOBS_DATABASE_URL: "postgresql://x" } });
    await motor.volta(new Date("2026-12-21T15:00:00Z"));
    await motor.volta(new Date("2026-12-21T16:00:00Z"));
    expect(geracao.process).toHaveBeenCalledTimes(1);
    await motor.volta(new Date("2026-12-22T15:00:00Z"));
    expect(geracao.process).toHaveBeenCalledTimes(2);
    const comFila = montar({ emails: null, ambiente: { JOBS_DATABASE_URL: "postgresql://x", JOBS_ENABLED: true } });
    await comFila.motor.volta();
    expect(comFila.geracao.process).not.toHaveBeenCalled();
  });
});
