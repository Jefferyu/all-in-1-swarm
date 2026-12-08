/**
 * Mobile-first Feishu Interactive Card JSON 2.0 builders.
 * - Strict UTF-8 double-encoded payload cap (<= 24 KB default, well under Feishu's 30 KB limit).
 * - Codepoint-safe UTF-8 byte truncation (never splits surrogate pairs or multibyte chars).
 * - Status-first header color templates + provider/role badges (<= 3 text tags per card).
 */

import { basename } from "node:path";

const DEFAULT_MAX_CARD_BYTES = 24_576;
const MAX_ROSTER_ROWS = 6;
export const FINAL_CARD_RESPONSE_MAX_BYTES = 7_000;

const STATUS_STYLE = {
  running: { template: "wathet", emoji: "🐝", label: "RUNNING" },
  done: { template: "green", emoji: "✅", label: "DONE" },
  success: { template: "green", emoji: "✅", label: "DONE" },
  error: { template: "red", emoji: "❌", label: "ERROR" },
  failed: { template: "red", emoji: "❌", label: "ERROR" },
  blocked: { template: "orange", emoji: "⚠️", label: "ACTION NEEDED" },
  waiting_input: { template: "orange", emoji: "⚠️", label: "ACTION NEEDED" },
  stopped: { template: "grey", emoji: "🛑", label: "STOPPED" },
};

const AGENT_THEMES = [
  { match: /^coordinator$/i, template: "indigo", emoji: "👑", tagColor: "indigo" },
  { match: /codex/i, template: "wathet", emoji: "⚡", tagColor: "wathet" },
  { match: /claude|anthropic/i, template: "orange", emoji: "🧠", tagColor: "orange" },
  { match: /grok|xai/i, template: "carmine", emoji: "🚀", tagColor: "carmine" },
  { match: /cursor/i, template: "wathet", emoji: "🎯", tagColor: "wathet" },
  { match: /glm|zhipu|zai/i, template: "blue", emoji: "🔷", tagColor: "blue" },
  { match: /minimax/i, template: "purple", emoji: "✨", tagColor: "purple" },
  { match: /deepseek/i, template: "turquoise", emoji: "🐋", tagColor: "turquoise" },
  { match: /kimi|moonshot/i, template: "violet", emoji: "🌙", tagColor: "violet" },
  { match: /qwen/i, template: "purple", emoji: "☁️", tagColor: "purple" },
  { match: /mimo/i, template: "orange", emoji: "🟠", tagColor: "orange" },
  { match: /hy4|hunyuan/i, template: "wathet", emoji: "🌊", tagColor: "wathet" },
  { match: /verifier|reviewer|audit/i, template: "green", emoji: "🛡️", tagColor: "green" },
  { match: /monitor/i, template: "grey", emoji: "📡", tagColor: "neutral" },
  { match: /research|web/i, template: "turquoise", emoji: "🔍", tagColor: "turquoise" },
];

export function getAgentTheme(agentName, entryText = "") {
  const name = String(agentName || "worker");
  const lower = String(entryText || "").toLowerCase();
  if (/\[approved/i.test(lower) || /\[done\]/i.test(lower)) {
    for (const item of AGENT_THEMES) {
      if (item.match.test(name)) {
        return { ...item, template: "green" };
      }
    }
    return { template: "green", emoji: "✅", tagColor: "green" };
  }
  if (/\b(?:error|failed|blocker|blocked|reject)\b/i.test(lower)) {
    for (const item of AGENT_THEMES) {
      if (item.match.test(name)) {
        return { ...item, template: "red" };
      }
    }
    return { template: "red", emoji: "⚠️", tagColor: "red" };
  }
  for (const item of AGENT_THEMES) {
    if (item.match.test(name)) return item;
  }
  return { template: "blue", emoji: "🐝", tagColor: "blue" };
}

/**
 * Semantic classification for board entries to avoid mobile notification spam:
 *   - "brief": coordinator assignment dumps (`kind === "brief"`)
 *   - "significant": `[done]`, `[APPROVED...]`, `@verifier`, errors, blockers, questions, user-addressed
 *   - "update": routine progress posts
 */
export function classifyBoardEntry(entry) {
  if (!entry || typeof entry !== "object") return "update";
  if (entry.kind === "brief") return "brief";
  const text = String(entry.text || "");
  if (
    /\[done\]/i.test(text) ||
    /\[approved/i.test(text) ||
    /\[ready-for-review\]/i.test(text) ||
    /\[stall\]/i.test(text) ||
    /@(?:verifier|coordinator|user|all)\b/i.test(text) ||
    /\b(?:blocker|blocked|error|failed|failure|critical|p0)\b/i.test(text) ||
    text.includes("?") ||
    text.includes("？")
  ) {
    return "significant";
  }
  return "update";
}

export function shouldEmitWorkerCard(entry, mode = "compact") {
  if (mode === "skip") return false;
  const kind = classifyBoardEntry(entry);
  if (mode === "full") return true;
  // compact (default for p2p): emit full thread cards only for significant milestones/findings.
  return kind === "significant";
}

/**
 * Truncate string strictly by UTF-8 byte length without splitting Unicode codepoints.
 */
export function truncateUtf8(str, maxBytes, suffix = "…") {
  const input = String(str ?? "");
  if (maxBytes <= 0) return "";
  if (Buffer.byteLength(input, "utf8") <= maxBytes) return input;
  const suffixBytes = Buffer.byteLength(suffix, "utf8");
  if (maxBytes < suffixBytes) {
    // Strictly respect byte budget without splitting codepoints when maxBytes < suffixBytes.
    let used = 0;
    let out = "";
    for (const ch of input) {
      const chBytes = Buffer.byteLength(ch, "utf8");
      if (used + chBytes > maxBytes) break;
      out += ch;
      used += chBytes;
    }
    return out;
  }
  const budget = maxBytes - suffixBytes;
  if (budget === 0) return suffix;

  let used = 0;
  let out = "";
  for (const ch of input) {
    const chBytes = Buffer.byteLength(ch, "utf8");
    if (used + chBytes > budget) break;
    out += ch;
    used += chBytes;
  }
  return out + suffix;
}

/**
 * Measure the double-encoded envelope size sent to `im messages patch`:
 * `JSON.stringify({ content: JSON.stringify(card) })`.
 */
export function measurePatchEnvelopeBytes(card) {
  const serialized = JSON.stringify({ content: JSON.stringify(card) });
  return Buffer.byteLength(serialized, "utf8");
}

function makeHeader({ title, subtitle = "", template = "blue", tags = [] }) {
  const header = {
    title: {
      tag: "plain_text",
      content: truncateUtf8(title, 180),
    },
    template,
  };
  if (subtitle) {
    header.subtitle = {
      tag: "plain_text",
      content: truncateUtf8(subtitle, 160),
    };
  }
  const cleanTags = tags.filter((t) => t && t.text).slice(0, 3);
  if (cleanTags.length > 0) {
    header.text_tag_list = cleanTags.map((t) => ({
      tag: "text_tag",
      text: { tag: "plain_text", content: truncateUtf8(t.text, 32) },
      color: t.color || "neutral",
    }));
  }
  return header;
}

function makeCard({ header, elements }) {
  return {
    schema: "2.0",
    config: {
      wide_screen_mode: true,
      width_mode: "default",
    },
    header,
    body: {
      elements,
    },
  };
}

/**
 * Shrink markdown elements inside a Card 2.0 payload until its double-encoded
 * patch envelope fits safely under `maxCardBytes`.
 */
export function enforceCardBudget(card, maxCardBytes = DEFAULT_MAX_CARD_BYTES) {
  if (measurePatchEnvelopeBytes(card) <= maxCardBytes) return card;

  const cloned = JSON.parse(JSON.stringify(card));
  const elements = cloned?.body?.elements;
  if (Array.isArray(elements)) {
    // Phase 1: Iteratively trim the largest markdown element until within budget.
    for (let pass = 0; pass < 20 && measurePatchEnvelopeBytes(cloned) > maxCardBytes; pass += 1) {
      let largestIdx = -1;
      let largestLen = 0;
      for (let i = 0; i < elements.length; i += 1) {
        const el = elements[i];
        if (el?.tag === "markdown" && typeof el.content === "string") {
          const b = Buffer.byteLength(el.content, "utf8");
          if (b > largestLen) {
            largestLen = b;
            largestIdx = i;
          }
        }
      }
      if (largestIdx === -1 || largestLen <= 64) break;
      const targetBytes = Math.max(48, Math.floor(largestLen * 0.6));
      elements[largestIdx].content = truncateUtf8(
        elements[largestIdx].content,
        targetBytes,
        "\n… *(truncated to fit Feishu card limit)*"
      );
    }

    // Phase 2: Drop trailing body elements if still over budget.
    while (elements.length > 1 && measurePatchEnvelopeBytes(cloned) > maxCardBytes) {
      elements.pop();
    }
  }

  // Phase 3: Trim optional header metadata (tags, subtitle, title) if still over budget.
  if (measurePatchEnvelopeBytes(cloned) > maxCardBytes && cloned.header) {
    delete cloned.header.text_tag_list;
  }
  if (measurePatchEnvelopeBytes(cloned) > maxCardBytes && cloned.header?.subtitle) {
    delete cloned.header.subtitle;
  }
  if (measurePatchEnvelopeBytes(cloned) > maxCardBytes && cloned.header?.title?.content) {
    cloned.header.title.content = truncateUtf8(cloned.header.title.content, 48);
  }

  // Phase 4: Absolute final guarantee — clamp remaining body markdown to exact fit.
  if (measurePatchEnvelopeBytes(cloned) > maxCardBytes && Array.isArray(cloned?.body?.elements)) {
    cloned.body.elements = [{ tag: "markdown", content: "*(content truncated to fit card limit)*" }];
    if (measurePatchEnvelopeBytes(cloned) > maxCardBytes) {
      cloned.body.elements[0].content = "";
    }
  }

  return cloned;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatRelativeAge(timestampMs, nowMs = Date.now()) {
  if (!timestampMs) return "unknown";
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatRosterLines(members = {}) {
  const entries = Object.entries(members || {}).filter(
    ([, m]) => m && typeof m === "object" && !m.killed
  );
  if (entries.length === 0) return "";

  entries.sort(([aName, a], [bName, b]) => {
    const aIsCoord = a.role === "coordinator";
    const bIsCoord = b.role === "coordinator";
    if (aIsCoord !== bIsCoord) return aIsCoord ? -1 : 1;
    return aName.localeCompare(bName);
  });

  const shown = entries.slice(0, MAX_ROSTER_ROWS);
  const lines = shown.map(([name, m]) => {
    const theme = getAgentTheme(name);
    const stateIcon =
      m.wake_mode === "working"
        ? "🔵 working"
        : m.phase === "RUNNING"
          ? "🟢 ready"
          : `⚪ ${String(m.phase || "idle").toLowerCase()}`;
    const model = m.model ? ` · \`${truncateUtf8(m.model, 28)}\`` : "";
    return `${theme.emoji} **@${name}** — ${stateIcon}${model}`;
  });
  if (entries.length > MAX_ROSTER_ROWS) {
    lines.push(`*+${entries.length - MAX_ROSTER_ROWS} more workers*`);
  }
  return lines.join("\n");
}

export function buildDashboardCard({
  status = "running",
  title = "",
  goal = null,
  conversationId = "",
  cwd = "",
  elapsedSec = 0,
  members = {},
  latestEntry = null,
  queuedCount = 0,
  permissionPrompt = "",
  note = "",
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const style = STATUS_STYLE[status] || STATUS_STYLE.running;
  const shortId = conversationId ? conversationId.slice(0, 8) : "pending";
  const dirLabel = cwd ? basename(cwd) : "";

  const tags = [{ text: style.label, color: style.template === "grey" ? "neutral" : style.template }];
  if (conversationId) tags.push({ text: shortId, color: "neutral" });
  if (queuedCount > 0) tags.push({ text: `queued:${queuedCount}`, color: "orange" });

  const headerTitle = `${style.emoji} ${title || goal?.title || "all-in-1-swarm"}`;
  const subtitleParts = [];
  if (dirLabel) subtitleParts.push(`📁 ${dirLabel}`);
  subtitleParts.push(`⏱ ${formatDuration(elapsedSec)}`);

  const elements = [];

  if (goal?.line) {
    elements.push({
      tag: "markdown",
      content: `**Goal:** ${truncateUtf8(goal.line, 400)}`,
    });
  }

  if (permissionPrompt) {
    elements.push({
      tag: "markdown",
      content: `⚠️ **Waiting for approval / input:**\n${truncateUtf8(permissionPrompt, 600)}`,
    });
  }

  const rosterMd = formatRosterLines(members);
  if (rosterMd) {
    elements.push({
      tag: "markdown",
      content: `**Swarm Roster**\n${rosterMd}`,
    });
  } else {
    elements.push({
      tag: "markdown",
      content:
        status === "running"
          ? "🐝 **Coordinator active** — waiting for Swarm board or response…"
          : `**Session:** \`${shortId}\``,
    });
  }

  if (latestEntry && latestEntry.text) {
    const theme = getAgentTheme(latestEntry.agent, latestEntry.text);
    const snippet = truncateUtf8(
      String(latestEntry.text).replace(/\s+/g, " ").trim(),
      280
    );
    elements.push({ tag: "hr" });
    elements.push({
      tag: "markdown",
      content: `**Latest Board (#${latestEntry.seq})**\n${theme.emoji} **@${latestEntry.agent}**: ${snippet}`,
    });
  }

  if (note) {
    elements.push({
      tag: "markdown",
      content: `> ${truncateUtf8(note, 300)}`,
    });
  }

  elements.push({ tag: "hr" });
  elements.push({
    tag: "markdown",
    content: "`/board` recent posts · `/status` details · `/stop` abort · `/new` fresh swarm",
  });

  const card = makeCard({
    header: makeHeader({
      title: headerTitle,
      subtitle: subtitleParts.join("  ·  "),
      template: style.template,
      tags,
    }),
    elements,
  });

  return enforceCardBudget(card, maxCardBytes);
}

export function buildWorkerEntryCard({
  entry,
  conversationId = "",
  members = {},
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const agent = String(entry?.agent || "worker");
  const seq = entry?.seq ?? "?";
  const text = String(entry?.text || "").trim();
  const theme = getAgentTheme(agent, text);
  const member = members?.[agent];
  const shortId = conversationId ? conversationId.slice(0, 8) : "";

  const tags = [{ text: `#${seq}`, color: theme.tagColor }];
  if (member?.model) {
    tags.push({ text: truncateUtf8(member.model, 24), color: "neutral" });
  } else if (entry?.kind === "brief") {
    tags.push({ text: "brief", color: "neutral" });
  }
  if (shortId) {
    tags.push({ text: shortId, color: "neutral" });
  }

  const bodyContent = truncateUtf8(text || "(empty board message)", 5500);
  const card = makeCard({
    header: makeHeader({
      title: `${theme.emoji} @${agent}`,
      subtitle: entry?.time ? `Board #${seq} · ${entry.time}` : `Board #${seq}`,
      template: theme.template,
      tags,
    }),
    elements: [
      {
        tag: "markdown",
        content: bodyContent,
      },
    ],
  });

  return enforceCardBudget(card, maxCardBytes);
}

/**
 * Truncate markdown text so that Feishu's **double-encoded** outer `POST /open-apis/im/v1/messages`
 * request body (`{"receive_id":"...","msg_type":"post","content":"<escaped inner JSON>"}`)
 * stays strictly below `maxEnvelopeBytes` (default 24 KB, well under Feishu's 30 KB limit).
 */
export function truncateForFeishuPost(
  markdown,
  maxEnvelopeBytes = 24_000,
  suffix = "\n… *(truncated)*"
) {
  const input = String(markdown ?? "");
  const escapeGoHtml = (jsonStr) => jsonStr.replace(/[<>&\u2028\u2029]/g, "\\u003c");
  const measure = (txt) => {
    const inner = escapeGoHtml(
      JSON.stringify({ zh_cn: { content: [[{ tag: "md", text: txt }]] } })
    );
    const outer = escapeGoHtml(
      JSON.stringify({
        receive_id: "oc_00000000000000000000000000000000",
        msg_type: "post",
        content: inner,
      })
    );
    return Buffer.byteLength(outer, "utf8");
  };
  if (measure(input) <= maxEnvelopeBytes) return input;
  if (measure("") > maxEnvelopeBytes) return "";

  const effectiveSuffix = measure(suffix) <= maxEnvelopeBytes ? suffix : "";
  const chars = Array.from(input);
  let lo = 0;
  let hi = chars.length;
  let best = "";
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = chars.slice(0, mid).join("") + effectiveSuffix;
    if (measure(candidate) <= maxEnvelopeBytes) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function buildFinalCardWithMeta({
  status = "done",
  conversationId = "",
  title = "",
  response = "",
  error = "",
  durationSec = 0,
  usage = null,
  boardCount = 0,
  cwd = "",
  truncatedToFollowUp = false,
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const style = STATUS_STYLE[status] || STATUS_STYLE.done;
  const shortId = conversationId ? conversationId.slice(0, 8) : "n/a";
  const tags = [{ text: style.label, color: style.template === "grey" ? "neutral" : style.template }];
  if (conversationId) tags.push({ text: shortId, color: "neutral" });
  if (boardCount > 0) tags.push({ text: `${boardCount} posts`, color: "blue" });

  const stats = [];
  if (cwd) stats.push(`📁 ${basename(cwd)}`);
  stats.push(`⏱ ${formatDuration(durationSec)}`);
  if (usage?.total_tokens) {
    stats.push(`🪙 ${Number(usage.total_tokens).toLocaleString("en-US")} tok`);
  }

  const trimmedInput = String(response || "").trim();
  const buildWithFlag = (showOverflowNote) => {
    const elements = [];
    if (error) {
      elements.push({
        tag: "markdown",
        content: `**Error**\n\`\`\`\n${truncateUtf8(error, 3500)}\n\`\`\``,
      });
    }
    let responseElementIdx = -1;
    if (trimmedInput) {
      const preTrimmed = truncateUtf8(trimmedInput, FINAL_CARD_RESPONSE_MAX_BYTES);
      responseElementIdx = elements.length;
      elements.push({
        tag: "markdown",
        content: preTrimmed,
      });
    } else if (!error) {
      elements.push({
        tag: "markdown",
        content:
          status === "stopped"
            ? "Turn stopped by user. Conversation remains resumable."
            : "Turn finished with no text response.",
      });
    }

    if (showOverflowNote) {
      elements.push({
        tag: "markdown",
        content: "*Output truncated to fit card budget — full text follows in the next message.*",
      });
    }

    elements.push({ tag: "hr" });
    elements.push({
      tag: "markdown",
      content: `Reply directly to continue \`${shortId}\` · \`/new\` fresh swarm · \`/resume\` switch session`,
    });

    const card = enforceCardBudget(
      makeCard({
        header: makeHeader({
          title: `${style.emoji} ${title || "Swarm Turn Complete"}`,
          subtitle: stats.join("  ·  "),
          template: style.template,
          tags,
        }),
        elements,
      }),
      maxCardBytes
    );
    const renderedResponse =
      responseElementIdx >= 0 ? card.body.elements[responseElementIdx]?.content || "" : "";
    const wasTruncated = Boolean(trimmedInput && renderedResponse !== trimmedInput);
    return { card, responseTruncated: wasTruncated };
  };

  const firstPass = buildWithFlag(truncatedToFollowUp);
  if (firstPass.responseTruncated && !truncatedToFollowUp) {
    return buildWithFlag(true);
  }
  return firstPass;
}

export function buildFinalCard(opts) {
  return buildFinalCardWithMeta(opts).card;
}

export function buildSessionPickerCardWithMeta({
  items = [],
  activeConversationId = "",
  nonce = "",
  ttlMinutes = 10,
  nowMs = Date.now(),
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const buildCardForSlice = (slice, omittedCount) => {
    const elements = [];
    if (slice.length === 0) {
      elements.push({
        tag: "markdown",
        content: "No resumable sessions found yet.\nSend `/new <your task>` to launch your first Swarm!",
      });
    } else {
      const lines = slice.map((item, idx) => {
        const num = idx + 1;
        const activeMark = item.conversationId === activeConversationId ? " 👈 **active**" : "";
        const swarmBadge = item.isSwarm
          ? `🐝 Swarm (${item.workerCount || 0}w)`
          : "💬 Session";
        const busyBadge = item.busy ? " · 🔵 busy" : "";
        const age = formatRelativeAge(item.updatedAt, nowMs);
        const safeTitle = truncateUtf8(String(item.title || "(untitled)").replace(/\s+/g, " "), 90);
        const shortCode = item.shortId || String(item.conversationId || "unknown").slice(0, 8);
        return `**${num}.** \`${shortCode}\` ${swarmBadge}${busyBadge}${activeMark}\n   ${safeTitle} *(${age})*`;
      });
      if (omittedCount > 0) {
        lines.push(`*+${omittedCount} older session(s) omitted to fit card size — use \`/resume <id-prefix>\`.*`);
      }
      elements.push({
        tag: "markdown",
        content: lines.join("\n\n"),
      });
      elements.push({ tag: "hr" });
      elements.push({
        tag: "markdown",
        content: `Reply \`/resume <number>\` (valid ${ttlMinutes}m) or \`/resume <id-prefix>\` (≥6 chars).`,
      });
    }

    const tags = [{ text: `${slice.length} sessions`, color: "blue" }];
    if (nonce) tags.push({ text: `#${nonce}`, color: "neutral" });

    return makeCard({
      header: makeHeader({
        title: "🗂️ Select a Session to Resume",
        subtitle: "Sorted by most recently updated",
        template: "indigo",
        tags,
      }),
      elements,
    });
  };

  // Fit as many full rows as cleanly fit within `maxCardBytes` so displayed rows == selectable rows!
  let shownCount = items.length;
  let card = buildCardForSlice(items, 0);
  while (shownCount > 1 && measurePatchEnvelopeBytes(card) > maxCardBytes) {
    shownCount -= 1;
    card = buildCardForSlice(items.slice(0, shownCount), items.length - shownCount);
  }
  const displayedItems = items.slice(0, shownCount);
  return {
    card: enforceCardBudget(card, maxCardBytes),
    displayedItems,
  };
}

export function buildSessionPickerCard(opts) {
  return buildSessionPickerCardWithMeta(opts).card;
}

export function buildBoardSummaryCard({
  conversationId = "",
  title = "",
  entries = [],
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const shortId = conversationId ? conversationId.slice(0, 8) : "n/a";
  const elements = [];

  if (entries.length === 0) {
    elements.push({
      tag: "markdown",
      content: "No Swarm board posts found for this session yet.",
    });
  } else {
    const lines = entries.map((entry) => {
      const theme = getAgentTheme(entry.agent, entry.text);
      const snippet = truncateUtf8(String(entry.text || "").replace(/\s+/g, " ").trim(), 240);
      return `${theme.emoji} **#${entry.seq} @${entry.agent}** *(${entry.time || ""})*\n${snippet}`;
    });
    elements.push({
      tag: "markdown",
      content: lines.join("\n\n"),
    });
  }

  const card = makeCard({
    header: makeHeader({
      title: `📋 Swarm Board · ${title || shortId}`,
      subtitle: `Showing latest ${entries.length} post(s)`,
      template: "blue",
      tags: [{ text: shortId, color: "neutral" }],
    }),
    elements,
  });

  return enforceCardBudget(card, maxCardBytes);
}

export function buildNoticeCard({
  title,
  subtitle = "",
  template = "blue",
  body = "",
  hint = "",
  tags = [],
  maxCardBytes = DEFAULT_MAX_CARD_BYTES,
}) {
  const elements = [];
  if (body) {
    elements.push({ tag: "markdown", content: body });
  }
  if (hint) {
    elements.push({ tag: "hr" });
    elements.push({ tag: "markdown", content: hint });
  }
  const card = makeCard({
    header: makeHeader({ title, subtitle, template, tags }),
    elements,
  });
  return enforceCardBudget(card, maxCardBytes);
}

export function buildHelpCard({ allowWorkspaces = false, maxCardBytes = DEFAULT_MAX_CARD_BYTES } = {}) {
  const lines = [
    "**Session Commands** *(supports full-width `／` & Chinese aliases)*",
    "- `/new [task]` (`/新任务`) — Start a fresh `/all-in-1-swarm` session (bare `/new` arms next message for 10m)",
    "- `/resume [N | id-prefix]` (`/继续`) — Pick or switch to an existing session",
    "- `/sessions` (`/会话`) — List recent resumable sessions",
    "- `/status` (`/状态`) — Show active session, queue, and Swarm roster",
    "- `/board [N]` (`/看板`) — Show latest N Swarm board messages",
    "- `/stop` (`/停止`) — Abort running turn & clear queue (session stays resumable)",
    "- `/cancel` (`/取消`) — Drop queued follow-up without stopping current turn",
  ];
  if (allowWorkspaces) {
    lines.push("- `/cwd [path]` (`/目录`) — Show or switch workspace (within allowed roots)");
    lines.push("- `/new --cwd <path> [task]` — Start a fresh session in a specific workspace");
  }
  lines.push("- `/help` (`/帮助`) — Show this guide");
  lines.push(
    "",
    "**Scored Swarm Commands**",
    "- `/all-in-1-swarm-evolve <goal>` — Explore improvements",
    "- `/all-in-1-swarm-optimize <goal>` — Refine a working baseline",
    "",
    "For `status`, `resume`, `stop`, or `apply`, use the full command with `--run ID`.",
    "To pause a run during an active turn, send `/stop` first, then `/all-in-1-swarm-evolve stop --run ID` (or the optimize equivalent)."
  );

  return buildNoticeCard({
    title: "🐝 all-in-1-swarm Feishu Mobile Bridge",
    subtitle: "Submit, iterate, and monitor multi-model swarms from Feishu",
    template: "indigo",
    body: lines.join("\n"),
    hint: "Once a session is active, send plain text directly to iterate and optimize requirements.",
    maxCardBytes,
  });
}
