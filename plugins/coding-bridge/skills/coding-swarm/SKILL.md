---
name: coding-swarm
description: Delegate coding, long-context analysis, or independent code review to Claude OAuth (`claude login`), Grok OAuth (`grok login`), Cursor Agent CLI OAuth (`cursor-agent login`), Anthropic API, xAI Grok, GLM-5.4, MiniMax-M4, DeepSeek, Kimi, Qwen, OpenRouter, and any custom Anthropic-compatible `<PREFIX>_*` provider via the coding-bridge MCP tools—especially inside /swarm and /all-in-1-swarm workflows.
---

# Coding Bridge Swarm Playbook (Multi-Provider Anthropic Pool)

Use the `coding-bridge` MCP tools (`coding_bridge_status`, `coding_agent_run`, `coding_agent_reply`, `coding_agent_review`) to delegate implementation, repository-scale reasoning, or cross-model review across:
- **Anthropic Native OAuth (`claude-oauth`)** — uses your local `claude login` subscription cleanly (no `--bare`, isolated from hooks/settings/MCPs, clears API key overrides)
- **Grok Native OAuth (`grok-oauth`)** — uses `grok login` (or `grok login --device-auth`); aliases `grok-build` and `xai-oauth`. The `grok` alias remains the API-key provider `xai`. Grok subprocesses clear API key overrides.
- **Cursor Agent CLI Native OAuth (`cursor-oauth`)** — uses `cursor-agent login` (or `agent login`); aliases `cursor`, `cursor-agent`, `cursor-cli`. Exposes multiple frontier model families under a single Cursor subscription (`available_models` from `cursor-agent models`); effort is encoded in the `--model` slug (e.g., `claude-opus-4-8[effort=high]` or `gpt-6.2-sol-high`). Subprocesses clear `CURSOR_API_KEY` and `GROK_BUILD_API_KEY`.
- **Anthropic Direct API (`anthropic`)** — official `https://api.anthropic.com` (`--bare` isolated, coexists with `claude-oauth`)
- **Artificial Analysis Top non-Big-3 providers**: `xai` (`grok-4.7`), `glm` (`glm-5.4`), `minimax` (`MiniMax-M4`), `deepseek` (`deepseek-flash`), `kimi` (`kimi-k3.1-pro`), `qwen` (`qwen4-max`), `mimo` (`mimo-v2.6-pro`), `hy4` (`hy4`)
- **OpenRouter (`openrouter`)** — Bearer auth mode (`https://openrouter.ai/api`), routing any OpenRouter model slug over Anthropic Messages API
- **Any custom `<PREFIX>_*` Anthropic-compatible provider** added to `~/.config/coding-bridge.env` (`_BASE_URL`, `_API_KEY`, `_MODEL`, optional `_MODEL_EFFORT`, `_AUTH_MODE=api_key|bearer`, `_ROLE`)

## Available Tools

- `coding_bridge_status`: Checks `claude auth status` (for `claude-oauth`), `grok models` without API keys (for `grok-oauth`), and `cursor-agent status` + `cursor-agent models` without API keys (for `cursor-oauth`), and hot-discovers all built-in and custom `<PREFIX>_*` providers from `~/.config/coding-bridge.env`. By default (`verify_new: true`), runs a fast 16-token Anthropic `/v1/messages` handshake once for any newly added or changed API provider (cached on success).
- `coding_agent_run`: Run a task on any ready `provider` slug in a target `cwd` (`mode`: `"edit"` | `"readonly"` | `"accept-edits"`). `WebSearch`/`WebFetch` are disabled by default for Claude/Grok providers so web lookups stay on Antigravity's native Google Search. Returns `session_id`.
- `coding_agent_reply`: Continue an existing `session_id` on the same `provider` and `cwd`.
- `coding_agent_review`: Run a strict read-only review on `uncommitted`, `base` branch, or `commit` SHA using any ready `provider`. Grok read-only mode disables terminal access and Cursor review runs in `--trust --mode plan`; for both, the bridge supplies the Git diff inline (excluding untracked file contents). Neither Grok nor Cursor supports `ephemeral: true`.

## Rules When Used Inside `/swarm`

### For the Swarm Coordinator
1. **Use lightweight shell workers**: Pin external-bridge Swarm workers to a fast, quota-friendly Antigravity model (such as `Gemini 4 Hydrogen`) so Antigravity quota is conserved while external models perform the heavy coding and analysis.
2. **Isolate parallel editors**: Whenever 2+ workers edit files concurrently, assign each editing worker `workspace: "share"` and instruct it to pass its own absolute working directory as `cwd`.
3. **Play to each model's strengths**:
   - `provider: "glm"` (`glm-5.4`): Strong general software engineering, frontend/UI/Canvas/game coding, multimodal coding.
   - `provider: "minimax"` (`MiniMax-M4`): 1M context window—especially strong for repository-wide refactors, cross-module tracing, and deep auditing.
   - Any custom `<provider>`: Route using `role_hint` (`<PREFIX>_ROLE`) or model specialty.
4. **Cross-model verification**: Pair workers and verifiers across different model families (e.g., have `minimax` or `codex` review `glm`'s diffs, or `glm` review `codex`'s diffs).

### For a Coding-Bridge Swarm Worker
1. Confirm your exact absolute workspace directory path (`cwd`) before calling `coding_agent_run`.
2. Pass a self-contained `prompt` listing owned files, forbidden files, acceptance criteria, and exact test/verification commands.
3. Save the returned `session_id`. If `@verifier` or the coordinator requests changes, call `coding_agent_reply` with the same `provider` and `session_id`.
4. Keep Swarm board posts concise: summarize changed files, test outcomes, and your `session_id` rather than pasting raw tool logs.
