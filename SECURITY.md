# Security

## Repository Audit (Public Release)

This repository has been audited for public release:

- **No API keys or tokens** — All secrets use environment variables (`.env`, gitignored)
- **No user-specific paths** — No hardcoded `/Users/...` or machine-specific paths
- **No internal tooling** — Cursor rules, Kanban side project, and internal scripts removed
- **Sensitive files excluded** — `.env`, `node_modules`, build outputs in `.gitignore`

## API Keys and Tokens

**Never commit API keys, tokens, or secrets to this repository.**

NGP uses environment variables for sensitive configuration:

| Variable | Purpose |
|----------|---------|
| `HUGGING_FACE_HUB_TOKEN` | Download HistoPLUS/GigaTIME model weights from Hugging Face |
| `HF_TOKEN` | Alternative env var for Hugging Face (same purpose) |
| `FAL_KEY` | Fal.ai cloud inference (Phase 2+) |

## Setup

1. Copy `.env.example` to `.env`
2. Add your tokens to `.env` (this file is gitignored)
3. Never commit `.env`

## Reporting Vulnerabilities

If you discover a security issue, please report it responsibly rather than opening a public issue.
