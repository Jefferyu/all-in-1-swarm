/**
 * Race-free live watcher for Antigravity Swarm files:
 *   ${agyHome}/brain/<conversationId>/.system_generated/swarm/
 *     - board.jsonl  (NDJSON append log, tailed with raw-byte buffering + (dev, ino) tracking)
 *     - members.json (roster snapshot)
 *     - plan.json    (goal + threads snapshot)
 *
 * Guarantees:
 * - Single-flight serialized drain loop (both scheduled drains and `flush()` share the same mutex).
 * - Watermark (`offset`, `lastSeq`) advances ONLY after `onEntry` succeeds, so crashes or
 *   transient Feishu delivery failures never silently skip board entries.
 */

import { existsSync, watch } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const MAX_BOARD_LINE_BYTES = 1024 * 1024;
const READ_CHUNK_BYTES = 64 * 1024;

export class SwarmWatcher {
  constructor({
    agyHome,
    conversationId,
    initialWatermark = null,
    initialPending = false,
    targetMinSeq = 0,
    pollIntervalMs = 500,
    onEntry = () => {},
    onSnapshot = () => {},
    onWatermark = () => {},
    onDrainComplete = () => {},
    onError = () => {},
  }) {
    this.agyHome = agyHome;
    this.conversationId = conversationId;
    this.swarmDir = join(agyHome, "brain", conversationId, ".system_generated", "swarm");
    this.boardPath = join(this.swarmDir, "board.jsonl");
    this.membersPath = join(this.swarmDir, "members.json");
    this.planPath = join(this.swarmDir, "plan.json");
    this.pollIntervalMs = pollIntervalMs;
    this.onEntry = onEntry;
    this.onSnapshot = onSnapshot;
    this.onWatermark = onWatermark;
    this.onDrainComplete = onDrainComplete;
    this.onError = onError;

    this.dev = initialWatermark?.dev || 0;
    this.ino = initialWatermark?.ino || 0;
    this.offset = initialWatermark?.offset || 0;
    this.readOffset = this.offset;
    this.lastSeq = initialWatermark?.lastSeq || 0;

    this.partialBuf = Buffer.alloc(0);
    this.membersSig = "";
    this.planSig = "";
    this.snapshot = {
      title: "",
      goal: null,
      members: {},
      plan: null,
      lastSeq: this.lastSeq,
    };

    this.running = false;
    this.aborted = false;
    this.fsWatcher = null;
    this.pollTimer = null;
    this.drainChain = Promise.resolve();
    this.drainPending = false;
    this.draining = false;
    this.consecutiveDeliveryFailures = 0;
    this.deliveryBackoffUntil = 0;
    this.pendingDelivery = Boolean(initialPending);
    this.targetMinSeq = Number(targetMinSeq) || 0;
    this.maxSeenSeq = Math.max(this.lastSeq, this.targetMinSeq);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.#tryAttachFsWatch();
    this.pollTimer = setInterval(() => {
      if (!this.running) return;
      if (!this.fsWatcher) this.#tryAttachFsWatch();
      this.scheduleDrain();
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();
    this.scheduleDrain();
  }

  #tryAttachFsWatch() {
    if (this.fsWatcher || !this.running) return;
    if (!existsSync(this.swarmDir)) return;
    try {
      this.fsWatcher = watch(this.swarmDir, { persistent: false }, () => {
        if (this.running) this.scheduleDrain();
      });
      this.fsWatcher.on("error", () => {
        this.#closeFsWatch();
      });
    } catch {
      this.#closeFsWatch();
    }
  }

  #closeFsWatch() {
    if (!this.fsWatcher) return;
    try {
      this.fsWatcher.close();
    } catch {
      // ignore
    }
    this.fsWatcher = null;
  }

  scheduleDrain() {
    if (!this.running) return;
    if (this.draining) {
      this.drainPending = true;
      return;
    }
    this.draining = true;
    this.drainChain = this.drainChain
      .catch(() => {})
      .then(() => this.#drainLoop())
      .finally(() => {
        this.draining = false;
        if (this.drainPending && this.running) {
          this.drainPending = false;
          this.scheduleDrain();
        }
      });
  }

  /**
   * Serialized flush: queues onto `drainChain` so it never races with a scheduled drain.
   * By default ignores pending delivery backoff so turn-end flushes attempt final delivery immediately.
   */
  flush({ ignoreBackoff = true } = {}) {
    const p = this.drainChain
      .catch(() => {})
      .then(() => this.#drainLoop({ ignoreBackoff }));
    this.drainChain = p.catch(() => {});
    return p;
  }

  hasPendingUndelivered() {
    return (
      this.consecutiveDeliveryFailures > 0 ||
      this.pendingDelivery ||
      this.partialBuf.length > 0
    );
  }

  getMaxSeenSeq() {
    return this.maxSeenSeq;
  }

  async stop({ abort = false } = {}) {
    this.running = false;
    if (abort) this.aborted = true;
    this.drainPending = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.#closeFsWatch();
    try {
      await this.drainChain;
    } catch {
      // ignore
    }
  }

  getWatermark() {
    return {
      dev: this.dev,
      ino: this.ino,
      offset: this.offset,
      lastSeq: this.lastSeq,
    };
  }

  async #drainLoop({ ignoreBackoff = false } = {}) {
    try {
      await this.#drainOnce({ ignoreBackoff });
    } catch (err) {
      this.onError(err);
    }
  }

  async #drainOnce({ ignoreBackoff = false } = {}) {
    if (!existsSync(this.swarmDir)) return;
    if (!this.fsWatcher && this.running) this.#tryAttachFsWatch();

    const { changed: snapshotChanged, membersFound } = await this.#refreshMetadata();
    const { records: pendingRecords, fileFound } = await this.#readBoardRecords();

    if (snapshotChanged) {
      this.snapshot = { ...this.snapshot, lastSeq: this.lastSeq };
      try {
        await this.onSnapshot(this.snapshot);
      } catch (err) {
        this.onError(err);
      }
    }

    let deliveredAny = false;
    if (!ignoreBackoff && pendingRecords.length > 0 && Date.now() < this.deliveryBackoffUntil) {
      // Hold cursor at last committed offset until delivery retry backoff expires.
      this.readOffset = this.offset;
      this.partialBuf = Buffer.alloc(0);
      return;
    }

    let failedInDrain = false;
    for (const rec of pendingRecords) {
      if (this.aborted) {
        this.readOffset = this.offset;
        this.partialBuf = Buffer.alloc(0);
        return;
      }
      if (rec.entry) {
        if (rec.entry.seq > this.maxSeenSeq) this.maxSeenSeq = rec.entry.seq;
        try {
          await this.onEntry(rec.entry, {
            ...this.snapshot,
            lastSeq: Math.max(this.lastSeq, rec.entry.seq),
          });
          // If aborted while onEntry was running (e.g. suppressed during `/stop` or `bridge.stop()`),
          // do NOT advance lastSeq/offset/watermark for an undelivered card!
          if (this.aborted) {
            this.readOffset = this.offset;
            this.partialBuf = Buffer.alloc(0);
            return;
          }
          this.consecutiveDeliveryFailures = 0;
          this.deliveryBackoffUntil = 0;
        } catch (err) {
          this.readOffset = this.offset;
          this.partialBuf = Buffer.alloc(0);
          if (this.aborted) return;
          this.consecutiveDeliveryFailures += 1;
          this.pendingDelivery = true;
          failedInDrain = true;
          const backoffMs = Math.min(
            15_000,
            this.pollIntervalMs * 2 ** Math.min(this.consecutiveDeliveryFailures - 1, 5)
          );
          this.deliveryBackoffUntil = Date.now() + backoffMs;
          this.onError(err);
          break;
        }
        this.lastSeq = rec.entry.seq;
        deliveredAny = true;
      }

      if (this.aborted) {
        this.readOffset = this.offset;
        this.partialBuf = Buffer.alloc(0);
        return;
      }
      this.offset = rec.nextOffset;
      try {
        this.onWatermark(this.getWatermark());
      } catch {
        // ignore
      }
    }

    // Clear pendingDelivery ONLY when board.jsonl was actually read (not ENOENT),
    // no delivery failed, and we have reached at least `targetMinSeq`.
    if (fileFound && !failedInDrain && this.consecutiveDeliveryFailures === 0 && this.lastSeq >= this.targetMinSeq) {
      this.pendingDelivery = false;
    }

    if (deliveredAny && !this.aborted) {
      this.snapshot = { ...this.snapshot, lastSeq: this.lastSeq };
      try {
        await this.onSnapshot(this.snapshot);
      } catch (err) {
        this.onError(err);
      }
    }

    if (!this.aborted) {
      try {
        await this.onDrainComplete({
          hasPendingUndelivered: this.hasPendingUndelivered(),
          boardFound: fileFound,
          boardHasContent: fileFound && this.offset > 0,
          membersFound,
          snapshot: this.snapshot,
        });
      } catch (err) {
        this.onError(err);
      }
    }
  }

  async #refreshMetadata() {
    let changed = false;
    let membersFound = false;

    try {
      const st = await stat(this.membersPath);
      membersFound = true;
      const sig = `${st.ino}:${st.size}:${st.mtimeMs}`;
      if (sig !== this.membersSig) {
        const raw = await readFile(this.membersPath, "utf8");
        const parsed = JSON.parse(raw);
        this.membersSig = sig;
        this.snapshot = {
          ...this.snapshot,
          title: typeof parsed?.title === "string" ? parsed.title : this.snapshot.title,
          members:
            parsed?.members && typeof parsed.members === "object" ? parsed.members : {},
        };
        changed = true;
      }
    } catch {
      // Missing or mid-write; retry next tick (do not report membersFound=true).
      membersFound = false;
    }

    try {
      const st = await stat(this.planPath);
      const sig = `${st.ino}:${st.size}:${st.mtimeMs}`;
      if (sig !== this.planSig) {
        const raw = await readFile(this.planPath, "utf8");
        const parsed = JSON.parse(raw);
        this.planSig = sig;
        this.snapshot = {
          ...this.snapshot,
          goal: parsed?.goal && typeof parsed.goal === "object" ? parsed.goal : null,
          plan: parsed,
        };
        changed = true;
      }
    } catch {
      // ignore
    }

    return { changed, membersFound };
  }

  /**
   * Read complete lines from `board.jsonl` WITHOUT advancing `this.offset` / `this.lastSeq`.
   * Returns `{ entry, nextOffset }[]` so `#drainOnce` commits each entry strictly after delivery.
   */
  async #readBoardRecords() {
    let fh;
    try {
      fh = await open(this.boardPath, "r");
    } catch (err) {
      if (err?.code === "ENOENT") return { records: [], fileFound: false };
      throw err;
    }

    const records = [];
    try {
      const st = await fh.stat();
      const dev = Number(st.dev) || 0;
      const ino = Number(st.ino) || 0;
      const size = Number(st.size) || 0;

      const rotated =
        (this.ino !== 0 && (ino !== this.ino || dev !== this.dev)) || size < this.readOffset;
      if (rotated) {
        this.dev = dev;
        this.ino = ino;
        this.offset = 0;
        this.readOffset = 0;
        this.partialBuf = Buffer.alloc(0);
        try {
          this.onWatermark(this.getWatermark());
        } catch {
          // ignore
        }
      } else if (this.ino === 0) {
        this.dev = dev;
        this.ino = ino;
      }

      let pos = this.readOffset;
      // Track the file byte position corresponding to the start of `this.partialBuf`.
      let bufStartOffset = Math.max(0, this.readOffset - this.partialBuf.length);
      let seenMaxSeq = this.lastSeq;

      while (pos < size) {
        const toRead = Math.min(READ_CHUNK_BYTES, size - pos);
        const buf = Buffer.allocUnsafe(toRead);
        const { bytesRead } = await fh.read(buf, 0, toRead, pos);
        if (bytesRead <= 0) break;
        pos += bytesRead;

        const slice = buf.subarray(0, bytesRead);
        this.partialBuf = this.partialBuf.length
          ? Buffer.concat([this.partialBuf, slice])
          : Buffer.from(slice);

        let nlIdx = this.partialBuf.indexOf(0x0a);
        while (nlIdx !== -1) {
          const lineByteLen = nlIdx + 1;
          const rawLine = this.partialBuf.subarray(0, nlIdx);
          this.partialBuf = this.partialBuf.subarray(lineByteLen);
          const nextOffset = bufStartOffset + lineByteLen;
          bufStartOffset = nextOffset;

          let parsedEntry = null;
          if (rawLine.length > 0 && rawLine.length <= MAX_BOARD_LINE_BYTES) {
            const text = rawLine.toString("utf8").trim();
            if (text) {
              try {
                const candidate = JSON.parse(text);
                if (
                  candidate &&
                  typeof candidate === "object" &&
                  typeof candidate.seq === "number" &&
                  candidate.seq > seenMaxSeq
                ) {
                  seenMaxSeq = candidate.seq;
                  parsedEntry = candidate;
                }
              } catch {
                // Skip malformed JSON line without stalling tailer.
              }
            }
          }
          records.push({ entry: parsedEntry, nextOffset });
          nlIdx = this.partialBuf.indexOf(0x0a);
        }

        if (this.partialBuf.length > MAX_BOARD_LINE_BYTES) {
          bufStartOffset += this.partialBuf.length;
          this.partialBuf = Buffer.alloc(0);
          records.push({ entry: null, nextOffset: bufStartOffset });
        }
      }

      this.readOffset = pos;
    } finally {
      await fh.close().catch(() => {});
    }

    return { records, fileFound: true };
  }
}
