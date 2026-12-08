/**
 * IM event sanitization and slash-command parser with Chinese aliases
 * and full-width slash tolerance.
 */

const COMMAND_ALIASES = new Map([
  ["new", "new"],
  ["新任务", "new"],
  ["新建", "new"],
  ["resume", "resume"],
  ["继续", "resume"],
  ["恢复", "resume"],
  ["sessions", "sessions"],
  ["session", "sessions"],
  ["会话", "sessions"],
  ["列表", "sessions"],
  ["status", "status"],
  ["状态", "status"],
  ["board", "board"],
  ["看板", "board"],
  ["stop", "stop"],
  ["停止", "stop"],
  ["cancel", "cancel"],
  ["取消", "cancel"],
  ["cwd", "cwd"],
  ["目录", "cwd"],
  ["help", "help"],
  ["帮助", "help"],
]);

const SWARM_COMMAND = /^[/／](?:all-in-1-swarm(?:-evolve|-optimize)?|swarm)(?:\s|$)/i;

/**
 * Strip Feishu @mention placeholders (`@_user_1`, `@BotName` including CJK names)
 * and normalize whitespace around the cleaned message text.
 */
export function stripMentions(content, mentions = []) {
  let text = typeof content === "string" ? content : "";
  let strippedLeading = false;

  if (Array.isArray(mentions) && mentions.length > 0) {
    // Sort keys descending by length so `@_user_10` is stripped before `@_user_1`.
    const keys = [...new Set(
      mentions
        .map((m) => (typeof m?.key === "string" ? m.key : ""))
        .filter(Boolean)
    )].sort((a, b) => b.length - a.length);

    for (const key of keys) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const keyRe = /@\w+\d$/.test(key)
        ? new RegExp(`${escapedKey}(?!\\d)`, "gu")
        : new RegExp(escapedKey, "gu");
      if (new RegExp(`^\\s*${escapedKey}(?!\\d)`, "u").test(text)) {
        strippedLeading = true;
      }
      text = text.replace(keyRe, " ");
    }

    // Sort names descending by length so `@Bot 2` is stripped before `@Bot`.
    const names = [...new Set(
      mentions
        .map((m) => (typeof m?.name === "string" ? m.name : ""))
        .filter(Boolean)
    )].sort((a, b) => b.length - a.length);

    const trailBoundary = "(?=$|[\\s,，.。、:：;；!！?？/／)）」』》～…])";
    for (const name of names) {
      const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`^\\s*@${escapedName}${trailBoundary}`, "u").test(text)) {
        strippedLeading = true;
      }
      // Lookbehind avoids stripping email-like tokens (`foo@Bot`) while allowing CJK-adjacent mentions (`你好@机器人`).
      text = text.replace(new RegExp(`(?<![\\w.@])@${escapedName}${trailBoundary}`, "gu"), " ");
    }
  }

  // Strip any residual `@_user_N` tokens without corrupting longer numbers (`(?<!\d)` / `(?!\d)`).
  if (/^\s*@_user_\d+(?!\d)/u.test(text)) {
    strippedLeading = true;
  }
  text = text.replace(/@_user_\d+(?!\d)/gu, " ");
  text = text.replace(/^[ \t]+|[ \t]+$/g, "").trim();

  // Strip separator punctuation & closing brackets left right after a leading @bot mention
  // (e.g. "@飞书助手，/stop", "@飞书助手）／停止") without eating standalone sentence punctuation like "? " or "！急".
  if (strippedLeading) {
    text = text.replace(/^[,，:：;；)）」』》]+\s*/u, "").trim();
  }
  return text;
}

/**
 * Fail-closed check: verifies a Feishu group message explicitly mentions `botOpenId`
 * in its structured `mentions` array. Returns false if `botOpenId` is unset.
 */
export function hasStructuredBotMention(event, botOpenId = "") {
  if (!botOpenId || typeof botOpenId !== "string") return false;
  const mentions = Array.isArray(event?.mentions) ? event.mentions : [];
  if (mentions.length === 0) return false;
  return mentions.some((m) => m && typeof m === "object" && m.id === botOpenId);
}

function extractFirstToken(str) {
  const s = str.trimStart();
  if (!s) return { token: "", rest: "" };
  const quote = s[0];
  if (quote === '"' || quote === "'") {
    const end = s.indexOf(quote, 1);
    if (end > 0) {
      return { token: s.slice(1, end), rest: s.slice(end + 1).trimStart() };
    }
  }
  const space = s.search(/\s/);
  if (space === -1) return { token: s, rest: "" };
  return { token: s.slice(0, space), rest: s.slice(space + 1).trimStart() };
}

function parseNewArgs(rest) {
  const trimmed = rest.trim();
  if (!trimmed) return { cwd: "", task: "", cwdError: "" };

  let cwd = "";
  let remainder = trimmed;
  let sawCwdFlag = false;

  if (remainder.startsWith("--cwd=")) {
    sawCwdFlag = true;
    remainder = remainder.slice("--cwd=".length);
    if (!remainder || /^\s/.test(remainder)) {
      return { cwd: "", task: "", cwdError: "Missing path value after `--cwd=`." };
    }
    const extracted = extractFirstToken(remainder);
    cwd = extracted.token;
    remainder = extracted.rest;
  } else if (/^--cwd(?:\s+|$)/.test(remainder)) {
    sawCwdFlag = true;
    remainder = remainder.replace(/^--cwd\s*/, "");
    const extracted = extractFirstToken(remainder);
    cwd = extracted.token;
    remainder = extracted.rest;
  }

  if (sawCwdFlag && !cwd.trim()) {
    return { cwd: "", task: "", cwdError: "Missing path value after `--cwd`." };
  }

  return { cwd: cwd.trim(), task: remainder.trim(), cwdError: "" };
}

/**
 * Parse sanitized user text into a structured command or natural message.
 */
export function parseCommand(rawText) {
  let text = typeof rawText === "string" ? rawText.trim() : "";
  if (!text) {
    return { type: "empty", raw: "" };
  }

  // Normalize full-width leading slash `／` (common on mobile Chinese IMEs).
  if (text.startsWith("\uFF0F")) {
    text = "/" + text.slice(1);
  }

  if (SWARM_COMMAND.test(text)) {
    return {
      type: "message",
      text,
      explicitSwarm: true,
      raw: text,
    };
  }

  if (text.startsWith("/")) {
    const match = text.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (match) {
      const cmdToken = match[1].toLowerCase();
      const rest = (match[2] || "").trim();
      const canonical = COMMAND_ALIASES.get(cmdToken);
      if (canonical) {
        switch (canonical) {
          case "new": {
            const { cwd, task, cwdError } = parseNewArgs(rest);
            return { type: "new", cwd, task, cwdError, raw: text };
          }
          case "resume": {
            const first = rest.split(/\s+/)[0] || "";
            return { type: "resume", target: first, raw: text };
          }
          case "board": {
            const count = rest ? Number.parseInt(rest.split(/\s+/)[0], 10) : 8;
            return {
              type: "board",
              limit: Number.isFinite(count) && count > 0 ? Math.min(count, 20) : 8,
              raw: text,
            };
          }
          case "cwd": {
            const { token } = extractFirstToken(rest);
            return { type: "cwd", path: token, raw: text };
          }
          default:
            return { type: canonical, args: rest, raw: text };
        }
      }
    }
  }

  return {
    type: "message",
    text,
    explicitSwarm: false,
    raw: text,
  };
}

export function buildFreshSessionPrompt(userText, { autoSwarmPrefix = true } = {}) {
  const trimmed = String(userText || "").trim();
  if (!trimmed) return "";
  if (!autoSwarmPrefix) return trimmed;
  if (SWARM_COMMAND.test(trimmed)) return trimmed.replace(/^／/, "/");
  return `/all-in-1-swarm ${trimmed}`;
}

export function buildScopeKey({ botProfile = "default", chatId, chatType, senderId, threadId = "" }) {
  const base = `${botProfile}:${chatId}:${senderId}`;
  if (chatType === "group") {
    return `${base}:${threadId || "main"}`;
  }
  return base;
}
