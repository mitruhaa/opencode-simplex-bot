# Tor for the bot's onion mode: a SOCKS proxy for the bot and the onion services of
# its own SMP and XFTP relays (docker compose profile "onion").
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends tor \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/lib/tor/hs \
    && chown -R debian-tor:debian-tor /var/lib/tor \
    && chmod 700 /var/lib/tor /var/lib/tor/hs

COPY torrc /etc/tor/torrc

USER debian-tor
ENTRYPOINT ["tor", "-f", "/etc/tor/torrc"]
