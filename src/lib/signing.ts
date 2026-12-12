import crypto from "node:crypto";

export function signPayload(secret: string, timestamp: number, body: string): string {
    return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}