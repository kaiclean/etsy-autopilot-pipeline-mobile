// The signed-in dashboard prepends a shop-scoped connection at download time.
// Treat the downloaded copy as a password. Never commit it or send it to anyone.
import { setTimeout as sleep } from "node:timers/promises";

const local = "http://127.0.0.1:11434/api/";
async function ollama(endpoint, body, signal = AbortSignal.timeout(8000)) {
  const response = await fetch(local + endpoint, {
    redirect: "error",
    signal,
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("ollama");
  return response.json();
}

async function selectModel() {
  const { models } = await ollama("tags");
  const requested = process.env.OLLAMA_LOCAL_VISION_MODEL;
  for (const { name: model, digest: version, size } of models.sort((a, b) => a.size - b.size)) {
    if (/cloud/i.test(model) || !version || !(size > 0) || (requested ? model !== requested : size > 6 * 1024 ** 3))
      continue;
    const info = await ollama("show", { model });
    if (info.capabilities?.includes("vision") && !info.remote_model && !info.remote_host) return { model, version };
  }
  throw new Error("model");
}

async function send(payload) {
  const response = await fetch(connection.origin + "/api/scanner/mac", {
    method: "POST",
    signal: AbortSignal.timeout(45000),
    redirect: "error",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + connection.token },
    body: JSON.stringify(payload),
  });
  if (response.status === 401) throw new Error("expired");
  if (!response.ok) throw new Error("dashboard");
  return response.json();
}
async function processJob(job, model) {
  const { id, revision, notes, language, instructions, schema, photos } = job;
  const signal = AbortSignal.timeout(165000);
  for (const repair of [false, true]) {
    let result;
    try {
      const response = await ollama(
        "chat",
        {
          model,
          stream: false,
          think: false,
          format: schema,
          options: { temperature: 0, num_predict: 2400, num_ctx: 8192 },
          messages: [
            {
              role: "system",
              content:
                instructions +
                JSON.stringify(schema) +
                " Language: " +
                (language === "de" ? "German" : "English") +
                (repair ? " Correct schema errors and remove unsupported claims." : ""),
            },
            { role: "user", content: JSON.stringify({ sellerNotes: notes }), images: photos },
          ],
        },
        signal,
      );
      if (typeof response.message?.content !== "string") throw new Error("ollama");
      try {
        result = JSON.parse(response.message.content);
      } catch {
        result = null;
      }
    } catch {
      return send({ action: "fail", id, revision, reason: signal.aborted ? "timeout" : "unavailable" });
    }
    const reply = await send({ action: "finish", id, revision, result, repair });
    if (!reply.repair) return reply;
  }
}
async function main() {
  if (typeof connection === "undefined" || new URL(connection.origin).protocol !== "https:") {
    console.error("Download this file from Scan Product on your signed-in dashboard.");
    process.exitCode = 1;
    return;
  }
  let connected = false;
  do {
    try {
      const engine = await selectModel();
      const { job } = await send({ action: "claim", ...engine });
      if (!connected) console.info("Connected. Local vision model", engine.model);
      connected = true;
      if (job) {
        const reply = await processJob(job, engine.model);
        console.info(reply?.saved ? "Draft ready for review." : "Check scan history for details.");
      }
      if (process.argv.includes("--once")) return;
      await sleep(job ? 1000 : 30000);
    } catch (error) {
      connected = false;
      if (error.message === "expired") {
        console.error("Access expired or revoked. Download a new worker from Scan Product.");
        process.exitCode = 1;
        return;
      }
      console.error(
        error.message === "dashboard"
          ? "Check dashboard and shop pause settings. Retrying in 30s."
          : "Open Ollama and install a compact local vision model. Retrying in 30s.",
      );
      if (process.argv.includes("--once")) {
        process.exitCode = 1;
        return;
      }
      await sleep(30000);
    }
  } while (true);
}
await main();
