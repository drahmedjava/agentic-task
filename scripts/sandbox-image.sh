#!/bin/sh
# The sandbox image every chat runs in.
#
#   sh scripts/sandbox-image.sh build    build it locally
#   sh scripts/sandbox-image.sh push     build it and push it to Docker Hub (needs `docker login`)
#   sh scripts/sandbox-image.sh ensure   use the local image, else pull it, else build it;
#                                        also pulls the images OpenSandbox adds to each sandbox
#
# Each harness bridge's files come from its pinned @ai-sdk/harness-* package, so the
# image matches the harness versions. Bump the tag here and in apps/api/src/config.ts
# whenever the Dockerfile or a harness version changes: a pulled image must match.
set -eu
cd "$(dirname "$0")/.."

IMAGE="${SANDBOX_IMAGE:-drahmedjava/agent-workspace-sandbox:3}"
# OpenSandbox adds two images to every sandbox: its execd helper and the egress sidecar
# (network policy, credential vault). It pulls them on the first sandbox create, which on
# a new machine can outlast the sandbox start timeout, so they are pulled here instead.
# Read from OpenSandbox's own config, so the versions are set in one place.
opensandbox_image() { sed -n "s/^$1 *= *\"\(.*\)\"/\1/p" infra/opensandbox.toml; }
EXECD_IMAGE=$(opensandbox_image execd_image)
EGRESS_IMAGE=$(opensandbox_image image)

# Pulls an image unless it is already here (so a start works offline once set up).
pull_if_missing() {
  if docker image inspect "$1" >/dev/null 2>&1; then
    echo "$1 is present."
  else
    echo "Pulling $1…"
    docker pull "$1"
  fi
}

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
    pull_if_missing "$EXECD_IMAGE"
    pull_if_missing "$EGRESS_IMAGE"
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
