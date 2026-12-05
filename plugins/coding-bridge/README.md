# Coding Bridge for Antigravity

Bridges **GLM-5.4**, **MiniMax-M4**, and **any custom Anthropic-compatible API endpoint** (`<PREFIX>_BASE_URL`, `<PREFIX>_API_KEY`, `<PREFIX>_MODEL`, `<PREFIX>_MODEL_EFFORT`) into Antigravity and `/swarm` via a zero-dependency local MCP server backed by isolated `claude --bare -p` subprocesses (never touches your personal Claude Code OAuth/keychain or global hooks).

## Setup (Hot-Reloaded, Zero Restart)
Edit `~/.config/coding-bridge.env` (mode `0600`) and fill in any providers you want to enable. See `../../coding-bridge.env.example` for Global, Mainland China, and custom provider examples.

## Tools Provided
- `coding_bridge_status` — Auto-discover built-in and custom providers, run first-time Anthropic `/v1/messages` handshake verification (cached by config fingerprint), and inspect `default_model` / `default_effort`
- `coding_agent_run` — Run a task on any configured provider (returns `session_id`)
- `coding_agent_reply` — Resume an existing `session_id` for multi-turn fixes
- `coding_agent_review` — Strict read-only cross-model code review for Swarm `@verifier`
