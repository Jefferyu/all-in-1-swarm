# Coding Bridge for Antigravity

Bridges native Claude, Grok, and Cursor Agent CLI OAuth, Anthropic-compatible APIs, and custom endpoints into Antigravity and `/swarm` via a zero-dependency local MCP server. API providers use isolated Claude subprocesses; OAuth providers use their respective official CLI login.

## Setup (Hot-Reloaded, Zero Restart)
Edit `~/.config/coding-bridge.env` (mode `0600`) and fill in any providers you want to enable. See `../../coding-bridge.env.example` for Global, Mainland China, and custom provider examples.

## Grok OAuth

Install the `grok` CLI and run `grok login` (or `grok login --device-auth` on a headless machine). `grok-oauth` is enabled automatically when installed and logged in. The aliases `grok-build` and `xai-oauth` select this provider; `grok` remains an alias for the API-key provider `xai`. Set `GROK_BIN` in the server environment to override binary discovery. The installer pins the detected path.

The hot-reloaded env file accepts `GROK_OAUTH_ENABLED=false` to opt out, `GROK_OAUTH_MODEL` to override the CLI default, `GROK_OAUTH_MODEL_EFFORT` or `GROK_OAUTH_EFFORT` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`), and `GROK_OAUTH_ROLE`. Grok subprocesses clear `XAI_API_KEY` and `GROK_API_KEY` so OAuth is used. Status uses `grok models` without API keys.

Grok edit mode auto-approves actions; accept-edits uses `acceptEdits`. Readonly and review use Grok's read-only sandbox and read/search/list tools, with web search disabled. Since terminal access is disabled, the bridge supplies the requested Git diff to reviews; untracked file contents are not included. Grok sessions can be resumed with `coding_agent_reply`; `ephemeral: true` is unsupported and rejected.

## Cursor Agent CLI OAuth

Install the official Cursor Agent CLI (`cursor-agent` / `agent`) and run `cursor-agent login` (or `agent login`). `cursor-oauth` is enabled automatically when installed and logged in (`cursor-agent status`). The aliases `cursor`, `cursor-agent`, and `cursor-cli` select this provider. Set `CURSOR_BIN` (or `CURSOR_AGENT_BIN`) in the server environment to override binary discovery; `install.sh` pins the detected path.

The hot-reloaded env file accepts `CURSOR_OAUTH_ENABLED=false` to opt out, `CURSOR_OAUTH_MODEL` (or `CURSOR_AGENT_MODEL`) to set a default model slug, and `CURSOR_OAUTH_ROLE`. Cursor CLI encodes reasoning effort inside the `--model` slug (e.g. `claude-opus-4-8[effort=high]` or `gpt-6.2-sol-high`); `coding_bridge_status` surfaces discovered slugs from `cursor-agent models` in `available_models` so a single Cursor subscription can route different model families to separate workers and cross-model `@verifier` reviews via per-call `model` overrides. Cursor subprocesses clear `CURSOR_API_KEY` and `GROK_BUILD_API_KEY` so subscription OAuth is always used.

Cursor edit mode runs with `--workspace <cwd> --trust --force`; `accept-edits` adds `--sandbox enabled`; `readonly` and `review` run with `--workspace <cwd> --trust --mode plan` (with the bridge supplying the requested Git diff inline for reviews). Prompts are sent via `stdin` to avoid OS `argv` length limits. Sessions resume via `--resume <session_id>`; `ephemeral: true` is unsupported and rejected.

## Tools Provided
- `coding_bridge_status` — Auto-discover built-in and custom providers, inspect Claude/Grok/Cursor OAuth status and Cursor `available_models`, run first-time Anthropic `/v1/messages` handshake verification (cached by config fingerprint), and inspect `default_model` / `default_effort`
- `coding_agent_run` — Run a task on any configured provider (returns `session_id`)
- `coding_agent_reply` — Resume an existing `session_id` for multi-turn fixes
- `coding_agent_review` — Strict read-only cross-model code review for Swarm `@verifier`
