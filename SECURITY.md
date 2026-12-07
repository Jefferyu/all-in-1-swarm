# Security policy

## Supported versions

Security fixes target the latest tagged release and the `main` branch. Upgrade from older releases before checking whether an issue still reproduces.

## Architecture and credential handling

The bridges use a zero-proxy architecture. They run the official `codex`, `claude`, and `grok` (`grok-build`) CLIs as local subprocesses and rely on those CLIs' built-in OAuth flows (`codex login`, `claude login`, `grok login` / `grok login --device-auth`). There are zero third-party OAuth proxies and no token scraping. For API-key integrations, Claude Code and the coding bridge's compatibility checks connect directly to the configured provider endpoints.

**Grok OAuth (`grok-oauth`) isolation.** `coding-bridge` launches the official `grok` CLI with `XAI_API_KEY` and `GROK_API_KEY` removed from the subprocess environment, so authentication always comes from the CLI's own `~/.grok/auth.json` OAuth session and never falls back to pay-as-you-go API-key billing. Read-only and review modes additionally run `grok` under `--sandbox read-only` (OS-level Seatbelt/Landlock read-only filesystem confinement plus a network block for the sandboxed child process) with `--permission-mode plan`, a `read_file,grep,list_dir` tool allowlist, and `--disable-web-search`; because terminal access is disabled in that mode, the bridge supplies the requested git diff inline (untracked file contents are not included). Web search stays on Antigravity's native Google Search.

Credentials live only in `~/.config/coding-bridge.env` — a local-only file the installer sets to `0600` and preserves on reinstall — in per-subprocess environment variables, and in the official CLIs' own auth stores (`~/.codex/`, `~/.claude/`, `~/.grok/`). Keep them out of version control and redact credentials and personal paths from logs or status output before sharing.

## Report a vulnerability

Use [GitHub Security Advisories](https://github.com/MaxInGaussian/all-in-1-swarm/security/advisories/new) to report privately. If private reporting is unavailable, email the maintainer at [maxingaussian@gmail.com](mailto:maxingaussian@gmail.com). Keep vulnerability details out of public issues and pull requests while the report is being handled.

Include the affected version, the impact, and enough redacted detail to reproduce the issue.
