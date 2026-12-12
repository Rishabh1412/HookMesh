import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { withTransaction } from "../db/tx.js";
import { decryptSecret } from "../lib/crypto.js";
import { signPayload } from "../lib/signing.js";
import fs from "node:fs";
import { Agent, request } from "undici";

const encryptionKey = Buffer.from(config.ENCRYPTION_KEY, "base64");
const dispatcher = config.DEV_CA_FILE
    ? new Agent({ connect: { ca: fs.readFileSync(config.DEV_CA_FILE) } })
    : undefined;
const MAX_ATTEMPTS = 5;
const RETRY_DELAY_SECONDS = 30; // placeholder, Step 12 mein backoff + jitter
let running = true;

type Job = { id: string; event_id: string; endpoint_id: string; attempt_count: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function claimOne(): Promise<Job | undefined> {
    const { rows } = await pool.query(
        `UPDATE deliveries
            SET status = 'in_flight', locked_until = now() + interval '60 seconds', updated_at = now()
            WHERE id = (
                SELECT id FROM deliveries
                WHERE status = 'pending' AND next_attempt_at <= now()
                ORDER BY next_attempt_at
                FOR UPDATE SKIP LOCKED
                LIMIT 1
            )
            RETURNING id, event_id, endpoint_id, attempt_count`,
    );
    return rows[0];
}

async function readSnippet(body: AsyncIterable<Buffer>): Promise<string> {
    let out = "";
    for await (const chunk of body) {
        out += chunk.toString("utf8");
        if (out.length >= 2048) break; // break pe stream band ho jaata hai
    }
    return out.slice(0, 2048);
}

async function processDelivery(job: Job) {
    const { rows } = await pool.query(
        `SELECT e.id AS event_id, e.type, e.payload, ep.url, ep.secret_encrypted
            FROM events e, endpoints ep WHERE e.id = $1 AND ep.id = $2`,
        [job.event_id, job.endpoint_id],
    );
    const row = rows[0];
    const secret = decryptSecret(row.secret_encrypted, encryptionKey);
    const body = JSON.stringify({ id: row.event_id, type: row.type, data: row.payload });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signPayload(secret, timestamp, body);

    const started = Date.now();
    let statusCode: number | null = null;
    let snippet: string | null = null;
    let error: string | null = null;
    try {
        const res = await request(row.url, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "hookmesh-event-id": row.event_id,
                "hookmesh-timestamp": String(timestamp),
                "hookmesh-signature": `v1=${signature}`,
            },
            body,
            headersTimeout: 10_000,
            bodyTimeout: 10_000,
            dispatcher,
        });
        statusCode = res.statusCode;
        snippet = await readSnippet(res.body);
    } catch (err) {
        error = (err as Error).message.slice(0, 500);
    }
    const durationMs = Date.now() - started;
    const ok = statusCode !== null && statusCode >= 200 && statusCode < 300;
    const attemptNumber = job.attempt_count + 1;

    await withTransaction(async (client) => {
        await client.query(
            `INSERT INTO attempts (delivery_id, attempt_number, duration_ms, status_code, error, response_snippet)
                VALUES ($1, $2, $3, $4, $5, $6)`,
            [job.id, attemptNumber, durationMs, statusCode, error, snippet],
        );
        if (ok) {
            await client.query(
                `UPDATE deliveries SET status = 'succeeded', attempt_count = $2,
                    locked_until = NULL, updated_at = now() WHERE id = $1`,
                [job.id, attemptNumber],
            );
        } else if (attemptNumber >= MAX_ATTEMPTS) {
            await client.query(
                `UPDATE deliveries SET status = 'dead', attempt_count = $2,
                    locked_until = NULL, updated_at = now() WHERE id = $1`,
                [job.id, attemptNumber],
            );
        } else {
            await client.query(
                `UPDATE deliveries SET status = 'pending', attempt_count = $2, locked_until = NULL,
                    next_attempt_at = now() + make_interval(secs => $3), updated_at = now() WHERE id = $1`,
                [job.id, attemptNumber, RETRY_DELAY_SECONDS],
            );
        }
    });
        console.log(
        `delivery ${job.id} attempt ${attemptNumber}: ${statusCode ?? "no response"} in ${durationMs}ms${error ? ` (${error})` : ""}`,
    );
}

async function main() {
    const stop = () => { running = false; };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);

    while (running) {
        try {
            const job = await claimOne();
            if (!job) { await sleep(500); continue; }
            await processDelivery(job);
        } catch (err) {
            console.error("worker error:", (err as Error).message);
            await sleep(1000);
        }
    }
    await pool.end();
}

main();