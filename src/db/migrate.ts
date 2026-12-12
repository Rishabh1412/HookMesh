import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "./pool.js";

const migrationsDir = path.join(import.meta.dirname, "../../migrations");

async function migrate() {
    const client = await pool.connect(); // ek hi client, poore kaam ke liye
    try {
        // STEP A: Create schema_migrations table if it doesn't exist
        await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
        );
    `);

        // STEP B: Read .sql files from migrations/ and sort by name
        const files = (await readdir(migrationsDir))
            .filter((file) => file.endsWith(".sql"))
            .sort();

        // STEP C: Apply each pending migration inside its own transaction
        for (const filename of files) {
            const { rowCount } = await client.query(
                "SELECT 1 FROM schema_migrations WHERE filename = $1",
                [filename],
            );

            if (rowCount && rowCount > 0) {
                console.log(`Skipping already applied: ${filename}`);
                continue;
            }

            const filePath = path.join(migrationsDir, filename);
            const sql = await readFile(filePath, "utf8");

            try {
                await client.query("BEGIN");
                await client.query(sql);
                await client.query(
                    "INSERT INTO schema_migrations (filename) VALUES ($1)",
                    [filename],
                );
                await client.query("COMMIT");
                console.log(`Applied: ${filename}`);
            } catch (err) {
                await client.query("ROLLBACK");
                console.error(`Failed on ${filename}:`, err);
                process.exitCode = 1;
                break; // stop immediately; finally block will still clean up
            }
        }
    } finally {
        client.release();
        await pool.end();
    }
}

migrate().catch((err) => {
    console.error("Migration runner crashed:", err);
    process.exitCode = 1;
});
