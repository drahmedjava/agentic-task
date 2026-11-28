# Runtime image for every chat sandbox.
# Contains tools only: no API keys, no app code. Keys are passed per sandbox at runtime.
FROM node:24.22.3-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates curl ripgrep procps \
  && rm -rf /var/lib/apt/lists/*

# The harness bootstraps its bridge with pnpm.
RUN npm install -g pnpm@12.4.1 && npm cache clean --force

# Agents run as the unprivileged `node` user (uid 1000): Claude Code refuses to
# skip permission prompts as root. /workspace is where chats build their apps.
RUN mkdir -p /workspace && chown node:node /workspace
ENV HOME=/home/node
WORKDIR /workspace
