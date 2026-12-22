import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { NotasFiscaisTela } from "../../components/financeiro/notas-fiscais/notas-fiscais-tela";
import { fetchNotasFiscais } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";
import { consultaDaTela, COOKIE_DA_TELA, hrefDaTela, lerFiltrosDaTela, tamanhoDaPagina, telaDoPedido, totalDePaginas } from "../../lib/notas-fiscais-tela";

/**
 * Notas fiscais (Figma 05A a 05C, PLU-361): as notas emitidas e recebidas das duas empresas. A página é da tela Fiscal (`exigirPagina` confere a sessão e a
 * tela). A lista vem do servidor, já com o lado, a empresa, o mês, a situação, a busca, a ordem e a página do endereço; a falha de leitura chega à tela como
 * estado de erro, com "Tentar de novo", em vez de derrubar a rota.
 */
export default async function NotasFiscaisPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await exigirPagina("/financeiro/notas-fiscais");
  const parametros = await searchParams;
  const hoje = hojeEmManaus();
  const [cookie, cabecalhos] = await Promise.all([cookies(), headers()]);
  const tela = telaDoPedido(cookie.get(COOKIE_DA_TELA)?.value, cabecalhos.get("sec-ch-ua-mobile"), cabecalhos.get("user-agent"));
  let filtros = lerFiltrosDaTela(parametros);
  const tamanho = tamanhoDaPagina(filtros.visao, tela);

  let lista = await fetchNotasFiscais(consultaDaTela(filtros, hoje, tamanho));
  // Quem alcança só um dos lados (Contas a receber lê as emitidas; Contas a pagar, as recebidas) cai no lado que alcança.
  if (!lista.ok && lista.erro.tipo === "proibido") {
    const outro = { ...filtros, lado: filtros.lado === "entrada" ? ("saida" as const) : ("entrada" as const) };
    const tentativa = await fetchNotasFiscais(consultaDaTela(outro, hoje, tamanho));
    if (tentativa.ok) { filtros = outro; lista = tentativa; }
  }
  // Página além da última (um link velho, ou o filtro que encolheu a lista): vai para a última.
  if (lista.ok && filtros.pagina > totalDePaginas(lista.dados.total, tamanho)) redirect(hrefDaTela({ ...filtros, pagina: totalDePaginas(lista.dados.total, tamanho) }));

  return <NotasFiscaisTela hoje={hoje} filtros={filtros} tela={tela} tamanho={tamanho} lista={lista.ok ? lista.dados : null}
    erro={lista.ok ? null : "Tente de novo em instantes. Se continuar, avise quem cuida do sistema."} />;
}
