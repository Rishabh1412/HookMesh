import type { FastifyReply, FastifyRequest } from "fastify";
import { pool } from "../../db/pool.js";
import { hashApiKey } from "../../lib/apikey.js";

declare module "fastify" {
    interface FastifyRequest {
        apiKeyId?: string;
    }
}

export async function authHook(request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
        return reply.code(401).send({ error: "unauthorized" });
    }

    const key = header.slice("Bearer ".length).trim();
    if (key.length === 0 || key.length > 200) {
        return reply.code(401).send({ error: "unauthorized" });
    }

    const { rows } = await pool.query(
        "SELECT id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL",
        [hashApiKey(key)],
    );

    if (rows.length === 0) {
        return reply.code(401).send({ error: "unauthorized" });
    }

    request.apiKeyId = rows[0].id as string;
}