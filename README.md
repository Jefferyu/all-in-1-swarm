<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<div align="center">
  <h1>🐝 all-in-1-swarm</h1>
  <p><strong>One slash command turns Antigravity's native <code>/swarm</code> into a multi-model engineering team using your existing subscriptions — OpenAI Codex, Claude Max, GLM, MiniMax, DeepSeek, Kimi, Qwen, MiMo, Hy4, OpenRouter &amp; custom providers. Zero OAuth proxies, zero npm dependencies.</strong></p>
</div>

<p align="center">
  <a href="https://github.com/MaxInGaussian/all-in-1-swarm/actions/workflows/validate.yml"><img src="https://github.com/MaxInGaussian/all-in-1-swarm/actions/workflows/validate.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/MaxInGaussian/all-in-1-swarm/releases"><img src="https://img.shields.io/github/v/release/MaxInGaussian/all-in-1-swarm?color=blue" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/npm%20deps-0-brightgreen" alt="Zero npm dependencies">
  <a href="https://github.com/MaxInGaussian/all-in-1-swarm/stargazers"><img src="https://img.shields.io/github/stars/MaxInGaussian/all-in-1-swarm?style=social" alt="GitHub stars"></a>
</p>

<p align="center">
  <img src="assets/demo-swarm.svg" alt="all-in-1-swarm live split-screen multi-model orchestration demo" width="900">
  <br>
  <em>Left: <code>/all-in-1-swarm</code> live terminal flow · Right: <code>agy</code> Commander Bee dispatching parallel provider bees &amp; cross-model verification</em>
</p>

---

## ⚡ 30-Second Quick Start

```bash
curl -fsSL https://raw.githubusercontent.com/MaxInGaussian/all-in-1-swarm/main/install.sh | bash
```

1. **Sign in via official CLIs** — `codex login` for ChatGPT Plus/Pro, `claude login` for Claude Pro/Max — and/or add API keys in `~/.config/coding-bridge.env` (`chmod 600`).
2. **Restart/reload Antigravity** so the plugins & `/all-in-1-swarm` skill are discovered.
3. **Invoke the swarm:**

```text
/all-in-1-swarm Refactor auth + billing, add unit tests, and ship a 1536x1024 login hero at assets/login-hero.png
```

Prefer explicit assignment? Name the bees:

```text
/all-in-1-swarm Codex handles backend, Claude reviews security, GLM builds UI
```

The installer copies both bridge plugins into `~/.gemini/config/plugins/`, pins absolute binary
paths, writes the `~/.local/bin/{codex-bridge,coding-bridge}` CLI shims, symlinks the global skill,
and seeds `~/.config/coding-bridge.env` at `0600` — never overwriting credentials you already have.

### What you get on the first run

- **A genuinely heterogeneous team** — Codex, Claude, GLM, MiniMax, DeepSeek, Kimi, Qwen, MiMo, Hy4, OpenRouter, native Gemini, plus any custom gateway you add later.
- **True parallelism** — every coding bee edits its own isolated `workspace: "share"` copy and reports over the live Swarm Message Board.
- **Adversarial verification** — a *different model family* audits the diff and runs the real test suite before anything lands.
- **Specialized routing** — web search stays on Antigravity's native Google Search; raster images go to Codex `image_gen`.
- **Graceful degradation** — unconfigured backends are simply skipped, never fatal.

---

## Why not just use `/swarm`?

| Capability | Native `/swarm` | **`all-in-1-swarm`** |
| :--- | :--- | :--- |
| **Model Diversity** | Gemini family only | **12 built-in external providers + native Gemini + unlimited custom `<PREFIX>_*`** |
| **Subscription Reuse** | Antigravity quota only | Reuses existing **ChatGPT Plus/Pro, Claude Pro/Max, & CN/Global Coding Plans** |
| **Auth & Official CLI Safety** | N/A | Invokes official local `codex` and `claude` CLIs directly — **no third-party OAuth reverse proxies, no token scraping** |
| **Cross-Model Review** | Same model family reviews itself | **True cross-family adversarial `@verifier` fix loops** on real diffs + real test suites |
| **Specialized Routing** | One model for everything | Web search pinned to **Antigravity native Google Search**; raster image gen prioritized to **Codex `image_gen`** |
| **Swarm Child-Worker MCP** | MCP blocked inside child workers | **Dual-mode MCP + `~/.local/bin/{codex-bridge,coding-bridge}` CLI shims** sidestep child-worker MCP restrictions transparently |
| **Runtime Footprint** | — | **Zero npm dependencies** — pure Node.js stdlib, single-file ESM bridges |

You keep every native superpower — live Swarm Board, Graph replay, `workspace: "share"` parallel
isolation, `@monitor` stall recovery, multi-turn `thread_id` fix loops. You just stop being limited
to a single model family.

---

## 🐝 Meet the Swarm

<p align="center"><img src="assets/banner.png" alt="all-in-1-swarm Q-style multi-model swarm banner" width="840"></p>

**12 built-in external providers** — `codex` (ChatGPT OAuth) + **11 `coding-bridge` built-in
providers** — plus native Gemini & Google Search, plus unlimited custom `<PREFIX>_*` endpoints:

| Provider | Auth | Default model | Best at |
| :--- | :--- | :--- | :--- |
| `codex` | ChatGPT OAuth | `gpt-6.2-sol` | Deep coding, strict review, raster images |
| `claude-oauth` | Claude Pro/Max | CLI default | Long-context architecture & audits |
| `anthropic` | API key | `claude-opus-5-5` | Hard reasoning, spec writing |
| `xai` | API key | `grok-4.7` | Fast iteration, broad coverage |
| `glm` | API key | `glm-5.4` | CN/Global coding-plan workhorse |
| `minimax` | API key | `MiniMax-M4` | Parallel UI & feature tracks |
| `deepseek` | API key | `deepseek-flash` | Cheap, fast test generation |
| `kimi` | API key | `kimi-k3.1-pro` | Huge-context refactors |
| `qwen` | API key | `qwen4-max` | Multilingual docs & code |
| `mimo` | API key | `mimo-v2.6-pro` | Token-plan throughput |
| `hy4` | API key | `hy4` | Tencent Cloud plan tasks |
| `openrouter` | Bearer | `anthropic/claude-sonnet-5.5` | Any model slug on demand |
| `gemini` | Native | Antigravity default | Search, orchestration, shell workers |

Everything is hot-reloaded from `~/.config/coding-bridge.env`, verified once per credential
fingerprint via a cached `POST <BASE_URL>/v1/messages` probe, and exposed as `@<provider>-worker` bees.

---

## Real workflows to try

```text
/all-in-1-swarm Migrate this repo to ESM, keep tests green, and have a second model verify every diff
```

```text
/all-in-1-swarm Kimi refactors the legacy parser, DeepSeek writes characterization tests, Codex reviews security
```

```text
/all-in-1-swarm Research the current OAuth device-flow spec, then implement it and generate a 1536x1024 hero image
```

Explicit assignments always override automatic routing; leave them out and the Coordinator picks
bees from the verified provider list based on capability, context size, and current load.

---

<details>
<summary><strong>All 12 Built-In Providers, Default Models &amp; Global/China Endpoints</strong></summary>

<br>

| Provider *(aliases)* | Auth Mode | Default Model | Global Endpoint | China / Plan Endpoint |
| :--- | :--- | :--- | :--- | :--- |
| **`codex`** | ChatGPT OAuth (`codex login`) | `gpt-6.2-sol` | Local Codex CLI | — |
| **`claude-oauth`** *(claude)* | Native `claude login` | Claude CLI default *(or `CLAUDE_OAUTH_MODEL`)* | First-party Anthropic | — |
| **`anthropic`** *(claude-api)* | `api_key` (`--bare`) | `claude-opus-5-5` | `https://api.anthropic.com` | — |
| **`xai`** *(grok)* | `api_key` (`--bare`) | `grok-4.7` | `https://api.x.ai` | — |
| **`glm`** *(zai, zhipu)* | `api_key` (`--bare`) | `glm-5.4` | `https://api.z.ai/api/anthropic` | CN `https://open.bigmodel.cn/api/anthropic` |
| **`minimax`** | `api_key` (`--bare`) | `MiniMax-M4` | `https://api.minimax.io/anthropic` | CN `https://api.minimaxi.com/anthropic` |
| **`deepseek`** | `api_key` (`--bare`) | `deepseek-flash` | `https://api.deepseek.com/anthropic` | — |
| **`kimi`** *(moonshot)* | `api_key` (`--bare`) | `kimi-k3.1-pro` | `https://api.moonshot.ai/anthropic` | CN `https://api.moonshot.cn/anthropic` |
| **`qwen`** *(dashscope)* | `api_key` (`--bare`) | `qwen4-max` | `https://dashscope-intl.aliyuncs.com/apps/anthropic` | CN `https://dashscope.aliyuncs.com/apps/anthropic` |
| **`mimo`** *(xiaomi)* | `api_key` (`--bare`) | `mimo-v2.6-pro` | `https://api.xiaomimimo.com/anthropic` | Token Plan `https://token-plan-{cn,sgp,ams}.xiaomimimo.com/anthropic` |
| **`hy4`** *(hunyuan, tencent)* | `api_key` (`--bare`) | `hy4` | `https://tokenhub.tencentmaas.com/plan/anthropic` | — |
| **`openrouter`** *(or)* | `bearer` | `anthropic/claude-sonnet-5.5` | `https://openrouter.ai/api` | — |

**Notes**

- **`claude-oauth`** is enabled automatically whenever `claude auth status` reports `loggedIn: true`. It coexists cleanly with the `anthropic` API-key provider in the same swarm. Set `CLAUDE_OAUTH_ENABLED=false` to opt out.
- **Regional accounts** — Z.ai/Zhipu, MiniMax, Moonshot/Kimi, and Alibaba/Qwen issue separate keys for Global vs Mainland China platforms. Match `*_BASE_URL` to the platform where the key was issued; mixing them returns `401`.
- **`openrouter`** uses `bearer` mode (`Authorization: Bearer`, `ANTHROPIC_API_KEY=""`). Pass any OpenRouter slug via `OPENROUTER_MODEL`, e.g. `x-ai/grok-4.7`, `deepseek/deepseek-v4.1-flash`. Do **not** append `/v1` to `https://openrouter.ai/api`.
- Every API `*_BASE_URL` must speak the Anthropic Messages API (`POST <BASE_URL>/v1/messages`) — never an OpenAI `/v1` chat endpoint.
- See [`coding-bridge.env.example`](coding-bridge.env.example) for the full commented template.

</details>

<details>
<summary><strong>Add Any Custom <code>&lt;PREFIX&gt;_*</code> Provider (Zero Code Changes)</strong></summary>

<br>

Append an uppercase prefix block to `~/.config/coding-bridge.env`. It is picked up on the next tool call — **no restart, no code changes** — and becomes an `@<prefix>-worker` bee:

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
| `<PREFIX>_BASE_URL` | Yes | Anthropic-compatible base URL (the server appends `/v1/messages`). |
| `<PREFIX>_API_KEY` | Yes | Sent via `x-api-key` (`api_key`) or `Authorization: Bearer` (`bearer`). |
| `<PREFIX>_MODEL` | Yes | Model id mapped to every internal Claude Code model slot. |
| `<PREFIX>_MODEL_EFFORT` | No | `low`, `medium`, `high`, `xhigh`, `max` (also accepts `<PREFIX>_EFFORT`). Per-call `effort` wins. |
| `<PREFIX>_AUTH_MODE` | No | `api_key` (default, `claude --bare` + `x-api-key`) or `bearer`. |
| `<PREFIX>_ROLE` | No | Specialty hint that guides automatic coordinator routing. |

**First-run cached `/v1/messages` probe.** On startup, `/all-in-1-swarm` calls `coding_bridge_status(verify_new: true)`:

1. Each new or changed provider — keyed by a SHA-256 fingerprint of `base_url | model | api_key` — is probed **once** with a 16-token `POST <BASE_URL>/v1/messages` (`x-api-key` + `anthropic-version: 2023-06-01`).
2. A provider joins `ready_providers` only if it returns HTTP `200` with a valid Anthropic Messages body (`type: "message"` or a `content` array). OpenAI-style `choices` payloads, `401`s, and bad model ids fail loudly with actionable diagnostics.
3. Verified fingerprints are cached in `~/.gemini/antigravity/plugin_data/coding-bridge/probe-cache.json` (`0600`), so later runs incur zero probe latency. Pass `force_verify: true` to re-test.

</details>

<details>
<summary><strong>Architecture, Dual-Mode MCP + CLI Execution &amp; Security</strong></summary>

<br>

```text
User: /all-in-1-swarm <task>
  │
  ▼
Antigravity Native Swarm Coordinator (your main model)
  ├── Shared Message Board + Overview UI + @monitor stall recovery
  │
  ├── @codex-worker / @codex-assets      [Shell worker | workspace: "share"]
  │     └── codex-bridge  (Node.js stdlib, 0 npm deps)
  │           └── Local Codex CLI: exec / resume / review / built-in image_gen
  │                 └── Official ChatGPT OAuth (`codex login`)
  │
  ├── @glm-worker / @minimax-worker / @<custom>-worker   [Shell worker | workspace: "share"]
  │     └── coding-bridge  (Node.js stdlib, 0 npm deps)
  │           └── Isolated `claude --bare -p` subprocess (per-process env injection)
  │                 └── Any Anthropic Messages API endpoint (`POST <BASE_URL>/v1/messages`)
  │
  ├── @web-researcher   [Native Antigravity | workspace: "inherit"]
  │     └── Native Google Search + browser → findings posted to board (`#seq`)
  │
  └── @verifier   [Cross-model read-only diff audit + real test suite]
```

**Capability routing defaults**

| Capability | Default engine | Why |
| :--- | :--- | :--- |
| **Web search & live docs** | Antigravity native `@web-researcher` | Best search quality; findings shared once over the board. `coding-bridge` disables `WebSearch`/`WebFetch` by default so external bees stay focused on local code. |
| **Raster image generation / editing** | Codex `codex_generate_image` | Native `image_gen` over ChatGPT OAuth — no `OPENAI_API_KEY`, real alpha, up to 4K, iterative edits via `thread_id`. |
| **Parallel coding, long context, cross-review** | Codex + GLM + MiniMax + custom `<PREFIX>_*` | Isolated `workspace: "share"` editing plus cross-model `@verifier` auditing. |

**Dual-mode MCP + CLI.** Antigravity blocks MCP server access inside child Swarm worker sessions. Both bridges therefore run identically as **stdio MCP servers** (regular chats and the Coordinator) *and* as **local CLI binaries** — `~/.local/bin/codex-bridge` and `~/.local/bin/coding-bridge`, installed by `install.sh`. Every worker drives external models independently at true parallelism, and no MCP permission error ever surfaces to you.

**`claude --bare -p` isolation.** API providers run under `--bare`, which ignores your OS keychain, Claude OAuth session, global hooks, plugins, LSP, auto-memory, and `CLAUDE.md`. Per-child env injection sets `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_{HAIKU,SONNET,OPUS}_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`, and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, while deleting `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, and Bedrock/Vertex/Foundry flags. Your personal Claude Code account is never polluted.

**Permission modes mapped to swarm roles**

| `mode` | Claude CLI flags | Intended role |
| :--- | :--- | :--- |
| `"edit"` *(default)* | `--permission-mode bypassPermissions --allow-dangerously-skip-permissions` | Coding workers inside isolated `workspace: "share"` copies |
| `"accept-edits"` | `--permission-mode acceptEdits --permission-prompts none` | File edits only; denies shell execution |
| `"readonly"` | `--permission-mode dontAsk --allowedTools Read Grep Glob "Bash(git status*)" "Bash(git diff*)" "Bash(git show*)" "Bash(git log*)" --disallowedTools Edit Write NotebookEdit` | Read-only investigators and `@verifier` |

**Security.** No token scraping and no third-party OAuth reverse proxies: `codex-bridge` shells out to the official local Codex CLI and `claude-oauth` to the official `claude login` session. Credentials live only in `~/.config/coding-bridge.env` (`0600`) and in per-subprocess env vars. Read the threat model and reporting policy in [SECURITY.md](SECURITY.md).

</details>

<details>
<summary><strong>Manual Clone Install, Verification &amp; Troubleshooting</strong></summary>

<br>

**Prerequisites**

1. **Google Antigravity** (app or `agy` CLI with `/swarm` support)
2. **Node.js `>= 20`** — `node --version`
3. **OpenAI Codex CLI** — `npm install -g @openai/codex && codex --version`
4. **Claude Code CLI** — `npm install -g @anthropic-ai/claude-code && claude --version`

> Both bridges are independent. Codex CLI alone powers `codex-bridge`; Claude Code CLI plus Anthropic-compatible keys alone powers `coding-bridge`. `/all-in-1-swarm` degrades gracefully when a backend is unconfigured.

**Clone & install**

```bash
git clone https://github.com/MaxInGaussian/all-in-1-swarm.git
cd all-in-1-swarm
./install.sh
```

`install.sh` copies both plugins into `~/.gemini/config/plugins/`, pins absolute `node` / `codex` / `claude` paths into the installed `mcp_config.json`, writes the `~/.local/bin` CLI shims, symlinks `skills/all-in-1-swarm` into `~/.gemini/config/skills/`, seeds `~/.config/coding-bridge.env` at `0600` without overwriting existing keys, and validates with `agy plugin validate --strict` when `agy` is present.

**Manual copy / symlink**

```bash
mkdir -p ~/.gemini/config/plugins ~/.gemini/config/skills ~/.config ~/.local/bin
cp -R plugins/codex-bridge   ~/.gemini/config/plugins/codex-bridge
cp -R plugins/coding-bridge  ~/.gemini/config/plugins/coding-bridge
chmod +x ~/.gemini/config/plugins/codex-bridge/scripts/codex-mcp-server.mjs
chmod +x ~/.gemini/config/plugins/coding-bridge/scripts/coding-mcp-server.mjs
ln -sfn "$(pwd)/skills/all-in-1-swarm" ~/.gemini/config/skills/all-in-1-swarm
cp coding-bridge.env.example ~/.config/coding-bridge.env
chmod 600 ~/.config/coding-bridge.env
```

*On macOS GUI apps where `/opt/homebrew/bin` is off the default launchd `PATH`, replace `"command": "node"` with your `which node` path in each installed `mcp_config.json`.*

**Verification**

```bash
# Strict plugin validation
agy plugin validate --strict ~/.gemini/config/plugins/codex-bridge
agy plugin validate --strict ~/.gemini/config/plugins/coding-bridge

# Direct stdio JSON-RPC smoke test
printf '%s\n%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"coding_bridge_status","arguments":{"verify_new":true}}}' \
  | node ~/.gemini/config/plugins/coding-bridge/scripts/coding-mcp-server.mjs
```

Then, in a new Antigravity chat:

```text
Call codex_status and coding_bridge_status(verify_new=true) and summarize all ready models, effort defaults, and worker names.
```

**Troubleshooting**

- **Keep secrets safe** — never commit `~/.config/coding-bridge.env`; keep it `0600`.
- **Rate limits** — keep concurrency at 2–4 workers per external provider.
- **Stale tool schemas** — restart the MCP server (**Customizations → Installed → MCP Servers → Restart**) or toggle the plugin off/on to refresh `tools/list`.
- **Probe returns HTTP 200 but fails** — you likely pasted an OpenAI-compatible URL (`.../v1`). Use the provider's Anthropic Messages endpoint (`.../anthropic`), then re-run `coding_bridge_status(verify_new: true)`.
- **`401` on a CN/Global provider** — regional keys and endpoints must match.
- **macOS GUI `ENOENT` for `node` / `codex` / `claude`** — re-run `./install.sh` from your normal shell so absolute binary paths get pinned.
- **Image tasks landing on the wrong bee** — say so explicitly: `codex generate the hero image`.

**Uninstall**

```bash
rm -rf ~/.gemini/config/plugins/codex-bridge ~/.gemini/config/plugins/coding-bridge
rm -f  ~/.gemini/config/skills/all-in-1-swarm
rm -f  ~/.local/bin/codex-bridge ~/.local/bin/coding-bridge
# optional: rm -f ~/.config/coding-bridge.env
# optional: rm -rf ~/.gemini/antigravity/plugin_data/coding-bridge
```

</details>

<details>
<summary><strong>Repository Layout &amp; Developer Guide</strong></summary>

<br>

```text
all-in-1-swarm/
├── README.md                                        # English docs
├── README.zh-CN.md                                  # 简体中文文档
├── SECURITY.md                                      # Threat model & disclosure policy
├── CONTRIBUTING.md                                  # Contribution & validation guide
├── LICENSE                                          # MIT
├── install.sh                                       # Portable macOS/Linux installer
├── coding-bridge.env.example                        # Built-in + custom <PREFIX>_* template
├── assets/
│   ├── demo-swarm.svg                               # Split-screen animated demo
│   ├── banner.png                                   # Q-style swarm banner
│   └── social-preview.png                           # Open Graph card
├── .github/
│   ├── workflows/validate.yml                       # CI: plugin + env validation
│   ├── ISSUE_TEMPLATE/                              # Bug / feature / provider templates
│   └── PULL_REQUEST_TEMPLATE.md
├── skills/
│   └── all-in-1-swarm/
│       ├── SKILL.md                                 # Drop-in /all-in-1-swarm coordinator skill
│       └── references/routing-and-briefs.md         # Copy-ready worker briefs & heuristics
└── plugins/
    ├── codex-bridge/                                # OpenAI Codex OAuth MCP + CLI plugin
    │   ├── plugin.json
    │   ├── mcp_config.json
    │   ├── assets/logo.svg
    │   ├── scripts/codex-mcp-server.mjs             # 0-npm-dep stdio MCP + CLI server
    │   └── skills/codex-swarm/SKILL.md
    └── coding-bridge/                               # Anthropic-compatible multi-model plugin
        ├── plugin.json
        ├── mcp_config.json
        ├── assets/logo.svg
        ├── scripts/coding-mcp-server.mjs            # 0-npm-dep stdio MCP + CLI server
        └── skills/coding-swarm/SKILL.md
```

**Plugin layout notes.** `mcp_config.json` registers a stdio MCP server namespaced as `<plugin-name>_<server-key>`. Supported variables: `${PLUGIN_ROOT}` (absolute plugin dir) and `${PLUGIN_DATA}` (`~/.gemini/antigravity/plugin_data/<plugin-name>`, ideal for `probe-cache.json`). Set `timeoutSeconds: 600` so long coding runs never time out.

**Zero-dependency stdio MCP pattern.** Newline-delimited JSON-RPC 2.0 on `stdin`/`stdout`; all diagnostics to `stderr`. Implement `initialize` (echo the client's `protocolVersion`), `ping`, `tools/list`, `tools/call`; never reply to notifications (messages without `id`). Track in-flight async calls and exit on `rl.on("close")` only when idle. Guard every spawned CLI with `SIGTERM` → 5 s grace → `SIGKILL`.

**Build your own bridge.** Mirror `plugins/coding-bridge/`: a manifest, an `mcp_config.json`, a 128×128 `logo.svg` legible on light and dark themes, an executable (`0755`) single-file ESM server, and a progressive-disclosure `SKILL.md`. Then validate with `agy plugin validate --strict` and the stdio smoke test above.

</details>

---

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, local validation steps, and the plugin blueprint.

## Security

Report vulnerabilities privately and review the threat model in [SECURITY.md](SECURITY.md). Credentials never leave your machine except to the provider endpoints you configure.

## License

[MIT](LICENSE) © MaxInGaussian
