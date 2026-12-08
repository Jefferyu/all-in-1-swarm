---
name: all-in-1-swarm-evolve
description: >-
  Run a scored, budgeted Swarm search over a frozen artifact baseline. Use
  /all-in-1-swarm-evolve to explore improvements or to inspect, resume, stop,
  or apply an existing evolution run.
---

# `/all-in-1-swarm-evolve`

Coordinate candidate generation and independent review with native Swarm and the `all-in-1-swarm-evolve` Node CLI. The CLI owns ticket selection, evidence, budgets, verifier gates, and release state. New runs use `config.mode: "evolve"` unless the optimizer skill supplies `"optimize"`.

## Route the request

| Intent | Action |
| --- | --- |
| Goal or task text | Read [the interview protocol](references/interview-protocol.md), then initialize a new run after the gate passes. |
| `status [--run ID]` | Show the current phase, budget, pending evidence, and finalist. Use `report` for lineage and receipts. |
| `resume [--run ID]` | Read status, refresh provider readiness, and continue the pending engine step. A deadlock requires the user's clarification of the disputed rules. |
| `stop [--run ID]` | Call engine `stop` and stop outstanding worker work for the run. Report its durable phase. |
| `apply [--run ID]` | Apply the exact `RELEASE_READY` bundle identified by status. Surface conflicts and preserve user edits. |

Use the selected repository and preserve its `--state-dir` and `--run` across turns. If the CLI returns `AMBIGUOUS_RUN`, use its candidate IDs to resolve the run before mutating state. For Feishu, send the full `/all-in-1-swarm-evolve` command when managing an engine run.

## Start and drive a run

1. Ground the intake in the actual baseline and evaluator. Ask one focused question at a time on interactive desktop, or send a batched questionnaire in Feishu, headless, or `--fast` mode. Run `ambiguity` on collected answers before `init`.
2. For `init` and `resume`, get fresh native model and bridge readiness. Use the [shared routing reference](../all-in-1-swarm/references/routing-and-briefs.md) to identify available providers. Read [the engine specification](references/algorithm-spec.md) for config, requests, phases, and limits.
3. Follow `select` and dispatch the assigned work using [the worker briefs](references/worker-briefs.md). Give writers their engine-assigned `workspaceSeed`. Publish proposals with `submit`, then run `verify-eval` and collect a signed `vote` in seat order. Advance the round with `close-round` when its tickets are resolved and the engine indicates it can close.
4. Keep the panel blind to earlier votes. Only a passing replay and unanimous current `PASS` votes admit an immutable candidate. An eligible veto gets one repair with fresh review. The engine performs the sealed release evaluation after choosing a finalist.
5. Summarize the `report` with run ID, phase, baseline and finalist scores, public evidence, and consumed budget. Keep all candidate changes in their isolated workspaces until the user requests `apply`. Submit each mutation with a unique `requestId` and reuse that ID and payload for a retry.
