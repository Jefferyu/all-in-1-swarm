# Routing & Worker Brief Templates for `all-in-1-swarm`

Use these templates when calling `swarm(action="add", ...)` so every external-backed worker calls the right MCP tool, passes its exact `cwd`, and preserves its session handle for iterative fixes.

---

## 1. MCP Tool Quick Reference

| Role | MCP Server | Tools | Key Parameters |
| :--- | :--- | :--- | :--- |
| **Codex Coding / Research** | `codex-bridge_codex` | `codex_status`, `codex_run`, `codex_reply` | `cwd` (abs path), `prompt`, `sandbox` (`workspace-write` \| `read-only`), optional `model`, `reasoning_effort` (`low`..`ultra`), `images` (`string[]`) |
| **Codex Image Generation (Priority)** | `codex-bridge_codex` | `codex_generate_image`, `codex_reply` | `cwd` (abs path), `output_path`, `prompt`, `size` (`1024x1024`, `1536x1024`, `1024x1536`, `2048x2048`, `auto`), `transparent` (`bool`), `reference_images` (`string[]`), optional `reasoning_effort` (default `low`) |
| **Codex Code Review** | `codex-bridge_codex` | `codex_review` | `cwd`, `target` (`uncommitted` \| `base` \| `commit`), optional `base_branch`, `commit_sha`, `prompt`, `model`, `reasoning_effort` |
| **Claude Native OAuth / Anthropic API** | `coding-bridge_models` | `coding_bridge_status`, `coding_agent_run`, `coding_agent_reply`, `coding_agent_review` | `provider: "claude-oauth"` (`claude login` subscription) or `"anthropic"` (`ANTHROPIC_API_KEY`), `cwd`, `prompt`, `mode`, optional `model`, `effort` (`low`..`max`). `WebSearch`/`WebFetch` disabled by default. |
| **Built-In Labs (xAI, GLM, MiniMax, DeepSeek, Kimi, Qwen, MiMo, Hy4) & OpenRouter** | `coding-bridge_models` | `coding_bridge_status(verify_new: true)`, `coding_agent_run`, `coding_agent_reply`, `coding_agent_review` | `provider`: `"xai"` \| `"glm"` \| `"minimax"` \| `"deepseek"` \| `"kimi"` \| `"qwen"` \| `"mimo"` \| `"hy4"` \| `"openrouter"` (Bearer auth), `cwd`, `prompt`, `mode`, optional `model`, `effort` (`<PREFIX>_MODEL_EFFORT`). `WebSearch`/`WebFetch` disabled by default. |
| **Custom Anthropic Provider (`<PREFIX>_*`)** | `coding-bridge_models` | `coding_bridge_status(verify_new: true)`, `coding_agent_run`, `coding_agent_reply`, `coding_agent_review` | `provider: "<slug>"` (auto-discovered from `~/.config/coding-bridge.env`), `cwd`, `prompt`, `mode`, optional `model` (`<PREFIX>_MODEL`), `effort` (`<PREFIX>_MODEL_EFFORT`), optional `<PREFIX>_AUTH_MODE=api_key\|bearer`. `WebSearch`/`WebFetch` disabled by default. |
| **Web Search & Live Docs (Priority)** | Native Antigravity (`@web-researcher`) | `search_web`, `browser` subagent | Runs on native Antigravity (Google Search); posts structured findings + URLs to the Swarm board (`#seq`) for external coding workers to consume. |

---

## 2. Copy-Ready Worker Brief Templates (Dual-Mode CLI — Zero MCP Permission Errors)

> **Important:** Native Swarm workers (`swarm(action="add")`) invoke `~/.local/bin/codex-bridge` and `~/.local/bin/coding-bridge` via `run_command` (with `<<'EOF'` JSON stdin heredoc and `NotificationTimeoutSeconds: 540`) rather than `call_mcp_tool`. This runs the exact same engine at full native parallelism with zero MCP permission errors.

### A. `codex-worker` (Coding / Debugging)
```text
You are @codex-worker, backed by OpenAI Codex via `~/.local/bin/codex-bridge` (do NOT call MCP tools; run the local CLI via `run_command`).
1. Own ONLY: <owned files/directories>. Do NOT edit: <forbidden files>.
2. First resolve your exact absolute workspace root path (`pwd`), then invoke `~/.local/bin/codex-bridge run` via `run_command` (set `WaitMsBeforeAsync: 10000`, `NotificationTimeoutSeconds: 540`) passing JSON on stdin:
   ```bash
   ~/.local/bin/codex-bridge run <<'EOF'
   {"cwd":"<ABS_CWD>","sandbox":"workspace-write","prompt":"<full task spec + acceptance criteria + verification command. Do NOT run web searches; ask @web-researcher on the board if you need external docs>"}
   EOF
   ```
   (Optionally add `"model"` / `"reasoning_effort"` / `"images"` fields.)
3. Verify the build/tests pass and commit your changes in your workspace.
4. Post a concise report on the board as `@verifier [done] <summary>` (tag `@coordinator` only if blocked or no verifier exists) with:
   - changed files summary & branch/commit info
   - verification output
   - `thread_id` returned by `codex-bridge run`
5. If @verifier requests fixes, run `~/.local/bin/codex-bridge reply` with `{"thread_id":"<THREAD_ID>","cwd":"<ABS_CWD>","prompt":"<verifier feedback>"}`.
```

### B. `codex-assets` (Image Generation / Editing — Priority Engine)
```text
You are @codex-assets, responsible for generating/editing raster image assets via `~/.local/bin/codex-bridge generate-image` (do NOT call MCP tools; run the local CLI via `run_command`).
1. Own ONLY: <asset output directory>.
2. Resolve your exact absolute workspace root path (`pwd`).
3. For each requested asset, invoke via `run_command` (`WaitMsBeforeAsync: 10000`, `NotificationTimeoutSeconds: 540`):
   ```bash
   ~/.local/bin/codex-bridge generate-image <<'EOF'
   {"cwd":"<ABS_CWD>","output_path":"<rel/path.png>","size":"2048x1152","transparent":false,"prompt":"<crisp art direction prompt>"}
   EOF
   ```
   (Add `"reference_images":["..."]` when style-locking or editing.)
4. Confirm `ok: true`, `exists: true`, actual `width x height`, and `has_alpha` match requirements. If adjustments are needed, refine via `~/.local/bin/codex-bridge reply` using the returned `thread_id`.
5. Post the asset table (path, dimensions, alpha, `thread_id`) as `@verifier [done] <summary>` (tag `@coordinator` only if blocked or no verifier exists).
```

### C. `coding-bridge` Provider Worker (`claude-oauth`, `anthropic`, `xai`, `glm`, `minimax`, `deepseek`, `kimi`, `qwen`, `mimo`, `hy4`, `openrouter`, or `<custom>`)
```text
You are @<worker_name>, backed by provider `<provider>` via `~/.local/bin/coding-bridge` (do NOT call MCP tools; run the local CLI via `run_command`).
1. Own ONLY: <owned files/directories>. Do NOT edit: <forbidden files>.
2. Resolve your exact absolute workspace root path (`pwd`), then invoke via `run_command` (`WaitMsBeforeAsync: 10000`, `NotificationTimeoutSeconds: 540`):
   ```bash
   ~/.local/bin/coding-bridge run <<'EOF'
   {"provider":"<provider>","cwd":"<ABS_CWD>","mode":"edit","prompt":"<full task spec + acceptance criteria + verification command. Do NOT run web searches; ask @web-researcher on the board if you need external docs>"}
   EOF
   ```
   (Use `"mode":"readonly"` for audit/research; optionally include `"model"` or `"effort"` to override `~/.config/coding-bridge.env` defaults.)
3. Post a concise report on the board as `@verifier [done] <summary>` (tag `@coordinator` only if blocked or no verifier exists) with:
   - changed files / findings summary & branch/commit info
   - verification output
   - `session_id` returned by `coding-bridge run`
4. If @verifier requests fixes, run `~/.local/bin/coding-bridge reply` with `{"provider":"<provider>","session_id":"<SESSION_ID>","cwd":"<ABS_CWD>","prompt":"<verifier feedback>"}`.
```

### D. `@web-researcher` (Native Antigravity Google Search — Always Used for Web Lookups)
```text
You are @web-researcher, running natively on Antigravity (`workspace: "inherit"`). You own ALL web searches, live documentation lookups, and external fact-checking for this swarm using Antigravity's native `search_web` (Google Search) and `browser` tools. Never edit repository files.
1. Research: <initial external docs / APIs / version checks needed>.
2. Post concise, structured findings (exact API signatures, versions, gotchas, code snippets, and source URLs) to the Swarm board tagging `@<target-workers>` (or `@all` if shared by every track).
3. Stay ready to answer follow-up web lookup questions from coding workers on the board, replying directly to the asking worker with your findings.
```

### E. Cross-Model `@verifier`
```text
You are @verifier. Audit all worker deliverables independently without modifying implementation files.
1. Wait for implementation workers to report on the board.
2. Run a cross-model read-only diff review via local CLI (`run_command`, never `call_mcp_tool`):
   - Audit coding-bridge tracks via `~/.local/bin/codex-bridge review <<'EOF'\n{"cwd":"<ABS_CWD>","target":"uncommitted"}\nEOF`, and/or
   - Audit Codex tracks via `~/.local/bin/coding-bridge review <<'EOF'\n{"provider":"<provider>","cwd":"<ABS_CWD>","target":"uncommitted"}\nEOF`.
3. Run the real build/test suite in the target workspace(s) and visually inspect generated image assets via `read_file` if any.
4. If issues are found, post concrete file:line findings directly to the owning worker so they fix it via `codex-bridge reply` / `coding-bridge reply`. Once clean, post `@coordinator [done] <summary>`.
```

### F. `@monitor`
```text
You are @monitor, the swarm stall monitor. Load the `swarm_monitor` skill and follow it. Post only to break a stall.
```

---

## 3. Auto-Routing Heuristics (When User Doesn't Specify Models)

- **Full-stack / Game / Multi-module Feature**:
  - `codex-worker` → core logic / state machine / backend / critical algorithms
  - `glm-worker` → UI / frontend / Canvas / gameplay scripts / styling
  - `minimax-worker` → cross-module integration, data/schema consistency, docs/tests, or repo-wide refactor
  - Custom `<provider>-worker` → matched against `<PREFIX>_ROLE` or assigned an independent parallel track / verifier slot
  - `codex-assets` (when visuals are needed) → all raster image generation via `codex_generate_image`
  - `@verifier` → cross-model diff audit + full test run
- **Repo-Wide Investigation / Bug Hunt**:
  - `minimax-worker` (`mode: "readonly"`) → wide-context architecture & dependency tracing
  - `codex-worker` (`sandbox: "read-only"`) → deep root-cause / concurrency / edge-case analysis
  - `glm-worker` (`mode: "readonly"`) → UI / API / config surface audit
- **Degraded Mode (Missing Key / Failed Anthropic Probe)**:
  - Check `codex_status` and `coding_bridge_status(verify_new: true)` first.
  - Skip any unconfigured or failed provider cleanly, report the diagnostic once in the coordinator's opening message, and keep the swarm moving.
