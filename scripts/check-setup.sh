#!/bin/sh
# Checks what Agent Workspace needs before it starts, and says how to fix what's missing.
# It installs nothing. Run it by itself (sh scripts/check-setup.sh); `pnpm start` runs it first.
cd "$(dirname "$0")/.." || exit 1

failed=0
ok() { printf '  \033[32m✓\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗\033[0m %s\n      → %s\n' "$1" "$2"; failed=1; }
warn() { printf '  \033[33m!\033[0m %s\n      → %s\n' "$1" "$2"; }
has() { command -v "$1" >/dev/null 2>&1; }

echo "Checking the setup:"

# Docker runs the infra and one container per chat. The OpenSandbox server uses Docker's
# host network, which is tested on Linux only.
if [ "$(uname -s)" = Linux ]; then ok "Linux"
else warn "$(uname -s): only tested on Linux" "The OpenSandbox server runs on Docker's host network; see the README's Setup notes."; fi

if ! has docker; then
  fail "Docker not found" "Install Docker Engine: https://docs.docker.com/engine/install/"
elif ! docker info >/dev/null 2>&1; then
  fail "Docker is installed but not reachable" "Start Docker (sudo systemctl start docker). Permission denied? sudo usermod -aG docker \$USER, then log in again."
else
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)"
  if docker compose version >/dev/null 2>&1; then ok "Docker Compose $(docker compose version --short 2>/dev/null)"
  else fail "Docker Compose v2 not found" "Install the Compose plugin: https://docs.docker.com/compose/install/linux/"; fi
fi

if ! has node; then
  fail "Node.js not found" "Install Node 24: https://nodejs.org/en/download (or: nvm install 24)"
else
  major=$(node -p 'process.versions.node.split(".")[0]')
  if [ "$major" -ge 24 ]; then ok "Node $(node -v)"
  else fail "Node $(node -v): 24 or newer needed" "Install Node 24: https://nodejs.org/en/download (or: nvm install 24)"; fi
fi

# package.json pins pnpm's version; corepack (bundled with Node 24) provides exactly that one.
want=$(sed -n 's/.*"packageManager": *"pnpm@\([0-9.]*\)".*/\1/p' package.json)
if ! has pnpm; then
  fail "pnpm not found" "corepack enable   (provides pnpm $want, as package.json asks)"
else
  have=$(pnpm -v 2>/dev/null)
  if [ "${have%%.*}" = "${want%%.*}" ]; then ok "pnpm $have"
  else fail "pnpm $have: version ${want%%.*} needed" "corepack enable   (provides pnpm $want)"; fi
  [ -d node_modules ] || warn "Dependencies not installed yet" "pnpm install"
fi

if [ ! -f .env ]; then
  fail "No .env file" "cp .env.example .env, then put your Anthropic key in it"
elif ! grep -Eq '^ANTHROPIC_API_KEY=.+' .env; then
  fail "ANTHROPIC_API_KEY is empty in .env" "Put your Anthropic API key in .env (OPENROUTER_API_KEY is optional)"
else
  ok ".env with an Anthropic key"
fi

# Ports. The infra's own ports are fine when it's already running (a second `pnpm start`).
free() { node -e 'const s=require("net").createServer();s.once("error",()=>process.exit(1));s.listen(+process.argv[1],"127.0.0.1",()=>s.close())' "$1" 2>/dev/null; }
if has node; then
  running=$(docker compose ps --status running --services 2>/dev/null)
  busy=""
  for entry in 3000:api 5173:web 5432:postgres 6379:redis 8090:opensandbox; do
    port=${entry%%:*}; service=${entry#*:}
    if echo "$running" | grep -qx "$service"; then continue; fi
    free "$port" || busy="$busy $port"
  done
  if [ -z "$busy" ]; then ok "Ports 3000, 5173, 5432, 6379 and 8090 free (or used by this app's infra)"
  else fail "Port(s)$busy already in use" "Stop what uses them (is pnpm dev already running? another Postgres or Redis?). See: ss -ltnp"; fi
fi

# The sandbox image is ~430 MB to pull and ~1.5 GB on disk; each chat adds its own volumes.
free_gb=$(df -Pk /var/lib/docker 2>/dev/null || df -Pk .)
free_gb=$(echo "$free_gb" | awk 'NR==2 { print int($4 / 1048576) }')
if [ "${free_gb:-0}" -ge 5 ]; then ok "${free_gb} GB free disk"
else warn "Only ${free_gb} GB free disk" "The sandbox image needs about 1.5 GB, plus space for each chat's files."; fi

case "$(uname -m)" in
  x86_64 | amd64) ;;
  *) warn "$(uname -m): the published sandbox image is x86-64" "It will be built locally on first start instead (about 6 minutes)." ;;
esac

if [ "$failed" -ne 0 ]; then
  echo "Fix the items marked ✗, then run this again."
  exit 1
fi
echo "All set."
