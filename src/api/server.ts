import Fastify, {FastifyError} from "fastify";
import { pool } from "../db/pool.js";
import { authHook } from "./middleware/auth.js";
import { endpointRoutes } from "./routes/endpoints.js";
import { eventRoutes } from "./routes/events.js";

export function buildServer() {
    const server = Fastify({
        bodyLimit: 256 * 1024, // 256 KB max request body
    });

    server.setErrorHandler((err: FastifyError, req, reply) => {
        const status = err.statusCode ?? 500;
        if (status >= 500) {
            req.log.error({ err }, "request failed");
            return reply.code(status).send({ error: "internal_error" });
        }
        return reply.code(status).send({ error: err.code ?? "bad_request", message: err.message });
    });

    server.register(async (app) => {
        app.addHook("onRequest", authHook);

        app.get("/v1/whoami", async (request) => ({
            apiKeyId: request.apiKeyId,
        }));
        app.register(endpointRoutes);
        app.register(eventRoutes);
    });

    server.get("/health", async (req, reply) => {
        try {
            await pool.query("SELECT 1");
            return { status: "ok" };
        } catch (err) {
            req.log.error({ err }, "health check: db unreachable");
            return reply.code(503).send({ status: "unavailable" });
        }
    });

    return server;
}