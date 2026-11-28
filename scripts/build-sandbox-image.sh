#!/bin/sh
# Builds the sandbox image. Each harness bridge's files come from its pinned
# @ai-sdk/harness-* package, so the image matches the harness versions.
set -eu
cd "$(dirname "$0")/.."

bridge_dir() {
  node -p "require('path').join(require('path').dirname(require.resolve('@ai-sdk/harness-$1/package.json', { paths: ['apps/api'] })), 'dist/bridge')"
}

docker build \
  --build-context claude-code-bridge="$(bridge_dir claude-code)" \
  --build-context opencode-bridge="$(bridge_dir opencode)" \
  -t agent-workspace-sandbox:3 docker/sandbox

# OpenSandbox injects its execd helper into every sandbox; pull it now so the
# first chat doesn't wait for the download.
docker pull -q opensandbox/execd:release-1.2.1
