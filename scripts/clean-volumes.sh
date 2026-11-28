#!/bin/sh
# Removes the sandbox volumes of chats that no longer exist.
# OpenSandbox has no API to delete a named volume, so deleting a chat leaves them behind.
set -eu
cd "$(dirname "$0")/.."

# Fails (and stops the script) if Postgres is unreachable: never treat that as "no chats".
chats=$(docker compose exec -T postgres psql -U workspace -tAc "select id from chats")

for volume in $(docker volume ls -q --filter name='^aw-chat-'); do
  chat_id=$(echo "$volume" | sed -E 's/^aw-chat-(.+)-(workspace|home)$/\1/')
  if ! echo "$chats" | grep -qx "$chat_id"; then
    docker volume rm "$volume" >/dev/null && echo "removed $volume" || echo "kept $volume (in use)"
  fi
done
