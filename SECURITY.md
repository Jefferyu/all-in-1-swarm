# Security policy

## Supported versions

Security fixes target the latest tagged release and the `main` branch. Upgrade from older releases before checking whether an issue still reproduces.

## Architecture and credential handling

The bridges use a zero-proxy architecture. They run the official Codex and Claude Code CLIs as local subprocesses and use the CLIs' built-in OAuth flows. For API-key integrations, Claude Code and the coding bridge's compatibility checks connect directly to the configured provider endpoints.

`~/.config/coding-bridge.env` is a local-only credentials file. The installer sets its permissions to `0600` and preserves its contents on reinstall. Keep it out of version control and redact credentials and personal paths from logs or status output before sharing.

## Report a vulnerability

Use [GitHub Security Advisories](https://github.com/MaxInGaussian/all-in-1-swarm/security/advisories/new) to report privately. If private reporting is unavailable, email the maintainer at [maxingaussian@gmail.com](mailto:maxingaussian@gmail.com). Keep vulnerability details out of public issues and pull requests while the report is being handled.

Include the affected version, the impact, and enough redacted detail to reproduce the issue.
