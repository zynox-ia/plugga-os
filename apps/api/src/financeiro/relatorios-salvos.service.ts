import { Inject, Injectable } from "@nestjs/common";
import {
  LIMITE_DOS_RELATORIOS_SALVOS,
  listarRelatoriosSalvosRespostaSchema,
  relatorioSalvoSchema,
  type CriarRelatorio,
  type EditarRelatorio,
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

  async listar(): Promise<ListarRelatoriosSalvosResposta> {
    const hoje = diaEmManaus(this.agora());
    const { itens, total } = await this.repositorio.listar(LIMITE_DOS_RELATORIOS_SALVOS);
    const resumos = await this.resumidor.resumir(itens, hoje);
    if (resumos.length !== itens.length) throw new Error("o resumidor de relatórios devolveu um número de resumos diferente do de relatórios");
    return listarRelatoriosSalvosRespostaSchema.parse({
      hoje,
      itens: itens.map((relatorio, i) => {
        const resumo = resumos[i]!;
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
