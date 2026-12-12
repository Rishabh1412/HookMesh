import { pool } from "./pool.js";
import { generateApiKey } from "../lib/apikey.js";

async function createApiKey() {
    const name = process.argv[2];

    if (!name) {
        console.error("Usage: npx tsx --env-file=.env src/db/create-api-key.ts <name>");
        process.exit(1);
    }

    const { key, prefix, hash } = generateApiKey();

    try {
        const result = await pool.query(
            `INSERT INTO api_keys (name, key_prefix, key_hash)
            VALUES ($1, $2, $3)
            RETURNING id, name, key_prefix, created_at`,
            [name, prefix, hash]
        );

        console.log("API key created:", result.rows[0]);
        console.log("Save this key now (it will not be shown again):");
        console.log(key);
    } catch (err) {
        console.error("Failed to create API key:", err);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

createApiKey();