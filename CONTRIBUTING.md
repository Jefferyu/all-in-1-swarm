# Contributing to `all-in-1-swarm`

Thanks for your interest in improving `all-in-1-swarm`!

## Guidelines

1. **Zero-npm-dependency core**: Keep `plugins/codex-bridge/scripts/codex-mcp-server.mjs`, `plugins/coding-bridge/scripts/coding-mcp-server.mjs`, and `feishu-bridge/` strictly free of third-party npm packages (Node.js >= 20 built-ins only) so `./install.sh` requires no `npm install`.
2. **Never commit secrets or machine-specific paths**:
   - Do not hardcode user home directories or platform-specific binary paths in repository files; `./install.sh` handles machine-specific path pinning at install time.
   - Keep `.env` files out of Git (only edit `coding-bridge.env.example` and `feishu-bridge.env.example` with placeholders).
3. **Dual-mode compatibility**: Any new tool added to `codex-bridge` or `coding-bridge` must work in **both** stdio MCP mode and `--cli` mode so native Antigravity Swarm workers can invoke it without MCP permission errors.
4. **Adding a new built-in provider to `coding-bridge`**:
   - Verify the provider exposes a real Anthropic Messages API endpoint (`POST <BASE_URL>/v1/messages`).
   - Specify its `authMode` (`api_key` for `x-api-key` + `--bare`, or `bearer` for `Authorization: Bearer`).
   - Update `BUILTIN_PROVIDERS`, `RESERVED_PREFIXES`, `coding-bridge.env.example`, `skills/all-in-1-swarm/SKILL.md`, and `README.md`.

## Validation Checklist Before Opening a PR

**macOS / Linux:**

```bash
./install.sh
agy plugin validate --strict ~/.gemini/config/plugins/codex-bridge
agy plugin validate --strict ~/.gemini/config/plugins/coding-bridge
~/.local/bin/codex-bridge status
~/.local/bin/coding-bridge status --args '{"verify_new":false}'
node --test feishu-bridge/test/*.test.mjs
```

**Windows (PowerShell):**

```powershell
.\install.ps1
agy plugin validate --strict "$env:USERPROFILE\.gemini\config\plugins\codex-bridge"
agy plugin validate --strict "$env:USERPROFILE\.gemini\config\plugins\coding-bridge"
& "$env:USERPROFILE\.local\bin\codex-bridge.cmd" status
'{"verify_new":false}' | & "$env:USERPROFILE\.local\bin\coding-bridge.cmd" status
```

## Security & Responsible Use

- Do not submit reverse-engineered OAuth token scrapers or unofficial API bypasses. Both `codex-bridge` (`codex login`) and `coding-bridge` (`claude login` / official Anthropic-compatible APIs) intentionally rely exclusively on official CLI authentication and documented API endpoints.
