import crypto from "node:crypto";

const NONCE_LEN = 12;
const TAG_LEN = 16;

export function encryptSecret(plaintext: string, key: Buffer): Buffer {
    if (key.length !== 32) throw new Error("key must be 32 bytes");
    const nonce = crypto.randomBytes(NONCE_LEN);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([nonce, tag, ciphertext]);
}

export function decryptSecret(blob: Buffer, key: Buffer): string {
    if (key.length !== 32) throw new Error("key must be 32 bytes");
    if (blob.length < NONCE_LEN + TAG_LEN) throw new Error("blob too short");
    const nonce = blob.subarray(0, NONCE_LEN);
    const tag = blob.subarray(NONCE_LEN, NONCE_LEN + TAG_LEN);
    const ciphertext = blob.subarray(NONCE_LEN + TAG_LEN);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}