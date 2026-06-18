import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { loadConfig, type Config } from "./config.js";
import { getSession } from "./keychain.js";

// All diagnostic output MUST go to stderr — stdout is reserved for the
// MCP stdio JSON-RPC stream.
const log = (...a: unknown[]) => console.error("[tg-mcp]", ...a);

export interface ChatInfo {
  /** Stable key: "<className>:<id>" — used for the allowlist set. */
  key: string;
  id: string;
  title: string;
  username: string | null;
  type: "user" | "group" | "channel";
  folder: string;
}

export interface MessageInfo {
  id: number;
  date: string; // ISO
  fromMe: boolean;
  sender: string;
  text: string;
}

const filterTitle = (f: any): string => {
  const t = f?.title;
  if (!t) return "";
  if (typeof t === "string") return t;
  return t.text ?? ""; // newer layers wrap title in TextWithEntities
};

const entityKey = (ent: any): string => `${ent.className}:${ent.id?.toString()}`;

function entityType(ent: any): ChatInfo["type"] {
  if (ent.className === "User") return "user";
  if (ent.className === "Channel") return ent.megagroup ? "group" : "channel";
  return "group"; // Chat
}

function entityTitle(ent: any): string {
  if (ent.className === "User") {
    return [ent.firstName, ent.lastName].filter(Boolean).join(" ") ||
      ent.username || `user ${ent.id}`;
  }
  return ent.title ?? `chat ${ent.id}`;
}

export class TelegramReadClient {
  private client: TelegramClient | null = null;
  private cfg: Config;
  private allowed = new Map<string, { info: ChatInfo; entity: any }>();
  private allowedAt = 0;
  private static TTL_MS = 60_000;

  constructor() {
    this.cfg = loadConfig();
  }

  private async connect(): Promise<TelegramClient> {
    if (this.client) return this.client;
    const session = getSession();
    if (!session) {
      throw new Error(
        "Не залогинен. Запусти `bun run login` в ~/.telegram-mcp и пройди вход (телефон + код + 2FA).",
      );
    }
    const client = new TelegramClient(
      new StringSession(session),
      this.cfg.apiId,
      this.cfg.apiHash,
      { connectionRetries: 5 },
    );
    client.setLogLevel("none" as any); // keep stdout clean
    await client.connect();
    this.client = client;
    return client;
  }

  /** (Re)build the allowlist from the configured Telegram folders. */
  private async refreshAllowed(force = false): Promise<void> {
    if (!force && Date.now() - this.allowedAt < TelegramReadClient.TTL_MS) return;
    const client = await this.connect();
    const allow = new Set(this.cfg.allowedFolders);

    const res: any = await client.invoke(new Api.messages.GetDialogFilters());
    const filters: any[] = res.filters ?? res ?? [];

    const next = new Map<string, { info: ChatInfo; entity: any }>();
    for (const f of filters) {
      const title = filterTitle(f);
      if (!allow.has(title.toLowerCase())) continue;
      const peers = [...(f.pinnedPeers ?? []), ...(f.includePeers ?? [])];
      for (const p of peers) {
        try {
          const ent: any = await client.getEntity(p);
          const key = entityKey(ent);
          if (next.has(key)) continue;
          next.set(key, {
            entity: ent,
            info: {
              key,
              id: ent.id?.toString(),
              title: entityTitle(ent),
              username: ent.username ?? null,
              type: entityType(ent),
              folder: title,
            },
          });
        } catch (e) {
          log("skip peer (resolve failed):", String(e));
        }
      }
    }
    this.allowed = next;
    this.allowedAt = Date.now();
  }

  async listFolders(): Promise<{ folder: string; chats: number }[]> {
    await this.refreshAllowed(true);
    const counts = new Map<string, number>();
    for (const { info } of this.allowed.values()) {
      counts.set(info.folder, (counts.get(info.folder) ?? 0) + 1);
    }
    // include configured folders that resolved to zero chats too
    for (const f of this.cfg.allowedFolders) {
      const match = [...counts.keys()].find((k) => k.toLowerCase() === f);
      if (!match) counts.set(f, 0);
    }
    return [...counts.entries()]
      .map(([folder, chats]) => ({ folder, chats }))
      .sort((a, b) => a.folder.localeCompare(b.folder));
  }

  async listChats(folder?: string): Promise<ChatInfo[]> {
    await this.refreshAllowed();
    const want = folder?.trim().toLowerCase();
    return [...this.allowed.values()]
      .map((v) => v.info)
      .filter((c) => !want || c.folder.toLowerCase() === want)
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /**
   * Resolve a user-supplied chat reference to an ALLOWED entity, or throw.
   * Matching is done strictly against the allowlist — we never call getEntity
   * on arbitrary input, so a chat outside the allowed folders can't be reached.
   */
  private async resolveAllowed(ref: string): Promise<{ info: ChatInfo; entity: any }> {
    await this.refreshAllowed();
    const r = ref.trim();
    const rLower = r.toLowerCase();
    const at = rLower.replace(/^@/, "");
    const hit = [...this.allowed.values()].find(({ info }) =>
      info.id === r ||
      info.key === r ||
      (info.username && info.username.toLowerCase() === at) ||
      info.title.toLowerCase() === rLower
    );
    if (!hit) {
      throw new Error(
        `Чат "${ref}" не найден среди разрешённых папок (${this.cfg.allowedFolders.join(", ")}). ` +
        `Доступ только к чатам в этих папках.`,
      );
    }
    return hit;
  }

  private async toMessages(client: TelegramClient, msgs: any[]): Promise<MessageInfo[]> {
    const out: MessageInfo[] = [];
    for (const m of msgs) {
      if (!m || m.className === "MessageService") continue;
      let sender = m.out ? "me" : "";
      if (!m.out) {
        try {
          const s: any = await m.getSender();
          sender = s
            ? ([s.firstName, s.lastName].filter(Boolean).join(" ") || s.username || s.id?.toString() || "?")
            : "?";
        } catch {
          sender = "?";
        }
      }
      out.push({
        id: m.id,
        date: new Date((m.date ?? 0) * 1000).toISOString(),
        fromMe: !!m.out,
        sender,
        text: m.message ?? (m.media ? "[media]" : ""),
      });
    }
    return out;
  }

  async readChat(ref: string, limit: number): Promise<{ chat: ChatInfo; messages: MessageInfo[] }> {
    const { info, entity } = await this.resolveAllowed(ref);
    const client = await this.connect();
    const msgs = await client.getMessages(entity, { limit });
    return { chat: info, messages: (await this.toMessages(client, msgs)).reverse() };
  }

  async search(
    query: string,
    opts: { chat?: string; folder?: string; limit: number },
  ): Promise<{ chat: ChatInfo; message: MessageInfo }[]> {
    const client = await this.connect();
    let targets: { info: ChatInfo; entity: any }[];
    if (opts.chat) {
      targets = [await this.resolveAllowed(opts.chat)];
    } else {
      await this.refreshAllowed();
      const want = opts.folder?.trim().toLowerCase();
      targets = [...this.allowed.values()].filter(
        (v) => !want || v.info.folder.toLowerCase() === want,
      );
    }

    const results: { chat: ChatInfo; message: MessageInfo }[] = [];
    const perChat = Math.max(3, Math.ceil(opts.limit / Math.max(1, targets.length)));
    for (const { info, entity } of targets) {
      if (results.length >= opts.limit) break;
      try {
        const msgs = await client.getMessages(entity, { search: query, limit: perChat });
        for (const m of await this.toMessages(client, msgs)) {
          results.push({ chat: info, message: m });
        }
      } catch (e) {
        log("search failed in", info.title, String(e));
      }
    }
    results.sort((a, b) => b.message.date.localeCompare(a.message.date));
    return results.slice(0, opts.limit);
  }

  async disconnect(): Promise<void> {
    if (this.client) await this.client.disconnect();
  }
}
