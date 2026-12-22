import { alcancaDepartamento } from "@plugga/shared";

import { EstadoDaApi } from "../../../components/estado-da-api";
import { GaleriaDeModelos } from "../../../components/financeiro/relatorios/modelos/galeria-de-modelos";
import { fetchRelatoriosSalvos } from "../../../lib/api";
import { exigirPagina } from "../../../lib/exigir-pagina";
import { ROTA_DOS_RELATORIOS } from "../../../lib/relatorios";

/**
 * Modelos dos Relatórios do Financeiro (Figma 07L): os modelos da equipe (relatórios salvos de espécie `modelo`) e os 8 tipos prontos do
 * Financeiro. A página é da tela Relatórios (`exigirPagina` confere a sessão e a tela antes de qualquer leitura); a trilha do topo
 * mostra "Financeiro / Relatórios / Modelos". A falha de leitura é um estado de erro com a causa, nunca uma lista vazia.
 */
export default async function ModelosDosRelatoriosPage() {
  const sessao = await exigirPagina(ROTA_DOS_RELATORIOS);
  const modelos = await fetchRelatoriosSalvos("modelo");
  if (!modelos.ok) return <EstadoDaApi erro={modelos.erro} eyebrow="Relatórios" />;
  return <GaleriaDeModelos modelos={modelos.dados.itens.map(({ relatorio }) => relatorio)} usuarioId={sessao.id}
    gerencia={alcancaDepartamento(sessao.acesso, "financeiro", "gerente")} />;
}
