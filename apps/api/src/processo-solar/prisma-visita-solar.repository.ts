import { Inject, Injectable } from "@nestjs/common";
import { codigoDaOrdemDeServico, leadSolarProjectSchema, type CriarVisitaSolar, type VisitaSolarCriada } from "@plugga/shared";
import { AuditAppender } from "../audit/audit-appender";
import { calcularPrazoManaus } from "../atividades/calendario-manaus";
import { EstadoInvalido, NaoEncontrado, RequisicaoInvalida } from "../common/errors/dominio";
import { diaEmManaus, inicioDoDiaEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { instanteEmManaus } from "../engenharia/engenharia.rules";
import { executarTransicaoNegocio } from "../negocios/transicao-negocio.persistence";
import { exigeOperacaoComercial, lerAcessoComercial } from "../pipelines/acesso-comercial";
import { travarPipelines } from "../pipelines/travar-pipelines";
import { PrismaService } from "../prisma/prisma.service";
import { garantirTarefaDoProcesso, papelNoProcesso } from "./processo-solar.persistence";
import { VisitaSolarRepository } from "./visita-solar.repository";

@Injectable()
export class PrismaVisitaSolarRepository extends VisitaSolarRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AuditAppender) private readonly auditoria: AuditAppender) { super(); }

  async tecnicos(principal: AuthPrincipal) {
    if (principal.kind !== "user") throw new NaoEncontrado("Técnicos indisponíveis.");
    return this.prisma.comContexto(async (tx) => {
      exigeOperacaoComercial(await lerAcessoComercial(tx, principal.id));
      const pessoas = await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM plugga_security.tecnicos_para_visita_crm()`;
      return { tecnicos: pessoas.map((pessoa) => ({ id: pessoa.id, nome: pessoa.name })) };
    });
  }

  async criar(dealId: string, input: CriarVisitaSolar, principal: AuthPrincipal): Promise<VisitaSolarCriada> {
    if (principal.kind !== "user") throw new NaoEncontrado("Negócio não encontrado.");
    const agora = new Date();
    const agendadaPara = instanteEmManaus(input.data, input.horario);
    return this.prisma.comContexto(async (tx) => {
      exigeOperacaoComercial(await lerAcessoComercial(tx, principal.id));
      const previa = await tx.deal.findUnique({ where: { id: dealId }, select: { pipelineId: true } });
      if (!previa) throw new NaoEncontrado("Negócio não encontrado.");
      await travarPipelines(tx, [previa.pipelineId]);
      await tx.$queryRaw`SELECT id FROM public.deals WHERE id = ${dealId}::uuid FOR UPDATE`;
      const repetida = await tx.ordemDeServico.findUnique({ where: { requestId: input.requestId } });
      if (repetida) {
        const mesma = repetida.dealId === dealId && repetida.criadoPorId === principal.id && repetida.solarProjectId === input.projectId && repetida.proposalId === input.proposalId && repetida.tecnicoId === input.tecnicoId && repetida.agendadaPara?.getTime() === agendadaPara.getTime() && repetida.local === input.local && repetida.contatoVisita === (input.contato || null);
        if (!mesma) throw new EstadoInvalido("Esta solicitação já foi usada com outros dados.");
        return { id: repetida.id, codigo: codigoDaOrdemDeServico(repetida.numero), dealId };
      }
      if (agendadaPara <= agora) throw new RequisicaoInvalida("Escolha data e horário futuros.", [{ campo: "data", problema: "A visita não pode ser agendada no passado." }]);
      const deal = await tx.deal.findUnique({ where: { id: dealId }, select: { id: true, ownerId: true, pipelineId: true, stageId: true, version: true, status: true, solarProjects: true, pipeline: { select: { companyId: true, processProfile: true } } } });
      if (!deal) throw new NaoEncontrado("Negócio não encontrado.");
      if (deal.version !== input.version || deal.pipelineId !== previa.pipelineId) throw new EstadoInvalido("O negócio mudou. Recarregue antes de solicitar a visita.");
      const processo = papelNoProcesso(deal.pipeline.processProfile, deal.stageId);
      if (deal.status !== "open" || !processo || (processo.role !== "proposta" && processo.role !== "visita")) throw new EstadoInvalido("A visita só pode ser solicitada na proposta ou após uma visita cancelada.");
      if (processo.role === "visita") {
        const ultima = await tx.ordemDeServico.findFirst({ where: { dealId, tipo: "visita_tecnica" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { situacao: true, proposalId: true, solarProjectId: true } });
        const aberta = await tx.ordemDeServico.findFirst({ where: { dealId, tipo: "visita_tecnica", situacao: { notIn: ["cancelada", "concluida"] } }, select: { id: true } });
        if (!ultima || ultima.situacao !== "cancelada" || aberta) throw new EstadoInvalido("Só é possível solicitar outra OS após cancelar a visita anterior.");
        if (ultima.proposalId !== input.proposalId || ultima.solarProjectId !== input.projectId) throw new RequisicaoInvalida("A nova OS deve permanecer vinculada à proposta e ao projeto da visita cancelada.");
      }
      const projetos = Array.isArray(deal.solarProjects) ? deal.solarProjects.map((item) => leadSolarProjectSchema.parse(item)) : [];
      if (!projetos.some((projeto) => projeto.id === input.projectId)) throw new RequisicaoInvalida("Escolha um projeto deste negócio.");
      const proposta = await tx.leadProposal.findFirst({ where: { id: input.proposalId, dealId }, select: { id: true, _count: { select: { ordensDeVisita: { where: { resultadoVisita: "escopo_alterado" } } } } } });
      if (!proposta) throw new RequisicaoInvalida("Escolha uma proposta deste negócio.");
      if (proposta._count.ordensDeVisita) throw new RequisicaoInvalida("Esta proposta foi preservada no histórico. Use a proposta revisada.");
      const tecnicos = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM plugga_security.tecnicos_para_visita_crm()`;
      if (!tecnicos.some((tecnico) => tecnico.id === input.tecnicoId)) throw new RequisicaoInvalida("Escolha uma pessoa ativa da Engenharia.");
      const prazo = inicioDoDiaEmManaus(diaEmManaus(calcularPrazoManaus(agora, 4)));
      const ordem = await tx.ordemDeServico.create({ data: {
        companyId: deal.pipeline.companyId, tipo: "visita_tecnica", situacao: "agendada", dealId, solarProjectId: input.projectId,
        proposalId: input.proposalId, requestId: input.requestId, tecnicoId: input.tecnicoId, criadoPorId: principal.id,
        local: input.local, contatoVisita: input.contato || null, descricao: "Visita técnica comercial", prazo, agendadaPara,
      } });
      await tx.historicoDeOrdemDeServico.create({ data: { ordemId: ordem.id, tipo: "criada", porId: principal.id, em: agora, dados: { origem: "crm", agendadaPara: agendadaPara.toISOString(), tecnicoId: input.tecnicoId } } });
      await this.auditoria.append(tx, { eventName: "engenharia.ordem.created", entityType: "ordem_de_servico", entityId: ordem.id, companyId: deal.pipeline.companyId, actorType: "user", actorId: principal.id, occurredAt: agora, payload: { numero: ordem.numero, tipo: "visita_tecnica", origem: "crm" } });
      if (processo.role === "proposta") await executarTransicaoNegocio(tx, this.auditoria, principal, agora, { kind: "stage", dealId, pipelineId: deal.pipelineId, version: input.version, toStageId: processo.activation.stages.visita, origin: "processo" });
      else await garantirTarefaDoProcesso(tx, principal, agora, { id: deal.id, ownerId: deal.ownerId }, "visita", null);
      return { id: ordem.id, codigo: codigoDaOrdemDeServico(ordem.numero), dealId };
    });
  }
}
