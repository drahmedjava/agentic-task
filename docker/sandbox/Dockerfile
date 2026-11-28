# Runtime image for every chat sandbox.
# Contains tools only: no API keys, no app code. Keys are passed per sandbox at runtime.
# Build with `pnpm sandbox:image`, publish with `pnpm sandbox:push` (scripts/sandbox-image.sh
# supplies the *-bridge build contexts).
FROM node:24.22.3-bookworm-slim

# Python 3 (with pip and venv: Debian blocks system-wide pip installs) so agents can
# build Python apps and run scripts; `python` points at python3.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates curl ripgrep procps \
     python3 python3-pip python3-venv python-is-python3 \
  && rm -rf /var/lib/apt/lists/*

# The harness bootstraps its bridge with pnpm.
RUN npm install -g pnpm@12.4.1 && npm cache clean --force

# Agents run as the unprivileged `node` user (uid 1000): Claude Code refuses to
# skip permission prompts as root. /workspace is where chats build their apps.
RUN mkdir -p /workspace /opt/claude-code-bridge /opt/opencode-bridge \
  && chown node:node /workspace /opt/claude-code-bridge /opt/opencode-bridge
ENV HOME=/home/node

# Pre-install the Claude Code harness bridge, which includes the `claude` CLI.
# Same files and lockfile the harness writes at bootstrap (taken from the pinned
# @ai-sdk/harness-claude-code package), so its `pnpm install` finds everything
# up to date instead of downloading ~370 MB on every new chat.
# It lives in /opt, outside the per-chat /home/node volume, so it isn't copied
# into every chat; the harness's bootstrap folder is a symlink to it.
COPY --from=claude-code-bridge --chown=node:node package.json pnpm-workspace.yaml /opt/claude-code-bridge/
COPY --from=claude-code-bridge --chown=node:node pnpm-lockfile.yaml /opt/claude-code-bridge/pnpm-lock.yaml
COPY --from=claude-code-bridge --chown=node:node index.mjs /opt/claude-code-bridge/bridge.mjs
USER node
RUN cd /opt/claude-code-bridge \
  && pnpm install --frozen-lockfile --store-dir .pnpm-store \
  && ./node_modules/.bin/claude --version \
  && mkdir -p /home/node/.ai-sdk-harness/.harness-bootstrap \
  && ln -s /opt/claude-code-bridge /home/node/.ai-sdk-harness/.harness-bootstrap/claude-code
USER root

# Same for the OpenCode harness bridge, which includes the `opencode` CLI.
COPY --from=opencode-bridge --chown=node:node package.json pnpm-workspace.yaml host-tool-mcp.mjs opencode-read-plugin.mjs /opt/opencode-bridge/
COPY --from=opencode-bridge --chown=node:node pnpm-lockfile.yaml /opt/opencode-bridge/pnpm-lock.yaml
COPY --from=opencode-bridge --chown=node:node index.mjs /opt/opencode-bridge/bridge.mjs
USER node
RUN cd /opt/opencode-bridge \
  && pnpm install --frozen-lockfile --store-dir .pnpm-store \
  && ./node_modules/.bin/opencode --version \
  && ln -s /opt/opencode-bridge /home/node/.ai-sdk-harness/.harness-bootstrap/opencode
USER root

WORKDIR /workspace
