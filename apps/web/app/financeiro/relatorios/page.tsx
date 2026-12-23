import { alcancaDepartamento } from "@plugga/shared";
import { cookies, headers } from "next/headers";

import { RelatoriosTela } from "../../components/financeiro/relatorios/relatorios-tela";
import { fetchRelatoriosSalvos } from "../../lib/api";
import { exigirPagina } from "../../lib/exigir-pagina";
import { COOKIE_DA_TELA_DOS_RELATORIOS, ROTA_DOS_RELATORIOS, telaDoPedido } from "../../lib/relatorios-tela";

/**
 * Relatórios do Financeiro (Figma 07A a 07C, PLU-360): os relatórios da equipe em Cards ou em Lista, cada um com o resumo e a miniatura do seu modelo. A
 * página é da tela Relatórios (`exigirPagina` confere a sessão e a tela antes de qualquer leitura); o servidor lê a lista com o resumo na sessão de quem
 * abre, e a visão, a busca, a empresa, a ordem, a página e o relatório aberto (`?relatorio=<id>`) vão no endereço. A falha de leitura é um estado de erro
 * com a causa e "Tentar de novo", nunca uma lista vazia. Editar e excluir só aparecem para o autor e para a gerência do Financeiro (o banco recusa o resto).
 */
export default async function RelatoriosDoFinanceiroPage() {
  const sessao = await exigirPagina(ROTA_DOS_RELATORIOS);
  const [cookie, cabecalhos] = await Promise.all([cookies(), headers()]);
  const tela = telaDoPedido(cookie.get(COOKIE_DA_TELA_DOS_RELATORIOS)?.value, cabecalhos.get("sec-ch-ua-mobile"), cabecalhos.get("user-agent"));
  const salvos = await fetchRelatoriosSalvos("relatorio");
  return <RelatoriosTela
    itens={salvos.ok ? salvos.dados.itens : []}
    totalNoServidor={salvos.ok ? salvos.dados.total : 0}
    tela={tela}
    usuarioId={sessao.id}
    gerencia={sessao.acesso.plataforma !== null || alcancaDepartamento(sessao.acesso, "financeiro", "gerente")}
    erro={salvos.ok ? null : "Tente de novo em instantes. Se continuar, avise quem cuida do sistema."}
  />;
}
