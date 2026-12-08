import pg from "pg";
import { config } from "../config.js"

const { Pool } = pg;

export const pool = new Pool({
    connectionString: config.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
});

pool.on("error", (err)=>{
    console.error("Unexpected error on idle client", err);
});