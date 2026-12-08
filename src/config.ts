import {z} from "zod";

// 1. Schema: env mein kaun si variable kaisi honi chahiye
const envSchema = z.object({
    DATABASE_URL: z.string().url(),
});

// 2. process.env ko safeParse karo
const parsedEnv = envSchema.safeParse(process.env);
// 3. success na ho to: sirf variable ke NAAM print karo (value nahi), phir process.exit(1)
if(!parsedEnv.success){
    const invalidVars = parsedEnv.error.issues.map((issue) => issue.path.join("."));
    console.error(`Invalid environment variables: ${invalidVars.join(", ")}`);
    process.exit(1);
}
// 4. success ho to typed config export karo
export const config = parsedEnv.data;
