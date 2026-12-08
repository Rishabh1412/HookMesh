import { pool } from "./pool.js";

async function pingDatabase(){
    try{
        const result = await pool.query("SELECT current_user, current_database()");
        console.log(result.rows);
    }catch(err){
        console.error("Error pinging database:", err);
        process.exitCode = 1;
    }finally{
        await pool.end();
    }
}

pingDatabase();