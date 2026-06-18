---
name: telegram-personal-mcp
description: Set up and operate a local, read-only, folder-scoped Telegram userbot MCP server (GramJS) so an AI agent can read the user's PERSONAL Telegram chats and pull out tasks/leads — with no ability to send. Use when the user wants to "connect my personal Telegram", "let you read my Telegram DMs/chats", "extract tasks from my Telegram conversations with clients", or build a private Telegram reader for an agent. Covers QR-code login (the reliable workaround when login codes never arrive), macOS Keychain secret storage, and a folder allowlist as the privacy boundary. Read-only by design — there are no send/edit/delete tools.
---

# Personal Telegram MCP (read-only, folder-scoped)

Build and run a local MCP server that lets an agent read the user's **personal**
Telegram chats — scoped to an allowlist of Telegram folders, read-only.

## When to use

Trigger when someone wants an agent to **see their own Telegram conversations**
(e.g. with clients/leads) to summarize them or extract tasks. Phrases: "connect
my Telegram", "read my DMs", "pull tasks from my Telegram chats".

**Bot vs userbot — establish this first.** A Telegram *bot* (Bot API token) can
only see messages sent *to the bot*; it can NOT read personal DMs. Reading
personal chats requires a *userbot*: logging in as the user via MTProto
(`api_id`/`api_hash` from my.telegram.org). This skill builds the userbot.

**Set expectations honestly:**
- The session string grants **full account access** — treat it like a password.
- Automating a personal account is a **grey area** under Telegram ToS; risk is
  low for read-only use, not zero.

## Design (apply these — they're the whole point)

1. **Read-only.** Implement only read tools. Do not add any send/edit/delete
   tool, even "for convenience". This is the safety guarantee.
2. **Folder allowlist = privacy boundary.** The user puts the chats they're
   willing to share into Telegram folders (e.g. "Clients", "Leads"). The server
   reads the configured folders, builds a set of allowed chats, and **every tool
   refuses any chat outside that set.** Everything else (family, personal) is
   physically unreachable.
3. **Secrets local only.** `api_id`/`api_hash` in a gitignored `config.json`;
   the session string in the **OS keychain**, never on disk or in git.
4. **Single-user.** Register the MCP server in the client's **user scope**, run
   it locally. "Only I have access" then follows from the architecture.

## Build steps

This repo IS a working reference implementation (Node/TS + GramJS + Bun + MCP
TypeScript SDK). To stand it up for a user:

1. **Get credentials.** Have the user create an app at <https://my.telegram.org>
   → API development tools → copy `api_id` (number) and `api_hash` (string).
2. **Install & configure.** `bun install`; `cp config.example.json config.json`;
   fill in `apiId`, `apiHash`, and `allowedFolders` (exact Telegram folder
   titles, case-insensitive).
3. **Log in — use QR.** Run `bun run qr`. It prints a QR in the terminal; the
   user scans it from their phone: **Telegram → Settings → Devices → Link
   Desktop Device**. If 2FA is set, the script prompts for the password. On
   success the session string is saved to the Keychain.
4. **Verify scope.** `bun run folders` lists each allowed folder and how many
   chats resolved. A folder showing 0 = name mismatch with Telegram.
5. **Register the MCP server** in the user's client, user scope, e.g.:
   `claude mcp add telegram -s user -- bun run "$(pwd)/src/server.ts"`.
   Restart the client so the tools load.

## The login gotcha (the single most important lesson)

Phone+code login (`bun run login`) **frequently fails silently**: GramJS
`SendCode` succeeds and reports `SentCodeTypeApp` ("code sent to app"), but
Telegram never delivers the code, and `nextType` is null (no SMS fallback).
This is Telegram throttling third-party API logins, common with a fresh
`api_id`. Symptoms: "code doesn't arrive in app or by SMS", not a `FLOOD_WAIT`.

**Fix: use QR login (`bun run qr`).** It's approved from an already-authorized
device, so no code delivery is required. Reach for QR first; treat phone+code as
the fallback. (`bun run probe +NUMBER` dumps the raw `SendCode` response —
`type`, `nextType`, `timeout` — to confirm what Telegram is actually doing.)

Other gotchas:
- **`FLOOD_WAIT_N`**: too many login attempts; wait N seconds, don't spam.
- **Folder shows 0 chats**: folder title in config ≠ Telegram (typo/emoji/extra
  word). List actual titles via `messages.GetDialogFilters` and fix config.
- **`CHANNEL_PRIVATE`** when resolving a folder peer: a channel the user left;
  skip it, harmless.
- **stdio MCP hygiene**: set the GramJS log level to none and send all logs to
  stderr — stdout is the JSON-RPC stream.

## Tools to implement (read-only)

- `tg_list_folders` — allowed folders + chat counts
- `tg_list_chats(folder?)` — chats inside allowed folders
- `tg_read_chat(chat, limit)` — recent messages from one allowed chat
- `tg_search(query, chat?, folder?, limit)` — search within allowed chats only

Resolve every user-supplied chat reference against the allowlist (match by id /
username / exact title); never call `getEntity` on arbitrary input — that's how
a chat outside the allowed folders could leak in.

## After it's connected

Reading chats is the agent's job in conversation: read → propose tasks. Don't
auto-create tasks in external systems without the user's confirmation.

See `README.md` for exact commands and file layout.
