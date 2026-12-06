# OpenCode SimpleX Bot

A private [SimpleX Chat](https://simplex.chat) client for the [OpenCode](https://opencode.ai) coding agent running on your own machine. Send coding tasks from your phone, watch progress, answer the agent's questions and approve its permissions, switch models and sessions — without a phone number, an account, or a bot platform in between.

- **No account, no bot platform.** The bot is a SimpleX contact that only you are paired with. Messages are end-to-end encrypted and travel through SimpleX relays that cannot read them.
- **No open ports.** The bot connects out to SimpleX relays and to your local OpenCode server; nothing listens for incoming connections (an optional health endpoint listens on `127.0.0.1` only).
- **Onion mode.** One switch routes all bot traffic through Tor and uses your own onion-only relays, which the included Docker setup can run for you.

Platforms: Linux, macOS, Windows (x86-64; Linux and macOS also on ARM64).
Languages: English (`en`), العربية (`ar`), Deutsch (`de`), Español (`es`), Français (`fr`), Bahasa Indonesia (`id`), Italiano (`it`), 日本語 (`ja`), 한국어 (`ko`), Polski (`pl`), Português (Brasil) (`pt`), Русский (`ru`), Türkçe (`tr`), 简体中文 (`zh`).

This project is a fork of [OpenCode Telegram Bot](https://github.com/grinev/opencode-telegram-bot) by Ruslan Grinev, moved from Telegram to SimpleX.

## Features

- **Remote coding** — send prompts to OpenCode from anywhere; replies stream into the chat, code and reports arrive as files
- **Pairing by one-time link** — the bot shows a QR code once; the first SimpleX contact to use it becomes the owner, and nobody else can reach the bot
- **Session management** — create, search and switch sessions (`/sessions`, `/recent`), projects (`/projects`, `/open`) and git worktrees (`/worktree`)
- **Questions and permissions** — the agent's questions and permission requests appear with tappable options
- **Model, agent and variant switching** — from the bot menu, with favorites first
- **Live progress** — tool calls, subagents and todo lists while the agent works; full, compact or minimal output
- **Context control** — context usage and cost per reply; compaction from the chat
- **Files** — send images and documents to OpenCode; linked project files and images in replies arrive as files and images
- **Message history** — revert or fork a session from an earlier message (`/messages`)
- **Scheduled tasks** — run prompts later or on a schedule (`/task`, `/tasklist`)
- **Message queue** — messages sent while the agent is busy are queued or steered into the running task
- **Custom commands, skills and MCP servers** — browse and run them (`/commands`, `/skills`, `/mcps`)
- **Session goals (OpenCode V2)** — `/goal`
- **File browser** — browse and download project files (`/ls`)
- **Disappearing messages** — optional timer for the whole chat
- **Localization** — 14 UI languages

## How it works

```text
SimpleX app on your phone ──(end-to-end encrypted, via SimpleX relays)──▶ this bot ──(HTTP, local)──▶ OpenCode server
```

The bot embeds the SimpleX chat core (the `simplex-chat` Node.js library) and keeps its own encrypted SimpleX database in the app home directory. It is single-user by design: it serves the one contact it paired with.

**Buttons in SimpleX.** SimpleX has no inline buttons. Wherever the bot offers choices, they appear as tappable commands such as `/12 Allow once`; tapping one sends it back to the bot. Options from a menu that is no longer active answer with *This menu is inactive*. The persistent status buttons (agent, model, variant, context, dashboard, queued messages) live in the bot menu — the **/** button next to the message field — together with all slash commands.

## Requirements

- **Node.js 22.14+, an official build** from [nodejs.org](https://nodejs.org) (or the Docker image). Some Linux distribution packages of Node.js (Fedora's `nodejs22`, for example) link the system SQLite library, which crashes the SimpleX core; the bot detects this and refuses to start.
- **OpenCode** — [opencode.ai](https://opencode.ai)
- **SimpleX Chat** on your phone or desktop — [simplex.chat](https://simplex.chat)
- **For onion mode:** Tor (system service, the `tor` binary, or the Docker sidecar) and your own SMP and XFTP relays (the Docker setup provides them)

## Quick start (from source)

```bash
git clone <this repository> opencode-simplex-bot
cd opencode-simplex-bot
npm ci
npm run build
npx simplex-chat install   # downloads the SimpleX native libraries (SHA-256 checked)
```

Start OpenCode on the same machine:

```bash
opencode serve            # OpenCode V1, http://localhost:4096
```

For OpenCode V2 see [Old and New OpenCode Versions](#old-and-new-opencode-versions).

Start the bot, pair, then open `/settings` in SimpleX to choose a model and agent (Plan or Work). No `.env` is required. For onion-only operation, configure Tor and relays **before** starting.

```bash
node dist/cli.js start --mode sources
```

### Pair your phone

On the first start the bot prints a QR code and a one-time link. In SimpleX Chat, tap **+ → Scan / paste link** and scan it. The bot greets you once paired, and from then on it only talks to you.

- The link is also saved in `<app home>/simplex/pairing.txt` (readable only by you). Show it again with `opencode-simplex pair` (`node dist/cli.js pair --mode sources` from source). When the bot runs without a terminal (as a service or in Docker), the QR code is not printed and the log only points to that file.
- To pair a different phone, run `opencode-simplex pair --reset` and restart the bot: it removes the old contact and issues a new link.
- If you delete the bot from your contacts, it issues a new link on its own.
- Optionally verify the connection in SimpleX: open the bot's contact info and compare the security code.
- Allow **Delete for everyone** for the bot contact in SimpleX if you want progress messages to disappear cleanly instead of leaving "deleted" marks.

### Installed mode and services

`node dist/cli.js start` defaults to installed mode, which keeps its configuration in your app data directory (`~/.config/opencode-simplex-bot` on Linux, `~/Library/Application Support/opencode-simplex-bot` on macOS, `%APPDATA%\opencode-simplex-bot` on Windows). `start --daemon`, `status` and `stop` run it in the background without a supervisor. For `systemd`, see [`docs/LINUX_SYSTEMD_SETUP.md`](./docs/LINUX_SYSTEMD_SETUP.md).

## Onion mode

With `ONION_MODE=true`:

- all SimpleX traffic goes through Tor, only onion relay addresses are used, and each connection gets its own Tor circuit;
- the bot keeps its message queues and files only on **your own onion-only SMP and XFTP relays** (`SIMPLEX_SMP_SERVERS`, `SIMPLEX_XFTP_SERVERS` or `SIMPLEX_RELAYS_FILE`); every address must be `.onion`;
- the bot refuses to start if Tor is not reachable, a relay is not onion-only, the SimpleX native libraries are not installed yet (their download does not use Tor), or `DOC_EXTRACTOR_URL` points off the machine.

Tor: the bot uses `TOR_SOCKS_PROXY` (default `127.0.0.1:9050`) when it answers; otherwise it starts a private Tor from the `tor` binary on `PATH` (or `TOR_BINARY`) with its own data directory, and stops it on exit.

**Your phone needs Tor as well**, because the bot's relays are onion-only: on Android use [Orbot](https://orbot.app); in SimpleX Chat enable **Settings → Network & servers → SOCKS proxy** (or use Orbot's VPN mode). Messages from the phone then reach the bot's relays through Tor.

The easiest way to run your own relays is the Docker override below. If you run them yourself, see the SimpleX [SMP](https://simplex.chat/docs/server.html) and [XFTP](https://simplex.chat/docs/xftp-server.html) server guides; use a password for queue creation and uploads, and put the full addresses (`smp://<fingerprint>:<password>@<address>.onion`) in `.env`.

## Docker

In the current image, open `/settings` → **Runtime settings** for the connection version, port and editable options. Choose **OpenCode → API version** or **Server port**. Tap a preset or send a custom port, then tap **Apply and reconnect**. The port changes the bot's destination, not the listener on the OpenCode server. Each change saves to the bot data volume and reconnects the worker inside the same container; finish active runs first. Docker networking, relay deployment, credentials and database encryption remain host-managed.

The image contains only the bot, with the SimpleX native libraries pre-installed. OpenCode stays on the host and must already be running as a server. Check which version you have first (`opencode --version`): the bot assumes V1 (1.x) unless told otherwise, while `@opencode/cli` installs V2 (2.x).

```bash
opencode serve --port 4096      # OpenCode V1
```

Having the OpenCode TUI open is not enough unless it was started on that port (`opencode --port 4096`). For V2, set `OPENCODE_SERVER_VERSION=v2` and `OPENCODE_SERVER_PASSWORD` (from `opencode service get password`) in `.env`, plus `OPENCODE_API_URL` if the server is not on `http://127.0.0.1:49374`.

Check it on the host, then start the bot:

```bash
curl http://127.0.0.1:4096/global/health      # V1: {"healthy":true,...}
curl -u opencode:<password> http://127.0.0.1:49374/api/info      # V2: {"version":"2...",...}
```

```bash
docker compose up -d --build
docker compose exec opencode-bot opencode-simplex pair    # shows the pairing QR code
docker compose logs -f opencode-bot
```

The bot container runs as an unprivileged user with a read-only root filesystem, no Linux capabilities and `no-new-privileges`. Its state (SimpleX database, settings, logs) lives in the `opencode-bot-data` volume. Compose uses host networking so the bot can reach OpenCode on the host's loopback; on Docker Desktop (macOS/Windows) that does not reach the host, so use the override, which talks to OpenCode through `host.docker.internal:4096`:

```bash
docker compose -f docker-compose.yml -f docker-compose.desktop.yml up -d --build
```

The override sets `OPENCODE_API_URL` itself; for V2, change the port in `docker-compose.desktop.yml`. With rootless Docker, host networking does not reach the host's loopback either: make OpenCode listen on an address the container can reach, with a password, and set `OPENCODE_API_URL` to it.

### Onion mode with your own relays

The optional `docker-compose.onion.yml` override adds:

- `tor` — a Tor container: the bot's SOCKS proxy (published on `127.0.0.1:9052` only) and the onion services of both relays;
- `smp-server` and `xftp-server` — official SimpleX relay images, reachable only through their onion addresses, protected by passwords;
- `relay-init` — writes the relays' onion addresses into `relays.json` for the bot once Tor and the relays have created their identities.

Add to `.env`:

```env
ONION_MODE=true
TOR_SOCKS_PROXY=127.0.0.1:9052
SIMPLEX_RELAYS_FILE=/app/relays/relays.json
SMP_PASSWORD=<openssl rand -hex 24>
XFTP_PASSWORD=<openssl rand -hex 24>
```

Then:

```bash
docker compose -f docker-compose.yml -f docker-compose.onion.yml up -d --build
```

On the first start the bot may restart a few times until `relay-init` has written the relay list (Tor needs a minute to publish the onion services). On Docker Desktop, set `TOR_SOCKS_PROXY=host.docker.internal:9052` instead. The relays use the network `172.30.53.0/24`; change it in `docker-compose.onion.yml` if it clashes with yours.

### Commands that are not available in Docker

`/open`, `/ls`, `/worktree`, `/opencode_start` and `/opencode_stop` need host paths or a local `opencode` process; in the container the bot answers them with a warning. Prompts, sessions and live updates work as usual through the OpenCode HTTP API.

## Privacy and security

- **Single owner.** The bot has no public SimpleX address. It pairs through a one-time invitation and binds the owner to the exact connection that used it; any other contact, contact request or group invitation is rejected or ignored and logged without its content.
- **Encrypted at rest.** The SimpleX database is encrypted (SQLCipher). The key comes from `SIMPLEX_DB_KEY`, or is generated once into `<app home>/simplex/db.key` (owner-only). A key next to the database protects copies and backups, not a stolen disk; supply `SIMPLEX_DB_KEY` from a secret manager for more.
- **Short history.** The bot keeps its own copy of the chat for `SIMPLEX_HISTORY_TTL_SECONDS` (one day by default). With `SIMPLEX_MESSAGE_TTL_SECONDS` the messages also disappear from your phone.
- **Files.** Received files are written to a private directory, read once and deleted; files the bot sends are staged there and deleted after the upload. Incoming files larger than `SIMPLEX_MAX_FILE_MB` are refused.
- **No accidental commands.** Text from the model is escaped, so a reply can never contain a tappable option or keyboard command; only the bot's own command names stay tappable in the bot's own messages.
- **Stale messages.** Messages that waited longer than `SIMPLEX_STALE_MESSAGE_SECONDS` while the bot was offline are skipped, so an old prompt does not start work you no longer expect. The age is measured against the clock of the SimpleX relay. If the clock of the bot's machine runs ahead by more than this limit, the bot skips the first message, learns the difference from one sent at least 10 seconds later, and remembers it. If that clock is then corrected while messages are waiting, some of them may still run.
- **No speech services, no telemetry.** Nothing leaves the machine except SimpleX traffic, the OpenCode connection and an optional document extractor you configure.

## Differences from the Telegram version

- Options are tappable commands in the message text instead of buttons, and each tap shows up as a message from you.
- The status keyboard is the bot menu (**/** button).
- No typing indicator, no silent notifications, and no collapsible reasoning block.
- Deleted progress messages leave a "deleted" mark unless you allow **Delete for everyone** for the bot.
- Replies stream by editing the message; Telegram's draft streaming mode is gone (a saved `draft` setting streams by editing).
- Voice and audio messages are not supported (voice is off in the bot's chat preferences).
- Tables are shown as monospace text; formulas as code.

## Bot commands

| Command           | Description                                             |
| ----------------- | ------------------------------------------------------- |
| `/status`         | Bot version, server health, current project, session, and model info |
| `/new`            | Create a new session                                    |
| `/abort`          | Abort the current task                                  |
| `/detach`         | Detach from the current session without stopping it     |
| `/sessions`       | Browse, search by title or ID, and switch sessions      |
| `/recent`         | Recent sessions across projects and worktrees, with a 🔔 for replies not shown in the chat yet |
| `/messages`       | Browse your messages; revert or fork from a previous state |
| `/projects`       | Browse, search by name, and switch OpenCode projects    |
| `/worktree`       | Switch between existing git worktrees                   |
| `/open`           | Add a project by browsing directories                   |
| `/ls`             | List directory contents, then open or download          |
| `/settings`       | Change bot settings                                     |
| `/rename`         | Rename the current session                              |
| `/commands`       | Browse, search and run custom commands                  |
| `/skills`         | Browse, search and run OpenCode skills                  |
| `/mcps`           | Browse and toggle MCP servers                           |
| `/task`           | Create a scheduled task                                 |
| `/tasklist`       | Browse, delete, enable or disable scheduled tasks       |
| `/opencode_start` | Start the local OpenCode server on the bot machine      |
| `/opencode_stop`  | Stop the local OpenCode server, including during a run  |
| `/reload`         | Reload the OpenCode configuration (V2 only)             |
| `/goal`           | Enter, view, pause, continue or delete a session goal (V2 only) |
| `/help`           | Show available commands                                 |

Any other text message is sent to the agent as a prompt when no interaction (a question, a menu) is waiting for an answer.


## Message History, Revert, and Fork

The `/messages` command displays all user messages in the current session, sorted by time (newest first). Select a message to view its full text and access the **Revert** and **Fork** actions.

**Revert** rolls back the session state to the selected message, discarding all subsequent messages and agent responses. This is useful when you want to retry a different approach from a specific point in the conversation.

**Fork** creates a new session that branches from the selected message. The original session remains unchanged, and you can continue working in the new forked session. This is useful when you want to explore an alternative approach without losing the original conversation history.

## Scheduled Tasks

Scheduled tasks let you prepare prompts in advance and run them automatically later or on a recurring schedule. This is useful for periodic checks, routine code maintenance, or tasks you want OpenCode to execute while you are away from your computer. Use `/task` to create a scheduled task and `/tasklist` to review or delete existing ones. Recurring tasks can also be disabled and re-enabled without deleting them; missed runs are not replayed.

- Each task is created from the currently selected OpenCode project, model, and agent
- The agent is fixed when the task is created and every run uses it; it is shown in the creation confirmation and in the task details in `/tasklist`
- Tasks run outside your active chat session, so they do not interrupt or affect the current session flow
- The minimum recurring interval is 5 minutes
- If a recurring task is still running when its next interval arrives, the bot does not start a parallel copy of the same task and does not replay missed intervals later
- By default, the bot waits up to 120 minutes for one scheduled task run; change this with `SCHEDULED_TASK_EXECUTION_TIMEOUT_MINUTES` if needed
- Up to 10 scheduled tasks can exist at once by default; change this with `TASK_LIMIT` in your `.env`

### Conditional silence

To skip delivery when there is nothing to report, put the condition in the task's prompt yourself. The bot does not append instructions or change the stored prompt. For example:

```text
Check the project for new dependency security advisories. Report new findings.
If there are no new findings, reply with exactly: [SILENT]
```

For successful once and recurring tasks, `[SILENT]` suppresses the entire result: no completion heading, response body, attachments, footer, or replacement notice. The run still succeeds: once tasks are removed as usual, and recurring tasks keep their normal run count and next scheduled run. Suppressed results are not queued for later delivery, even while another session is busy.

Matching is intentionally soft: the marker can be the whole response, a standalone first or last nonblank line, or a literal prefix such as `[SILENT]No changes`. Case and outer whitespace are ignored. Whole-response and edge-line candidates accept surrounding Unicode punctuation (except square brackets), so `**[SILENT]**` works; these candidates must be at most 64 characters before punctuation is stripped. A literal prefix has no response-length limit. Backticks and code fences are not stripped, malformed brackets are not repaired, and no other marker or short-response threshold is supported.

A mere mention such as `No changes. [SILENT]` is delivered normally. Errors and empty-response errors keep their existing handling. Ordinary chat replies are unaffected.

This is different from `SCHEDULED_TASK_DISABLE_NOTIFICATION` or notification-sound muting in `/settings`: muting still delivers messages, while `[SILENT]` skips delivery entirely.

## Track Existing Session

After you create a new session, select an existing one, or let the bot auto-create one from your first prompt, the bot automatically starts tracking that session. It follows live events from the same OpenCode session, shows external text input sent from another client, and lets you continue the same session from SimpleX.

With **OpenCode V2** this works out of the box: all clients (TUI, desktop, web) connect to one background service, so just point the bot to it (see [Old and New OpenCode Versions](#old-and-new-opencode-versions)) and select or create the same session in the bot chat.

With **OpenCode V1** the console OpenCode instance must be started on the same port the bot connects to. By default, OpenCode starts on a random port, so use one of the setups below.

- **Single TUI, simplest setup** — start OpenCode on a fixed port: `opencode --port 4096`
- Point the bot to `http://127.0.0.1:4096`, then select or create the same session in the bot chat
- **Multiple TUI clients, shared backend** — start one backend: `opencode serve --port 4096`
- In each terminal client, connect with: `opencode attach http://127.0.0.1:4096`
- In the bot, select or create the same session to start tracking it automatically

## Old and New OpenCode Versions

The bot works with both the classic OpenCode V1 (`opencode-ai`) and the new OpenCode V2 (`@opencode/cli`). Their server APIs differ and the bot does not detect the version, so set `OPENCODE_SERVER_VERSION` (`v1` by default, or `v2`); changing it needs a bot restart.

|             | V1                      | V2                                                                   |
| ----------- | ----------------------- | -------------------------------------------------------------------- |
| Server      | `opencode serve`        | background service (`opencode serve --service`) by default; `opencode serve` without `--service` when `OPENCODE_SERVER_MODE=standalone` |
| Default URL | `http://localhost:4096` | `http://127.0.0.1:49374` (service). Standalone has no default: set `OPENCODE_API_URL` |
| Password    | optional                | required: `opencode service get password`, or `OPENCODE_SERVER_PASSWORD` for a standalone server |

Set `OPENCODE_API_URL` (host and port, no `/api` suffix) if the server runs elsewhere. Sessions are not shared between the versions. A wrong password or a server of the other version shows up as an error in the bot log.

## Configuration

### Runtime Settings


Runtime preferences are changed from `/settings` and stored in `settings.json`:

- Output mode: `full` (default) shows individual progress; `compact` shows one updating progress card per stretch of work, which can become a one-line summary; `minimal` shows only a static `⏳ Working` between visible replies and prompts. Minimal removes the message before the reply first appears, or when a prompt appears or work ends, without an activity summary. It does not change reply delivery or streaming.
- Delete progress on finish: available only in Compact, removes each progress card instead of showing its summary
- Thinking content display: available only in Full
- Assistant run footer display
- Notifications from other sessions: on by default. Only confirmed root sessions send background notices about replies, questions and permissions. Detached manual compaction can still report success for a child session. Off silences these notices without stopping tracking; pending questions and permissions stay answerable from a TUI or Desktop.
- Diff file attachments: available only in Full; files in the assistant reply are unaffected
- Response streaming mode: `edit` (default) or `off`. With `off`, each completed assistant reply is sent in full as soon as it is ready, without a preview and without waiting for the turn to end. Thinking, progress and interactive prompts are unaffected. A mode change applies to the next reply.
- Message queue: `Off`, or what happens to text, images, documents, and several files sent together sent while the agent is busy — on OpenCode V2 `Queue` or `Steer` (the default), on V1 `On` (the bot's own queue, off by default)

With the message queue on, text, images, supported documents, and several files sent together sent while the agent is busy are accepted instead of being turned down. At most `MAX_QUEUED_PROMPTS` (5) messages wait at a time. Waiting messages appear as buttons above the usual bottom-keyboard grid — tap one to withdraw it — and `/abort`, `/opencode_stop` or a session/project switch withdraws them all. When a waiting message is picked up, its button disappears and its text is quoted as external user input.

`/detach` does not withdraw them: they stay with the detached session and reach it as if the bot had stayed attached, with the agent and model selected at `/detach` — a message still being transcribed or downloaded included. Their buttons leave the keyboard and they no longer count toward the limit. A later session or project switch leaves them alone; `/abort` after returning to that session, or `/opencode_stop`, withdraws them. Picked up while detached, they show nothing in the chat beyond the usual background notification; back in the session before pickup, each is quoted as external user input when it starts.

On OpenCode V2 a waiting message is sent to OpenCode at once and waits in the session's inbox, not in the bot: with `Steer` the running task picks it up at its next step without starting a new run or progress stretch; with `Queue` it starts its own run once the task finishes. Nothing is held by the bot, so there is no queued-media size limit, and after a bot restart the buttons are gone while OpenCode still delivers the messages.

On OpenCode V1 the bot holds the messages itself and sends them one at a time as each run finishes. Its queue also holds at most 20 MiB of raw media bytes in total; the limit is checked from the file size SimpleX reports before media is downloaded or prepared, while base64 data-URI expansion is not counted. Queued media without a reliable source size is refused while the task is busy.

You can seed the initial defaults for any of these settings without hard-coding them in your Docker image by setting `INITIAL_SETTINGS_PRESET` to a JSON object. Only keys not yet persisted in `settings.json` are affected — settings the user has already changed via `/settings` are left untouched:

```env
INITIAL_SETTINGS_PRESET={"showAssistantRunFooter":false,"outputMode":"minimal"}
```

For output mode, a saved `outputMode` wins. An older saved `compactOutputMode` still means `compact` for `true` and `full` for `false`, and takes precedence over the preset. The preset also accepts that legacy boolean when it has no `outputMode`.

For compatibility, an existing preset may still contain the boolean `pinnedDashboardEnabled`. It is accepted but has no effect.

Settings are written atomically: the new content goes to a temporary file that then replaces `settings.json`, and the previous version is kept as `settings.json.bak`. A crash during a write can never leave a truncated file — the bot falls back to the backup on the next start. If both `settings.json` and `settings.json.bak` are unreadable, the bot refuses to start instead of overwriting them, and the error names the file so you can fix or remove it manually.

### Localization

- Supported locales: `en`, `ar`, `de`, `es`, `fr`, `id`, `it`, `ja`, `ko`, `pl`, `pt`, `ru`, `tr`, `zh`
- The setup wizard asks for the language first; change it later with `BOT_LOCALE`

### Local JSON Commands

Trusted local commands live in `<app home>/local-commands/`, one JSON file per command. The file name becomes the command name, so `quota.json` appears as `/quota` in the bot menu after a restart:

```json
{
  "description": "Show provider quota limits",
  "exec": "node /home/you/bin/quota.js",
  "allowWhenBusy": true
}
```

`description` and `exec` are required; `description` is a single line of at most 256 characters. Commands run through the platform shell with the bot's OS permissions and environment, from `<app home>`; treat every file in this directory as trusted code. They receive no chat text or attachments, never invoke OpenCode, time out after 30 seconds, and are not listed in `/help` or `/commands`. `allowWhenBusy` (default `false`) permits a command while OpenCode is working, never during an active interaction.

### Environment Variables

Configuration comes from process environment variables or an `.env` file in the app home; process values win. [`.env.example`](./.env.example) documents every variable. The SimpleX-specific ones:

| Variable | Description | Default |
| --- | --- | --- |
| `SIMPLEX_BOT_NAME` | Bot profile name shown in SimpleX | `OpenCode` |
| `SIMPLEX_BOT_DESCRIPTION` | Short profile description | — |
| `SIMPLEX_DB_KEY` | Key of the encrypted SimpleX database; generated into `<app home>/simplex/db.key` when unset | generated |
| `ONION_MODE` | Route everything through Tor and use only your own onion relays | `false` |
| `TOR_SOCKS_PROXY` | Tor SOCKS proxy (`host:port`) for onion mode | `127.0.0.1:9050` |
| `TOR_BINARY` | Tor executable to start when the proxy does not answer | `tor` from `PATH` |
| `SIMPLEX_SMP_SERVERS` / `SIMPLEX_XFTP_SERVERS` | Your own relays, comma separated; required (and onion-only) in onion mode | preset SimpleX relays |
| `SIMPLEX_RELAYS_FILE` | JSON file `{"smp": [...], "xftp": [...]}` with more relays (written by the onion override) | — |
| `SIMPLEX_MESSAGE_TTL_SECONDS` | Messages in the chat disappear after this many seconds; `0` keeps them | `0` |
| `SIMPLEX_HISTORY_TTL_SECONDS` | How long the bot keeps its own copy of the chat; `0` keeps it | `86400` |
| `SIMPLEX_MAX_FILE_MB` | Largest file accepted from you | `20` |
| `SIMPLEX_STALE_MESSAGE_SECONDS` | Skip messages that waited longer than this while the bot was offline | `300` |

No model environment variables are required. Existing model variables are supported for migration. The OpenCode connection (`OPENCODE_SERVER_VERSION`, `OPENCODE_API_URL`, `OPENCODE_SERVER_USERNAME`, `OPENCODE_SERVER_PASSWORD`, `OPENCODE_SERVER_MODE`, `OPENCODE_BIN_PATH`, `OPENCODE_AUTO_RESTART_ENABLED`, `OPENCODE_MONITOR_INTERVAL_SEC`), list sizes, file limits, the document extractor, logging (`LOG_LEVEL`, `LOG_RETENTION`) and the health endpoint (`BOT_HEALTH_PORT`) work as described in `.env.example`.

> **Keep your `.env` file private.** It can contain your database key and relay passwords.

Logs go to `./logs` when running from source and to the app home `logs/` folder in installed mode.

### Document Text Extraction (Optional)

If `DOC_EXTRACTOR_URL` is set, the bot extracts text from PDF, DOCX, PPTX and other documents through that API when the current model cannot read them. The API receives `POST {DOC_EXTRACTOR_URL}` as `multipart/form-data` with a `file` field (plus `Authorization: Bearer {DOC_EXTRACTOR_API_KEY}` when a key is set) and answers `{ "text": "..." }`. In onion mode the extractor must run on this machine.

### Unsupported Documents (Local Files)

Documents the model cannot take (`.zip`, `.sqlite`, an office file the model cannot ingest, ...) are saved unchanged to `FILE_INBOX_DIR` (`<app home>/inbox` by default; directories `700`, files `600` on Linux and macOS), and the agent gets the absolute path in the prompt. Saved uploads older than `FILE_INBOX_RETENTION_DAYS` (default `7`, `0` keeps them) are removed. If the bot and OpenCode do not share a filesystem (Docker, remote server), mount the same directory into both and set `FILE_INBOX_DIR` to the path as OpenCode sees it.

### Model Configuration

The model picker uses OpenCode's favorites and recent models, favorites first; the default from `OPENCODE_MODEL_PROVIDER` + `OPENCODE_MODEL_ID` is always included. Add favorites in the OpenCode TUI (model selection, **Ctrl+F**). **🗂 Providers** in the picker lists every connected provider and its models.

## Development

```bash
npm ci
npm run build
npm run lint
npm run typecheck
npm test
```

| Script | Description |
| --- | --- |
| `npm run dev` | Build and start |
| `npm run build` | Compile TypeScript |
| `npm start` | Run compiled code |
| `npm run lint` | ESLint (zero warnings) |
| `npm run typecheck` | Type-check `src` and `tests` |
| `npm run format` | Format with Prettier |
| `npm test` | Run tests (Vitest) |
| `npm run test:coverage` | Tests with coverage |

Unit tests never load the SimpleX native library: only `src/simplex/client.ts` imports it, and a lint rule enforces that.

## Troubleshooting

**The bot exits with "This Node.js build links the system libsqlite3"**
Run it with an official Node.js build from nodejs.org, or use the Docker image.

**Pairing link does not work**
The link is single-use and replaced on every start while the bot is unpaired. Show the current one with `opencode-simplex pair`.

**Onion mode refuses to start**
The log names the reason: Tor not reachable at `TOR_SOCKS_PROXY` and no `tor` binary, a relay that is not onion-only, missing native libraries (run `npx simplex-chat install` once), or a non-local `DOC_EXTRACTOR_URL`.

**Messages to the bot never arrive in onion mode**
Your phone must use Tor too (Orbot, or SimpleX's SOCKS proxy setting); the bot's relays are reachable only as onion services.

**"OpenCode server is not available"**
Start OpenCode (`opencode serve`, or `/opencode_start` outside Docker), check `OPENCODE_API_URL`, that `OPENCODE_SERVER_VERSION` matches your server, and on V2 the password. The log names the address the bot tried and the cause: `ECONNREFUSED` means nothing listens there as seen by the bot. In a container that is usually OpenCode not running as a server on the host, or Docker Desktop without the override (see [Docker](#docker)).

## License

This fork is licensed under the [GNU Affero General Public License v3.0](LICENSE) (it embeds the AGPL-licensed SimpleX chat core). If you run a modified version for others over a network, AGPL §13 requires offering them its source.

The original OpenCode Telegram Bot code is © Ruslan Grinev under the [MIT License](LICENSE-MIT).
