<p align="center"><img src="./assets/banner.png" alt="All-in-1 Swarm — Q-style agy commander bee leading 12 provider bees" width="100%" /></p>

<p align="center"><em>Left wing: Gemini · OpenAI/Codex · Anthropic · xAI · GLM · MiniMax — Center: <code>agy</code> Commander — Right wing: DeepSeek · Kimi · Qwen · MiMo · Hy4 · OpenRouter.</em></p>

# All-in-one Swarm for Google Antigravity

<p align="center">
  <a href="https://github.com/MaxInGaussian/all-in-1-swarm/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/npm%20deps-0-brightgreen" alt="Zero npm Dependencies" />
  <img src="https://img.shields.io/badge/Antigravity-%2Fall--in--1--swarm-4285F4" alt="Antigravity /all-in-1-swarm" />
  <img src="https://img.shields.io/badge/providers-12%2B%20built--in%20%2B%20custom-7624F4" alt="12+ Built-in + Custom Providers" />
</p>

A drop-in, multi-model replacement for Google Antigravity's native `/swarm` command.

Invoke `/all-in-1-swarm <task>` in any workspace and Antigravity's native Swarm Coordinator (e.g., Gemini 4 Neon / Carbon / Claude) will automatically orchestrate a heterogeneous team of coding, research, image-generation, and review agents over Antigravity's live **Swarm Message Board**, **Graph**, and isolated **`workspace: "share"`** working copies:

- **OpenAI Codex via ChatGPT OAuth** (`codex-bridge` plugin) — uses your ChatGPT Plus / Pro / Business subscription (`codex login`, **no `OPENAI_API_KEY` required**) for deep coding, adversarial review, and **first-priority raster image generation (`codex_generate_image`)**.
- **Anthropic Native OAuth (`claude login`) + Anthropic API + Artificial Analysis Top Labs + OpenRouter + Any Custom Provider** (`coding-bridge` plugin) — ships with **11 built-in providers** (`claude-oauth`, `anthropic`, `xai`, `glm`, `minimax`, `deepseek`, `kimi`, `qwen`, `mimo`, `hy4`, `openrouter`), plus **zero-restart auto-discovery for any custom `<PREFIX>_*` Anthropic-compatible endpoint** you drop into `~/.config/coding-bridge.env`, with one-time cached `/v1/messages` handshake verification.
- **Native Antigravity Workers** — lightweight `Gemini 4 Hydrogen` shell workers conserve your primary Antigravity quota while driving external MCP engines, and native Antigravity **`@web-researcher`** workers handle **all web searches & live doc lookups (Google Search)** and share findings over the Swarm board (`#seq`), keeping external coding providers focused purely on local code (`WebSearch` / `WebFetch` are disabled by default in `coding-bridge`).

---

## Architecture

```text
User: /all-in-1-swarm <task>
  │
  ▼
Antigravity Native Swarm Coordinator (Your current conversation's main model)
  ├── Shared Message Board + Overview UI (swarm_pane) + Stall Monitor (@monitor)
  │
  ├── @codex-worker / @codex-assets   [Shell: Gemini 4 Hydrogen | workspace: "share"]
  │     └── MCP/CLI: codex-bridge_codex (Node.js stdlib, 0 npm deps)
  │           └── Local OpenAI Codex CLI (`codex exec` / `resume` / `review` / built-in `image_gen`)
  │                 └── Authenticated via official ChatGPT OAuth (`codex login`)
  │
  ├── @glm-worker / @minimax-worker / @<custom>-worker   [Shell: Gemini 4 Hydrogen | workspace: "share"]
  │     └── MCP/CLI: coding-bridge_models (Node.js stdlib, 0 npm deps)
  │           └── Isolated `claude --bare -p` subprocess (per-process env injection; never reads Claude Keychain/OAuth)
  │                 └── Any Anthropic Messages API endpoint (`POST <BASE_URL>/v1/messages`)
  │
  ├── @web-researcher   [Native Antigravity | workspace: "inherit"]
  │     └── Native Google Search (`search_web`) & `browser` → posts structured findings (`#seq`) to board
  │
  └── @verifier   [Cross-model read-only diff audit + real test suite]
```

### Capability Routing Defaults
| Capability | Default Engine | Why |
| :--- | :--- | :--- |
| **Web Search & Live Docs** | **Antigravity Native (`@web-researcher`)** | Google Search quality + findings shared once via Swarm board (`#seq`); `coding-bridge` disables `WebSearch`/`WebFetch` by default to prevent third-party search errors or wasted turns |
| **Raster Image Generation / Editing** | **Codex (`codex_generate_image`)** | Native `image_gen` via ChatGPT OAuth (no `OPENAI_API_KEY`, transparent alpha, up to 4K, iterative edits via `thread_id`) |
| **Parallel Coding, Long Context & Cross-Review** | **Codex + GLM-5.4 + MiniMax-M4 + Custom `<PREFIX>_*`** | Isolated `workspace: "share"` editing + cross-model `@verifier` auditing |

### Why This Architecture?
1. **100% ToS-Safe & Official OAuth**: Instead of scraping OAuth tokens through risky third-party reverse proxies, `codex-bridge` invokes the official local OpenAI Codex CLI directly (`codex login`), and `claude-oauth` invokes official `claude login` cleanly.
2. **Dual-Mode MCP + Local CLI (`~/.local/bin/codex-bridge` & `~/.local/bin/coding-bridge`)**: Antigravity restricts MCP server access inside child Swarm worker sessions. Because both bridges run identically as **stdio MCP servers** (for regular chats & the Coordinator) AND as **local CLI binaries** (for native Swarm workers), every Swarm worker executes external models independently at **100% true parallelism** inside its own `workspace: "share"` copy—with zero MCP permission errors ever visible to the user.
3. **Zero Pollution of Your Personal Claude Code**: `coding-bridge` runs API providers via `claude --bare -p`, which strictly ignores your OS keychain, Claude OAuth session, global hooks, and `CLAUDE.md`, using only per-subprocess env injection.
4. **Zero npm Dependencies**: Both bridges are single-file ESM Node.js scripts (`.mjs`) using only Node.js stdlib (no `npm install` or `node_modules`; they simply wrap your local `codex` and/or `claude` CLIs).
5. **Full Native `/swarm` Experience**: You keep Antigravity's live Swarm Board, Graph replay, `workspace: "share"` parallel file isolation, `@monitor` stall recovery, and multi-turn `thread_id` / `session_id` fix loops with `@verifier`.

---

## Prerequisites

Install these tools before running `./install.sh`:

1. **Google Antigravity** (Antigravity App or `agy` CLI with `/swarm` support)
2. **Node.js `>= 20`** (`node --version`)
3. **OpenAI Codex CLI** (required for `codex-bridge` — OpenAI ChatGPT OAuth + image generation):
   ```bash
   npm install -g @openai/codex
   codex --version
   ```
4. **Claude Code CLI** (required as the isolated execution harness for `coding-bridge` — GLM-5.4, MiniMax-M4, and custom Anthropic-compatible APIs):
   ```bash
   npm install -g @anthropic-ai/claude-code
   claude --version
   ```

> **Note:** Both bridges are independent. If you only have Codex CLI, `codex-bridge` works standalone. If you only have Claude Code CLI + Anthropic-compatible API keys, `coding-bridge` works standalone. `/all-in-1-swarm` automatically degrades gracefully if any backend is unconfigured.

---

## Quick Start

### Option A: One-Command Install (Recommended — macOS & Linux)

```bash
git clone https://github.com/MaxInGaussian/all-in-1-swarm.git ~/Projects/all-in-1-swarm
cd ~/Projects/all-in-1-swarm
./install.sh
```

What `./install.sh` does:
- Copies `plugins/codex-bridge` and `plugins/coding-bridge` into `~/.gemini/config/plugins/`
- Auto-detects and pins absolute paths to `node`, `codex`, and `claude` in the installed `mcp_config.json` (prevents `ENOENT` in macOS Electron GUI sessions that launch with a minimal `PATH`)
- Symlinks `skills/all-in-1-swarm` → `~/.gemini/config/skills/all-in-1-swarm` so `/all-in-1-swarm` is available globally across every workspace
- Creates `~/.config/coding-bridge.env` (`chmod 600`) from `coding-bridge.env.example` without overwriting existing credentials
- Validates both plugins with `agy plugin validate --strict` if `agy` is installed

### Option B: Manual Install

1. Copy both plugin folders into `~/.gemini/config/plugins/`:
   ```bash
   mkdir -p ~/.gemini/config/plugins ~/.gemini/config/skills ~/.config
   cp -R plugins/codex-bridge ~/.gemini/config/plugins/codex-bridge
   cp -R plugins/coding-bridge ~/.gemini/config/plugins/coding-bridge
   chmod +x ~/.gemini/config/plugins/codex-bridge/scripts/codex-mcp-server.mjs
   chmod +x ~/.gemini/config/plugins/coding-bridge/scripts/coding-mcp-server.mjs
   ```
   *(On macOS GUI apps where `/opt/homebrew/bin` is not on the default launchd `PATH`, replace `"command": "node"` with your `which node` path in each installed `mcp_config.json`.)*
2. Register the global `/all-in-1-swarm` skill:
   ```bash
   ln -sfn "$(pwd)/skills/all-in-1-swarm" ~/.gemini/config/skills/all-in-1-swarm
   ```
3. Initialize your env file:
   ```bash
   cp coding-bridge.env.example ~/.config/coding-bridge.env
   chmod 600 ~/.config/coding-bridge.env
   ```

---

## Setup 1: OpenAI Codex OAuth (`codex-bridge`)

### 1. Sign In with ChatGPT OAuth
```bash
codex login
codex login status   # Expected: "Logged in using ChatGPT"
```
No `OPENAI_API_KEY` is required—this uses your existing ChatGPT Plus, Pro, or Business subscription via the official Codex CLI.

### 2. Optional: Set Your Default Codex Model & Reasoning Effort
Add top-level keys (above any `[table]` section) in `~/.codex/config.toml`:
```toml
model = "gpt-6.2-sol"
model_reasoning_effort = "high"
```
Run `codex --strict-config doctor` to verify. You can also override `model` and `reasoning_effort` (`low`, `medium`, `high`, `xhigh`, `max`, `ultra`) per worker in `/all-in-1-swarm`.

### 3. Tools Provided by `codex-bridge`
| Tool | Purpose |
| :--- | :--- |
| `codex_status` | Checks local Codex CLI version, ChatGPT OAuth status, and lists available models + supported reasoning efforts from `~/.codex/models_cache.json`. |
| `codex_run` | Runs `codex -a never exec --json` in an explicit `cwd` (`sandbox: "workspace-write"` or `"read-only"`, optional `images: [...]` via `-i`). Returns `thread_id`. |
| `codex_reply` | Continues an existing `thread_id` (`codex exec resume --json`, optional `images`), preserving full session context for `@verifier` fix loops or iterative image edits. |
| `codex_generate_image` | Generates or edits raster images using Codex CLI's built-in `image_gen` tool (ChatGPT OAuth, zero API key needed). Supports `output_path`, `size` (up to 4K), `transparent: true` (real alpha preserved), `reference_images`, and returns verified `width`, `height`, `format`, `has_alpha`, and `thread_id`. |
| `codex_review` | Runs a strict read-only code review (`uncommitted`, `base`, `commit`, plus custom adversarial prompts). |

---

## Setup 2: Claude OAuth, Anthropic API, Artificial Analysis Top Providers & OpenRouter (`coding-bridge`)

`coding-bridge` reads `~/.config/coding-bridge.env` **on every tool call (hot-reloaded, zero restart required)** and supports **3 clean authentication modes**:
- **`oauth`** (`claude-oauth`) — uses your native `claude login` subscription cleanly (clears API key/base URL overrides; isolates from user MCPs, slash commands, and settings files via `--strict-mcp-config --disable-slash-commands --setting-sources ""`)
- **`api_key`** (default for `anthropic`, `xai`, `glm`, `minimax`, `deepseek`, `kimi`, `qwen`, and custom `<PREFIX>_*`) — maximum isolation via `claude --bare -p` (`x-api-key`, never touches OS keychain or personal Claude OAuth)
- **`bearer`** (default for `openrouter`, opt-in via `<PREFIX>_AUTH_MODE=bearer`) — sends `Authorization: Bearer` via `ANTHROPIC_AUTH_TOKEN` with `ANTHROPIC_API_KEY=""`

### 1. All 11 Built-In Providers

| Provider Slug *(Aliases)* | Auth Mode | Default Global Base URL | Regional / Plan Base URLs | Default Model |
| :--- | :--- | :--- | :--- | :--- |
| **`claude-oauth`** *(claude, anthropic-oauth)* | Native `claude login` OAuth | First-party Anthropic | — | Claude CLI default *(or `CLAUDE_OAUTH_MODEL`)* |
| **`anthropic`** *(claude-api)* | `api_key` (`--bare`) | `https://api.anthropic.com` | — | `claude-opus-5-5` |
| **`xai`** *(grok)* | `api_key` (`--bare`) | `https://api.x.ai` | — | `grok-4.7` |
| **`glm`** *(zai, zhipu)* | `api_key` (`--bare`) | `https://api.z.ai/api/anthropic` | CN: `https://open.bigmodel.cn/api/anthropic` | `glm-5.4` |
| **`minimax`** | `api_key` (`--bare`) | `https://api.minimax.io/anthropic` | CN: `https://api.minimaxi.com/anthropic` | `MiniMax-M4` |
| **`deepseek`** | `api_key` (`--bare`) | `https://api.deepseek.com/anthropic` | `https://api.deepseek.com/anthropic` | `deepseek-flash` |
| **`kimi`** *(moonshot)* | `api_key` (`--bare`) | `https://api.moonshot.ai/anthropic` | CN: `https://api.moonshot.cn/anthropic` | `kimi-k3.1-pro` |
| **`qwen`** *(dashscope, alibaba)* | `api_key` (`--bare`) | `https://dashscope-intl.aliyuncs.com/apps/anthropic` | CN: `https://dashscope.aliyuncs.com/apps/anthropic` | `qwen4-max` |
| **`mimo`** *(xiaomi)* | `api_key` (`--bare`) | `https://api.xiaomimimo.com/anthropic` | Token Plan: `https://token-plan-{cn,sgp,ams}.xiaomimimo.com/anthropic` | `mimo-v2.6-pro` |
| **`hy4`** *(hunyuan, tencent)* | `api_key` (`--bare`) | `https://tokenhub.tencentmaas.com/plan/anthropic` | — | `hy4` |
| **`openrouter`** *(or)* | `bearer` (`ANTHROPIC_AUTH_TOKEN`) | `https://openrouter.ai/api` | — | `anthropic/claude-sonnet-5.5` |

> **Notes:**
> - **Anthropic Native OAuth (`claude-oauth`)**: Just run `claude login` once (`claude auth status` → `loggedIn: true`). It coexists cleanly alongside `anthropic` (API key) in the same swarm! Set `CLAUDE_OAUTH_ENABLED=false` in `~/.config/coding-bridge.env` if you want to opt out.
> - **Regional accounts**: For Z.ai/Zhipu, MiniMax, Moonshot/Kimi, and Alibaba/Qwen, Global and Mainland China platforms use separate API keys—match `*_BASE_URL` to the platform where your key was issued.
> - **OpenRouter**: Pass any OpenRouter model slug in `OPENROUTER_MODEL` (or per-call `model`), e.g. `x-ai/grok-4.7`, `deepseek/deepseek-v4.1-flash`, `anthropic/claude-sonnet-5.5`, etc. Do **not** append `/v1` to `https://openrouter.ai/api`.

### 2. Adding ANY Custom Provider (`<PREFIX>_*` Auto-Discovery)

Beyond the 11 built-in providers, you can connect **any other model or gateway that speaks the Anthropic Messages API (`POST <BASE_URL>/v1/messages`)** without editing a single line of code. Just add a new uppercase prefix block to `~/.config/coding-bridge.env`:

```dotenv
CORP_GW_BASE_URL=https://llm-gateway.internal.example.com/anthropic
CORP_GW_API_KEY=sk-your-key
CORP_GW_MODEL=my-internal-coder
CORP_GW_MODEL_EFFORT=high
CORP_GW_AUTH_MODE=api_key
CORP_GW_ROLE=Internal codebase auditing and compliance verification
```

| Suffix | Required | Description |
| :--- | :---: | :--- |
| `<PREFIX>_BASE_URL` | Yes | Anthropic-compatible base URL (the server appends `/v1/messages`). Do **not** use OpenAI `/v1` chat endpoints. |
| `<PREFIX>_API_KEY` | Yes | API key sent via `x-api-key` (`api_key` mode) or `Authorization: Bearer` (`bearer` mode). |
| `<PREFIX>_MODEL` | Yes | Model identifier passed to `--model` and mapped to all internal Claude Code model slots. |
| `<PREFIX>_MODEL_EFFORT` | No | Default reasoning effort: `low`, `medium`, `high`, `xhigh`, or `max` (also accepts `<PREFIX>_EFFORT`). Per-call `effort` overrides this. |
| `<PREFIX>_AUTH_MODE` | No | `api_key` (default, uses `claude --bare` + `x-api-key`) or `bearer` (uses `ANTHROPIC_AUTH_TOKEN` + `Authorization: Bearer`, like OpenRouter). |
| `<PREFIX>_ROLE` | No | Optional specialty hint shown to the Swarm Coordinator to guide automatic task routing. |

### 3. Automatic First-Run Anthropic Endpoint Verification & Caching

When `/all-in-1-swarm` starts, it calls `coding_bridge_status(verify_new: true)`:
1. Every newly added or modified provider (keyed by a SHA-256 fingerprint of `base_url | model | api_key`) is probed **once** with a tiny 16-token `POST <BASE_URL>/v1/messages` request (`x-api-key` + `anthropic-version: 2023-06-01`).
2. A provider only enters `ready_providers` if the endpoint returns HTTP `200` with a valid Anthropic Messages JSON body (`type: "message"` or `content` array). Non-Anthropic (e.g., OpenAI `choices`) payloads, `401` auth errors, or bad model IDs are caught immediately with clear diagnostics.
3. Verified fingerprints are cached in `~/.gemini/antigravity/plugin_data/coding-bridge/probe-cache.json` (`0600`), so future `/all-in-1-swarm` runs incur **zero probe latency**. Pass `force_verify: true` anytime to re-test.

---

## Using `/all-in-1-swarm`

### 1. Auto-Routed (Let Antigravity's Main Model Decide)
```text
/all-in-1-swarm Refactor the authentication and billing modules, add unit tests, and generate a 1536x1024 login hero illustration at assets/login-hero.png
```
The Coordinator checks `codex_status` and `coding_bridge_status(verify_new: true)`, automatically assigns tracks across all verified workers (`codex-worker`, `glm-worker`, `minimax-worker`, plus any custom `<prefix>-worker`), routes the image to `codex-assets` (`codex_generate_image`), adds a cross-model `@verifier` and `@monitor`, and lands all changes cleanly.

### 2. User-Specified Model Assignments
```text
/all-in-1-swarm Have codex build the backend state machine and generate 2 transparent character sprites, glm build the UI, deepseek write the integration tests, and minimax act as cross-model verifier
```
Explicit instructions after `/all-in-1-swarm` always take precedence over automatic routing.

### 3. Smoke-Testing Before Your First Swarm
In a new Antigravity chat, run:
```text
Call codex_status and coding_bridge_status(verify_new=true) and summarize all ready models, effort defaults, and worker names.
```

---

## Developer Guide: How `coding-bridge` Works & How to Write Your Own Bridge

If you want to understand, customize, or build your own Antigravity MCP bridge plugin, here is the exact blueprint used by `plugins/coding-bridge/`.

### 1. Antigravity Plugin Layout
```text
plugins/coding-bridge/
├── plugin.json                      # Manifest (name, displayName, version, description, logo, suggestedPrompts)
├── mcp_config.json                  # Registers stdio MCP server; namespaced as <plugin-name>_<server-key>
├── assets/logo.svg                  # 128x128 square icon legible on light & dark themes
├── scripts/coding-mcp-server.mjs    # Executable (0755) Node.js stdio MCP + CLI server (0 npm deps)
└── skills/coding-swarm/SKILL.md     # Progressive-disclosure instructions for the agent
```

Key Antigravity plugin variables supported inside `mcp_config.json`:
- `${PLUGIN_ROOT}` — absolute path to the installed plugin directory
- `${PLUGIN_DATA}` — persistent writable directory (`~/.gemini/antigravity/plugin_data/<plugin-name>`) ideal for caches like `probe-cache.json`
- `timeoutSeconds` — set to `600` (10 minutes) so long coding/testing runs never time out prematurely

### 2. Zero-npm-Dependency Stdio MCP Server Pattern
`scripts/coding-mcp-server.mjs` implements MCP over stdio with zero npm dependencies:
- **Framing**: Newline-delimited JSON-RPC 2.0 on `stdin`/`stdout` (never print logs to `stdout`; all diagnostics go to `stderr`).
- **Required methods**: `initialize` (echo client's `protocolVersion`), `ping`, `tools/list`, `tools/call`. Never reply to JSON-RPC notifications (messages without `id`).
- **Graceful shutdown**: Track `inFlight` async tool calls and exit on `rl.on("close")` only when `inFlight === 0`.
- **Timeout safety**: Guard every spawned CLI with `SIGTERM` → 5s grace → `SIGKILL` so stuck subprocesses never leak.

### 3. Subprocess Isolation with `claude --bare -p`
Why `coding-bridge` never touches your personal Claude Code account or settings:
```js
const args = [
  "--bare",                  // Skips keychain/OAuth, hooks, plugins, LSP, auto-memory, CLAUDE.md
  "-p",                      // Non-interactive print mode (reads prompt from stdin)
  "--output-format", "json", // Single structured JSON envelope with session_id, result, usage
  "--model", model,
  ...(effort ? ["--effort", effort] : []),
];
```
And per-child environment variables:
```js
ANTHROPIC_BASE_URL = baseUrl;
ANTHROPIC_API_KEY = apiKey;              // Strictly required under --bare
ANTHROPIC_MODEL = model;
ANTHROPIC_DEFAULT_HAIKU_MODEL = model;   // Prevents internal compaction/subtasks from requesting real Claude IDs
ANTHROPIC_DEFAULT_SONNET_MODEL = model;
ANTHROPIC_DEFAULT_OPUS_MODEL = model;
CLAUDE_CODE_SUBAGENT_MODEL = model;
CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
// Also delete ANTHROPIC_AUTH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN, CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY
```

### 4. Permission Modes Mapped to Swarm Roles
| `mode` | Underlying Claude CLI Flags | Intended Swarm Role |
| :--- | :--- | :--- |
| `"edit"` (default) | `--permission-mode bypassPermissions --allow-dangerously-skip-permissions` | Coding workers inside isolated `workspace: "share"` working copies |
| `"accept-edits"` | `--permission-mode acceptEdits --permission-prompts none` | File edits only; denies shell execution |
| `"readonly"` | `--permission-mode dontAsk --allowedTools Read Grep Glob "Bash(git status*)" "Bash(git diff*)" "Bash(git show*)" "Bash(git log*)" --disallowedTools Edit Write NotebookEdit` | Read-only investigators & `@verifier` (`coding_agent_review`) |

### 5. Validating & Testing Your Changes
```bash
# 1. Strict Antigravity plugin validation
agy plugin validate --strict ~/.gemini/config/plugins/coding-bridge
agy plugin validate --strict ~/.gemini/config/plugins/codex-bridge

# 2. Direct stdio JSON-RPC smoke test
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"coding_bridge_status","arguments":{"verify_new":true}}}' \
  | node ~/.gemini/config/plugins/coding-bridge/scripts/coding-mcp-server.mjs
```

---

## Best Practices & Troubleshooting

- **Keep secrets safe**: Never commit `~/.config/coding-bridge.env` or API keys to Git. Keep its permissions at `0600`.
- **Control concurrency**: Keep concurrent workers per external provider to **2–4** to stay within provider rate limits.
- **After updating MCP tool schemas**: Restart the running MCP server in Antigravity (**Customizations → Installed → MCP Servers → Restart**) or toggle the plugin off/on so Antigravity refreshes `tools/list`.
- **Custom provider fails probe with HTTP 200**: You likely pasted an OpenAI-compatible URL (e.g. `.../v1`) instead of the provider's Anthropic Messages endpoint (e.g. `.../anthropic`). Update `<PREFIX>_BASE_URL` in `~/.config/coding-bridge.env` and re-run `coding_bridge_status(verify_new: true)`.
- **macOS GUI `ENOENT` for `node` / `codex` / `claude`**: Re-run `./install.sh` from your normal shell so it pins your absolute binary paths into the installed `mcp_config.json`.

---

## Repository Layout

```text
all-in-1-swarm/
├── README.md
├── LICENSE
├── CONTRIBUTING.md
├── assets/
│   └── banner.png                                   # README hero banner artwork
├── install.sh                                       # Portable macOS/Linux installer
├── coding-bridge.env.example                        # Template for built-in & custom <PREFIX>_* providers
├── skills/
│   └── all-in-1-swarm/
│       ├── SKILL.md                                 # Drop-in /all-in-1-swarm coordinator skill
│       └── references/
│           └── routing-and-briefs.md                # Copy-ready worker briefs & routing heuristics
└── plugins/
    ├── codex-bridge/                                # OpenAI Codex OAuth MCP + CLI plugin
    └── coding-bridge/                               # Anthropic-compatible multi-model MCP + CLI plugin
```

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines and validation steps.

## License

[MIT](./LICENSE) © MaxInGaussian
