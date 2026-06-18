import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import qrcode from "qrcode-terminal";
import { loadConfig } from "./config.js";
import { setSession } from "./keychain.js";

const cfg = loadConfig();
const rl = readline.createInterface({ input, output });

const client = new TelegramClient(new StringSession(""), cfg.apiId, cfg.apiHash, {
  connectionRetries: 5,
});
client.setLogLevel("none" as any);
await client.connect();

console.log("\n=== Вход по QR-коду (без SMS/кода) ===\n");
console.log("На ТЕЛЕФОНЕ открой Telegram →");
console.log("  Настройки → Устройства → «Подключить устройство»");
console.log("  (Settings → Devices → Link Desktop Device)");
console.log("и наведи камеру на QR-код ниже.\n");

let shown = 0;
await client.signInUserWithQrCode(
  { apiId: cfg.apiId, apiHash: cfg.apiHash },
  {
    qrCode: async (code) => {
      const token = Buffer.from(code.token).toString("base64url");
      const url = `tg://login?token=${token}`;
      shown += 1;
      console.log(shown === 1 ? "" : "\n(QR обновился — сканируй актуальный, верхний устаревает)\n");
      qrcode.generate(url, { small: true });
    },
    password: async (hint) => {
      if (hint) console.log(`Подсказка к паролю: ${hint}`);
      return (await rl.question("\nПароль 2FA: ")).trim();
    },
    onError: async (err: Error) => {
      console.error("Ошибка:", err?.message ?? err);
      return false; // keep trying / let the flow continue
    },
  },
);

const session = client.session.save() as unknown as string;
setSession(session);
console.log("\n✅ Готово! Вход выполнен, session-строка сохранена в macOS Keychain (service: telegram-mcp).\n");

await client.disconnect();
rl.close();
process.exit(0);
