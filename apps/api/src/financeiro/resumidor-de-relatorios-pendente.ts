import { Injectable } from "@nestjs/common";
import type { ResumoDoRelatorio } from "@plugga/shared";

import { ServicoIndisponivel } from "../common/errors/dominio";
import type { ResumidorDeRelatorios } from "./relatorios-salvos.rules";

/**
 * O `ResumidorDeRelatorios` provisório (PLU-360, R4): o resumo de cada relatório da lista é do motor da R3a, que ainda
 * não existe. Em vez de inventar totais, a lista diz que o resumo não está disponível (503). A R3a troca este provedor
 * em `FinanceiroModule` (`RESUMIDOR_DE_RELATORIOS`) pela implementação de verdade e apaga este arquivo.
 */
@Injectable()
export class ResumidorDeRelatoriosPendente implements ResumidorDeRelatorios {
  resumir(): Promise<readonly ResumoDoRelatorio[]> {
    return Promise.reject(new ServicoIndisponivel("O resumo dos relatórios ainda não está disponível."));
  }
}
