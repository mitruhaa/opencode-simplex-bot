# Linux systemd setup

## 1. Install and configure the bot

Use an official Node.js 22 build (nodejs.org or nvm). Distribution packages that link the system SQLite library crash the SimpleX core, and the bot refuses to start on them.

From a checkout of this repository, as the user the service will run as:

```bash
npm ci
npm run build
npm install -g .
npx simplex-chat install     # SimpleX native libraries, cached under ~/.cache/simplex-chat
opencode-simplex config
```

The native libraries are cached per user (`$XDG_CACHE_HOME/simplex-chat`), so run these commands as the service user.

## 2. Get the required paths

```bash
which node
which opencode-simplex
dirname "$(which node)"
```

Use these values in the service file:

- `<USER>`: your Linux user
- `<NODE_PATH>`: output of `which node`
- `<OPENCODE_SIMPLEX_PATH>`: output of `which opencode-simplex`
- `<NODE_BIN_DIR>`: output of `dirname "$(which node)"`

## 3. Create the service file

Create `/etc/systemd/system/opencode-simplex-bot.service`:

```ini
[Unit]
Description=OpenCode SimpleX Bot
Wants=network-online.target
After=network-online.target
# Onion mode with the system Tor service:
# After=network-online.target tor.service

[Service]
Type=simple
User=<USER>
Environment=PATH=<NODE_BIN_DIR>:/usr/local/bin:/usr/bin:/bin
ExecStart=<NODE_PATH> <OPENCODE_SIMPLEX_PATH> start
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Run the bot in foreground mode. Do not use `--daemon` under `systemd`.

`NoNewPrivileges` also applies to the OpenCode server the bot starts with `/opencode_start` and to the commands the agent runs; remove it if the agent needs `sudo`.

### If `opencode` is not on the service PATH

The bot uses `opencode` from `PATH` first. When the service PATH has no
`opencode`, it also checks the directories the installers and package managers
use: `~/.opencode/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`,
`~/.local/share/pnpm`, `~/Library/pnpm`, `~/.yarn/bin`,
`~/.config/yarn/global/bin`, `/usr/local/bin`, `/opt/homebrew/bin` and
`/usr/bin`. To run a different executable, set `OPENCODE_BIN_PATH` to its
absolute path, either in the bot `.env` file or as
`Environment=OPENCODE_BIN_PATH=...` in the unit. A relative or non-executable
value is ignored, and the search above applies.

## 4. Enable and start the service

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now opencode-simplex-bot
sudo systemctl status opencode-simplex-bot
```

## 5. Pair your phone

Under systemd the bot has no terminal, so it does not print the QR code. Show it in your own terminal, as the service user:

```bash
opencode-simplex pair
```

Scan it in SimpleX Chat (**+ → Scan / paste link**). To pair another phone later, run `opencode-simplex pair --reset` and restart the service.

## 6. Optional: auto-restart local OpenCode server

For VPS setups with scheduled tasks, enable the bot's local OpenCode server monitor in the bot `.env` file:

```env
OPENCODE_AUTO_RESTART_ENABLED=true
OPENCODE_MONITOR_INTERVAL_SEC=300
```

This only works when `OPENCODE_API_URL` points to a local address, for example `http://localhost:4096`. The bot starts `opencode serve` with the configured port and checks the server every 300 seconds by default. On OpenCode V2 it starts the V2 background server instead; see [Old and New OpenCode Versions](../README.md#old-and-new-opencode-versions).

## 7. View logs

```bash
sudo journalctl -u opencode-simplex-bot -f
```

## Example

A working example for an `nvm`-based setup in onion mode with the system Tor service.
`ExecStart` does not include `start` here because `start` is the default CLI command.

```ini
[Unit]
Description=OpenCode SimpleX Bot
Wants=network-online.target
After=network-online.target tor.service

[Service]
Type=simple
User=admin
Environment=PATH=/home/admin/.nvm/versions/node/v22.23.1/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/home/admin/.nvm/versions/node/v22.23.1/bin/node /home/admin/.nvm/versions/node/v22.23.1/bin/opencode-simplex
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```
