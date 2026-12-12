import crypto from "node:crypto";

export function hashApiKey(key: string): Buffer {
    return crypto.createHash("sha256").update(key).digest();
}

export function generateApiKey() {
    const randomPart = crypto.randomBytes(32).toString("base64url");
    const key = `hm_${randomPart}`;
    const prefix = key.slice(0, 8);
    const hash = hashApiKey(key);

    return { key, prefix, hash };
}