import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTransaction } from "../../db/tx.js";

const bodySchema = z.object({
    type: z.string().min(1).max(128),
    payload: z.record(z.string(), z.unknown()),
});
const idempotencyKeySchema = z.string().min(1).max(255);

export async function eventRoutes(app: FastifyInstance) {
    app.post("/v1/events", async (request, reply) => {
        const body = bodySchema.safeParse(request.body);
        const idemKey = idempotencyKeySchema.safeParse(request.headers["idempotency-key"]);
        if (!body.success || !idemKey.success) {
            return reply.code(400).send({ error: "invalid_request" });
        }
        const { type, payload } = body.data;
        const payloadJson = JSON.stringify(payload);

        const result = await withTransaction(async (client) => {
            const inserted = await client.query(
                `INSERT INTO events (api_key_id, type, payload, idempotency_key)
                 VALUES ($1, $2, $3::jsonb, $4)
                 ON CONFLICT (api_key_id, idempotency_key) DO NOTHING
                 RETURNING id`,
                [request.apiKeyId, type, payloadJson, idemKey.data],
            );

            if (inserted.rows.length === 0) {
                const existing = await client.query(
                    `SELECT id, (type = $2 AND payload = $3::jsonb) AS same
                     FROM events WHERE api_key_id = $1 AND idempotency_key = $4`,
                    [request.apiKeyId, type, payloadJson, idemKey.data],
                );
                return { kind: "duplicate" as const, ...existing.rows[0] };
            }

            const eventId = inserted.rows[0].id as string;
            const fanout = await client.query(
                `INSERT INTO deliveries (event_id, endpoint_id)
                    SELECT $1, id FROM endpoints
                    WHERE api_key_id = $2 AND disabled_at IS NULL`,
                [eventId, request.apiKeyId],
            );
            return { kind: "created" as const, id: eventId, deliveries: fanout.rowCount ?? 0 };
        });

        if (result.kind === "duplicate") {
            if (!result.same) return reply.code(409).send({ error: "idempotency_key_reused" });
            return reply.code(200).send({ id: result.id, duplicate: true });
        }
        return reply.code(202).send({ id: result.id, deliveries: result.deliveries });
    });
}