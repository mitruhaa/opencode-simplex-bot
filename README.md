# OpenCode SimpleX Bot

Run and monitor [OpenCode](https://opencode.ai) from a private [SimpleX Chat](https://simplex.chat) conversation. Send a task from your phone, follow its progress, approve permissions, and switch models or sessions. The bot pairs with one owner and connects outbound to SimpleX relays; you do not need to expose OpenCode to the internet.

## Quick start with Docker

Install SimpleX Chat on your phone or desktop and OpenCode on the host. Run the Compose commands from the repository root. No `.env` file is required for the default deployment.

1. **Start OpenCode V2** on the host, unless its service is already running:

   ```sh
   opencode serve --service
   ```

2. **Start the bot** in another terminal. On Linux with host networking:

   ```sh
   docker compose up -d --build
   ```

   On Docker Desktop for macOS or Windows, use the host gateway:

   ```sh
   docker compose -f docker-compose.yml -f docker-compose.desktop.yml up -d --build
   ```

3. **Pair your SimpleX app.** Print the waiting invitation as a link and terminal QR code:

   ```sh
   docker compose exec opencode-bot opencode-simplex pair
   ```

   Scan it in SimpleX Chat. The first contact to accept becomes the owner. Do not share the invitation.

4. **Connect to OpenCode.** In SimpleX, open `/settings` → **Connection & runtime settings** → **Connection**. Set the server username (normally `opencode`) and the service password from the next section. Select a provider and model, choose a project with `/projects`, then send your first prompt. Use `/status` to check the connection.

## Check the OpenCode V2 password

Run these commands **on the host as the user who owns the OpenCode service**, not inside the bot container. This password authenticates OpenCode requests. It is **not** the SimpleX pairing invitation.

**Print the current service password:**

```sh
opencode service get password
```

**Print the password and render its QR code in the same terminal** (Bash or Zsh). Install the local `qrencode` utility first: `brew install qrencode` on macOS or `sudo apt install qrencode` on Debian/Ubuntu.

```sh
(
  password=$(opencode service get password) && [ -n "$password" ] || exit 1
  printf '%s\n' "$password"
  printf '%s' "$password" | qrencode -t ANSIUTF8 -o -
)
```

**Verify the credentials.** The following command prompts for the password without echoing it. A successful request returns the V2 server information; HTTP 401 means the server answered but rejected the credentials.

```sh
curl --fail --show-error --silent --user opencode http://127.0.0.1:49374/api/info
```

> The password QR encodes the credential itself, not a temporary link. Use a private terminal and a trusted scanner. Keep both the text and QR out of screenshots, logs, and shared sessions.

## Everyday use

| Task | Where to go |
| --- | --- |
| Choose a model or agent | `/settings` → model or agent picker. **Plan** uses the planning agent; **Work** uses the build agent. |
| Change API version or port | **Connection & runtime settings → OpenCode**. V2 defaults to `127.0.0.1:49374`; V1 normally uses port `4096`. Changing the port changes the bot’s destination, not the server’s listener. |
| Set credentials or a server address | **Connection & runtime settings → Connection**. Docker Desktop defaults to `host.docker.internal:49374`. |
| Adjust chat, logging, file limits, or Tor | Choose the corresponding settings group. **Deployment** identifies values that must be changed on the host. |
| Continue earlier work | `/sessions` and `/recent` find existing sessions. `/help` lists the commands available in your configuration. |

Model selection takes effect without reconnecting. Applying a Docker runtime setting reconnects the **bot worker**, not the container; finish active work first. Docker runs the bot, not OpenCode. Host file browsing, worktree management, and starting or stopping the host’s OpenCode process are unavailable inside the container.

## Storage and privacy

- Docker keeps the bot’s state in `opencode-bot-data`. Back up and protect that volume. The SimpleX database is encrypted; by default its generated key lives alongside it in an owner-only file.
- Credentials entered in chat are masked in confirmations. Saved runtime overrides are stored **unencrypted in an owner-only file**. Use a host-managed secret if that storage model does not meet your requirements.
- For **onion-only operation**, configure Tor before first launch. Your SimpleX app also needs Tor. Self-hosted relays use the optional [onion Compose file](docker-compose.onion.yml); they are not part of the default deployment.

For the bundled relay setup, set `ONION_MODE=true`, `TOR_SOCKS_PROXY=127.0.0.1:9052`, and `SIMPLEX_RELAYS_FILE=/app/relays/relays.json`. Generate separate `SMP_PASSWORD` and `XFTP_PASSWORD` values with `openssl rand -hex 24`. Then run:

```sh
docker compose -f docker-compose.yml -f docker-compose.onion.yml up -d --build
```

On Docker Desktop also include `-f docker-compose.desktop.yml` before `up` and use `host.docker.internal:9052` for the proxy. See the [configuration reference](.env.example) for optional host overrides.

## Run from source

Use an official Node.js build supported by [package.json](package.json), such as Node 22.14+ on the 22.x line. Some distribution builds link the system SQLite library, which is incompatible with the embedded SimpleX core.

```sh
npm ci
npm run build
npx simplex-chat install
node dist/cli.js start --mode sources
```

An interactive first launch displays the pairing invitation. To show it again while pending, run `node dist/cli.js pair --mode sources` in another terminal. For source deployments, supply server credentials through the environment or optional `.env`; the runtime settings reload flow uses the Docker worker launcher.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Connection refused | Test the API on the host first. Check the destination port and, on Docker Desktop, the host gateway override. |
| Unauthorized | Run the password check above. A standalone V2 server uses its configured password, not necessarily the registered service password. |
| No pairing QR in Docker logs | Invitations are not printed to headless logs. Run the pairing command from the quick start while an invitation is pending. |
| No models listed | Configure a provider in OpenCode, verify connectivity, and reopen the model picker. |

See the [feature reference](PRODUCT.md), [systemd guide](docs/LINUX_SYSTEMD_SETUP.md), and [contributing guide](CONTRIBUTING.md).

## License

Licensed under [AGPL-3.0-only](LICENSE). Based on [OpenCode Telegram Bot](https://github.com/grinev/opencode-telegram-bot) by Ruslan Grinev; the original code is covered by the [MIT license](LICENSE-MIT).