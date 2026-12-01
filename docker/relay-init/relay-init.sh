#!/bin/sh
# Writes the bot's relay list once Tor and both relays have created their identities:
# {"smp": ["smp://<fingerprint>:<password>@<onion>"], "xftp": ["xftp://..."]}
set -eu

wait_for() {
  tries=0
  until [ -s "$1" ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 600 ]; then
      echo "relay-init: timed out waiting for $1" >&2
      exit 1
    fi
    sleep 1
  done
}

case "${SMP_PASSWORD:-}${XFTP_PASSWORD:-}" in
  *[@:/\ ]*)
    echo "relay-init: SMP_PASSWORD and XFTP_PASSWORD must not contain @ : / or spaces" >&2
    exit 1
    ;;
esac
if [ -z "${SMP_PASSWORD:-}" ] || [ -z "${XFTP_PASSWORD:-}" ]; then
  echo "relay-init: set SMP_PASSWORD and XFTP_PASSWORD in .env" >&2
  exit 1
fi

wait_for /tor/hs/smp/hostname
wait_for /tor/hs/xftp/hostname
wait_for /smp/fingerprint
wait_for /xftp/fingerprint

smp="smp://$(cat /smp/fingerprint):${SMP_PASSWORD}@$(cat /tor/hs/smp/hostname)"
xftp="xftp://$(cat /xftp/fingerprint):${XFTP_PASSWORD}@$(cat /tor/hs/xftp/hostname)"

umask 077
printf '{"smp":["%s"],"xftp":["%s"]}\n' "$smp" "$xftp" > /out/relays.json.tmp
chmod 644 /out/relays.json.tmp
mv /out/relays.json.tmp /out/relays.json
echo "relay-init: wrote /out/relays.json"
