#!/bin/sh
# Exit 75 is an owner-requested configuration reload, not a container failure.
export SIMPLEX_WORKER_RELOAD=1
while :; do
  node dist/index.js
  status=$?
  [ "$status" -eq 75 ] || exit "$status"
done