// Diagnostic: send ONE code request and dump Telegram's full raw response.
// Does NOT sign in. Usage: bun run src/probe.ts +79991234567
import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { loadConfig } from "./config.js";

const phone = process.argv[2];
if (!phone) {
  console.error("Usage: bun run src/probe.ts +79991234567");
  process.exit(1);
}

const cfg = loadConfig();
const client = new TelegramClient(new StringSession(""), cfg.apiId, cfg.apiHash, {
  connectionRetries: 3,
});
client.setLogLevel("none" as any);
await client.connect();
console.log("connected to DC:", (client as any).session?.dcId ?? "?");

try {
  const res: any = await client.invoke(
    new Api.auth.SendCode({
      phoneNumber: phone,
      apiId: cfg.apiId,
      apiHash: cfg.apiHash,
      settings: new Api.CodeSettings({}),
    }),
  );
  console.log("\n=== SendCode OK ===");
  console.log("class:        ", res.className);
  console.log("type:         ", res.type?.className, JSON.stringify(res.type ?? {}, null, 0));
  console.log("nextType:     ", res.nextType?.className ?? "(none)");
  console.log("timeout:      ", res.timeout ?? "(none)", "сек до повтора");
  console.log("phoneCodeHash:", res.phoneCodeHash ? "получен ✓" : "ПУСТО ✗");
} catch (e: any) {
  const msg = e?.errorMessage ?? e?.message ?? String(e);
  console.log("\n=== SendCode ERROR ===");
  console.log("error:", msg);
  if (/FLOOD_WAIT_(\d+)/.test(msg)) {
    const s = Number(RegExp.$1);
    console.log(`→ Анти-флуд: подожди ${s} сек (~${Math.ceil(s / 60)} мин / ${(s / 3600).toFixed(1)} ч).`);
  }
}

await client.disconnect();
process.exit(0);
