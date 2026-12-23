import { Prisma } from "@prisma/client";

/**
 * A mesma sessão/RLS da leitura, numa única agregação: negócios por pipeline e etapa e, na mesma
 * consulta, o uso de cada etiqueta (negócios de qualquer situação que a levam), para a aba Etiquetas, e a
 * soma dos valores dos negócios ABERTOS e fora do arquivo de cada pipeline (cabeçalho "em aberto"). As
 * contagens seguem sem filtro de situação: só a soma do valor olha o status.
 */
export async function contarNegociosDosPipelines(tx: Prisma.TransactionClient, pipelineIds: readonly string[]) {
  const pipelines = new Map<string, number>();
  const stages = new Map<string, number>();
  const tags = new Map<string, number>();
  const valorEmAberto = new Map<string, Prisma.Decimal>();
  if (!pipelineIds.length) return { pipelines, stages, tags, valorEmAberto: new Map<string, string>() };
  const ids = () => Prisma.join(pipelineIds.map((id) => Prisma.sql`${id}::uuid`));
  const rows = await tx.$queryRaw<{ pipeline_id: string | null; stage_id: string | null; tag_id?: string | null; count: number; open_value?: string | null }[]>(Prisma.sql`
    SELECT pipeline_id::text, stage_id::text, NULL::text AS tag_id, count(*)::int AS count,
      coalesce(sum(value) FILTER (WHERE status = 'open' AND archived_at IS NULL), 0)::text AS open_value FROM deals
    WHERE pipeline_id IN (${ids()})
    GROUP BY pipeline_id, stage_id
    UNION ALL
    SELECT NULL::text, NULL::text, dt.tag_id::text, count(*)::int, NULL::text FROM deal_tags dt
    JOIN deals d ON d.id = dt.deal_id
    WHERE d.pipeline_id IN (${ids()})
    GROUP BY dt.tag_id`);
  for (const row of rows) {
    if (row.tag_id) {
      tags.set(row.tag_id, row.count);
      continue;
    }
    if (!row.pipeline_id || !row.stage_id) continue;
    pipelines.set(row.pipeline_id, (pipelines.get(row.pipeline_id) ?? 0) + row.count);
    stages.set(row.stage_id, row.count);
    valorEmAberto.set(row.pipeline_id, (valorEmAberto.get(row.pipeline_id) ?? new Prisma.Decimal(0)).plus(row.open_value ?? 0));
  }
  return { pipelines, stages, tags, valorEmAberto: new Map([...valorEmAberto].map(([id, valor]) => [id, valor.toFixed(2)])) };
}
