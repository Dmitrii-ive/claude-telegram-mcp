import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { loadConfig } from "./config.js";
import { setSession } from "./keychain.js";

const cfg = loadConfig();
const rl = readline.createInterface({ input, output });
const ask = (q: string) => rl.question(q);

const client = new TelegramClient(new StringSession(""), cfg.apiId, cfg.apiHash, {
  connectionRetries: 5,
});
client.setLogLevel("none" as any);
await client.connect();

function describeType(t: any): string {
  const c = t?.className ?? "";
  if (c.includes("App")) return "в приложение Telegram (чат «Telegram»)";
  if (c.includes("Sms")) return "по SMS";
  if (c.includes("Call")) return "звонком (продиктуют код)";
  if (c.includes("MissedCall")) return "пропущенным звонком (код = последние цифры номера)";
  if (c.includes("Email")) return "на e-mail";
  return c || "неизвестно";
}

const fail = async (msg: string) => {
  console.error(`\n❌ ${msg}`);
  await client.disconnect();
  process.exit(1);
};

console.log("\n=== Вход в Telegram (твой личный аккаунт) ===\n");

const phone = (await ask("Телефон (в формате +79991234567): ")).trim();
console.log(`→ Принят номер: ${JSON.stringify(phone)}`);

let sent: any;
try {
  sent = await client.sendCode({ apiId: cfg.apiId, apiHash: cfg.apiHash }, phone);
} catch (e: any) {
  const msg = e?.errorMessage ?? e?.message ?? String(e);
  if (/FLOOD_WAIT_(\d+)/.test(msg)) {
    await fail(`Telegram просит подождать ~${RegExp.$1} сек перед новой попыткой (FLOOD_WAIT). Подожди и запусти заново.`);
  }
  await fail(`Не удалось запросить код: ${msg}`);
}

console.log(`\n📨 Код отправлен ${sent.isCodeViaApp ? "в приложение Telegram (чат «Telegram»)" : "по SMS"}.`);

let phoneCodeHash: string = sent.phoneCodeHash;

while (true) {
  const ans = (await ask("\nВведи код (или напиши 'sms' — переслать код по SMS): ")).trim();

  if (ans.toLowerCase() === "sms") {
    try {
      const r: any = await client.invoke(
        new Api.auth.ResendCode({ phoneNumber: phone, phoneCodeHash }),
      );
      phoneCodeHash = r.phoneCodeHash ?? phoneCodeHash;
      console.log(`\n📨 Повторно отправлено: ${describeType(r.type)}.`);
      if (r.nextType) console.log(`   (если и это не придёт — следующий способ: ${describeType(r.nextType)})`);
    } catch (e: any) {
      const msg = e?.errorMessage ?? e?.message ?? String(e);
      if (/FLOOD_WAIT_(\d+)/.test(msg)) {
        console.error(`\n⚠️  Повтор пока недоступен: подожди ~${RegExp.$1} сек.`);
      } else {
        console.error(`\n⚠️  Не удалось переслать: ${msg}`);
      }
    }
    continue;
  }

  if (!ans) continue;

  try {
    await client.invoke(
      new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash, phoneCode: ans }),
    );
    break; // success
  } catch (e: any) {
    const msg = e?.errorMessage ?? e?.message ?? String(e);
    if (/SESSION_PASSWORD_NEEDED/.test(msg)) {
      const password = (await ask("Пароль 2FA: ")).trim();
      await client.signInWithPassword(
        { apiId: cfg.apiId, apiHash: cfg.apiHash },
        { password: async () => password, onError: (err) => { console.error(err); return true; } },
      );
      break;
    }
    if (/PHONE_CODE_(INVALID|EMPTY)/.test(msg)) {
      console.error("⚠️  Код неверный — попробуй ещё раз (или 'sms').");
      continue;
    }
    if (/PHONE_CODE_EXPIRED/.test(msg)) {
      await fail("Код просрочен. Запусти 'bun run login' заново.");
    }
    await fail(`Ошибка входа: ${msg}`);
  }
}

const session = client.session.save() as unknown as string;
setSession(session);
console.log("\n✅ Готово. Session-строка сохранена в macOS Keychain (service: telegram-mcp).\n");

await client.disconnect();
rl.close();
process.exit(0);
