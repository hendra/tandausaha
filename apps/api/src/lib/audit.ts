import { query, type DbClient } from "../db/pool.js";

export async function audit(
  params: {
    actorUserId?: string | null;
    workspaceId?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
  },
  client: DbClient = undefined as unknown as DbClient,
): Promise<void> {
  const db = client ?? (await import("../db/pool.js")).pool;
  await (db as DbClient).query(
    `INSERT INTO audit_logs (actor_user_id, workspace_id, action, entity_type, entity_id, metadata)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      params.actorUserId ?? null,
      params.workspaceId ?? null,
      params.action,
      params.entityType,
      params.entityId ?? null,
      JSON.stringify(params.metadata ?? {}),
    ],
  );
}
