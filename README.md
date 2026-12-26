# TokenTrack

A local-first tracker for AI coding token usage across Claude Code, Codex, Gemini CLI and Antigravity.

## Windows app

`TokenTrack-Setup.exe` installs the app; `TokenTrack-Portable.exe` runs without installing. Neither needs Node.js. They are not code-signed, so Windows SmartScreen may warn on first start: choose **More info**, then **Run anyway**, only for a copy you got from this repository or built yourself.

- Every pull request builds both files on Windows: open the **Windows app** run under **Actions** and download `TokenTrack-Windows`.
- To build them yourself: `npm install`, then `npm run dist:win`. The files appear in `release`.
- **Settings > Keep syncing in the background** starts TokenTrack with your computer and keeps it in the tray when you close the window.

The app and the browser version below share the same history and account names, and can run at the same time.

## Browser version, for any OS

Needs [Node.js](https://nodejs.org) 22.15 or newer, on Windows, macOS or Linux.

```bash
npm start
```

The first start installs dependencies and builds the dashboard. It then opens http://127.0.0.1:4317 and reads your logs. While it runs, it syncs every 5 minutes, and whenever you press **Sync now**.

| Command | What it does |
|---|---|
| `npm start` | Start the dashboard. Add `-- --no-open` to not open the browser |
| `npm run sync` | Import new usage once, without the dashboard |
| `npm run schedule -- on` | Sync every day at 12:30 in the background (Task Scheduler, launchd or cron). `off` removes it |
| `npm run totals` | Print totals straight from the logs. `-- --compare` adds ccusage as a second opinion, with its telemetry off; `--all-days` and `--show-files` print more |
| `npm test` | Run the tests |

To use another port, set `TOKENTRACK_PORT`.

## Your data

Usage is kept in one SQLite file, `~/.tokentrack/tokentrack.db` (change the folder with `TOKENTRACK_DATA_DIR`). It is outside this folder, so updating or deleting TokenTrack keeps your history, and rows stay after the original logs are gone. Back up that folder to keep it safe.

**Prices:** the cost panel is an estimate at standard API list prices, not your subscription bill. Built-in prices come from [LiteLLM](https://github.com/BerriAI/litellm) (MIT). Put your own in `~/.tokentrack/prices.json`; they show at the next refresh. Models without a price are listed, not guessed.

## Privacy

Logs are only ever read. Prompts, replies and credentials are never printed, stored or uploaded. The database holds token counts, times, model names, project folder paths and session ids. The server listens on 127.0.0.1 only and refuses requests from other websites. There are no accounts and no telemetry. The Windows app blocks every connection except to itself. Nothing uses the network except installing dependencies and `--compare`.

## Where data is read from

| Tool | Location | Override |
|---|---|---|
| Claude Code | `~/.claude/projects`, `~/.config/claude/projects`, subagents included | `CLAUDE_CONFIG_DIR` (comma-separated) |
| Codex | `~/.codex/sessions`, `~/.codex/archived_sessions`, including `.jsonl.zst` | `CODEX_HOME` |
| Gemini CLI | `~/.gemini/tmp/*/chats` | |
| Antigravity | `~/.gemini/antigravity*`, `~/.config/antigravity*` | |
| T3 Code | The account folders in `~/.t3/userdata/settings.json`, and its own Codex and Antigravity records in `~/.t3/userdata` | `T3CODE_HOME` |

`~` is your home folder on Windows, macOS and Linux.

## Accounts

Totals are shown per account and combined. Name accounts and add folders under **Settings**. They are saved to `~/.tokentrack/tokentrack.config.json`, which you can also edit by hand (see `tokentrack.config.example.json`). Renaming also applies to past usage.

- **Claude Code** does not write the account in its logs. Accounts can only be separated when each one uses its own folder (start Claude Code with a different `CLAUDE_CONFIG_DIR` per account). Usage already mixed in one folder cannot be split.
- **Codex** records the account that created a session in recent versions. It appears as a short one-way label such as `codex-1a2b3c4d`, which you can rename. If you switch accounts inside one session, that session stays with the first. Older sessions have no account.
- **Gemini CLI** and **Antigravity** have no account in their logs either; use separate folders.
- **T3 Code** accounts are found automatically, with the names you gave them there. A folder used by several accounts, or the tool's usual folder, stays unnamed. Only folder paths and names are read from its settings.
- Anything else is shown as `unassigned`, never guessed.

## How tokens are counted

`total = input (uncached) + cache read + cache write + output`. Reasoning is shown for information and is already inside output.

- **Claude Code:** one event per message id + request id, using the most complete copy. Compaction and advisor steps are added, because the API leaves them out of the top-level numbers.
- **Codex:** exact per-response records where present, otherwise the increase of the cumulative total. `last_token_usage` alone is not enough: it stays stale when a conversation is compacted. Cached and cache-write tokens are inside Codex's input and are separated out. History copied into forks is skipped.
- **Antigravity:** one event per response id, retries included.
- **Gemini CLI:** one event per message id. Thoughts are added to output, and tool-use tokens to input. Rewound messages count, because their tokens were spent.

### Known differences from ccusage

Seen when running ccusage 20.1.4 on synthetic logs:

- Claude compaction steps: ccusage leaves them out.
- Codex compaction: ccusage adds the stale `last_token_usage` again instead of the real increase.
- Gemini thoughts: ccusage includes them in the total but not in output.

## Periods

Days, weeks, months and years follow this computer's time zone, daylight saving included. "Last 24 hours" is rolling. For a period still in progress, the change compares the same elapsed part of the previous one: Tuesday noon against last week up to Tuesday noon.

## Limitations

- **Only local logs are visible.** Cloud sessions and tasks, including those started from the mobile apps, and chats in the Claude, ChatGPT and Gemini apps are not in this computer's logs. Sessions that a phone controls remotely but that run on this computer are included.
- **Deleted logs cannot be recovered.** Claude Code deletes logs after 30 days by default; raise `cleanupPeriodDays` in `~/.claude/settings.json`.
- **Antigravity:** Google does not document the format. Field meanings follow [T3 Code's](https://github.com/pingdotgg/t3code) reader (MIT) and matched ccusage on synthetic data. If the format changes, the file is reported as unreadable instead of being misread. Its projects are shown as unknown.
- **Other tools in T3 Code**, such as Cursor, OpenCode or Grok, are not supported, and a T3 Code server inside WSL is not found automatically: add its folder in Settings.
- The daily background sync of the browser version (`npm run schedule`) is untested on Windows and macOS.
- If a Codex fork's parent log is gone, its copied history is recognized by timing instead of by content.
- Totals will not match a subscription's usage percentage, which is not a plain token count.
