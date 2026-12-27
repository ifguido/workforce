# Third-party notices

Workforce does not fork or modify OpenClaw. It runs the official, unmodified OpenClaw Gateway image and talks to it
through the published client packages.

| Component | Version | License | Use |
| --- | --- | --- | --- |
| OpenClaw Gateway (container image `ghcr.io/openclaw/openclaw`) | 2026.12.21 (`sha256:38464f4e…d791`) | MIT | Runtime: agents, sessions, scheduler, tool policy |
| `@openclaw/gateway-client` | 2026.12.21 | MIT | Gateway WebSocket client (server-side only) |
| `@openclaw/gateway-protocol` | 2026.12.21 | MIT | Protocol schema and validators |
| Next.js | 16.5.3 | MIT | Web framework |
| React / React DOM | 19.3.1 | MIT | UI |
| better-sqlite3 | 13.2.0 | MIT | Local metadata store (bundles SQLite, public domain) |
| drizzle-orm | 0.45.4 | Apache-2.0 | SQL schema/migrations |
| zod | 4.6.7 | MIT | Input validation |
| react-markdown / remark-gfm | 10.1.0 / 4.0.1 | MIT | Safe Markdown rendering |
| Tailwind CSS | 4.3.5 | MIT | Styling |
| ws (transitive) | 8.23.0 | MIT | WebSocket transport |
| Node.js base image `node:24.24.0-bookworm-slim` | 24.24.0 | MIT (Node.js) + Debian package licenses | Container runtime |

The full OpenClaw license text is in `docs/OPENCLAW_LICENSE.txt` ("Copyright (c) 2026 OpenClaw Foundation").
Run `pnpm licenses list --prod` for the complete dependency list of a given build.
