// Quick check after login: which of your Telegram folders the server sees,
// and how many chats resolve inside each. Output goes to stdout (human-run).
import { TelegramReadClient } from "./client.js";

const c = new TelegramReadClient();
try {
  const folders = await c.listFolders();
  console.log("\nРазрешённые папки и сколько чатов в них видно:\n");
  for (const f of folders) {
    console.log(`  ${f.folder.padEnd(16)} ${f.chats} чат(ов)`);
  }
  console.log(
    "\nЕсли папка показывает 0 — проверь, что её название в config.json совпадает с названием папки в Telegram.\n",
  );
} catch (e) {
  console.error("Ошибка:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await c.disconnect();
  process.exit(process.exitCode ?? 0);
}
