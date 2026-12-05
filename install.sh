#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGY_CONFIG_DIR="${HOME}/.gemini/config"
PLUGINS_DIR="${AGY_CONFIG_DIR}/plugins"
SKILLS_DIR="${AGY_CONFIG_DIR}/skills"
ENV_FILE="${HOME}/.config/coding-bridge.env"

NODE_BIN="$(command -v node || true)"
CODEX_BIN="$(command -v codex || true)"
CLAUDE_BIN="$(command -v claude || true)"
AGY_BIN="$(command -v agy || true)"

if [[ -z "${NODE_BIN}" ]]; then
  echo "Error: Node.js (>= 20) not found in PATH. Please install Node.js first." >&2
  exit 1
fi

echo "==> Installing all-in-1-swarm from ${REPO_DIR}"
echo "    node:   ${NODE_BIN}"
echo "    codex:  ${CODEX_BIN:-not found (install with: npm i -g @openai/codex)}"
echo "    claude: ${CLAUDE_BIN:-not found (install with: npm i -g @anthropic-ai/claude-code)}"

mkdir -p "${PLUGINS_DIR}" "${SKILLS_DIR}" "${HOME}/.config"

# 1. Install codex-bridge plugin
rm -rf "${PLUGINS_DIR}/codex-bridge"
cp -R "${REPO_DIR}/plugins/codex-bridge" "${PLUGINS_DIR}/codex-bridge"
chmod +x "${PLUGINS_DIR}/codex-bridge/scripts/codex-mcp-server.mjs"

# Pin absolute node/codex binaries in installed mcp_config.json so GUI apps
# (which may launch with a minimal launchd PATH on macOS) never hit ENOENT.
"${NODE_BIN}" - "${PLUGINS_DIR}/codex-bridge/mcp_config.json" "${NODE_BIN}" "${CODEX_BIN}" <<'EOF'
import { readFileSync, writeFileSync } from "node:fs";
const [cfgPath, nodeBin, codexBin] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
cfg.mcpServers.codex.command = nodeBin;
if (codexBin) {
  cfg.mcpServers.codex.env = { ...(cfg.mcpServers.codex.env || {}), CODEX_BIN: codexBin };
}
writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");
EOF

# 2. Install coding-bridge plugin (and remove legacy cn-coding-bridge if present)
rm -rf "${PLUGINS_DIR}/coding-bridge"
cp -R "${REPO_DIR}/plugins/coding-bridge" "${PLUGINS_DIR}/coding-bridge"
chmod +x "${PLUGINS_DIR}/coding-bridge/scripts/coding-mcp-server.mjs"

"${NODE_BIN}" - "${PLUGINS_DIR}/coding-bridge/mcp_config.json" "${NODE_BIN}" "${CLAUDE_BIN}" "${ENV_FILE}" <<'EOF'
import { readFileSync, writeFileSync } from "node:fs";
const [cfgPath, nodeBin, claudeBin, envFile] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
cfg.mcpServers.models.command = nodeBin;
cfg.mcpServers.models.env = {
  ...(cfg.mcpServers.models.env || {}),
  CODING_BRIDGE_ENV: envFile,
  ...(claudeBin ? { CLAUDE_BIN: claudeBin } : {}),
};
writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");
EOF

# 3. Install dual-mode CLI shims into ~/.local/bin so native Swarm workers
#    (which do not have MCP server access) can call codex-bridge / coding-bridge
#    directly at full parallelism with zero MCP permission errors.
BIN_DIR="${HOME}/.local/bin"
mkdir -p "${BIN_DIR}"

cat > "${BIN_DIR}/codex-bridge" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export CODEX_BIN="${CODEX_BIN:-codex}"
exec "${NODE_BIN}" "${PLUGINS_DIR}/codex-bridge/scripts/codex-mcp-server.mjs" --cli "\$@"
EOF
chmod 755 "${BIN_DIR}/codex-bridge"

cat > "${BIN_DIR}/coding-bridge" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export CLAUDE_BIN="${CLAUDE_BIN:-claude}"
export CODING_BRIDGE_ENV="${ENV_FILE}"
exec "${NODE_BIN}" "${PLUGINS_DIR}/coding-bridge/scripts/coding-mcp-server.mjs" --cli "\$@"
EOF
chmod 755 "${BIN_DIR}/coding-bridge"

# 4. Symlink global /all-in-1-swarm skill (live edits in repo take effect immediately)
ln -sfn "${REPO_DIR}/skills/all-in-1-swarm" "${SKILLS_DIR}/all-in-1-swarm"

# 5. Initialize ~/.config/coding-bridge.env (never overwrite existing keys)
if [[ ! -f "${ENV_FILE}" ]]; then
  cp "${REPO_DIR}/coding-bridge.env.example" "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
  echo "==> Created ${ENV_FILE} (mode 0600). Edit it to add your API keys."
else
  chmod 600 "${ENV_FILE}"
  echo "==> Kept existing ${ENV_FILE} (mode 0600)."
fi

# 5. Validate plugins if Antigravity CLI (agy) is available
if [[ -n "${AGY_BIN}" ]]; then
  echo "==> Validating installed plugins with agy..."
  "${AGY_BIN}" plugin validate --strict "${PLUGINS_DIR}/codex-bridge"
  "${AGY_BIN}" plugin validate --strict "${PLUGINS_DIR}/coding-bridge"
fi

echo ""
echo "Done! Next steps:"
echo "  1. Authenticate Codex OAuth (no OPENAI_API_KEY needed):  codex login"
echo "  2. Add API keys for Anthropic-compatible models in:      ${ENV_FILE}"
echo "  3. Start a new Antigravity chat and run:                 /all-in-1-swarm <your task>"
