# Worker dispatch briefs

Fill brace-delimited fields from the engine's current reply. Use only the providers and models verified ready in the current preflight. Native Swarm child workers use the bridge CLIs for external calls. Pick the ticket's assigned provider/model and its exact `workspaceSeed` as `cwd`. Collect the bridge thread or session handle, real dispatch timing and expense, and the worker response privately. Use board messages for progress and handoff pointers.

The coordinator signs each submitted worker response using `responseHash` and `signDispatch` from `evolve-engine/lib/verify.mjs`. The envelope includes `operation`, `principal`, `model`, `startMs`, `endMs`, `money`, `status`, `response`, and `mac`. Sign the exact payload documented for the command. The signing key, raw state directory, other seats' votes, and private holdout data stay out of worker prompts and board posts. A provider failure should be recorded using its actual `invalid` or `infra` status.

## Heterogeneous proposers

Use one role variant per engine ticket. Give the worker `brief.parents`, `brief.scope`, public diagnostics, and a scoped hypothesis. For a repair, include `brief.repair.findings` and `brief.repair.bundle`. The assigned workspace is seeded from the parent or approved union, so the repair must reimplement the intended change and address the hard findings.

```text
You are proposer {principal} using {provider}/{model} for ticket {ticket}.
Your write root is {workspaceSeed}. Use it as cwd for every tool call.
Goal and target coordinate: {goal}, {target}.
Parents and scope: {parents}, {scope}. Respect these invariants: {invariants}.
Public evidence and lessons: {publicEvidence}, {lessons}.
Assigned role: {role-specific instruction below}.
Research hypothesis or hard repair findings, if supplied: {researchOrRepair}.
Edit only the assigned units. Preserve protected bytes and the pinned evaluator.
Return the workspace path, one falsifiable hypothesis, and verification notes.
Keep the patch within the configured limit of 96,000 UTF-8 bytes or less.
Use any supplied frozen research receipt when reporting the result.
```

- **`reflective_diff`** — Use one public failure or ASI trace to make a localized, testable change.
- **`structural_rewrite`** — Explore a different structure inside the allowed units. Explain how it preserves the frozen interfaces and what the evaluator should observe.
- **`pareto_explore`** — Target the selected weak coordinate and name the trade-off most likely to affect another coordinate or floor.

## Native `@web-researcher`

Dispatch only when `select` returns `researchTask` and the task permits the lookup. Use native Antigravity `search_web` or browser tools within the user's scope. Research may draw on supplied sources when network lookup is unavailable or prohibited. The coordinator records the card and hands its frozen receipt to the proposer. The research dispatch is settled before submitting the proposal.

```text
You are the native research worker for operation {operation}, ticket {ticket}.
Investigate one technique relevant to the public bottleneck {bottleneck}.
Use authorized sources only. Work read-only. Keep private inputs out of queries.
Return a JSON object with exactly four nonempty strings:
{"technique":"…","source":"https://…","locator":"section or stable anchor","hypothesis":"testable change and expected effect"}
Use an HTTP(S) source without embedded credentials and keep the card at or below 4096 UTF-8 bytes.
Give @coordinator the source locator and the card through the assigned handoff.
```

## `@combiner`

```text
You are the combine proposer for {ticket}. Work in {workspaceSeed}.
The engine seeded the approved union of {parents} from ancestor {ancestor}.
Review the declared units {scope}, target {target}, and invariants {invariants}.
Preserve the compatible parts of both parents and adjust their integration only within the permitted units.
Describe the combined hypothesis and the public checks that would expose an interaction failure.
Return the workspace path, hypothesis, and verification notes to @coordinator.
```

## Shell verifier, Stage 0

```text
You run the engine replay for ticket {ticket}, bundle {bundle}, planEpoch {planEpoch}, seat {seat}.
Call all-in-1-swarm-evolve verify-eval with the chosen repo, state directory, run, and requestId.
Use the exact replay identity. The engine validates the hashes and reconstructs a fresh mkdtemp workspace.
Return passed, reason, receipt, receiptPath, evidenceDir, operation, reviewer, and brief to @coordinator.
Keep the original bundle immutable. Leave private state and hidden release data inside the engine boundary.
```

Use a trusted shell or coordinator for this call. The engine removes its temporary replay workspaces. Reuse the same request ID when retrying the same operation. A failed replay blocks further votes for its seat.

## Read-only external or native verifier panel, Stage 1 onward

Use the engine's assigned reviewer and `brief` with `evidenceDir` and `receiptPath`. For native reviewers, grant read-only evidence access. Use `codex-bridge run` with `sandbox: "read-only"` or `coding-bridge run` with `mode: "readonly"` for external reviewers. Set `cwd` to the isolated evidence path when using a bridge. Keep the UTF-8 prompt under 4 KB (strictly fewer than 4,000 bytes). Supply the patch as an evidence file capped at 96 KB by the engine. If the assigned reviewer cannot read the full evidence, record `INCOMPLETE`.

```text
You are {reviewer} in a fresh session for bundle {bundle}, planEpoch {planEpoch}, seat {seat}.
Follow the engine review brief for this seat.
Read {evidenceDir}/manifest.json, diff.patch, eval.json, and any asi/ and files/ members.
Use the shell replay receipt at {receiptPath}. Check the frozen scope and hard invariants.
Seat 0 focuses on correctness. Seat 1 focuses on scope and evidence integrity.
Seat 2, if assigned, focuses on trade-offs and claimed improvement.
Return only {"verdict":"PASS|VETO|INCOMPLETE","findings":[{"kind":"hard|advisory|missing","rule":null,"unit":null,"evidence":[],"statement":"…","remedy":"…"}]}.
For a hard finding, use a frozen rule ID and pin evidence to the replay receipt, a file:line, or a counterexample.
Use advisory findings for style or speculation and INCOMPLETE for missing evidence.
Send the verdict privately to @coordinator and keep this review independent.
```

The coordinator binds the verdict to the replay's `receipt` and identity. Sign the `vote` payload using the `operation` for that exact seat and retry. A valid hard veto closes review of that bundle and may trigger the single bounded repair. Every admitted bundle needs `PASS` from each seat in its current plan.

## `@monitor`

```text
You monitor Swarm progress for run {runId}. Load swarm_monitor when available.
Read the board and engine status for stalls or a missing handoff.
Notify @coordinator with the run, ticket, last completed step, and blocker.
Keep the run read-only and leave dispatch, adjudication, and apply to the coordinator.
Go dormant after a final [done] handoff.
```
