import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { TelegramReadClient } from "./client.js";

const tg = new TelegramReadClient();

const server = new McpServer({
  name: "telegram-mcp-server",
  version: "1.0.0",
});

const READONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: data as Record<string, unknown>,
});

const fail = (e: unknown) => ({
  content: [{ type: "text" as const, text: `Error: ${(e as Error).message ?? String(e)}` }],
  isError: true,
});

server.registerTool(
  "tg_list_folders",
  {
    title: "List allowed Telegram folders",
    description:
      "List the Telegram folders this server is allowed to read, with the number of chats resolved in each. Access is limited to these folders only.",
    inputSchema: {},
    annotations: READONLY,
  },
  async () => {
    try {
      return ok({ folders: await tg.listFolders() });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "tg_list_chats",
  {
    title: "List chats in allowed folders",
    description:
      "List chats (DMs, groups, channels) inside the allowed Telegram folders. Optionally filter to one folder by its title. Returns id, title, username, type and folder for each chat.",
    inputSchema: {
      folder: z
        .string()
        .optional()
        .describe("Folder title to filter by (e.g. 'dashly'). Omit for all allowed folders."),
    },
    annotations: READONLY,
  },
  async ({ folder }) => {
    try {
      return ok({ chats: await tg.listChats(folder) });
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "tg_read_chat",
  {
    title: "Read recent messages from a chat",
    description:
      "Read the most recent messages from one chat that lives in an allowed folder. The chat is identified by username (@name), numeric id, or exact title. Returns messages oldest→newest with sender, timestamp and text. Refuses any chat outside the allowed folders.",
    inputSchema: {
      chat: z
        .string()
        .min(1)
        .describe("Chat reference: @username, numeric id, or exact title — must be in an allowed folder."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .default(50)
        .describe("How many recent messages to fetch (1–200)."),
    },
    annotations: READONLY,
  },
  async ({ chat, limit }) => {
    try {
      return ok(await tg.readChat(chat, limit));
    } catch (e) {
      return fail(e);
    }
  },
);

server.registerTool(
  "tg_search",
  {
    title: "Search messages in allowed chats",
    description:
      "Full-text search for messages across allowed chats. Scope it to one chat, one folder, or (default) all allowed folders. Returns matching messages newest-first, each with its chat and sender. Never searches chats outside the allowed folders.",
    inputSchema: {
      query: z.string().min(1).describe("Text to search for."),
      chat: z
        .string()
        .optional()
        .describe("Restrict to a single chat (@username, id, or exact title)."),
      folder: z
        .string()
        .optional()
        .describe("Restrict to one folder by title. Ignored if 'chat' is set."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(30)
        .describe("Max total matches to return (1–100)."),
    },
    annotations: READONLY,
  },
  async ({ query, chat, folder, limit }) => {
    try {
      return ok({ results: await tg.search(query, { chat, folder, limit }) });
    } catch (e) {
      return fail(e);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[tg-mcp] server ready (read-only, folder-scoped)");
