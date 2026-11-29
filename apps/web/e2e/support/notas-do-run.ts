import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * As notas fiscais que UMA execução dos e2e criou, pelo id (PLU-361). Uma nota não tem nome para levar a marca da execução, e o banco do dev é
 * compartilhado: a limpeza (limpeza-e2e.sql) só apaga as notas registradas aqui, e aborta se achar, num cliente, fornecedor ou lançamento do run,
 * uma nota que não seja deste registro. O spec grava o id assim que a nota existe; o teardown (outro processo) o lê. Arquivo em `.e2e-out/` da raiz
 * (fora do git), um id por linha. O Playwright carrega estes arquivos como CommonJS: __dirname.
 */
const ID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAIZ = path.resolve(__dirname, "../../../..");
const arquivoDoRun = (run: string) => path.join(RAIZ, ".e2e-out", `notas-${run}.ids`);

export function registrarNotaDoRun(id: string): void {
  const run = process.env.E2E_RUN_ID;
  if (!run) throw new Error("E2E_RUN_ID ausente: o globalSetup do Playwright não rodou");
  if (!ID_VALIDO.test(id)) throw new Error(`id de nota inválido: ${id}`);
  const arquivo = arquivoDoRun(run);
  mkdirSync(path.dirname(arquivo), { recursive: true });
  appendFileSync(arquivo, `${id.toLowerCase()}\n`);
}

/** Os ids registrados pela execução, sem repetir; vazio se nenhuma nota foi criada. */
export function lerNotasDoRun(run: string): string[] {
  const arquivo = arquivoDoRun(run);
  if (!existsSync(arquivo)) return [];
  const ids = readFileSync(arquivo, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  const invalido = ids.find((id) => !ID_VALIDO.test(id));
  if (invalido) throw new Error(`limpeza dos e2e: id de nota inválido no registro (${invalido})`);
  return [...new Set(ids)];
}
