import { Prisma } from "@prisma/client";

/**
 * A mesma sessão/RLS da leitura, numa única agregação: negócios por pipeline e etapa e, na mesma
 * consulta, o uso de cada etiqueta (negócios de qualquer situação que a levam), para a aba Etiquetas.
 */
export async function contarNegociosDosPipelines(tx: Prisma.TransactionClient, pipelineIds: readonly string[]) {
  const pipelines = new Map<string, number>();
  const stages = new Map<string, number>();
  const tags = new Map<string, number>();
  if (!pipelineIds.length) return { pipelines, stages, tags };
  const ids = () => Prisma.join(pipelineIds.map((id) => Prisma.sql`${id}::uuid`));
  const rows = await tx.$queryRaw<{ pipeline_id: string | null; stage_id: string | null; tag_id?: string | null; count: number }[]>(Prisma.sql`
    SELECT pipeline_id::text, stage_id::text, NULL::text AS tag_id, count(*)::int AS count FROM deals
    WHERE pipeline_id IN (${ids()})
    GROUP BY pipeline_id, stage_id
    UNION ALL
    SELECT NULL::text, NULL::text, dt.tag_id::text, count(*)::int FROM deal_tags dt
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
  }
  return { pipelines, stages, tags };
}
