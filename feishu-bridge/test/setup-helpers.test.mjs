import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseEnvContent } from "../lib/config.mjs";
import {
  extractBotInfo,
  extractChatList,
  extractUserOpenId,
  formatEnvValue,
  mergeEnvContent,
  parseLarkAuthState,
  writeEnvFileAtomic,
} from "../lib/setup-helpers.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..", "..");
const SETUP_SCRIPT = join(REPO_ROOT, "setup_feishu.sh");

test("parseLarkAuthState detects bot-only vs bot+user vs unconfigured states", () => {
  const botOnly = parseLarkAuthState(
    JSON.stringify({ appId: "cli_test001", brand: "feishu", identity: "bot", available: true }),
    JSON.stringify({
      appId: "cli_test001",
      brand: "feishu",
      identities: {
        bot: { status: "ready", available: true },
        user: { status: "missing", available: false },
      },
    })
  );
  assert.equal(botOnly.hasApp, true);
  assert.equal(botOnly.botReady, true);
  assert.equal(botOnly.userReady, false);
  assert.equal(botOnly.whoamiIdentity, "bot");

  const bothReady = parseLarkAuthState(
    JSON.stringify({ appId: "cli_test001", brand: "feishu", identity: "user", available: true }),
    JSON.stringify({
      appId: "cli_test001",
      brand: "feishu",
      identities: {
        bot: { status: "ready", available: true },
        user: { status: "ready", available: true },
      },
    })
  );
  assert.equal(bothReady.botReady, true);
  assert.equal(bothReady.userReady, true);

  const empty = parseLarkAuthState("", "");
  assert.equal(empty.hasApp, false);
  assert.equal(empty.botReady, false);
  assert.equal(empty.userReady, false);
});

test("extractUserOpenId, extractBotInfo, and extractChatList handle nested & flat lark-cli JSON", () => {
  const u1 = extractUserOpenId(
    JSON.stringify({
      ok: true,
      data: { open_id: "ou_1234567890abcdef", name: "Alice", email: "alice@example.com" },
    })
  );
  assert.equal(u1.ok, true);
  assert.equal(u1.openId, "ou_1234567890abcdef");
  assert.equal(u1.name, "Alice");

  const u2 = extractUserOpenId(
    "notice line\n" + JSON.stringify({ data: { user: { open_id: "ou_nested_99", en_name: "Bob" } } })
  );
  assert.equal(u2.ok, true);
  assert.equal(u2.openId, "ou_nested_99");
  assert.equal(u2.name, "Bob");

  const badUser = extractUserOpenId(JSON.stringify({ data: { open_id: "not-an-open-id" } }));
  assert.equal(badUser.ok, false);

  const bot = extractBotInfo(
    JSON.stringify({
      ok: true,
      data: { app_name: "Swarm Bot", open_id: "ou_bot_777" },
    })
  );
  assert.equal(bot.ok, true);
  assert.equal(bot.botOpenId, "ou_bot_777");
  assert.equal(bot.appName, "Swarm Bot");

  const chats = extractChatList(
    JSON.stringify({
      ok: true,
      data: {
        items: [
          { chat_id: "oc_alpha1", name: "Swarm Ops" },
          { chat_id: "oc_alpha1", name: "Duplicate" },
          { chat_id: "invalid", name: "Ignored" },
          { chat_id: "oc_beta2", name: "Dev Team" },
        ],
      },
    })
  );
  assert.deepEqual(chats, [
    { chatId: "oc_alpha1", name: "Swarm Ops" },
    { chatId: "oc_beta2", name: "Dev Team" },
  ]);
});

test("mergeEnvContent & writeEnvFileAtomic preserve custom keys, quote spaces, enforce 0600, and reject symlinks", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup-helpers-"));
  try {
    const envPath = join(dir, "cfg", "feishu-bridge.env");
    const template = [
      "# Example template",
      "# FEISHU_ALLOWED_OPEN_IDS=ou_replace_me",
      "# FEISHU_DEFAULT_CWD=/path/to/repo",
      "CUSTOM_USER_KEY=keep_me",
      "",
    ].join("\n");
    const tplPath = join(dir, "template.env");
    writeFileSync(tplPath, template);

    writeEnvFileAtomic(
      envPath,
      {
        FEISHU_ALLOWED_OPEN_IDS: "ou_alice123",
        FEISHU_DEFAULT_CWD: "/tmp/my project #1",
        FEISHU_AGY_MODEL: "",
      },
      { templatePath: tplPath }
    );

    const st = lstatSync(envPath);
    assert.equal(st.mode & 0o777, 0o600);
    const parsed = parseEnvContent(readFileSync(envPath, "utf8"));
    assert.equal(parsed.FEISHU_ALLOWED_OPEN_IDS, "ou_alice123");
    assert.equal(parsed.FEISHU_DEFAULT_CWD, "/tmp/my project #1");
    assert.equal(parsed.CUSTOM_USER_KEY, "keep_me");
    assert.equal(parsed.FEISHU_AGY_MODEL, undefined);

    assert.throws(() => formatEnvValue("line1\nline2"), /newlines/);

    const linkPath = join(dir, "symlink.env");
    symlinkSync(envPath, linkPath);
    assert.throws(
      () => writeEnvFileAtomic(linkPath, { FEISHU_ALLOWED_OPEN_IDS: "ou_x" }),
      /symlink/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("setup_feishu.sh guides QR login when whoami != user, fetches open_id via contact +get-user --as user, and writes 0600 env", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup-feishu-e2e-"));
  try {
    const fakeHome = join(dir, "home");
    const projectDir = join(dir, "my-workspace");
    const fakeBin = join(dir, "bin");
    const stateFlag = join(dir, "logged_in_user.flag");
    const callLog = join(dir, "lark_calls.log");
    mkdirSync(fakeHome, { recursive: true });
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(fakeBin, { recursive: true });

    const fakeLark = join(fakeBin, "lark-cli");
    writeFileSync(
      fakeLark,
      `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${callLog}"
if [[ "$1" == "whoami" ]]; then
  if [[ -f "${stateFlag}" ]]; then
    echo '{"appId":"cli_mock99","brand":"feishu","identity":"user","available":true,"tokenStatus":"ready"}'
  else
    echo '{"appId":"cli_mock99","brand":"feishu","identity":"bot","available":true,"tokenStatus":"ready"}'
  fi
elif [[ "$1" == "auth" && "$2" == "status" ]]; then
  if [[ -f "${stateFlag}" ]]; then
    echo '{"appId":"cli_mock99","brand":"feishu","identities":{"bot":{"status":"ready","available":true},"user":{"status":"ready","available":true}}}'
  else
    echo '{"appId":"cli_mock99","brand":"feishu","identities":{"bot":{"status":"ready","available":true},"user":{"status":"missing","available":false}}}'
  fi
elif [[ "$1" == "auth" && "$2" == "login" ]]; then
  touch "${stateFlag}"
  echo "Simulated QR code login succeeded."
elif [[ "$1" == "api" && "$2" == "GET" && "$3" == "/open-apis/bot/v3/info" ]]; then
  echo '{"ok":true,"data":{"app_name":"Mock Swarm Bot","open_id":"ou_mock_bot_01"}}'
elif [[ "$1" == "contact" && "$2" == "+get-user" ]]; then
  echo '{"ok":true,"data":{"open_id":"ou_auto_user_42","name":"Max Test"}}'
elif [[ "$1" == "doctor" ]]; then
  echo '{"ok":true,"checks":[{"name":"bot","status":"pass"}]}'
elif [[ "$1" == "event" && "$2" == "consume" ]]; then
  echo '{"ok":true,"data":{"decision":{"status":"ready"}}}'
elif [[ "$1" == "event" && "$2" == "status" ]]; then
  echo '{"apps":[{"running":true,"consumers":[{"event_key":"im.message.receive_v1"}]}]}'
elif [[ "$1" == "im" && "$2" == "+messages-send" ]]; then
  echo '{"ok":true}'
else
  echo '{}'
fi
`
    );
    chmodSync(fakeLark, 0o755);

    const fakeAgy = join(fakeBin, "agy");
    writeFileSync(fakeAgy, "#!/usr/bin/env bash\necho 'agy 1.5.25'\n");
    chmodSync(fakeAgy, 0o755);

    const envFile = join(fakeHome, ".config", "feishu-bridge.env");
    // Interactive answers:
    // 1. Use this bot? [Y/n] -> y
    // 2. Scan QR code to sign in as user? [Y/n] -> y
    // 3. Authorized open_id allowlist -> (Enter to keep auto-detected ou_auto_user_42)
    // 4. Default cwd -> projectDir
    // 5. Allowed workspace roots -> projectDir
    // 6. Enable group chats? -> n
    // 7. Verbosity -> 1 (compact)
    // 8. Auto /all-in-1-swarm prefix -> y
    // 9. Customize advanced agy defaults -> n
    // 10. Install ./install.sh now? -> n
    const answers = [
      "y",
      "y",
      "",
      projectDir,
      projectDir,
      "n",
      "1",
      "y",
      "n",
      "n",
      "",
    ].join("\n");

    const res = spawnSync("bash", [SETUP_SCRIPT, "--env", envFile, "--skip-start"], {
      input: answers,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: fakeHome,
        LARK_BIN: fakeLark,
        AGY_BIN: fakeAgy,
        PATH: `${fakeBin}:${process.env.PATH || ""}`,
      },
      timeout: 20_000,
    });

    assert.equal(res.status, 0, `setup_feishu.sh failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
    const calls = readFileSync(callLog, "utf8");
    assert.match(calls, /auth login --domain contact,im/);
    assert.match(calls, /contact \+get-user --as user --json/);

    const st = lstatSync(envFile);
    assert.equal(st.mode & 0o777, 0o600);
    const parsed = parseEnvContent(readFileSync(envFile, "utf8"));
    assert.equal(parsed.FEISHU_ALLOWED_OPEN_IDS, "ou_auto_user_42");
    assert.equal(parsed.FEISHU_DEFAULT_CWD, resolve(projectDir));
    assert.equal(parsed.FEISHU_ALLOWED_WORKSPACES, resolve(projectDir));
    assert.equal(parsed.FEISHU_ALLOW_GROUPS, "false");
    assert.equal(parsed.FEISHU_BOT_OPEN_ID, "ou_mock_bot_01");
    assert.equal(parsed.FEISHU_STREAM_BRIEFS, "compact");
    assert.equal(parsed.FEISHU_AUTO_SWARM_PREFIX, "true");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("setup_feishu.sh triggers lark-cli config init --new when no bot app exists yet", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup-feishu-nobot-"));
  try {
    const fakeHome = join(dir, "home");
    const projectDir = join(dir, "proj");
    const fakeBin = join(dir, "bin");
    const botFlag = join(dir, "bot_ready.flag");
    const callLog = join(dir, "lark_calls.log");
    mkdirSync(fakeHome, { recursive: true });
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(fakeBin, { recursive: true });

    const fakeLark = join(fakeBin, "lark-cli");
    writeFileSync(
      fakeLark,
      `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${callLog}"
if [[ "$1" == "whoami" ]]; then
  if [[ -f "${botFlag}" ]]; then
    echo '{"appId":"cli_newbot1","brand":"feishu","identity":"user","available":true,"tokenStatus":"ready"}'
  else
    echo '{"available":false}'
  fi
elif [[ "$1" == "auth" && "$2" == "status" ]]; then
  if [[ -f "${botFlag}" ]]; then
    echo '{"appId":"cli_newbot1","brand":"feishu","identities":{"bot":{"status":"ready","available":true},"user":{"status":"ready","available":true}}}'
  else
    echo '{"identities":{"bot":{"status":"missing","available":false},"user":{"status":"missing","available":false}}}'
  fi
elif [[ "$1" == "config" && "$2" == "init" ]]; then
  touch "${botFlag}"
  echo "Created new bot via QR code."
elif [[ "$1" == "api" && "$2" == "GET" && "$3" == "/open-apis/bot/v3/info" ]]; then
  echo '{"ok":true,"data":{"app_name":"Fresh Bot","open_id":"ou_fresh_bot_09"}}'
elif [[ "$1" == "contact" && "$2" == "+get-user" ]]; then
  echo '{"ok":true,"data":{"open_id":"ou_fresh_user_07","name":"New User"}}'
elif [[ "$1" == "doctor" ]]; then
  echo '{"ok":true,"checks":[]}'
elif [[ "$1" == "event" && "$2" == "consume" ]]; then
  echo '{"ok":true,"data":{"decision":{"status":"ready"}}}'
elif [[ "$1" == "event" && "$2" == "status" ]]; then
  echo '{"apps":[{"running":true,"consumers":[{"event_key":"im.message.receive_v1"}]}]}'
elif [[ "$1" == "im" && "$2" == "+messages-send" ]]; then
  echo '{"ok":true}'
else
  echo '{}'
fi
`
    );
    chmodSync(fakeLark, 0o755);

    const fakeAgy = join(fakeBin, "agy");
    writeFileSync(fakeAgy, "#!/usr/bin/env bash\necho 'agy 1.5.25'\n");
    chmodSync(fakeAgy, 0o755);

    const envFile = join(fakeHome, ".config", "feishu-bridge.env");
    // 1. Choose bot mode (1 = config init --new) -> 1
    // 2. Use this bot? -> y
    // 3. Authorized open_id -> (enter)
    // 4. Default cwd -> projectDir
    // 5. Allowed workspaces -> - (disable)
    // 6. Enable group chats? -> n
    // 7. Verbosity -> 2 (full)
    // 8. Auto prefix -> n
    // 9. Advanced agy -> y
    // 10. model -> gemini-4-neon-high
    // 11. effort -> high
    // 12. mode -> accept-edits
    // 13. Run install.sh? -> n
    const answers = [
      "1",
      "y",
      "",
      projectDir,
      "-",
      "n",
      "2",
      "n",
      "y",
      "gemini-4-neon-high",
      "high",
      "accept-edits",
      "n",
      "",
    ].join("\n");

    const res = spawnSync("bash", [SETUP_SCRIPT, "--env", envFile, "--skip-start"], {
      input: answers,
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: fakeHome,
        LARK_BIN: fakeLark,
        AGY_BIN: fakeAgy,
        PATH: `${fakeBin}:${process.env.PATH || ""}`,
      },
      timeout: 20_000,
    });

    assert.equal(res.status, 0, `setup_feishu.sh failed:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
    const calls = readFileSync(callLog, "utf8");
    assert.match(calls, /config init --new/);
    assert.match(calls, /contact \+get-user --as user --json/);

    const parsed = parseEnvContent(readFileSync(envFile, "utf8"));
    assert.equal(parsed.FEISHU_ALLOWED_OPEN_IDS, "ou_fresh_user_07");
    assert.equal(parsed.FEISHU_ALLOWED_WORKSPACES, undefined);
    assert.equal(parsed.FEISHU_STREAM_BRIEFS, "full");
    assert.equal(parsed.FEISHU_AUTO_SWARM_PREFIX, "false");
    assert.equal(parsed.FEISHU_AGY_MODEL, "gemini-4-neon-high");
    assert.equal(parsed.FEISHU_AGY_EFFORT, "high");
    assert.equal(parsed.FEISHU_AGY_MODE, "accept-edits");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
