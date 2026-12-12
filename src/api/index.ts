import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { buildServer } from "./server.js";

async function start() {
    const server = buildServer();

    const shutdown = async (signal: string) => {
        server.log.info({ signal }, "shutting down");
        await server.close(); // in-flight requests ko khatam hone do
        await pool.end();
        process.exit(0);
    };
    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));

    try {
        await server.listen({ port: config.PORT, host: "127.0.0.1" });
    } catch (err) {
        server.log.error({ err }, "failed to start server");
        process.exit(1);
    }
}

start();