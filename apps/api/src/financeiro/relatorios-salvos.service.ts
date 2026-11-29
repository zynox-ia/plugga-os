import { Inject, Injectable } from "@nestjs/common";
import {
  LIMITE_DOS_MODELOS_DA_EQUIPE,
  LIMITE_DOS_RELATORIOS_SALVOS,
  listarRelatoriosSalvosRespostaSchema,
  relatorioSalvoSchema,
  type CriarRelatorio,
  type EditarRelatorio,
  type EspecieDeRelatorio,
  type ListarRelatoriosSalvosResposta,
  type RelatorioSalvo,
} from "@plugga/shared";

import { diaEmManaus } from "../compras/dias-uteis";
import type { AuthPrincipal } from "../core/auth/auth.types";
import { PrismaRelatoriosSalvosRepository } from "./prisma-relatorios-salvos.repository";
import { RELOGIO_DO_FINANCEIRO, type Relogio } from "./relogio-do-financeiro";
import { RESUMIDOR_DE_RELATORIOS, type ResumidorDeRelatorios } from "./relatorios-salvos.rules";

/**
 * Relatórios e modelos da equipe (PLU-360, R4): o CRUD das definições e a lista com o resumo de cada uma. Quem lê,
 * edita e apaga é decidido pelo banco (RLS); aqui se confere a resposta contra o contrato. O resumo vem do motor dos
 * relatórios (R3a), pela porta `ResumidorDeRelatorios`, calculado na sessão de quem lê.
 */
@Injectable()
export class RelatoriosSalvosService {
  constructor(
    @Inject(PrismaRelatoriosSalvosRepository) private readonly repositorio: PrismaRelatoriosSalvosRepository,
    @Inject(RESUMIDOR_DE_RELATORIOS) private readonly resumidor: ResumidorDeRelatorios,
    @Inject(RELOGIO_DO_FINANCEIRO) private readonly agora: Relogio,
  ) {}

  /**
   * A lista: cada espécie tem o próprio teto (`especie`), para um modelo não sumir depois de 200 relatórios novos nem
   * ocupar vaga de card. Só os relatórios exibidos são resumidos; o modelo da equipe vai sem resumo.
   */
  async listar(especie?: EspecieDeRelatorio): Promise<ListarRelatoriosSalvosResposta> {
    const hoje = diaEmManaus(this.agora());
    const { itens, total } = await this.repositorio.listar(especie === "modelo" ? LIMITE_DOS_MODELOS_DA_EQUIPE : LIMITE_DOS_RELATORIOS_SALVOS, especie);
    const aResumir = itens.filter((relatorio) => relatorio.especie === "relatorio");
    const resumos = await this.resumidor.resumir(aResumir, hoje);
    if (resumos.length !== aResumir.length) throw new Error("o resumidor de relatórios devolveu um número de resumos diferente do de relatórios");
    let proximo = 0;
    return listarRelatoriosSalvosRespostaSchema.parse({
      hoje,
      itens: itens.map((relatorio) => {
        if (relatorio.especie === "modelo") return { relatorio, resumo: null };
        const resumo = resumos[proximo++]!;
        return "erro" in resumo ? { relatorio, resumo: null, erro: resumo.erro } : { relatorio, resumo };
      }),
      total,
    });
  }

  async obter(id: string): Promise<RelatorioSalvo> {
    return relatorioSalvoSchema.parse(await this.repositorio.obter(id));
  }

  async criar(input: CriarRelatorio, principal: AuthPrincipal): Promise<RelatorioSalvo> {
    return relatorioSalvoSchema.parse(await this.repositorio.criar(input, principal));
  }

  async editar(id: string, input: EditarRelatorio, principal: AuthPrincipal): Promise<RelatorioSalvo> {
    return relatorioSalvoSchema.parse(await this.repositorio.editar(id, input, principal));
  }

  async apagar(id: string, principal: AuthPrincipal): Promise<void> {
    await this.repositorio.apagar(id, principal);
  }
}
