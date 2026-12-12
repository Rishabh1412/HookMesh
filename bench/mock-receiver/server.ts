import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs";

const PORT = Number(process.env.MOCK_PORT ?? 4443);
const SECRET = process.env.MOCK_SECRET; // whsec_..., na ho to signature check skip

const received = new Map<string, number>(); // event-id -> kitni baar pahuncha
let signatureFailures = 0;

function verify(timestamp: string, signature: string, body: string): boolean {
    if (!SECRET) return true;
    const age = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (!Number.isFinite(age) || age > 300) return false; // purana request = replay
    const expected = "v1=" + crypto.createHmac("sha256", SECRET)
        .update(`${timestamp}.${body}`).digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

https.createServer(
    { key: fs.readFileSync("bench/tmp/key.pem"), cert: fs.readFileSync("bench/tmp/cert.pem") },
    (req, res) => {
        const url = new URL(req.url ?? "/", "https://127.0.0.1");

        if (req.method === "GET" && url.pathname === "/stats") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({
                uniqueEvents: received.size,
                totalArrivals: [...received.values()].reduce((s, n) => s + n, 0),
                signatureFailures,
                duplicates: [...received.values()].filter((n) => n > 1).length,
            }));
            return;
        }

        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", async () => {
            const body = Buffer.concat(chunks).toString("utf8");
            const valid = verify(
                String(req.headers["hookmesh-timestamp"]),
                String(req.headers["hookmesh-signature"]),
                body,
            );
            if (!valid) { signatureFailures++; res.writeHead(401).end(); return; }

            const id = String(req.headers["hookmesh-event-id"]);
            received.set(id, (received.get(id) ?? 0) + 1);

            switch (url.pathname) {
                case "/fail":  res.writeHead(500).end(); break;   // hamesha 500
                case "/hang":  break;                              // kabhi jawab nahi (timeout test)
                case "/slow":  await sleep(Number(url.searchParams.get("ms") ?? 3000)); res.writeHead(200).end(); break;
                case "/flaky": res.writeHead(Math.random() < Number(url.searchParams.get("p") ?? 0.3) ? 500 : 200).end(); break;
                default:       res.writeHead(200).end();           // /ok
            }
        });
    },
).listen(PORT, "127.0.0.1", () => console.log(`mock receiver on https://127.0.0.1:${PORT}`));