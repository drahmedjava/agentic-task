#!/bin/sh
# Builds the sandbox image. The Claude Code bridge files come from the pinned
# @ai-sdk/harness-claude-code package, so the image matches the harness version.
set -eu
cd "$(dirname "$0")/.."

bridge_dir=$(node -p "require('path').join(require('path').dirname(require.resolve('@ai-sdk/harness-claude-code/package.json', { paths: ['apps/api'] })), 'dist/bridge')")
docker build --build-context claude-code-bridge="$bridge_dir" -t agent-workspace-sandbox:1 docker/sandbox
