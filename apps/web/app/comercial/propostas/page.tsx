import { notFound } from "next/navigation";

import { PropostasView } from "../../components/comercial/propostas/propostas-view";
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
export default async function PropostasPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
    await exigirPagina("/comercial/propostas");
    const [{ CIDADES_DE_EXEMPLO, COTACOES_DE_EXEMPLO, leadsDeExemplo, propostasDeExemplo }, { visao }] = await Promise.all([
      import("../../lib/propostas-exemplo"),
      searchParams,
    ]);
    const hoje = hojeEmManaus();
    const propostas = propostasDeExemplo(hoje);
    return <PropostasView hoje={hoje} visaoInicial={visao === "lista" ? "lista" : "cards"}
      exemplos={{ propostas, leads: leadsDeExemplo(propostas), cidades: [...CIDADES_DE_EXEMPLO], cotacoes: [...COTACOES_DE_EXEMPLO] }} />;
  }
  notFound();
}
