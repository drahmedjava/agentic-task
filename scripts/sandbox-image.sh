#!/bin/sh
# The sandbox image every chat runs in.
#
#   sh scripts/sandbox-image.sh build    build it locally
#   sh scripts/sandbox-image.sh push     build it and push it to Docker Hub (needs `docker login`)
#   sh scripts/sandbox-image.sh ensure   use the local image, else pull it, else build it
#
# Each harness bridge's files come from its pinned @ai-sdk/harness-* package, so the
# image matches the harness versions. Bump the tag here and in apps/api/src/config.ts
# whenever the Dockerfile or a harness version changes: a pulled image must match.
set -eu
cd "$(dirname "$0")/.."

IMAGE="${SANDBOX_IMAGE:-drahmedjava/agent-workspace-sandbox:3}"
# OpenSandbox injects its execd helper into every sandbox.
EXECD_IMAGE="opensandbox/execd:release-1.2.1"

bridge_dir() {
  node -p "require('path').join(require('path').dirname(require.resolve('@ai-sdk/harness-$1/package.json', { paths: ['apps/api'] })), 'dist/bridge')"
}

build() {
  docker build \
    --build-context claude-code-bridge="$(bridge_dir claude-code)" \
    --build-context opencode-bridge="$(bridge_dir opencode)" \
    -t "$IMAGE" docker/sandbox
}

case "${1:-build}" in
  build) build ;;
  push)
    build
    docker push "$IMAGE"
    ;;
  ensure)
    if docker image inspect "$IMAGE" >/dev/null 2>&1; then
      echo "Sandbox image $IMAGE is present."
    elif docker pull "$IMAGE"; then
      echo "Pulled $IMAGE."
    else
      echo "Could not pull $IMAGE (not pushed yet, offline, or another CPU architecture): building it."
      build
    fi
    ;;
  *)
    echo "usage: $0 build|push|ensure" >&2
    exit 2
    ;;
esac

# Pull execd now so the first chat doesn't wait for the download.
docker pull -q "$EXECD_IMAGE" >/dev/null
