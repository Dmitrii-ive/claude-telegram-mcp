import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Config lives at the repo root as config.json (copy from config.example.json).
// Override with TELEGRAM_MCP_CONFIG=/abs/path/config.json if you prefer.
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CONFIG_PATH = process.env.TELEGRAM_MCP_CONFIG ?? join(ROOT, "config.json");

export interface Config {
  apiId: number;
  apiHash: string;
  /** Lowercased folder titles the server is allowed to expose. */
  allowedFolders: string[];
}

export function loadConfig(): Config {
  let raw: any;
  try {
    raw = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    throw new Error(
      `config.json not found at ${CONFIG_PATH}. Copy config.example.json -> config.json and fill in apiId/apiHash/allowedFolders.`,
    );
  }
  return {
    apiId: Number(raw.apiId),
    apiHash: String(raw.apiHash),
    allowedFolders: (raw.allowedFolders ?? []).map((s: string) =>
      String(s).trim().toLowerCase(),
    ),
  };
}
