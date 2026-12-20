import { Prisma } from "@prisma/client";

/** A mesma sessão/RLS da leitura; uma agregação para pipelines e etapas e outra para as etiquetas. */
export async function contarNegociosDosPipelines(tx: Prisma.TransactionClient, pipelineIds: readonly string[]) {
  const pipelines = new Map<string, number>();
  const stages = new Map<string, number>();
  const tags = new Map<string, number>();
  if (!pipelineIds.length) return { pipelines, stages, tags };
  const rows = await tx.$queryRaw<{ pipeline_id: string; stage_id: string; count: number }[]>(Prisma.sql`
    SELECT pipeline_id, stage_id, count(*)::int AS count FROM deals
    WHERE pipeline_id IN (${Prisma.join(pipelineIds.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY pipeline_id, stage_id`);
  for (const row of rows) {
    pipelines.set(row.pipeline_id, (pipelines.get(row.pipeline_id) ?? 0) + row.count);
    stages.set(row.stage_id, row.count);
  }
  // Uso de cada etiqueta (negócios de qualquer situação que a levam), para a aba Etiquetas da configuração.
  const usos = await tx.$queryRaw<{ tag_id: string; count: number }[]>(Prisma.sql`
    SELECT dt.tag_id, count(*)::int AS count FROM deal_tags dt
    JOIN deals d ON d.id = dt.deal_id
    WHERE d.pipeline_id IN (${Prisma.join(pipelineIds.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY dt.tag_id`);
  for (const uso of usos) tags.set(uso.tag_id, uso.count);
  return { pipelines, stages, tags };
}
