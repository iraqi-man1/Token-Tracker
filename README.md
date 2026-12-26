# TokenTrack

A local-first tracker for AI coding token usage across Claude Code, Codex, Gemini CLI and Antigravity.

**Status:** the log parsers are done. The database, API and dashboard are not built yet.

## Start

Needs Node 22.15 or newer.

```bash
npm install
```

```bash
npm run totals
```

`npm run totals -- <options>`:

| Option | Effect |
|---|---|
| `--all-days` | Print every day instead of the latest 30 rows |
| `--compare` | Also run ccusage as a second opinion and list the days that differ. Downloads it with `npx`; its telemetry is turned off |
| `--show-files` | Print the names of unreadable files (they can contain project names) |

Run the tests with `npm test`.

## Privacy

Logs are only ever read. Prompts, replies and credentials are never printed, stored or uploaded. Nothing uses the network except `npm install` and `--compare`.

## Where data is read from

| Tool | Location | Override |
|---|---|---|
| Claude Code | `~/.claude/projects`, `~/.config/claude/projects`, subagents included | `CLAUDE_CONFIG_DIR` (comma-separated) |
| Codex | `~/.codex/sessions`, `~/.codex/archived_sessions`, including `.jsonl.zst` | `CODEX_HOME` |
| Gemini CLI | `~/.gemini/tmp/*/chats` | |
| Antigravity | `~/.gemini/antigravity*` (detected only) | |

`~` is your home folder on Windows, macOS and Linux.

## Accounts

Totals are shown per account and combined. To name accounts or add folders, copy `tokentrack.config.example.json` to `tokentrack.config.json` and edit it.

- **Claude Code** does not write the account in its logs. Accounts can only be separated when each one uses its own folder (start Claude Code with a different `CLAUDE_CONFIG_DIR` per account). Usage already mixed in one folder cannot be split.
- **Codex** records the account that created a session in recent versions. It appears as a short one-way label such as `codex-1a2b3c4d`, which you can rename under `codexAccounts`. If you switch accounts inside one session, that session stays with the first. Older sessions have no account.
- **Gemini CLI** has no account in its logs either; use separate folders.
- Anything else is shown as `unassigned`, never guessed.

## How tokens are counted

`total = input (uncached) + cache read + cache write + output`. Reasoning is shown for information and is already inside output.

- **Claude Code:** one event per message id + request id, using the most complete copy. Compaction and advisor steps are added, because the API leaves them out of the top-level numbers.
- **Codex:** exact per-response records where present, otherwise the increase of the cumulative total. `last_token_usage` alone is not enough: it stays stale when a conversation is compacted. Cached and cache-write tokens are inside Codex's input and are separated out. History copied into forks is skipped.
- **Gemini CLI:** one event per message id. Thoughts are added to output, and tool-use tokens to input. Rewound messages count, because their tokens were spent.

### Known differences from ccusage

Seen when running ccusage 20.1.4 on synthetic logs:

- Claude compaction steps: ccusage leaves them out.
- Codex compaction: ccusage adds the stale `last_token_usage` again instead of the real increase.
- Gemini thoughts: ccusage includes them in the total but not in output.

## Limitations

- **Only local logs are visible.** Cloud sessions and tasks, including those started from the mobile apps, and chats in the Claude, ChatGPT and Gemini apps are not in this computer's logs. Sessions that a phone controls remotely but that run on this computer are included.
- **Deleted logs cannot be recovered.** Claude Code deletes logs after 30 days by default; raise `cleanupPeriodDays` in `~/.claude/settings.json`.
- **Antigravity:** the format is undocumented and unconfirmed, so no token counts are shown.
- If a Codex fork's parent log is gone, its copied history is recognized by timing instead of by content.
- Totals will not match a subscription's usage percentage, which is not a plain token count.
