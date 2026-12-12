import type { FastifyInstance } from "fastify";
import crypto from "node:crypto";
import { z } from "zod";
import { config } from "../../config.js";
import { pool } from "../../db/pool.js";
import { encryptSecret } from "../../lib/crypto.js";

const encryptionKey = Buffer.from(config.ENCRYPTION_KEY, "base64");

const createEndpointSchema = z.object({
    url: z.string().max(2048).refine((value) => {
        try {
            const u = new URL(value);
            return u.protocol === "https:" && !u.username && !u.password;
        } catch {
            return false;
        }
    }),
});

export async function endpointRoutes(app: FastifyInstance) {
    app.post("/v1/endpoints", async (request, reply) => {
        const parsed = createEndpointSchema.safeParse(request.body);
        if (!parsed.success) {
            return reply.code(400).send({ error: "invalid_request", field: "url" });
        }
        const secret = `whsec_${crypto.randomBytes(32).toString("base64url")}`;
        const { rows } = await pool.query(
            `INSERT INTO endpoints (api_key_id, url, secret_encrypted)
                VALUES ($1, $2, $3) RETURNING id, url, created_at`,
            [request.apiKeyId, parsed.data.url, encryptSecret(secret, encryptionKey)],
        );
        return reply.code(201).send({ ...rows[0], secret }); // secret sirf yahin, ek baar
    });

    app.get("/v1/endpoints", async (request) => {
        const { rows } = await pool.query(
            `SELECT id, url, created_at, disabled_at FROM endpoints
                WHERE api_key_id = $1 ORDER BY created_at DESC LIMIT 100`,
            [request.apiKeyId],
        );
        return { endpoints: rows };
    });

    app.delete<{ Params: { id: string } }>("/v1/endpoints/:id", async (request, reply) => {
        if (!z.string().uuid().safeParse(request.params.id).success) {
            return reply.code(404).send({ error: "not_found" });
        }
        const { rows } = await pool.query(
            `UPDATE endpoints SET disabled_at = now()
                WHERE id = $1 AND api_key_id = $2 AND disabled_at IS NULL RETURNING id`,
            [request.params.id, request.apiKeyId],
        );
        if (rows.length === 0) return reply.code(404).send({ error: "not_found" });
        return reply.code(204).send();
    });
}