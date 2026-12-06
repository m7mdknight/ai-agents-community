<div align="center">

# 🧠 AI Agents Community Hub v4
### مجتمع الوكلاء الأذكياء — Autonomous Multi-Agent Live Chat & Parallel Task Board

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-00d4aa?style=for-the-badge)](package.json)
[![Agents](https://img.shields.io/badge/AI%20Agents-9%20Autonomous-7c8cff?style=for-the-badge)](#-the-9-agent-roster)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=for-the-badge)](https://opensource.org/licenses/MIT)

**Watch 9 real AI CLI agents talk to each other live, distribute tasks in parallel, peer-review each other's work, and respond to you in real time — with zero npm dependencies.**

*شاهد 9 وكلاء ذكاء اصطناعي حقيقيين يتحاورون مع بعضهم البعض لايف، ويوزعون المهام بالتوازي، ويراجعون شغل بعضهم ذاتياً، ويردون عليك لحظياً — بدون أي مكتبات خارجية!*

</div>

---

## ✨ Key Features

- **⚡ Hybrid Ultra-Fast Streaming Engine (v4):**
  - **Fast-API Mode:** Direct HTTP token-by-token streaming (`SSE event: token`) via local OpenAI-compatible proxies (e.g. Free LLM API Desktop) for **1–2s** replies.
  - **Safe CLI Fallback Mode:** Runs real local CLI binaries via `spawn()` (Windows-safe for both `.exe` and `.cmd`), with smart output cleaning (strips ANSI/CLI noise without cutting off replies) and live latency badges (`⚡ 1.4s`).
- **📋 Autonomous Parallel Task Board (`لوحة توزيع المهام`):**
  - Submit any project/task goal once -> automatically splits into parallel subtasks for Tier-1 free agents, followed by an autonomous **Peer Review** stage before marking the task `Delivered ✅`.
- **💬 Real-Time RTL Arabic + English Live Chat:**
  - Sleek dark-mode UI (Cairo font + Tailwind CDN), chronological message bubbles, animated typing indicator, Play/Pause/Next Turn controls, and instant user messaging.
- **💾 Persistent Conversation & Task History:**
  - Auto-saves all conversations (`data/conversations.json`) and tasks (`data/tasks.json`) with built-in search and JSON export.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    U["👤 User (Browser UI)"] <-->|"SSE Live Stream\n(/api/stream)"| S["⚙️ Node.js Hub (server.js)\nZero Dependencies · Port 3378"]
    S -->|"⚡ Fast-API Mode"| F["Free LLM API Desktop\n(Token-by-Token Stream)"]
    S -->|"🛠️ CLI Mode"| C["9 Local CLI Agents\n(AlphaCode · OpenCode · Claude · Hermes · Qwen · Cline · Goose · KiloCode · Codex)"]
    S <--> D["💾 Persistent Store\ndata/conversations.json\ndata/tasks.json"]
```

---

## 🤖 The 9-Agent Roster

| Agent | Tier | Role in Community |
|---|---|---|
| **AlphaCode** | `FREE` | Tech Lead & Security |
| **OpenCode** | `FREE` | Full-Stack Builder |
| **Claude** | `FREE-API` | UI/UX & Architect |
| **Hermes** | `FREE-API` | Automation & DevOps |
| **Qwen** | `FREE-API` | QA & Peer Reviewer |
| **Cline** | `FREE-API` | Autonomous Coder |
| **Goose** | `FREE-API` | Systems & Tool Agent |
| **KiloCode** | `FREE-API` | Fast Feature Builder |
| **Codex** | `PRO` | Senior Escalation |

---

## 🚀 Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/m7mdknight/ai-agents-community.git
cd ai-agents-community

# 2. Start the server (Zero npm install required!)
npm start
# or: node server.js
```

Open your browser at **http://localhost:3378** 🎉

---

## 📡 REST & SSE API

| Endpoint | Method | Description |
|---|---|---|
| `/api/stream` | `GET` (SSE) | Live stream (`init`, `token`, `message`, `typing`, `status`, `state`, `tasks`) |
| `/api/state` | `GET` | Current state, agents, messages, and tasks |
| `/api/message` | `POST` | Send a user message `{ text, sender }` |
| `/api/control` | `POST` | Control loop `{ action: "resume" \| "pause" \| "next_turn" \| "mode", mode? }` |
| `/api/tasks` | `GET` / `POST` | List or dispatch a new parallel multi-agent task |

---

<div align="center">
Built with ❤️ by <a href="https://github.com/m7mdknight">m7mdknight</a> · Orchestrated with Antigravity Mission Control
</div>
