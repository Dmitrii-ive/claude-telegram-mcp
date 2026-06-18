import { execFileSync } from "node:child_process";

// The session string grants FULL access to the Telegram account, so it lives
// in the macOS Keychain — never in a file, never in git.
const SERVICE = "telegram-mcp";
const ACCOUNT = "session";

export function getSession(): string {
  try {
    const out = execFileSync(
      "security",
      ["find-generic-password", "-s", SERVICE, "-a", ACCOUNT, "-w"],
      { encoding: "utf8" },
    );
    return out.trim();
  } catch {
    return "";
  }
}

export function setSession(value: string): void {
  // -U updates the entry if it already exists.
  execFileSync("security", [
    "add-generic-password",
    "-U",
    "-s", SERVICE,
    "-a", ACCOUNT,
    "-w", value,
  ]);
}
