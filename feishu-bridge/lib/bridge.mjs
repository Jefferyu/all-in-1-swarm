/**
 * Core Feishu IM Bridge orchestrator for `all-in-1-swarm`.
 * Ties together:
 *   - Fail-closed authorization (open_id, optional chat_id, group @bot mention with bot open_id)
 *   - Atomic `message_id` dedup before side effects
 *   - Per-scope + per-conversation serialization, `runId` fencing, depth-1 follow-up queue
 *   - Cross-scope `/resume` privacy isolation & pre-spawn `realpath` workspace revalidation
 *   - Real-time Swarm `board.jsonl` / `members.json` / `plan.json` watching (including post-turn continuation)
 *   - Coalesced in-place Dashboard Card patching + threaded Worker Board Cards + Final Card
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { basename } from "node:path";

import {
  discoverSessions,
  isConversationOnDisk,
  readRecentBoardEntries,
  readSwarmMetadata,
  runAgyTurn,
} from "./agy.mjs";
import {
  buildBoardSummaryCard,
  buildDashboardCard,
  buildFinalCardWithMeta,
  buildHelpCard,
  buildNoticeCard,
  buildSessionPickerCardWithMeta,
  buildWorkerEntryCard,
  shouldEmitWorkerCard,
  truncateForFeishuPost,
} from "./cards.mjs";
import {
  buildFreshSessionPrompt,
  buildScopeKey,
  hasStructuredBotMention,
  parseCommand,
  stripMentions,
} from "./commands.mjs";
import { resolveAllowedWorkspace, revalidateWorkspaceForSpawn } from "./config.mjs";
import {
  EventConsumerSupervisor,
  isThreadUnsupportedError,
  LarkClient,
  makeIdempotencyKey,
} from "./lark.mjs";
import { InstanceLock, StateStore } from "./state.mjs";
import { SwarmWatcher } from "./swarm-watcher.mjs";

const MAX_PATCH_AGE_MS = 13 * 24 * 60 * 60 * 1000;
const OVERFLOW_POST_MAX_BYTES = 24_000;
const MIN_PREFIX_LENGTH = 6;

function sha256(str) {
  return createHash("sha256").update(str).digest("hex");
}

/**
 * Leading + trailing coalesced card patcher with max 1 in-flight patch,
 * content-hash dedup, 13-day age check, and one-shot fallback rotation.
 */
class DashboardCardController {
  constructor({
    larkClient,
    chatId,
    intervalMs = 1600,
    onRotateCard = () => {},
    onLog = () => {},
  }) {
    this.larkClient = larkClient;
    this.chatId = chatId;
    this.intervalMs = intervalMs;
    this.onRotateCard = onRotateCard;
    this.onLog = onLog;

    this.messageId = "";
    this.createdAt = 0;
    this.lastPatchAt = 0;
    this.lastPatchHash = "";
    this.inFlight = false;
    this.pendingCard = null;
    this.timer = null;
    this.rotatedFallback = false;
    this.closed = false;
  }

  async open(initialCard, { idempotencyKey } = {}) {
    const res = await this.larkClient.sendCard({
      chatId: this.chatId,
      card: initialCard,
      idempotencyKey: idempotencyKey || makeIdempotencyKey("dash"),
    });
    this.messageId = res.messageId || "";
    this.createdAt = Date.now();
    this.lastPatchAt = Date.now();
    this.lastPatchHash = sha256(JSON.stringify(initialCard));
    return this.messageId;
  }

  schedulePatch(card) {
    if (this.closed || !this.messageId) return;
    const hash = sha256(JSON.stringify(card));
    if (hash === this.lastPatchHash) {
      // Latest desired state already matches what is live on Feishu; cancel any obsolete pending patch.
      this.pendingCard = null;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      return;
    }
    this.pendingCard = { card, hash };
    this.#pump();
  }

  async flush(finalCard = null) {
    if (finalCard && this.messageId) {
      const hash = sha256(JSON.stringify(finalCard));
      this.pendingCard = { card: finalCard, hash };
    }
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    while (this.inFlight) {
      await new Promise((r) => setTimeout(r, 30));
    }
    if (this.pendingCard && this.messageId) {
      await this.#executePatch(this.pendingCard);
      this.pendingCard = null;
    }
    this.closed = true;
  }

  #pump() {
    if (this.closed || this.inFlight || !this.pendingCard) return;
    const elapsed = Date.now() - this.lastPatchAt;
    if (elapsed >= this.intervalMs) {
      const next = this.pendingCard;
      this.pendingCard = null;
      this.#executePatch(next).finally(() => {
        if (this.pendingCard && !this.closed) {
          this.#pump();
        }
      });
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.#pump();
      }, this.intervalMs - elapsed);
      this.timer.unref?.();
    }
  }

  async #executePatch({ card, hash }) {
    if (!this.messageId || hash === this.lastPatchHash) return;
    this.inFlight = true;
    try {
      const tooOld = this.createdAt > 0 && Date.now() - this.createdAt > MAX_PATCH_AGE_MS;
      if (tooOld && !this.rotatedFallback) {
        await this.#rotate(card, hash);
        return;
      }
      await this.larkClient.patchCard({ messageId: this.messageId, card });
      this.lastPatchAt = Date.now();
      this.lastPatchHash = hash;
    } catch (err) {
      this.onLog("warn", `Dashboard card patch failed: ${err.message}`);
      if (!this.rotatedFallback) {
        await this.#rotate(card, hash);
      }
    } finally {
      this.inFlight = false;
    }
  }

  async #rotate(card, hash) {
    this.rotatedFallback = true;
    try {
      const res = await this.larkClient.sendCard({
        chatId: this.chatId,
        card,
        idempotencyKey: makeIdempotencyKey("rot"),
      });
      if (res.messageId) {
        this.messageId = res.messageId;
        this.createdAt = Date.now();
        this.lastPatchAt = Date.now();
        this.lastPatchHash = hash;
        this.onRotateCard(this.messageId, this.createdAt);
      }
    } catch (err) {
      this.onLog("error", `Fallback dashboard card send failed: ${err.message}`);
    }
  }
}

export class FeishuBridge {
  constructor(
    config,
    {
      larkClient = null,
      stateStore = null,
      instanceLock = null,
      runAgyTurnImpl = runAgyTurn,
      discoverSessionsImpl = discoverSessions,
      createSupervisor = null,
      includeCliTitles = true,
      now = () => Date.now(),
      logger = null,
    } = {}
  ) {
    this.config = config;
    this.now = now;
    this.includeCliTitles = includeCliTitles;
    this.logger =
      logger ||
      ((level, msg) => {
        const ts = new Date().toISOString();
        process.stderr.write(`[${ts}] [${level}] ${msg}\n`);
      });

    this.lark = larkClient || new LarkClient({ larkBin: config.larkBin });
    this.state =
      stateStore ||
      new StateStore(config.stateDir, {
        dedupRetentionMs: config.dedupRetentionMs,
        now,
        recoverOnLoad: false,
      });
    this.lock = instanceLock || new InstanceLock(config.stateDir);
    this.runAgyTurnImpl = runAgyTurnImpl;
    this.discoverSessionsImpl = discoverSessionsImpl;
    this.createSupervisor = createSupervisor;

    // Active run map keyed by scopeKey
    this.activeRuns = new Map();
    // Conversation-level single-flight lock: conversationId -> scopeKey
    this.activeConversations = new Map();
    // Post-turn background swarm watchers: conversationId -> { watcher, stop }
    this.postTurnWatchers = new Map();
    // Serialized per-scope command queue + pending count, stop epoch & ingestSeq stop watermark
    this.scopeChains = new Map();
    this.scopePendingCount = new Map();
    this.scopeStopEpoch = new Map();
    this.scopeStopIngestSeq = new Map();
    this.supervisor = null;
    this.stopped = false;
  }

  async start() {
    if (this.config.errors.length > 0) {
      throw new Error(this.config.errors.join("\n"));
    }
    for (const w of this.config.warnings) {
      this.logger("warn", w);
    }

    // Acquire single-instance lock FIRST, then reload latest state.json from disk and recover!
    this.lock.acquire();
    this.state.reloadAndRecover();
    this.stopped = false;

    const makeSupervisor =
      this.createSupervisor ||
      ((opts) => new EventConsumerSupervisor(opts));

    this.supervisor = makeSupervisor({
      larkBin: this.config.larkBin,
      eventKey: "im.message.receive_v1",
      readyTimeoutMs: this.config.readyTimeoutMs,
      watchdogIntervalMs: this.config.watchdogIntervalMs,
      larkClient: this.lark,
      isPriorityEvent: (evt) => {
        if (!evt || typeof evt !== "object") return false;
        const txt = stripMentions(evt.content, evt.mentions);
        return parseCommand(txt).type === "stop";
      },
      onEvent: (event, meta) => this.handleIncomingEvent(event, meta),
      onReady: ({ eventKey, reconnectCount }) => {
        this.logger(
          "info",
          reconnectCount > 0
            ? `Reconnected to ${eventKey} (reconnect #${reconnectCount}).`
            : `Listening on ${eventKey} (fail-closed allowlist: ${this.config.allowedOpenIds.length} user(s)).`
        );
      },
      onReconnect: ({ reconnectCount }) => {
        this.#notifyActiveChatsOfReconnect(reconnectCount);
      },
      onDropped: ({ delta, totalDropped }) => {
        this.logger("warn", `lark-cli event bus dropped ${delta} event(s) (total: ${totalDropped}).`);
      },
      onFatal: (err) => {
        this.logger("error", `Fatal event consumer error: ${err.message}`);
      },
      onLog: (level, msg) => this.logger(level, msg),
    });

    try {
      await this.supervisor.start();
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.logger("info", "Shutting down Feishu bridge...");

    // 1. Synchronously abort ALL active runs, live watchers, and post-turn watchers FIRST
    //    so nothing can emit new worker cards while awaiting supervisor / handler teardown!
    const runWaits = [];
    for (const run of this.activeRuns.values()) {
      run.queuedPrompt = null;
      run.stoppedByUser = true;
      run.abortController.abort();
      void run.watcher?.stop({ abort: true });
      if (run.completionPromise) {
        runWaits.push(run.completionPromise.catch(() => {}));
      }
    }
    const postWatcherStopPromise = this.#stopAllPostTurnWatchers();

    // 2. Stop event ingestion and drain all active in-flight event handlers.
    if (this.supervisor) {
      await this.supervisor.stop();
    }

    // 3. Drain any serialized per-scope command chains.
    if (this.scopeChains.size > 0) {
      await Promise.allSettled([...this.scopeChains.values()]);
    }

    // 4. Wait for post-turn watchers and active runs (including any spawned during drain) to finish.
    await postWatcherStopPromise;
    await this.#stopAllPostTurnWatchers();
    for (const run of this.activeRuns.values()) {
      run.queuedPrompt = null;
      run.stoppedByUser = true;
      run.abortController.abort();
      void run.watcher?.stop({ abort: true });
      if (run.completionPromise && !runWaits.includes(run.completionPromise)) {
        runWaits.push(run.completionPromise.catch(() => {}));
      }
    }
    if (runWaits.length > 0) {
      await Promise.allSettled(runWaits);
    }

    this.activeRuns.clear();
    this.activeConversations.clear();
    this.lock.release();
    this.logger("info", "Feishu bridge stopped cleanly.");
  }

  /**
   * Fail-closed authorization check BEFORE any dedup/state/dispatch side effect.
   */
  authorizeEvent(event) {
    if (!event || typeof event !== "object") {
      return { ok: false, reason: "invalid_event" };
    }
    if (event.sender_type && event.sender_type !== "user") {
      return { ok: false, reason: "non_user_sender" };
    }
    if (!event.sender_id || !event.chat_id || !event.message_id) {
      return { ok: false, reason: "missing_required_fields" };
    }
    if (event.update_time && event.create_time && event.update_time !== event.create_time) {
      return { ok: false, reason: "message_edit" };
    }

    const senderAllowed = this.config.allowedOpenIds.includes(event.sender_id);
    if (!senderAllowed) {
      return { ok: false, reason: "sender_not_allowed" };
    }

    const chatType = event.chat_type || "p2p";
    if (chatType === "group") {
      if (!this.config.allowGroups) {
        return { ok: false, reason: "groups_disabled" };
      }
      if (!this.config.allowedChatIds.includes(event.chat_id)) {
        return { ok: false, reason: "group_chat_not_allowed" };
      }
      if (!hasStructuredBotMention(event, this.config.botOpenId)) {
        return { ok: false, reason: "missing_bot_mention" };
      }
    } else if (
      this.config.allowedChatIds.length > 0 &&
      !this.config.allowedChatIds.includes(event.chat_id)
    ) {
      return { ok: false, reason: "chat_not_allowed" };
    }

    const msgType = event.message_type || "text";
    if (msgType !== "text" && msgType !== "post") {
      return { ok: false, reason: "unsupported_message_type" };
    }

    return { ok: true };
  }

  #getEarliestOtherPendingNewStartMs(scopeKey) {
    let earliest = null;
    for (const [otherScope, run] of this.activeRuns.entries()) {
      if (otherScope === scopeKey) continue;
      // Include stopped-but-unresolved fresh runs too while `agy` is still tearing down!
      if (!run.conversationId) {
        earliest = earliest === null ? run.startedAt : Math.min(earliest, run.startedAt);
      }
    }
    return earliest;
  }

  /**
   * Cross-scope session visibility rule:
   * - Group chats ONLY see sessions created/owned in that exact group scope.
   * - DM (p2p) chats see sessions owned by that DM scope PLUS untracked local `agy` sessions,
   *   excluding sessions owned by other users/groups OR fresh unowned DBs created while another
   *   scope has an active `/new` run awaiting `onInit`.
   */
  #isSessionVisibleToScope(item, scopeKey, event) {
    // Always consult latest in-memory StateStore ownership (never stale pre-discovery metadata!).
    const liveTracked = item?.conversationId ? this.state.getSession(item.conversationId) : null;
    const ownerScopeKey =
      liveTracked?.ownerScopeKey ||
      liveTracked?.scopeKey ||
      item?.ownerScopeKey ||
      "";

    const chatType = event.chat_type || "p2p";
    if (chatType === "group") {
      return ownerScopeKey === scopeKey;
    }
    if (!ownerScopeKey) {
      const otherPendingStart = this.#getEarliestOtherPendingNewStartMs(scopeKey);
      if (otherPendingStart !== null) {
        const itemMtime = Number(item?.updatedAt) || 0;
        // Hide unowned DBs created/modified around another scope's pending `/new` launch!
        if (itemMtime === 0 || itemMtime >= otherPendingStart - 5_000) {
          return false;
        }
      }
      return true;
    }
    return ownerScopeKey === scopeKey;
  }

  async #stopPostTurnWatcher(conversationId) {
    if (!conversationId) return;
    const entry = this.postTurnWatchers.get(conversationId);
    if (!entry) return;
    this.postTurnWatchers.delete(conversationId);
    await entry.stop({ abort: true }).catch(() => {});
  }

  async #stopPostTurnWatchersForScope(scopeKey) {
    const matches = [];
    for (const [cid, entry] of this.postTurnWatchers.entries()) {
      if (entry.scopeKey === scopeKey) {
        this.postTurnWatchers.delete(cid);
        matches.push(entry);
      }
    }
    if (matches.length > 0) {
      await Promise.allSettled(matches.map((e) => e.stop({ abort: true }).catch(() => {})));
    }
    return matches.length;
  }

  async #stopAllPostTurnWatchers() {
    const entries = [...this.postTurnWatchers.values()];
    this.postTurnWatchers.clear();
    await Promise.allSettled(entries.map((e) => e.stop({ abort: true }).catch(() => {})));
  }

  #eventScopeKey(event) {
    if (!event || !event.chat_id || !event.sender_id) return "";
    return buildScopeKey({
      botProfile: this.config.botProfile,
      chatId: event.chat_id,
      chatType: event.chat_type || "p2p",
      senderId: event.sender_id,
      threadId: event.thread_id || "",
    });
  }

  /**
   * Entry point for every incoming `im.message.receive_v1` event.
   */
  async handleIncomingEvent(event, { ingestSeq = 0 } = {}) {
    if (this.stopped) {
      return { handled: false, reason: "bridge_stopping" };
    }

    const auth = this.authorizeEvent(event);
    if (!auth.ok) {
      return { handled: false, reason: auth.reason };
    }

    if (!this.state.claimMessage(event.message_id, event.chat_id)) {
      return { handled: false, reason: "duplicate_message" };
    }

    const scopeKey = this.#eventScopeKey(event);
    const sanitizedText = stripMentions(event.content, event.mentions);
    const parsed = parseCommand(sanitizedText);

    // `/stop` bumps the scope's stop epoch & ingestSeq watermark immediately, purges any
    // earlier queued supervisor events for this scope, aborts any active run + live watcher!
    if (parsed.type === "stop") {
      try {
        await this.#handleStop(scopeKey, event, ingestSeq);
        this.state.completeMessage(event.message_id, "done");
        return { handled: true, command: "stop" };
      } catch (err) {
        this.state.completeMessage(event.message_id, "error");
        this.logger("error", `/stop failed: ${err.message}`);
        return { handled: false, reason: "stop_error" };
      }
    }

    // If a priority `/stop` with a higher ingestSeq already ran while this earlier event was
    // waiting in `supervisor.queue`, cancel it immediately before it can sample the new epoch!
    const stopSeq = this.scopeStopIngestSeq.get(scopeKey) || 0;
    if (ingestSeq > 0 && ingestSeq < stopSeq) {
      this.state.completeMessage(event.message_id, "cancelled");
      return { handled: true, command: "cancelled_by_stop" };
    }

    const myEpoch = this.scopeStopEpoch.get(scopeKey) || 0;
    this.scopePendingCount.set(scopeKey, (this.scopePendingCount.get(scopeKey) || 0) + 1);

    const prev = this.scopeChains.get(scopeKey) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        if (this.stopped) return;
        if ((this.scopeStopEpoch.get(scopeKey) || 0) !== myEpoch) {
          this.state.completeMessage(event.message_id, "cancelled");
          return;
        }
        try {
          await this.#dispatchCommand(scopeKey, event, parsed, myEpoch);
          this.state.completeMessage(event.message_id, "done");
        } catch (err) {
          this.state.completeMessage(event.message_id, "error");
          this.logger("error", `Command dispatch error: ${err.message}`);
          await this.#sendNoticeSafe(event.chat_id, {
            title: "❌ Bridge Error",
            template: "red",
            body: err.message,
          });
        }
      })
      .finally(() => {
        const cur = (this.scopePendingCount.get(scopeKey) || 1) - 1;
        if (cur <= 0) {
          this.scopePendingCount.delete(scopeKey);
        } else {
          this.scopePendingCount.set(scopeKey, cur);
        }
      });

    this.scopeChains.set(scopeKey, next);
    await next;
    return { handled: true, command: parsed.type };
  }

  async #dispatchCommand(scopeKey, event, parsed, stopEpoch) {
    const chatId = event.chat_id;

    switch (parsed.type) {
      case "empty":
      case "help": {
        const card = buildHelpCard({
          allowWorkspaces: this.config.allowedWorkspaces.length > 0,
          maxCardBytes: this.config.maxCardBytes,
        });
        await this.lark.sendCard({ chatId, card });
        return;
      }

      case "status":
        await this.#handleStatus(scopeKey, event);
        return;

      case "board":
        await this.#handleBoard(scopeKey, event, parsed.limit);
        return;

      case "sessions":
        await this.#handleResumePicker(scopeKey, event);
        return;

      case "cancel":
        await this.#handleCancel(scopeKey, event);
        return;

      case "cwd":
        await this.#handleCwd(scopeKey, event, parsed.path);
        return;

      case "new":
        await this.#handleNew(scopeKey, event, parsed, stopEpoch);
        return;

      case "resume":
        if (!parsed.target) {
          await this.#handleResumePicker(scopeKey, event);
        } else {
          await this.#handleResumeSelect(scopeKey, event, parsed.target);
        }
        return;

      case "message":
        await this.#handleNaturalMessage(scopeKey, event, parsed, stopEpoch);
        return;

      default:
        await this.lark.sendCard({
          chatId,
          card: buildHelpCard({
            allowWorkspaces: this.config.allowedWorkspaces.length > 0,
            maxCardBytes: this.config.maxCardBytes,
          }),
        });
    }
  }

  async #handleStop(scopeKey, event, ingestSeq = 0) {
    // Synchronously bump stop epoch & ingestSeq watermark, purge queued supervisor events
    // for this scope, clear armed `/new` state, and abort active run + its live watcher BEFORE any await!
    this.scopeStopEpoch.set(scopeKey, (this.scopeStopEpoch.get(scopeKey) || 0) + 1);
    if (ingestSeq > 0) {
      const prevSeq = this.scopeStopIngestSeq.get(scopeKey) || 0;
      if (ingestSeq > prevSeq) this.scopeStopIngestSeq.set(scopeKey, ingestSeq);
    }
    const purgedFromSupervisor =
      this.supervisor?.cancelQueued?.(
        (qEvt, qSeq) =>
          (ingestSeq <= 0 || qSeq < ingestSeq) && this.#eventScopeKey(qEvt) === scopeKey
      ) || 0;

    const wasArmed = this.state.isScopeArmed(scopeKey);
    if (wasArmed) {
      this.state.clearArmed(scopeKey);
    }

    const run = this.activeRuns.get(scopeKey);
    const hadQueued = Boolean(run?.queuedPrompt);
    if (run) {
      run.queuedPrompt = null;
      run.stoppedByUser = true;
      run.abortController.abort();
      void run.watcher?.stop({ abort: true });
    }

    // Trigger post-turn watcher aborts synchronously BEFORE any await!
    const postWatchersPromise = this.#stopPostTurnWatchersForScope(scopeKey);
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    const activePostPromise = scope.activeConversationId
      ? this.#stopPostTurnWatcher(scope.activeConversationId)
      : Promise.resolve();
    const [stoppedWatchers] = await Promise.all([postWatchersPromise, activePostPromise]);

    if (!run) {
      const hadPending = (this.scopePendingCount.get(scopeKey) || 0) > 0 || purgedFromSupervisor > 0;
      if (hadPending || stoppedWatchers > 0 || wasArmed) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🛑 Cancelled Pending Operation",
          template: "grey",
          body: hadPending
            ? "Cancelled the pending launch before it started."
            : wasArmed
              ? "Disarmed pending `/new` session."
              : "Stopped background Swarm board monitoring.",
        });
        return;
      }
      await this.#sendNoticeSafe(event.chat_id, {
        title: "ℹ️ Nothing Running",
        template: "grey",
        body: "There is no active Swarm turn to stop in this session.",
      });
      return;
    }

    await this.#sendNoticeSafe(event.chat_id, {
      title: "🛑 Stopping Active Turn",
      template: "grey",
      body: hadQueued
        ? "Sent stop signal to the active process group and cleared the queued follow-up. The conversation remains resumable."
        : "Sent stop signal to the active process group. The conversation remains resumable.",
    });
  }

  async #handleCancel(scopeKey, event) {
    const run = this.activeRuns.get(scopeKey);
    if (!run || !run.queuedPrompt) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "ℹ️ No Queued Follow-Up",
        template: "grey",
        body: "There is no queued follow-up message to cancel.",
      });
      return;
    }
    run.queuedPrompt = null;
    run.refreshDashboard?.("Queued follow-up cleared.");
    await this.#sendNoticeSafe(event.chat_id, {
      title: "🗑️ Queued Message Cleared",
      template: "blue",
      body: "Cleared the queued follow-up. The currently running turn continues unaffected.",
    });
  }

  async #handleCwd(scopeKey, event, requestedPath) {
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    if (!requestedPath) {
      const activeCwd = scope.activeCwd || this.config.defaultCwd;
      await this.#sendNoticeSafe(event.chat_id, {
        title: "📁 Current Workspace",
        template: "blue",
        body: `\`${basename(activeCwd)}\``,
        hint:
          this.config.allowedWorkspaces.length > 0
            ? "Use `/cwd <path>` to switch within allowed workspace roots."
            : "Remote workspace switching is disabled (`FEISHU_ALLOWED_WORKSPACES` is unset).",
      });
      return;
    }

    if (this.activeRuns.has(scopeKey)) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Busy",
        template: "orange",
        body: "Cannot change workspace while a turn is running. Send `/stop` first.",
      });
      return;
    }

    const check = resolveAllowedWorkspace(requestedPath, {
      allowedWorkspaces: this.config.allowedWorkspaces,
      defaultCwd: this.config.defaultCwd,
      homeDir: this.config.homeDir,
      rootsAlreadyCanonical: true,
    });
    if (!check.ok) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🚫 Workspace Not Allowed",
        template: "red",
        body: check.error,
      });
      return;
    }

    this.state.setScopeCwd(scopeKey, check.path);
    await this.#sendNoticeSafe(event.chat_id, {
      title: "📁 Workspace Updated",
      template: "green",
      body: `Active workspace set to \`${basename(check.path)}\`.`,
    });
  }

  async #handleStatus(scopeKey, event) {
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    const run = this.activeRuns.get(scopeKey);
    const cid = run?.conversationId || scope.activeConversationId;
    const tracked = cid ? this.state.getSession(cid) : null;
    const swarm = cid ? readSwarmMetadata(this.config.agyHome, cid) : null;
    const recent = cid ? readRecentBoardEntries(this.config.agyHome, cid, 1) : [];
    const armed = this.state.isScopeArmed(scopeKey);

    if (!cid && !armed) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "ℹ️ No Active Session",
        template: "grey",
        body: "No session is currently selected.\nSend `/new <task>` to start a Swarm, or `/resume` to pick an existing conversation.",
      });
      return;
    }

    if (!cid && armed) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🟢 Armed for New Swarm",
        template: "wathet",
        body: `Ready to start a fresh \`/all-in-1-swarm\` session in \`${basename(scope.armedCwd || this.config.defaultCwd)}\`.\nSend your task now.`,
      });
      return;
    }

    const status = run
      ? run.permissionPrompt
        ? "blocked"
        : "running"
      : tracked?.status || "idle";
    const elapsedSec = run ? Math.floor((this.now() - run.startedAt) / 1000) : 0;

    const card = buildDashboardCard({
      status: status === "idle" ? "done" : status,
      title: swarm?.swarmTitle || tracked?.title || "Active Session",
      goal: swarm?.plan?.goal || null,
      conversationId: cid,
      cwd: run?.cwd || tracked?.cwd || scope.activeCwd || this.config.defaultCwd,
      elapsedSec,
      members: swarm?.members || {},
      latestEntry: recent[0] || null,
      queuedCount: run?.queuedPrompt ? 1 : 0,
      permissionPrompt: run?.permissionPrompt || "",
      maxCardBytes: this.config.maxCardBytes,
    });
    await this.lark.sendCard({ chatId: event.chat_id, card });
  }

  async #handleBoard(scopeKey, event, limit) {
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    const run = this.activeRuns.get(scopeKey);
    const cid = run?.conversationId || scope.activeConversationId;
    if (!cid) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "ℹ️ No Active Session",
        template: "grey",
        body: "Select a session with `/resume` or start one with `/new <task>` first.",
      });
      return;
    }
    const swarm = readSwarmMetadata(this.config.agyHome, cid);
    const entries = readRecentBoardEntries(this.config.agyHome, cid, limit);
    const card = buildBoardSummaryCard({
      conversationId: cid,
      title: swarm.swarmTitle || swarm.goalTitle || cid.slice(0, 8),
      entries,
      maxCardBytes: this.config.maxCardBytes,
    });
    await this.lark.sendCard({ chatId: event.chat_id, card });
  }

  async #discoverVisibleSessions(scopeKey, event, limit) {
    const all = await this.discoverSessionsImpl({
      agyHome: this.config.agyHome,
      agyBin: this.config.agyBin,
      trackedSessions: this.state.listTrackedSessions(),
      limit: 0,
      includeCliTitles: this.includeCliTitles,
      env: { ...process.env, AGY_HOME: this.config.agyHome },
    });
    const visible = all.filter((item) => this.#isSessionVisibleToScope(item, scopeKey, event));
    return limit > 0 ? visible.slice(0, limit) : visible;
  }

  async #handleResumePicker(scopeKey, event) {
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    const items = await this.#discoverVisibleSessions(scopeKey, event, 10);

    const nonce = randomBytes(2).toString("hex");
    const ttlMinutes = Math.max(1, Math.round(this.config.pickerTtlMs / 60_000));
    const { card, displayedItems } = buildSessionPickerCardWithMeta({
      items,
      activeConversationId: scope.activeConversationId,
      nonce,
      ttlMinutes,
      nowMs: this.now(),
      maxCardBytes: this.config.maxCardBytes,
    });

    const sent = await this.lark.sendCard({ chatId: event.chat_id, card });
    if (displayedItems.length > 0) {
      this.state.savePickerSnapshot(scopeKey, {
        messageId: sent.messageId,
        nonce,
        items: displayedItems,
      });
    } else {
      this.state.clearLastPicker(scopeKey);
    }
  }

  async #handleResumeSelect(scopeKey, event, target) {
    if (this.activeRuns.has(scopeKey)) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Busy",
        template: "orange",
        body: "Cannot switch sessions while a turn is running. Send `/stop` first.",
      });
      return;
    }

    let selected = null;
    // Only 1–2 digit numbers represent picker indices (1..10); longer numeric strings like
    // `12345678` are treated as UUID prefixes!
    const numericMatch = /^\d{1,2}$/.test(target);

    if (numericMatch) {
      const idx = Number.parseInt(target, 10) - 1;
      const resolved = this.state.resolvePickerSnapshot(scopeKey, {
        replyToMessageId: event.reply_to || "",
        rootId: event.root_id || "",
        ttlMs: this.config.pickerTtlMs,
      });
      if (!resolved) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "ℹ️ Session List Not Found",
          template: "orange",
          body: "Send `/resume` first to view the numbered session list, or pass an ID prefix (≥6 chars).",
        });
        return;
      }
      if (resolved.evicted) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "⌛ Session List Superseded",
          template: "orange",
          body: "That `/resume` list has been superseded by newer lists. Send `/resume` to refresh before choosing a number.",
        });
        return;
      }
      if (resolved.expired) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "⌛ Session Picker Expired",
          template: "orange",
          body: "That `/resume` list has expired. Send `/resume` again to refresh the list.",
        });
        return;
      }
      selected = resolved.snapshot.items[idx] || null;
      if (!selected) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "❌ Invalid Selection",
          template: "red",
          body: `Number \`${target}\` is out of range (1–${resolved.snapshot.items.length}).`,
        });
        return;
      }

      // Re-verify the chosen conversation still exists on disk (or is a tracked session in this scope)
      // and satisfies visibility rules.
      const tracked = this.state.getSession(selected.conversationId);
      const onDisk = isConversationOnDisk(this.config.agyHome, selected.conversationId);
      if (!onDisk && !tracked) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "❌ Session Unavailable",
          template: "red",
          body: `Session \`${selected.conversationId.slice(0, 8)}\` is no longer present on disk. Send \`/resume\` to refresh.`,
        });
        return;
      }
      if (
        tracked &&
        !this.#isSessionVisibleToScope(
          { ownerScopeKey: tracked.ownerScopeKey || tracked.scopeKey || "" },
          scopeKey,
          event
        )
      ) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🚫 Session Not Accessible",
          template: "red",
          body: "That session belongs to a different chat scope.",
        });
        return;
      }
      if (tracked?.cwd && !selected.cwd) {
        selected = { ...selected, cwd: tracked.cwd };
      }
    } else {
      const cleaned = target.trim().toLowerCase();
      if (cleaned.length < MIN_PREFIX_LENGTH || !/^[0-9a-f-]+$/i.test(cleaned)) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "❌ Invalid Session Prefix",
          template: "red",
          body: `Pass a picker number (e.g. \`/resume 1\`) or at least ${MIN_PREFIX_LENGTH} hex characters of the conversation ID.`,
        });
        return;
      }
      const allVisible = await this.#discoverVisibleSessions(scopeKey, event, 0);
      const matches = allVisible.filter(
        (s) => s.resumable && s.conversationId.toLowerCase().startsWith(cleaned)
      );
      if (matches.length === 0) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "❌ Session Not Found",
          template: "red",
          body: `No accessible resumable session starts with \`${cleaned}\`. Send \`/resume\` to list available sessions.`,
        });
        return;
      }
      if (matches.length > 1) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "⚠️ Ambiguous Session Prefix",
          template: "orange",
          body: `Multiple sessions match \`${cleaned}\`. Provide more characters or choose by number via \`/resume\`.`,
        });
        return;
      }
      selected = matches[0];
    }

    // Synchronous post-discovery ownership & pending-`/new` check (zero await until attachSessionAtomic!)
    const latestTracked = this.state.getSession(selected.conversationId);
    if (
      !this.#isSessionVisibleToScope(
        {
          conversationId: selected.conversationId,
          updatedAt: selected.updatedAt || 0,
          ownerScopeKey: latestTracked?.ownerScopeKey || latestTracked?.scopeKey || "",
        },
        scopeKey,
        event
      )
    ) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🚫 Session Not Accessible",
        template: "red",
        body: "That session is owned by a different chat scope or is still initializing elsewhere.",
      });
      return;
    }

    const lockedBy = this.activeConversations.get(selected.conversationId);
    if (lockedBy && lockedBy !== scopeKey) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Active Elsewhere",
        template: "orange",
        body: `Session \`${selected.conversationId.slice(0, 8)}\` is currently running in another chat or thread.`,
      });
      return;
    }

    // Validate workspace strictly: if the resumed session has a saved cwd outside allowed roots, REFUSE.
    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    let sessionCwd = scope.activeCwd || this.config.defaultCwd;
    const savedCwd = latestTracked?.cwd || selected.cwd || "";
    if (savedCwd) {
      const check = revalidateWorkspaceForSpawn(savedCwd, this.config);
      if (!check.ok) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🚫 Resumed Workspace Not Allowed",
          template: "red",
          body: `Cannot resume \`${selected.conversationId.slice(0, 8)}\`: ${check.error}`,
        });
        return;
      }
      sessionCwd = check.path;
    }

    const swarm = readSwarmMetadata(this.config.agyHome, selected.conversationId);
    const recent = readRecentBoardEntries(this.config.agyHome, selected.conversationId, 1);

    // Preserve existing delivery watermark if this bridge already tracked the session;
    // only seed lastSeq to current board tail for brand-new historical imports so we
    // never skip undelivered entries on tracked sessions OR spam 100 historical posts!
    const existingWatermark = latestTracked?.boardWatermark;
    const nextWatermark = existingWatermark
      ? existingWatermark
      : { dev: 0, ino: 0, offset: 0, lastSeq: swarm.lastSeq || 0 };

    // Atomically persist BOTH scope active session AND session ownership in one save()!
    this.state.attachSessionAtomic(scopeKey, selected.conversationId, sessionCwd, {
      title: swarm.swarmTitle || swarm.goalTitle || selected.title || "",
      ownerScopeKey: latestTracked?.ownerScopeKey || scopeKey,
      ownerOpenId: latestTracked?.ownerOpenId || event.sender_id,
      ownerChatType: latestTracked?.ownerChatType || event.chat_type || "p2p",
      status: "idle",
      boardWatermark: nextWatermark,
    });

    // Stop any post-turn watcher left running for a previously active session in this scope.
    await this.#stopPostTurnWatchersForScope(scopeKey);

    const card = buildDashboardCard({
      status: "done",
      title: `Resumed · ${swarm.swarmTitle || swarm.goalTitle || selected.title || selected.conversationId.slice(0, 8)}`,
      goal: swarm.plan?.goal || null,
      conversationId: selected.conversationId,
      cwd: sessionCwd,
      elapsedSec: 0,
      members: swarm.members || {},
      latestEntry: recent[0] || null,
      note: "Session attached. Send plain text directly to iterate on this session.",
      maxCardBytes: this.config.maxCardBytes,
    });
    await this.lark.sendCard({ chatId: event.chat_id, card });
  }

  async #handleNew(scopeKey, event, parsed, stopEpoch) {
    if (parsed.cwdError) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "❌ Invalid `--cwd` Option",
        template: "red",
        body: parsed.cwdError,
      });
      return;
    }
    if (this.activeRuns.has(scopeKey)) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Busy",
        template: "orange",
        body: "A turn is currently running in this chat. Send `/stop` first before starting `/new`.",
      });
      return;
    }

    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    let targetCwd = scope.activeCwd || this.config.defaultCwd;

    if (parsed.cwd) {
      const check = resolveAllowedWorkspace(parsed.cwd, {
        allowedWorkspaces: this.config.allowedWorkspaces,
        defaultCwd: this.config.defaultCwd,
        homeDir: this.config.homeDir,
        rootsAlreadyCanonical: true,
      });
      if (!check.ok) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🚫 Workspace Not Allowed",
          template: "red",
          body: check.error,
        });
        return;
      }
      targetCwd = check.path;
    }

    if (!parsed.task) {
      if ((this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch) {
        return;
      }
      this.state.armScope(scopeKey, {
        ttlMs: this.config.armedTtlMs,
        cwd: targetCwd,
        defaultCwd: this.config.defaultCwd,
      });
      const ttlMin = Math.max(1, Math.round(this.config.armedTtlMs / 60_000));
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🟢 Ready for New Swarm",
        template: "wathet",
        body: `Workspace: \`${basename(targetCwd)}\`\nSend your next message within **${ttlMin} minutes** to start a fresh \`/all-in-1-swarm\` session.`,
        hint: "Or send `/resume` to pick an existing conversation instead.",
      });
      if ((this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch) {
        this.state.clearArmed(scopeKey);
      }
      return;
    }

    if ((this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch) {
      return;
    }

    // Validate workspace BEFORE clearing the prior active session so a failed check preserves it!
    const wsCheck = revalidateWorkspaceForSpawn(targetCwd, this.config);
    if (!wsCheck.ok) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🚫 Workspace Validation Failed",
        template: "red",
        body: wsCheck.error,
      });
      return;
    }

    const prevCid = scope.activeConversationId;
    this.state.clearScopeActiveSession(scopeKey);
    this.state.clearArmed(scopeKey);

    const prompt = buildFreshSessionPrompt(parsed.task, {
      autoSwarmPrefix: this.config.autoSwarmPrefix,
    });
    await this.#launchTurn({
      scopeKey,
      event,
      prompt,
      displayTitle: parsed.task.slice(0, 80),
      conversationId: "",
      previousConversationIdToStop: prevCid,
      cwd: wsCheck.path,
      stopEpoch,
    });
  }

  async #handleNaturalMessage(scopeKey, event, parsed, stopEpoch) {
    const activeRun = this.activeRuns.get(scopeKey);
    if (activeRun) {
      if (activeRun.stoppedByUser || activeRun.abortController.signal.aborted) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🛑 Stopping Previous Turn",
          template: "grey",
          body: "The previous turn is still shutting down. Wait a moment and resend your message.",
        });
        return;
      }
      if (this.config.busyPolicy === "queue") {
        if (activeRun.queuedPrompt) {
          await this.#sendNoticeSafe(event.chat_id, {
            title: "⏳ Busy — Queue Full (1/1)",
            template: "orange",
            body: "A turn is running and 1 follow-up is already queued.\nSend `/cancel` to clear the queued follow-up, or `/stop` to abort.",
          });
          return;
        }
        activeRun.queuedPrompt = {
          text: parsed.text,
          triggerEvent: event,
          stopEpoch: this.scopeStopEpoch.get(scopeKey) || 0,
        };
        activeRun.refreshDashboard?.("1 follow-up queued.");
        await this.#sendNoticeSafe(event.chat_id, {
          title: "⏳ Busy — Follow-Up Queued (1/1)",
          template: "orange",
          body: "Your message will run automatically right after the current turn finishes.\nSend `/cancel` to drop it, or `/stop` to abort now.",
        });
        return;
      }

      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Busy",
        template: "orange",
        body: "A Swarm turn is currently running. Wait for completion, or send `/status`, `/board`, or `/stop`.",
      });
      return;
    }

    if ((this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch) {
      return;
    }

    const scope = this.state.getScope(scopeKey, this.config.defaultCwd);
    const armed = this.state.isScopeArmed(scopeKey);

    if (armed || parsed.explicitSwarm) {
      const targetCwd = (armed && scope.armedCwd) || scope.activeCwd || this.config.defaultCwd;
      const wsCheck = revalidateWorkspaceForSpawn(targetCwd, this.config);
      if (!wsCheck.ok) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🚫 Workspace Validation Failed",
          template: "red",
          body: wsCheck.error,
        });
        return;
      }
      const prevCid = scope.activeConversationId;
      this.state.clearScopeActiveSession(scopeKey);
      this.state.clearArmed(scopeKey);
      const prompt = buildFreshSessionPrompt(parsed.text, {
        autoSwarmPrefix: this.config.autoSwarmPrefix,
      });
      await this.#launchTurn({
        scopeKey,
        event,
        prompt,
        displayTitle: parsed.text.slice(0, 80),
        conversationId: "",
        previousConversationIdToStop: prevCid,
        cwd: wsCheck.path,
        stopEpoch,
      });
      return;
    }

    if (scope.activeConversationId) {
      const session = this.state.getSession(scope.activeConversationId);
      const targetCwd = scope.activeCwd || session?.cwd || this.config.defaultCwd;
      await this.#launchTurn({
        scopeKey,
        event,
        prompt: parsed.text,
        displayTitle: session?.title || parsed.text.slice(0, 80),
        conversationId: scope.activeConversationId,
        cwd: targetCwd,
        stopEpoch,
      });
      return;
    }

    await this.#sendNoticeSafe(event.chat_id, {
      title: "🐝 Start or Resume a Swarm",
      template: "indigo",
      body: "No active session in this chat yet.\n- Send `/new <your task>` to launch a fresh `/all-in-1-swarm` session\n- Send `/resume` to pick an existing conversation\n- Send `/help` for all commands",
    });
  }

  async #launchTurn({
    scopeKey,
    event,
    prompt,
    displayTitle,
    conversationId,
    previousConversationIdToStop = "",
    cwd,
    stopEpoch = null,
  }) {
    if (this.stopped) return;
    if (stopEpoch !== null && (this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch) {
      return;
    }

    // Synchronous single-flight checks BEFORE any await!
    if (this.activeRuns.has(scopeKey)) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "⏳ Session Busy",
        template: "orange",
        body: "A Swarm turn is already running in this session.",
      });
      return;
    }

    if (conversationId) {
      const existingOwner = this.activeConversations.get(conversationId);
      if (existingOwner && existingOwner !== scopeKey) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "⏳ Session Active Elsewhere",
          template: "orange",
          body: `Session \`${conversationId.slice(0, 8)}\` is already running in another chat or thread.`,
        });
        return;
      }
      const persistedSess = this.state.getSession(conversationId);
      if (persistedSess?.ownerScopeKey && persistedSess.ownerScopeKey !== scopeKey) {
        await this.#sendNoticeSafe(event.chat_id, {
          title: "🚫 Session Not Accessible",
          template: "red",
          body: `Session \`${conversationId.slice(0, 8)}\` belongs to a different chat scope.`,
        });
        return;
      }
    }

    const wsCheck = revalidateWorkspaceForSpawn(cwd, this.config);
    if (!wsCheck.ok) {
      await this.#sendNoticeSafe(event.chat_id, {
        title: "🚫 Workspace Validation Failed",
        template: "red",
        body: wsCheck.error,
      });
      return;
    }
    const safeCwd = wsCheck.path;

    const runId = randomUUID();
    const abortController = new AbortController();
    const startedAt = this.now();
    const chatId = event.chat_id;
    const chatType = event.chat_type || "p2p";
    const streamMode =
      chatType === "group" ? this.config.groupStreamBriefs : this.config.streamBriefs;

    const dashboard = new DashboardCardController({
      larkClient: this.lark,
      chatId,
      intervalMs: this.config.cardPatchIntervalMs,
      onRotateCard: (newMsgId, createdAt) => {
        if (run.conversationId) {
          this.state.upsertSession(run.conversationId, {
            dashboardMessageId: newMsgId,
            dashboardCreatedAt: createdAt,
          });
        }
      },
      onLog: (level, msg) => this.logger(level, msg),
    });

    const run = {
      runId,
      scopeKey,
      chatId,
      chatType,
      senderId: event.sender_id,
      triggerMessageId: event.message_id,
      conversationId: conversationId || "",
      lockedConversationId: conversationId || "",
      cwd: safeCwd,
      title: displayTitle || "all-in-1-swarm",
      startedAt,
      abortController,
      stoppedByUser: false,
      queuedPrompt: null,
      permissionPrompt: "",
      snapshot: { title: "", goal: null, members: {}, plan: null, lastSeq: 0 },
      latestEntry: null,
      boardPostsInTurn: 0,
      watcher: null,
      dashboard,
      completionPromise: null,
      refreshDashboard: null,
    };

    const isCurrentRun = () => this.activeRuns.get(scopeKey)?.runId === runId;

    const renderDashboard = (status = "running", note = "") =>
      buildDashboardCard({
        status,
        title: run.snapshot.title || run.title,
        goal: run.snapshot.goal,
        conversationId: run.conversationId,
        cwd: run.cwd,
        elapsedSec: Math.floor((this.now() - run.startedAt) / 1000),
        members: run.snapshot.members,
        latestEntry: run.latestEntry,
        queuedCount: run.queuedPrompt ? 1 : 0,
        permissionPrompt: status === "running" || status === "blocked" ? run.permissionPrompt : "",
        note,
        maxCardBytes: this.config.maxCardBytes,
      });

    run.refreshDashboard = (note = "") => {
      if (!isCurrentRun()) return;
      const st = run.permissionPrompt ? "blocked" : "running";
      dashboard.schedulePatch(renderDashboard(st, note));
    };

    const isFreshSession = !conversationId;
    const attachWatcher = (cid) => {
      if (!cid || run.watcher || !isCurrentRun() || run.stoppedByUser || abortController.signal.aborted) {
        return;
      }
      const existingSession = this.state.getSession(cid);
      if (existingSession?.ownerScopeKey && existingSession.ownerScopeKey !== scopeKey) {
        this.logger("warn", `Refusing to attach session ${cid.slice(0, 8)} owned by another scope.`);
        return;
      }
      run.conversationId = cid;
      if (!run.lockedConversationId) {
        run.lockedConversationId = cid;
        this.activeConversations.set(cid, scopeKey);
      }
      const initialWatermark = existingSession?.boardWatermark || null;
      this.state.attachSessionAtomic(scopeKey, cid, safeCwd, {
        title: existingSession?.title || run.title,
        ownerScopeKey: isFreshSession ? scopeKey : existingSession?.ownerScopeKey || scopeKey,
        ownerOpenId: isFreshSession ? event.sender_id : existingSession?.ownerOpenId || event.sender_id,
        ownerChatType: isFreshSession ? chatType : existingSession?.ownerChatType || chatType,
        status: "running",
        dashboardMessageId: dashboard.messageId,
        dashboardCreatedAt: dashboard.createdAt,
      });

      const watcher = new SwarmWatcher({
        agyHome: this.config.agyHome,
        conversationId: cid,
        initialWatermark,
        pollIntervalMs: this.config.boardPollIntervalMs,
        onSnapshot: (snap) => {
          if (!isCurrentRun() || run.stoppedByUser || abortController.signal.aborted) return;
          run.snapshot = snap;
          if (snap.title) {
            run.title = snap.title;
            this.state.upsertSession(cid, { title: snap.title });
          }
          run.refreshDashboard();
        },
        onEntry: async (entry, snap) => {
          if (!isCurrentRun() || run.stoppedByUser || abortController.signal.aborted) return;
          run.latestEntry = entry;
          run.boardPostsInTurn += 1;
          run.snapshot = snap;
          run.refreshDashboard();

          if (!shouldEmitWorkerCard(entry, streamMode)) return;
          await this.#sendWorkerBoardCard(run, entry);
        },
        onWatermark: (wm) => {
          if (!isCurrentRun() || run.stoppedByUser || abortController.signal.aborted) return;
          this.state.updateBoardWatermark(cid, wm);
        },
        onError: (err) => {
          this.logger("warn", `Swarm watcher error (${cid.slice(0, 8)}): ${err.message}`);
        },
      });
      run.watcher = watcher;
      watcher.start();
    };

    // Reserve BOTH scope and conversation locks synchronously BEFORE any await!
    this.activeRuns.set(scopeKey, run);
    if (conversationId) {
      this.activeConversations.set(conversationId, scopeKey);
    }

    const executeAndFinalize = async () => {
      let result = null;
      let runErr = null;
      let heartbeat = null;

      try {
        if (previousConversationIdToStop) {
          await this.#stopPostTurnWatcher(previousConversationIdToStop);
        }
        if (conversationId) {
          await this.#stopPostTurnWatcher(conversationId);
        }

        // Send initial Live Dashboard Card first (bounded retries).
        try {
          await dashboard.open(renderDashboard("running"), {
            idempotencyKey: makeIdempotencyKey(`d_${runId.slice(0, 8)}`),
          });
        } catch (err) {
          this.logger("error", `Failed to send initial dashboard card: ${err.message}`);
        }

        const cancelledByStop =
          this.stopped ||
          run.stoppedByUser ||
          abortController.signal.aborted ||
          (stopEpoch !== null && (this.scopeStopEpoch.get(scopeKey) || 0) !== stopEpoch);

        if (cancelledByStop) {
          result = {
            conversationId: run.conversationId,
            status: "STOPPED",
            aborted: true,
            response: "",
            durationSeconds: 0,
          };
        } else {
          // Revalidate workspace containment RIGHT BEFORE spawning `agy` against immutable startup roots!
          const preSpawnCheck = revalidateWorkspaceForSpawn(safeCwd, this.config);
          if (!preSpawnCheck.ok) {
            throw new Error(`Pre-spawn workspace validation failed: ${preSpawnCheck.error}`);
          }
          run.cwd = preSpawnCheck.path;

          if (conversationId) {
            attachWatcher(conversationId);
          }

          heartbeat = setInterval(() => {
            if (isCurrentRun()) run.refreshDashboard();
          }, 15_000);
          heartbeat.unref?.();

          result = await this.runAgyTurnImpl({
            agyBin: this.config.agyBin,
            prompt,
            conversationId,
            cwd: preSpawnCheck.path,
            mode: this.config.agyMode,
            dangerouslySkipPermissions: this.config.agyDangerouslySkipPermissions,
            model: this.config.agyModel,
            effort: this.config.agyEffort,
            printTimeout: this.config.agyPrintTimeout,
            maxPromptBytes: this.config.maxPromptBytes,
            signal: abortController.signal,
            env: { ...process.env, AGY_HOME: this.config.agyHome },
            onInit: ({ conversationId: initCid }) => {
              if (!isCurrentRun()) return;
              if (initCid) attachWatcher(initCid);
              run.refreshDashboard();
            },
            onStepUpdate: (_step, meta) => {
              if (!isCurrentRun()) return;
              if (!meta?.isPermissionStep && run.permissionPrompt) {
                run.permissionPrompt = "";
                run.refreshDashboard();
              }
            },
            onPermissionRequest: (step) => {
              if (!isCurrentRun()) return;
              run.permissionPrompt =
                step.text_delta ||
                step.message ||
                `Tool \`${step.step_type || step.tool_name || "permission"}\` requested approval. Adjust policy or send \`/stop\`.`;
              run.refreshDashboard();
            },
          });
        }
      } catch (err) {
        runErr = err;
      } finally {
        if (heartbeat) clearInterval(heartbeat);
        if (run.watcher) {
          const stoppedNow = run.stoppedByUser || abortController.signal.aborted || this.stopped;
          if (!stoppedNow) {
            await run.watcher.flush({ ignoreBackoff: true }).catch(() => {});
          }
          await run.watcher.stop({ abort: stoppedNow }).catch(() => {});
        }
      }

      const finalCid = result?.conversationId || run.conversationId;
      let finalStatus;
      if (run.stoppedByUser || result?.aborted || result?.status === "STOPPED") {
        finalStatus = "stopped";
      } else if (result?.status === "BLOCKED" || result?.permissionDenied) {
        finalStatus = "blocked";
      } else if (runErr || result?.status !== "SUCCESS") {
        finalStatus = "error";
      } else {
        finalStatus = "done";
      }

      if (finalStatus !== "blocked") {
        run.permissionPrompt = "";
      } else if (!run.permissionPrompt) {
        run.permissionPrompt =
          result?.error ||
          "Antigravity paused or denied an approval prompt in headless mode. Adjust policy or send `/stop`.";
      }

      const durationSec =
        result?.durationSeconds || Math.max(1, Math.floor((this.now() - run.startedAt) / 1000));
      const finalResponse = result?.response || "";
      const finalError = runErr ? runErr.message : result?.error || "";

      // Single atomic state write for BOTH scope pointer AND session ownership/metadata,
      // refusing to attach, relaunch, or start a post-turn watcher if another scope owns `finalCid`.
      let ownedElsewhere = false;
      if (finalCid) {
        const existingSession = this.state.getSession(finalCid);
        ownedElsewhere =
          Boolean(existingSession?.ownerScopeKey) && existingSession.ownerScopeKey !== scopeKey;
        if (!ownedElsewhere) {
          run.conversationId = finalCid;
          this.state.attachSessionAtomic(scopeKey, finalCid, run.cwd, {
            title: run.snapshot.title || run.title,
            ownerScopeKey: isFreshSession ? scopeKey : existingSession?.ownerScopeKey || scopeKey,
            ownerOpenId: isFreshSession ? event.sender_id : existingSession?.ownerOpenId || event.sender_id,
            ownerChatType: isFreshSession ? chatType : existingSession?.ownerChatType || chatType,
            status: finalStatus === "error" ? "error" : finalStatus === "blocked" ? "blocked" : "idle",
            lastSummary: finalResponse.slice(0, 400),
          });
        }
      }

      await dashboard.flush(
        renderDashboard(
          finalStatus,
          finalStatus === "stopped"
            ? "Stopped by user. Session remains resumable."
            : finalStatus === "blocked"
              ? "Action needed — adjust headless approval policy or send /stop."
              : finalStatus === "error"
                ? "Turn ended with an error. See final card below."
                : "Turn finished."
        )
      );

      // Detect actual truncation at ANY maxCardBytes (including 4096B) and separate sendCard / sendMarkdown try-catches!
      const { card: finalCard, responseTruncated } = buildFinalCardWithMeta({
        status: finalStatus,
        conversationId: finalCid,
        title: run.snapshot.title || run.title,
        response: finalResponse,
        error: finalError,
        durationSec,
        usage: result?.usage || null,
        boardCount: run.boardPostsInTurn,
        cwd: run.cwd,
        maxCardBytes: this.config.maxCardBytes,
      });

      try {
        await this.lark.sendCard({
          chatId,
          card: finalCard,
          idempotencyKey: makeIdempotencyKey(`fin_${runId.slice(0, 8)}`),
        });
      } catch (err) {
        this.logger("error", `Failed to send final card: ${err.message}`);
      }

      if (responseTruncated && finalResponse.trim()) {
        try {
          await this.lark.sendMarkdown({
            chatId,
            markdown: truncateForFeishuPost(
              finalResponse.trim(),
              OVERFLOW_POST_MAX_BYTES,
              "\n… *(truncated)*"
            ),
            idempotencyKey: makeIdempotencyKey(`md_${runId.slice(0, 8)}`),
          });
        } catch (err) {
          this.logger("error", `Failed to send overflow markdown response: ${err.message}`);
          await this.#sendNoticeSafe(chatId, {
            title: "⚠️ Full Output Delivery Failed",
            template: "orange",
            body: "The overflow follow-up message could not be delivered to Feishu.",
          });
        }
      }

      const queued = !this.stopped && !run.stoppedByUser ? run.queuedPrompt : null;
      const hasPendingBoard = Boolean(run.watcher?.hasPendingUndelivered?.());

      // Release locks and immediately hand off to queued follow-up in the same synchronous tick
      // using the stopEpoch captured when the follow-up was queued!
      if (isCurrentRun()) {
        this.activeRuns.delete(scopeKey);
      }
      if (run.lockedConversationId && this.activeConversations.get(run.lockedConversationId) === scopeKey) {
        this.activeConversations.delete(run.lockedConversationId);
      }
      if (finalCid && this.activeConversations.get(finalCid) === scopeKey) {
        this.activeConversations.delete(finalCid);
      }

      if (queued && !this.stopped) {
        if ((this.scopeStopEpoch.get(scopeKey) || 0) !== queued.stopEpoch) {
          return;
        }
        if (finalCid && !ownedElsewhere) {
          void this.#launchTurn({
            scopeKey,
            event: queued.triggerEvent,
            prompt: queued.text,
            displayTitle: run.snapshot.title || run.title,
            conversationId: finalCid,
            cwd: run.cwd,
            stopEpoch: queued.stopEpoch,
          });
        } else {
          await this.#sendNoticeSafe(chatId, {
            title: "⚠️ Queued Follow-Up Not Run",
            template: "orange",
            body: "Your queued follow-up could not run because the previous turn did not produce an owned session. Send `/new <task>` to try again.",
          });
        }
        return;
      }

      if (
        finalCid &&
        !ownedElsewhere &&
        !this.stopped &&
        !run.stoppedByUser &&
        finalStatus !== "stopped" &&
        this.config.postTurnWatchMs > 0
      ) {
        const meta = readSwarmMetadata(this.config.agyHome, finalCid);
        if ((finalStatus === "done" && meta.activeNonCoordinatorWorkers > 0) || hasPendingBoard) {
          this.#startPostTurnWatcher({
            scopeKey,
            conversationId: finalCid,
            chatId,
            chatType,
            triggerMessageId: run.triggerMessageId,
            streamMode,
            initialPending: hasPendingBoard,
            targetMinSeq: run.watcher?.getMaxSeenSeq?.() || 0,
          });
        }
      }
    };

    run.completionPromise = executeAndFinalize().catch((err) => {
      this.logger("error", `Unexpected run error: ${err.message}`);
      if (isCurrentRun()) this.activeRuns.delete(scopeKey);
      if (run.lockedConversationId && this.activeConversations.get(run.lockedConversationId) === scopeKey) {
        this.activeConversations.delete(run.lockedConversationId);
      }
    });
  }

  /**
   * Continue streaming worker board cards after a print turn exits when non-coordinator
   * Swarm workers are still actively executing in the background.
   */
  #startPostTurnWatcher({
    scopeKey,
    conversationId,
    chatId,
    chatType,
    triggerMessageId,
    streamMode,
    initialPending = false,
    targetMinSeq = 0,
  }) {
    if (this.postTurnWatchers.has(conversationId)) return;
    const session = this.state.getSession(conversationId);
    const initialWatermark = session?.boardWatermark || null;
    const postAbortController = new AbortController();
    let maxTimer = null;
    let boardMissingSince = 0;
    const missingBoardGraceMs = Math.max(3000, this.config.boardPollIntervalMs * 2);

    const watcher = new SwarmWatcher({
      agyHome: this.config.agyHome,
      conversationId,
      initialWatermark,
      initialPending,
      targetMinSeq,
      pollIntervalMs: this.config.boardPollIntervalMs,
      onEntry: async (entry, snap) => {
        if (this.stopped || watcher.aborted || postAbortController.signal.aborted) return;
        if (!shouldEmitWorkerCard(entry, streamMode)) return;
        await this.#sendWorkerBoardCard(
          {
            chatId,
            chatType,
            triggerMessageId,
            conversationId,
            snapshot: snap,
            abortController: postAbortController,
            get stoppedByUser() {
              return watcher.aborted || postAbortController.signal.aborted;
            },
          },
          entry
        );
      },
      onWatermark: (wm) => {
        if (this.stopped || watcher.aborted || postAbortController.signal.aborted) return;
        this.state.updateBoardWatermark(conversationId, wm);
      },
      onDrainComplete: ({ hasPendingUndelivered, boardHasContent, membersFound, snapshot }) => {
        if (this.stopped || watcher.aborted || hasPendingUndelivered || !membersFound) return;
        if (!boardHasContent) {
          // Use elapsed wall time for missing OR newly-created 0-byte board.jsonl so fs.watch
          // bursts or 0-byte file creation don't prematurely retire the watcher before seq 1 arrives.
          const nowMs = this.now();
          if (!boardMissingSince) boardMissingSince = nowMs;
          if (nowMs - boardMissingSince < missingBoardGraceMs) return;
        } else {
          boardMissingSince = 0;
        }
        let activeWorkers = 0;
        for (const [name, m] of Object.entries(snapshot.members || {})) {
          if (!m || m.killed || name === "coordinator" || m.role === "coordinator") continue;
          if (m.wake_mode === "working" || m.phase === "RUNNING") activeWorkers += 1;
        }
        if (activeWorkers === 0) {
          this.#stopPostTurnWatcher(conversationId);
        }
      },
      onError: (err) => {
        if (err?.name === "AbortError" || watcher.aborted) return;
        this.logger("warn", `Post-turn swarm watcher error (${conversationId.slice(0, 8)}): ${err.message}`);
      },
    });

    const stop = async ({ abort = true } = {}) => {
      if (abort) postAbortController.abort();
      if (maxTimer) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      await watcher.stop({ abort });
    };

    maxTimer = setTimeout(() => {
      this.#stopPostTurnWatcher(conversationId);
    }, this.config.postTurnWatchMs);
    maxTimer.unref?.();

    this.postTurnWatchers.set(conversationId, { watcher, stop, scopeKey });
    watcher.start();
  }

  /**
   * Send a per-worker board card with deterministic idempotency keys derived from
   * `(conversationId, seq, channel)` so retries never duplicate delivered cards.
   * Passes AbortSignal to LarkClient so `/stop` cancels 429 retries immediately.
   * Throws on delivery failure so SwarmWatcher holds its watermark and retries with backoff.
   */
  async #sendWorkerBoardCard(run, entry) {
    const abortSignal = run.abortController?.signal || null;
    if (this.stopped || run.stoppedByUser || abortSignal?.aborted) {
      return;
    }
    const card = buildWorkerEntryCard({
      entry,
      conversationId: run.conversationId,
      members: run.snapshot.members,
      maxCardBytes: this.config.maxCardBytes,
    });
    const seqPart = entry?.seq ?? 0;
    const threadIdemKey = `swm_t_${sha256(`${run.conversationId}:${seqPart}:t`).slice(0, 32)}`;
    const directIdemKey = `swm_d_${sha256(`${run.conversationId}:${seqPart}:d`).slice(0, 32)}`;
    const chatMeta = this.state.getChatMeta(run.chatId);
    const tryThread =
      this.config.replyInThread &&
      chatMeta.threadSupported !== false &&
      Boolean(run.triggerMessageId);

    if (tryThread) {
      try {
        await this.lark.replyCard({
          messageId: run.triggerMessageId,
          card,
          replyInThread: true,
          idempotencyKey: threadIdemKey,
          signal: abortSignal,
        });
        return;
      } catch (err) {
        if (this.stopped || run.stoppedByUser || abortSignal?.aborted || err?.name === "AbortError") {
          return;
        }
        if (isThreadUnsupportedError(err)) {
          this.state.setChatThreadSupported(run.chatId, false);
          this.logger("warn", "Chat rejected threaded replies; caching threadSupported=false.");
          if (run.chatType === "group") return;
        } else {
          this.logger("warn", `Worker card thread reply failed (holding watermark): ${err.message}`);
          throw err;
        }
      }
    }

    if (this.stopped || run.stoppedByUser || abortSignal?.aborted) {
      return;
    }
    if (run.chatType !== "group") {
      await this.lark.sendCard({
        chatId: run.chatId,
        card,
        idempotencyKey: directIdemKey,
        signal: abortSignal,
      });
    }
  }

  async #notifyActiveChatsOfReconnect(reconnectCount) {
    const notifiedChats = new Set();
    for (const run of this.activeRuns.values()) {
      if (notifiedChats.has(run.chatId)) continue;
      notifiedChats.add(run.chatId);
      await this.#sendNoticeSafe(run.chatId, {
        title: "🔄 Reconnected to Feishu Event Stream",
        template: "blue",
        body: `Reconnected (attempt #${reconnectCount}). Messages sent during the brief disconnect may have been missed — resend if needed.`,
      });
    }
  }

  async #sendNoticeSafe(chatId, opts) {
    try {
      const card = buildNoticeCard({ ...opts, maxCardBytes: this.config.maxCardBytes });
      await this.lark.sendCard({ chatId, card });
    } catch (err) {
      this.logger("warn", `Notice card send failed: ${err.message}`);
    }
  }
}
