import { notFound } from "next/navigation";

import { PropostasView } from "../../components/comercial/propostas/propostas-view";
import { fetchItensDeEstoque } from "../../lib/api";
import { hojeEmManaus } from "../../lib/compras";
import { exigirPagina } from "../../lib/exigir-pagina";

/**
 * Propostas de energia solar (PLU-315): PROTÓTIPO visual com dados de exemplo, para o André
 * aprovar o desenho antes do cadastro real. Só no desenvolvimento e nos testes; na produção,
 * 404 (o middleware já responde antes, e o item do menu fica em breve).
 *
 * Os exemplos não entram em nenhum bundle de produção: a condição vai escrita por extenso, sem
 * passar por `prototipoDasPropostas()`, porque o webpack troca `process.env.NODE_ENV` pelo valor
 * do build e, com "production", a condição vira `false` e o ramo inteiro some, com o `import()`
 * dos exemplos. A view (cliente) recebe os dados só por props. O teste
 * prototipo-das-propostas.test.ts confere a condição e que nenhum componente cliente importa os exemplos.
 */
export default async function PropostasPage() {
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    await exigirPagina("/comercial/propostas");
    const { CIDADES_DE_EXEMPLO, COTACOES_DE_EXEMPLO, leadsDeExemplo, propostasDeExemplo } = await import("../../lib/propostas-exemplo");
    const hoje = hojeEmManaus();
    const propostas = propostasDeExemplo(hoje);
    // A aba Estoque de "Adicionar material" lista os itens reais do Estoque de Suprimentos (só leitura); sem a API, a aba fica vazia.
    const estoque = await fetchItensDeEstoque().then((r) => (r.ok ? r.dados.itens.filter((i) => i.ativo).map((i) => ({
      id: i.id, codigo: i.codigo, nome: i.nome, unidade: i.unidade, disponivel: Number(i.saldo.disponivel), custoCentavos: i.saldo.custoMedio === null ? null : Math.round(Number(i.saldo.custoMedio) * 100),
    })) : [])).catch(() => []);
    return <PropostasView hoje={hoje}
      exemplos={{ propostas, leads: leadsDeExemplo(propostas), cidades: [...CIDADES_DE_EXEMPLO], cotacoes: [...COTACOES_DE_EXEMPLO], estoque }} />;
  }
  notFound();
}
