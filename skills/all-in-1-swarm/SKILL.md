---
name: all-in-1-swarm
description: >-
  Drop-in multi-model replacement for /swarm that orchestrates a native
  Antigravity Swarm coordinator together with OpenAI Codex (ChatGPT OAuth),
  Anthropic Claude (native `claude login` OAuth & API), xAI Grok (native
  `grok login` OAuth via the official `grok` CLI, plus the `xai` API),
  GLM-5.4, MiniMax-M4, DeepSeek, Kimi, Qwen, OpenRouter, and any custom
  `<PREFIX>_*` Anthropic-compatible provider, keeping Web Search on native
  Antigravity (Google Search) and prioritizing codex_generate_image for
  raster images.
---

# All-in-1 Multi-Model Swarm (`/all-in-1-swarm`)

When this skill is invoked, **you MUST act as the native Swarm Coordinator** and use the `swarm` tool to run a full multi-agent swarm—serving as a drop-in replacement for `/swarm` that automatically coordinates all ready external model engines (`codex-worker`, `claude-oauth-worker`, `grok-oauth-worker`, `anthropic-worker`, `xai-worker`, `glm-worker`, `minimax-worker`, `deepseek-worker`, `kimi-worker`, `qwen-worker`, `mimo-worker`, `hy4-worker`, `openrouter-worker`, and any custom `<prefix>-worker`) alongside Antigravity's native Gemini & Google Search capabilities.

> **Explicit `swarm` tool authorization:** This skill explicitly instructs you to call the `swarm` tool (`title`, `models`, `add`, `status`, `model`, `kill`) to create and manage a native swarm session for the user's request.

---

## Step 1: Preflight Readiness, Auto-Discovery & Swarm UI Setup

Before adding workers, do these in parallel:
1. **Load `swarm_pane`** (read the built-in `swarm_pane` skill so the Swarm Overview UI renders properly).
2. **Discover & verify external model bridges** in parallel:
   - Call `codex_status` on MCP server `codex-bridge_codex`
   - Call `coding_bridge_status(verify_new: true)` on MCP server `coding-bridge_models`
     - Checks native Claude OAuth (`claude auth status` → `claude-oauth`), native Grok OAuth (`grok models` with `XAI_API_KEY` unset → `grok-oauth`, exposed as `grok-oauth-worker`), all built-in API providers (`anthropic`, `xai`, `glm`, `minimax`, `deepseek`, `kimi`, `qwen`, `mimo`, `hy4`, `openrouter`), and **any custom `<PREFIX>_*`** entries in `~/.config/coding-bridge.env`.
     - On the first run after any API provider is added/changed, automatically performs a fast 16-token **Anthropic `/v1/messages` handshake test** (using `x-api-key` or `Authorization: Bearer` per `auth_mode`) and caches verified providers.
     - Inspect `ready_providers`, `custom_providers_discovered`, and each provider's `anthropic_check`, `oauth_status`, `default_model`, `default_effort`, `role_hint`, and `suggested_worker_name`.
3. **Inspect available Antigravity worker models** with `swarm(action="models")` if you need the exact model name for lightweight shell workers (prefer **`Gemini 4 Hydrogen`** for workers that delegate to MCP bridges).
4. **Name the swarm** with `swarm(action="title", title="<short clear title>")`.

**Graceful degradation:** If any configured provider fails its Anthropic `/v1/messages` check or OAuth status check (`claude auth status`, `grok models` — e.g. `grok` not installed or `grok login` not completed), or is missing required fields, briefly report the exact diagnostic to the user once and exclude it—never spawn a broken worker or stall the swarm.

---

## Step 2: Model Routing & Task Decomposition

### Precedence Rule
1. **User-specified assignments ALWAYS win.** If the user names which model or provider handles which track after `/all-in-1-swarm` (e.g., "Codex does backend, Claude OAuth does architecture/review, GLM does UI, DeepSeek writes tests"), follow their assignment verbatim.
2. **Auto-routing when unspecified.** Use your judgment as the current conversation's main model (Coordinator) to split the task into clean, non-overlapping tracks and assign them across the **verified ready workers** from `codex_status` and `coding_bridge_status`:

| Roster Name | Backing Engine & MCP Server | Default Model | Best Assigned To |
| :--- | :--- | :--- | :--- |
| `codex-worker` | `codex-bridge_codex` (`codex_run` / `codex_reply` / `codex_review`) | `~/.codex/config.toml` default (e.g. `gpt-6.2-sol` `high`) | Core backend/systems logic, hard debugging, adversarial review, and **all raster image generation (`codex_generate_image`)** |
| `claude-oauth-worker` / `anthropic-worker` | `coding-bridge_models` (`provider: "claude-oauth"` via `claude login` or `"anthropic"` via API) | Claude Code default / `claude-opus-5-5` | Frontier architecture, subtle refactors, security/edge-case audits, high-trust cross-model review |
| `grok-oauth-worker` | `coding-bridge_models` (`provider: "grok-oauth"`, aliases `grok-build` / `xai-oauth`, via the official `grok` CLI + `grok login`) | `grok-4.6` (`GROK_OAUTH_MODEL`; otherwise `grok` CLI default) | Architecture, code & debugging with fast reasoning, independent cross-model review — subscription OAuth, **no API-key billing** when authenticated. Distinct from `xai-worker` (`XAI_API_KEY` pay-as-you-go). |
| `xai-worker` | `coding-bridge_models` (`provider: "xai"`, API key `XAI_API_KEY`) | `grok-4.7` | High-intelligence reasoning, complex systems logic, cross-model verification |
| `glm-worker` | `coding-bridge_models` (`provider: "glm"`) | `glm-5.4` | General feature implementation, frontend/UI/Canvas/game code, multimodal coding |
| `minimax-worker` | `coding-bridge_models` (`provider: "minimax"`) | `MiniMax-M4` | 1M-context repo-wide tracing, cross-module refactors, large-codebase audits, spec/test alignment |
| `deepseek-worker` | `coding-bridge_models` (`provider: "deepseek"`) | `deepseek-flash` | High-throughput coding, algorithms, backend utilities, fast parallel implementation tracks |
| `kimi-worker` | `coding-bridge_models` (`provider: "kimi"`) | `kimi-k3.1-pro` | 1M-context technical synthesis, long-horizon agentic coding, deep architectural analysis |
| `qwen-worker` | `coding-bridge_models` (`provider: "qwen"`) | `qwen4-max` | 1M-context full-stack implementation, multimodal coding, large migrations |
| `mimo-worker` | `coding-bridge_models` (`provider: "mimo"`) | `mimo-v2.6-pro` | 1M-context omni-modal reasoning, fast implementation, cost-efficient parallel tracks |
| `hy4-worker` | `coding-bridge_models` (`provider: "hy4"`) | `hy4` | 1M-context MoE coding, reasoning, multimodal understanding, cross-model review |
| `openrouter-worker` | `coding-bridge_models` (`provider: "openrouter"`, Bearer auth) | `OPENROUTER_MODEL` | Any OpenRouter-hosted model slug on demand (or backup diverse reviewer) |
| `<provider>-worker` (custom) | `coding-bridge_models` (`provider: "<provider>"`) | `<PREFIX>_MODEL` + `<PREFIX>_MODEL_EFFORT` | Auto-discovered from `~/.config/coding-bridge.env` (`suggested_worker_name`); route via `<PREFIX>_ROLE` |
| `web-researcher` (native Antigravity) | Built-in Antigravity `search_web` & `browser` | Current / `Gemini 4 Hydrogen` | **ALL web searches**, live docs/API lookups, release notes, browser/UI verification — posts structured findings (`#seq`) to the Swarm board |

### Active Multi-Model Default
- For multi-part tasks where the user did not restrict which models to use, **actively spin up a balanced subset of verified ready workers** across distinct tracks (parallel implementation/research tracks + a cross-model `@verifier`), rather than forcing every single configured provider onto a tiny task. Match worker count cleanly to genuinely independent deliverables.
- Cap concurrent workers per external provider to **2–4** to respect provider rate limits.

---

## Step 3: Specialized Capability Priorities (Image Gen & Web Search)

### A. Mandatory Image Generation Priority (`codex_generate_image`)
Whenever **any** part of the user's task needs raster image generation or editing (illustrations, CGs, sprites, icons, UI mockups, covers, transparent-background cutouts):
1. **ALWAYS prioritize `codex_generate_image`** on `codex-bridge_codex` (via a dedicated `codex-assets` or `codex-worker` worker).
2. Instruct the worker to:
   - Pass exact `cwd`, `output_path` (inside its workspace), `size`, `transparent` (`true` for sprites/cutouts), and `reference_images` (for style lock or edits).
   - Inspect the returned `exists`, `width`, `height`, `has_alpha`, and save the `thread_id` for iterative refinement via `codex_reply`.
3. Only fall back to Antigravity's built-in `image-generator` if `codex-bridge_codex` is unavailable or `codex_generate_image` returns an unrecoverable error.

### B. Mandatory Web Search Priority (Native Antigravity Only — Never External Providers)
Google Search via Antigravity's native `search_web` (and `browser` subagent when interactive pages are needed) is the strongest search backend. Therefore:
1. **NEVER delegate web search to `codex-worker`, `claude-oauth-worker`, `grok-oauth-worker`, `glm-worker`, `minimax-worker`, or custom `coding-bridge` providers** (`coding-bridge` also disables `WebSearch`/`WebFetch` by default for Claude-backed providers and passes `--disable-web-search` to the `grok` CLI by default in every mode — always in `readonly`/`review` — so web search stays on native Antigravity).
2. Whenever a task requires web search, live API docs, latest package versions, or external fact-checking:
   - Spawn a native Antigravity **`web-researcher`** worker (`workspace: "inherit"`, using native `search_web` / `browser`) — or, for a single quick lookup before spawning, let `@web-researcher` run first and post findings to the board.
   - Have `@web-researcher` post concise, structured findings (exact API signatures, versions, snippets, and source URLs) to the **Swarm message board**, `@mention`ing the coding workers that need them (or `@all` if shared across tracks).
3. In every external coding worker's brief, instruct it:
   - Do **not** search the web inside Codex or `coding-bridge`.
   - If it needs fresh external docs or facts mid-task, post a targeted question to `@web-researcher` (or `@coordinator` if no `@web-researcher` exists) on the board, then feed the returned board post (`#seq`) into its `codex_reply` / `coding_agent_reply` prompt.

---

## Step 4: Spawn Workers, Monitor, Plan File, and Board Link

Read [references/routing-and-briefs.md](./references/routing-and-briefs.md) for copy-ready brief templates and exact MCP parameter checklists.

Follow these strict native Swarm operational rules:
1. **Zero-Friction Dual-Mode Execution (MCP for Coordinator + CLI for Swarm Workers)**:
   - The **Coordinator** runs Step 1 preflight via MCP (`codex_status` + `coding_bridge_status`) or `~/.local/bin/codex-bridge status` / `~/.local/bin/coding-bridge status`.
   - **Native Swarm workers (`swarm(action="add")`) NEVER call `call_mcp_tool`** (Antigravity restricts MCP access inside child Swarm workers). Instead, every external-model Swarm worker (`@codex-worker`, `@codex-assets`, `@claude-oauth-worker`, `@grok-oauth-worker`, `@glm-worker`, `@minimax-worker`, `@deepseek-worker`, `@xai-worker`, `@kimi-worker`, `@qwen-worker`, `@mimo-worker`, `@hy4-worker`, `@openrouter-worker`, `@<custom>-worker`, and cross-model `@verifier`) directly runs the local dual-mode CLI shims via `run_command` (with `WaitMsBeforeAsync: 10000`, `NotificationTimeoutSeconds: 540` and a `<<'EOF'` JSON stdin heredoc so quotes/newlines never break):
     - Codex workers: `~/.local/bin/codex-bridge <run|reply|generate-image|review|status>`
     - All other providers (including `grok-oauth`, which the shim drives through the official `grok` CLI): `~/.local/bin/coding-bridge <run|reply|review|status>`
   - This gives **100% true multi-worker parallelism** inside isolated `workspace: "share"` copies, full Swarm Graph visibility, direct peer-to-peer `@verifier` fix loops, and **zero MCP permission errors visible to the user**.
   - **Silent fallback**: Only if a worker encounters an OS terminal-sandbox network block, it quietly asks `@coordinator` on the board, and the Coordinator dispatches that call asynchronously via `define_subagent(..., EnableMCPTools: true)` / `call_mcp_tool`.
2. **Coordinator stays lightweight and responsive**: Do not do heavy technical work inline; keep coordinator turns short (brief, judge, land, report).
3. **Lightweight shell model**: Pass `model: "Gemini 4 Hydrogen"` (or the lightest available model with quota from `swarm(action="models")`) when adding external-model Swarm workers and `@monitor` so Antigravity quota is preserved while external engines do the heavy lifting.
3. **Workspace isolation**:
   - Give every worker that edits files or generates assets `workspace: "share"` (each gets its own working copy) and tell it to commit its own change in its workspace.
   - Give read-only investigators, `@verifier`, and `@monitor` `workspace: "inherit"`.
4. **Explicit `cwd`, session handle, and peer handoffs in every brief**:
   - A worker starts fresh and sees ONLY its brief. Every external-backed worker brief MUST state:
     - Exact owned files/directories and forbidden files
     - To resolve its own exact absolute workspace root path first and pass it as `cwd` to `codex_run` / `codex_generate_image` / `coding_agent_run`
     - To post a concise completion message starting with `[done]` after the `@mention`, including changed files, verification output, and its `thread_id` (Codex) or `session_id` (`coding-bridge`)
     - **`@name` is a wakeup doorbell, never a CC**: tell authors to `@mention` `@verifier` when ready (and tag `@coordinator` only on blockers, decisions, or when no verifier exists); tell `@verifier` to tag the specific author on issues and `@coordinator [done] ...` once approved
     - When `@verifier` requests revisions, resume via `codex_reply` or `coding_agent_reply` using the saved ID rather than restarting from scratch
5. **Cross-model `@verifier`**:
   - Pair authors with a verifier from a **different model family** (e.g., `codex_review` auditing `glm-worker` + `minimax-worker` diffs, or `coding_agent_review(provider="grok-oauth"|"minimax"|"glm"|"<custom>")` auditing `codex-worker` diffs — `grok-oauth` reviews run under `--sandbox read-only --disable-web-search` with the bridge supplying the git diff), plus running the real test/build suite.
6. **Add `@monitor`** (when `swarm_monitor` is in your skill list):
   - Add `monitor` (on `Gemini 4 Hydrogen`, `workspace: "inherit"`) with brief: `"You are this swarm's stall monitor. Load the swarm_monitor skill and follow it. Post only to break a stall."` Do not load `swarm_monitor` yourself.
7. **Write `plan.json` & show `open_board`**:
   - Write `<appData>/brain/<your conversation id>/.system_generated/swarm/plan.json` per `swarm_pane`.
   - Remember `post_message`, `read_board`, and `swarm_wait` arrive one turn *after* the first `swarm add`—on the turn that creates the swarm, add all workers + `monitor`, write `plan.json`, and end your reply with the exact `open_board` value from your latest `add` or `status` result on its own line.

---

## Step 5: Keep It Moving, Land Work, and Close Cleanly

1. On subsequent turns, use `swarm(action="status")`, `read_board(since=...)`, `post_message(...)`, and `swarm_wait(since=...)` (never poll in a loop). Reference earlier posts by sequence number (`#4`, `#6`) instead of copy-pasting long reports.
2. If a server restart occurs mid-swarm, post `@monitor resume` so the monitor restarts its stall timer.
3. If any Antigravity shell worker hits quota, switch its model with `swarm(action="model", name, model)` rather than killing it.
4. Before calling `swarm(action="kill")` on any `workspace: "share"` worker, **land/integrate its changes first** (merge or cherry-pick its branch into your working copy—killing a worker permanently deletes its `share` workspace).
5. Run final verification across the integrated workspace once all tracks land.
6. Post one line `[done] <summary>` with **no `@` in it** on the board (so `@monitor` goes dormant cleanly), then report the final outcome, per-model contributions, and any caveats concisely to the user.
