import { alcancaDepartamento } from "@plugga/shared";

import { EstadoDaApi } from "../../components/estado-da-api";
import { RelatoriosView } from "../../components/financeiro/relatorios-view";
import { fetchOpcoesDosRelatorios, fetchRelatoriosSalvos } from "../../lib/api";
import { exigirPagina } from "../../lib/exigir-pagina";
import { itemDoContrato, ROTA_DOS_RELATORIOS } from "../../lib/relatorios";

/**
 * Relatórios do Financeiro (PLU-360): relatórios e modelos da equipe, com o resumo de cada um. A página é da tela
 * Relatórios (`exigirPagina` confere a sessão e a tela antes de qualquer leitura); o servidor lê a lista e as opções
 * dos filtros: os relatórios e os modelos da equipe vêm separados, cada espécie com o próprio teto. A falha de leitura é um estado de erro com a causa, nunca uma lista vazia. Editar só aparece para o
 * autor e para a gerência do Financeiro (o banco recusa o resto).
 */
export default async function RelatoriosDoFinanceiroPage() {
  const sessao = await exigirPagina(ROTA_DOS_RELATORIOS);
  const [salvos, modelos, opcoes] = await Promise.all([fetchRelatoriosSalvos("relatorio"), fetchRelatoriosSalvos("modelo"), fetchOpcoesDosRelatorios()]);
  if (!salvos.ok) return <EstadoDaApi erro={salvos.erro} eyebrow="Relatórios" />;
  if (!modelos.ok) return <EstadoDaApi erro={modelos.erro} eyebrow="Relatórios" />;
  if (!opcoes.ok) return <EstadoDaApi erro={opcoes.erro} eyebrow="Relatórios" />;
  return <RelatoriosView hoje={salvos.dados.hoje} itens={salvos.dados.itens.map(itemDoContrato)} total={salvos.dados.total}
    modelosDaEquipe={modelos.dados.itens.map(({ relatorio }) => relatorio)} opcoes={opcoes.dados}
    usuarioId={sessao.id} gerencia={alcancaDepartamento(sessao.acesso, "financeiro", "gerente")} />;
}
