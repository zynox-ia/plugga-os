import { describe, expect, it } from "vitest";
import { categoriasDeNotificacao, recebeCategoria, telasPorDepartamento, type Acesso, type Departamento } from "@plugga/shared";

import { avisoDoFato, chaveDoFato, interessa, type Fato, type TipoDeFato } from "./fatos";

const membro = (departamento: Departamento, nivel: "leitura" | "membro" | "gerente" = "membro", telas: string[] = [...telasPorDepartamento[departamento]]) =>
  ({ plataforma: null, departamentos: [{ departamento, nivel, telas }] }) as Acesso;
const ADMIN: Acesso = { plataforma: "admin", departamentos: [] };
const fato = (tipo: TipoDeFato, o: Partial<Fato> = {}): Fato => ({ tipo, alvo: "a1", momento: new Date("2026-12-21T12:00:00Z"), em_aberto: false, numero: 12, titulo: "Cabo 6 mm", departamento: null, pessoas: [], autor: null, ...o });
const recebe = (f: Fato, acesso: Acesso, id = "eu") => interessa(f, { id, acesso });

describe("a quem cada aviso interessa", () => {
  it("aprovação vai só para quem aprova, mesmo que a própria pessoa tenha criado", () => {
    const compra = fato("compra_para_aprovar", { autor: "eu" });
    expect(recebe(compra, membro("financeiro", "gerente"))).toBe(true);
    expect(recebe(compra, ADMIN)).toBe(true);
    expect(recebe(compra, membro("financeiro"))).toBe(false);
    expect(recebe(compra, membro("suprimentos", "gerente"))).toBe(false);
    expect(recebe(fato("conta_para_aprovar"), membro("financeiro", "gerente", ["financeiro.receber"]))).toBe(false);
  });

  it("tarefa atrasada vai para o responsável e para o gestor da área, não para os colegas", () => {
    const tarefa = fato("tarefa_atrasada", { departamento: "financeiro", pessoas: ["eu"] });
    expect(recebe(tarefa, membro("financeiro"))).toBe(true);
    expect(recebe(tarefa, membro("financeiro"), "colega")).toBe(false);
    expect(recebe(tarefa, membro("financeiro", "gerente"), "gestora")).toBe(true);
    expect(recebe(tarefa, membro("engenharia-obras", "gerente"), "outra")).toBe(false);
    // Saiu da área: a tarefa ainda está no nome dela, mas a tela não abre mais.
    expect(recebe(tarefa, membro("crm"))).toBe(false);
    expect(recebe(fato("atividade_atrasada", { departamento: "crm", pessoas: ["eu"] }), membro("crm", "membro", ["crm.clientes"]))).toBe(false);
  });

  it("ninguém é avisado do que acabou de fazer", () => {
    const nova = fato("os_nova", { autor: "eu", pessoas: ["tecnico"] });
    expect(recebe(nova, membro("engenharia-obras", "gerente"))).toBe(false);
    expect(recebe(nova, membro("engenharia-obras"), "tecnico")).toBe(true);
    expect(recebe(nova, membro("engenharia-obras", "gerente"), "outra")).toBe(true);
  });

  it("agendamento e resultado da aprovação são só dos envolvidos; integração é só da plataforma", () => {
    expect(recebe(fato("os_agendada", { pessoas: ["tecnico"] }), membro("engenharia-obras", "gerente"))).toBe(false);
    expect(recebe(fato("compra_aprovada", { pessoas: ["eu"] }), membro("suprimentos"))).toBe(true);
    expect(recebe(fato("compra_aprovada", { pessoas: ["outro"] }), membro("suprimentos", "gerente"))).toBe(false);
    expect(recebe(fato("rotina_falhou"), ADMIN)).toBe(true);
    expect(recebe(fato("rotina_falhou"), membro("financeiro", "gerente"))).toBe(false);
  });

  it("cada acesso só escolhe o que pode receber", () => {
    const para = (acesso: Acesso) => categoriasDeNotificacao.filter((categoria) => recebeCategoria(acesso, categoria));
    expect(para(ADMIN)).toEqual([...categoriasDeNotificacao]);
    expect(para(membro("financeiro", "gerente"))).toEqual(["aprovacoes", "tarefas", "compras"]);
    expect(para(membro("suprimentos"))).toEqual(["compras"]);
    expect(para(membro("produto-tecnologia"))).toEqual([]);
  });
});

describe("texto e chave", () => {
  it("leva o código, o título e o endereço da ficha", () => {
    expect(avisoDoFato(fato("compra_vencida"))).toEqual({ categoria: "compras", titulo: "Pedido de compra vencido", texto: "PC-0012 · Cabo 6 mm", link: "/suprimentos/compras?pedido=a1" });
    expect(avisoDoFato(fato("os_atrasada", { titulo: "manutencao" }))).toMatchObject({ texto: "OS-0012 · Manutenção", link: "/engenharia/ordens-de-servico?os=a1" });
    expect(avisoDoFato(fato("tarefa_atrasada", { departamento: "engenharia-obras" })).link).toBe("/engenharia/tarefas?periodo=atrasadas");
  });

  it("um prazo novo é outro fato; remarcar a O.S. não é", () => {
    const depois = { momento: new Date("2026-12-22T12:00:00Z") };
    expect(chaveDoFato(fato("compra_vencida"))).not.toBe(chaveDoFato(fato("compra_vencida", depois)));
    expect(chaveDoFato(fato("os_agendada"))).toBe(chaveDoFato(fato("os_agendada", depois)));
  });
});
