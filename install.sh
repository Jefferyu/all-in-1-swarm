#!/usr/bin/env bash
set -euo pipefail

SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
if [[ -n "${SCRIPT_SOURCE}" && "${SCRIPT_SOURCE}" != bash && "${SCRIPT_SOURCE}" != - && -f "${SCRIPT_SOURCE}" ]]; then
  SCRIPT_DIR="$(CDPATH= cd "$(dirname "${SCRIPT_SOURCE}")" && pwd)"
fi

if [[ -n "${SCRIPT_DIR}" && -d "${SCRIPT_DIR}/plugins/codex-bridge" && -d "${SCRIPT_DIR}/skills/all-in-1-swarm" ]]; then
  REPO_DIR="${SCRIPT_DIR}"
else
  if ! command -v git >/dev/null 2>&1; then
    echo "Error: Git is required to install all-in-1-swarm outside a local checkout." >&2
    exit 1
  fi

  INSTALL_DIR="${ALL_IN_1_SWARM_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/all-in-1-swarm}"
  REPO_URL="${ALL_IN_1_SWARM_REPO:-https://github.com/MaxInGaussian/all-in-1-swarm.git}"
  REPO_REF="${ALL_IN_1_SWARM_REF:-main}"
  if [[ "${INSTALL_DIR}" != /* ]]; then
    INSTALL_DIR="${PWD}/${INSTALL_DIR}"
  fi

  if [[ -d "${INSTALL_DIR}/.git" ]]; then
    WORKTREE_STATUS="$(git -C "${INSTALL_DIR}" status --porcelain)"
    if [[ -z "${WORKTREE_STATUS}" ]]; then
      git -C "${INSTALL_DIR}" fetch --depth 1 -- origin "${REPO_REF}"
      git -C "${INSTALL_DIR}" checkout -f FETCH_HEAD
    else
      echo "Warning: ${INSTALL_DIR} has local changes. Using this checkout as-is." >&2
    fi
  else
    mkdir -p "$(dirname "${INSTALL_DIR}")"
    if [[ "${REPO_REF}" == HEAD ]]; then
      git clone --depth 1 -- "${REPO_URL}" "${INSTALL_DIR}"
    elif ! git clone --depth 1 --branch "${REPO_REF}" -- "${REPO_URL}" "${INSTALL_DIR}"; then
      # A commit SHA or full ref can be fetched even when clone --branch rejects it.
      git clone --depth 1 -- "${REPO_URL}" "${INSTALL_DIR}"
      git -C "${INSTALL_DIR}" fetch --depth 1 -- origin "${REPO_REF}"
      git -C "${INSTALL_DIR}" checkout -f FETCH_HEAD
    fi
  fi
  REPO_DIR="${INSTALL_DIR}"
fi

AGY_CONFIG_DIR="${HOME}/.gemini/config"
PLUGINS_DIR="${AGY_CONFIG_DIR}/plugins"
SKILLS_DIR="${AGY_CONFIG_DIR}/skills"
ENV_FILE="${HOME}/.config/coding-bridge.env"

find_binary() {
  local path
  path="$(type -P "$1")" || return 0
  if [[ "${path}" != /* ]]; then
    path="${PWD}/${path}"
  fi
  printf '%s\n' "${path}"
}

NODE_BIN="$(find_binary node)"
CODEX_BIN="$(find_binary codex)"
CLAUDE_BIN="$(find_binary claude)"
AGY_BIN="$(find_binary agy)"
# An explicit override is authoritative, including when it points to a missing file.
if [[ -n "${GROK_BIN:-}" ]]; then
  if [[ "${GROK_BIN}" != */* ]]; then
    GROK_BIN="$(find_binary "${GROK_BIN}")"
  elif [[ "${GROK_BIN}" != /* ]]; then
    GROK_BIN="${PWD}/${GROK_BIN}"
  fi
else
  GROK_BIN=""
  for candidate in "${HOME}/.grok/bin/grok" "${HOME}/.local/bin/grok" "$(find_binary grok)" /opt/homebrew/bin/grok /usr/local/bin/grok; do
    if [[ -n "${candidate}" && -x "${candidate}" && ! -d "${candidate}" ]]; then
      GROK_BIN="${candidate}"
      break
    fi
  done
fi

if [[ -z "${NODE_BIN}" ]]; then
  echo "Error: Node.js (>= 20) not found in PATH. Please install Node.js first." >&2
  exit 1
fi

echo "==> Installing all-in-1-swarm from ${REPO_DIR}"
echo "    node:   ${NODE_BIN}"
echo "    codex:  ${CODEX_BIN:-not found (install with: npm i -g @openai/codex)}"
echo "    claude: ${CLAUDE_BIN:-not found (install with: npm i -g @anthropic-ai/claude-code)}"
echo "    grok:   ${GROK_BIN:-not found}"

mkdir -p "${PLUGINS_DIR}" "${SKILLS_DIR}" "${HOME}/.config"

# 1. Install codex-bridge plugin
rm -rf "${PLUGINS_DIR}/codex-bridge"
cp -R "${REPO_DIR}/plugins/codex-bridge" "${PLUGINS_DIR}/codex-bridge"
chmod +x "${PLUGINS_DIR}/codex-bridge/scripts/"*.mjs

# Pin absolute node/codex binaries in installed mcp_config.json so GUI apps
# (which may launch with a minimal launchd PATH on macOS) never hit ENOENT.
"${NODE_BIN}" --input-type=module - "${PLUGINS_DIR}/codex-bridge/mcp_config.json" "${NODE_BIN}" "${CODEX_BIN}" <<'EOF'
import { readFileSync, writeFileSync } from "node:fs";
const [cfgPath, nodeBin, codexBin] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
cfg.mcpServers.codex.command = nodeBin;
if (codexBin) {
  cfg.mcpServers.codex.env = { ...(cfg.mcpServers.codex.env || {}), CODEX_BIN: codexBin };
}
writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");
EOF

# 2. Install coding-bridge plugin
rm -rf "${PLUGINS_DIR}/coding-bridge"
cp -R "${REPO_DIR}/plugins/coding-bridge" "${PLUGINS_DIR}/coding-bridge"
chmod +x "${PLUGINS_DIR}/coding-bridge/scripts/"*.mjs

"${NODE_BIN}" --input-type=module - "${PLUGINS_DIR}/coding-bridge/mcp_config.json" "${NODE_BIN}" "${CLAUDE_BIN}" "${ENV_FILE}" "${GROK_BIN}" <<'EOF'
import { readFileSync, writeFileSync } from "node:fs";
const [cfgPath, nodeBin, claudeBin, envFile, grokBin] = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
cfg.mcpServers.models.command = nodeBin;
cfg.mcpServers.models.env = {
  ...(cfg.mcpServers.models.env || {}),
  CODING_BRIDGE_ENV: envFile,
  ...(claudeBin ? { CLAUDE_BIN: claudeBin } : {}),
  ...(grokBin ? { GROK_BIN: grokBin } : {}),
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
export CODEX_BIN=$(printf '%q' "${CODEX_BIN:-codex}")
exec $(printf '%q %q' "${NODE_BIN}" "${PLUGINS_DIR}/codex-bridge/scripts/codex-mcp-server.mjs") --cli "\$@"
EOF
chmod 755 "${BIN_DIR}/codex-bridge"

cat > "${BIN_DIR}/coding-bridge" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export CLAUDE_BIN=$(printf '%q' "${CLAUDE_BIN:-claude}")
export GROK_BIN=$(printf '%q' "${GROK_BIN:-grok}")
export CODING_BRIDGE_ENV=$(printf '%q' "${ENV_FILE}")
exec $(printf '%q %q' "${NODE_BIN}" "${PLUGINS_DIR}/coding-bridge/scripts/coding-mcp-server.mjs") --cli "\$@"
EOF
chmod 755 "${BIN_DIR}/coding-bridge"

# 4. Symlink global /all-in-1-swarm skill (live edits in repo take effect immediately)
ln -sfn "${REPO_DIR}/skills/all-in-1-swarm" "${SKILLS_DIR}/all-in-1-swarm"

# 5. Initialize ~/.config/coding-bridge.env (never overwrite existing keys)
if [[ -f "${ENV_FILE}" ]]; then
  chmod 600 "${ENV_FILE}"
  echo "==> Kept existing ${ENV_FILE} (mode 0600)."
elif [[ -e "${ENV_FILE}" || -L "${ENV_FILE}" ]]; then
  echo "Error: Expected a regular credentials file at ${ENV_FILE}." >&2
  exit 1
else
  (
    umask 077
    set -o noclobber
    cat < "${REPO_DIR}/coding-bridge.env.example" > "${ENV_FILE}"
  )
  chmod 600 "${ENV_FILE}"
  echo "==> Created ${ENV_FILE} (mode 0600). Edit it to add your API keys."
fi

# 6. Validate plugins if Antigravity CLI (agy) is available
if [[ -n "${AGY_BIN}" ]]; then
  echo "==> Validating installed plugins with agy..."
  "${AGY_BIN}" plugin validate --strict "${PLUGINS_DIR}/codex-bridge"
  "${AGY_BIN}" plugin validate --strict "${PLUGINS_DIR}/coding-bridge"
fi

echo ""
echo "Done! Next steps:"
echo "  1. Authenticate Codex OAuth (no OPENAI_API_KEY needed):  codex login"
echo "  2. Optional: sign in to Grok OAuth:                      grok login (or grok login --device-auth)"
echo "  3. Add API keys for Anthropic-compatible models in:      ${ENV_FILE}"
echo "  4. Start a new Antigravity chat and run:                 /all-in-1-swarm <your task>"
