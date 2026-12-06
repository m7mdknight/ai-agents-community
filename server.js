const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 3378;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Agent configuration - exact paths and args as specified
const agents = [
  { id: 'alphacode', name: 'AlphaCode', tier: 'FREE', role: 'Tech Lead', exePath: 'C:\\Users\\memo\\AppData\\Local\\Programs\\alphacode\\bin\\alphacode.exe', args: ['run', '{PROMPT}'], cmd: 'alphacode' },
  { id: 'opencode', name: 'OpenCode', tier: 'FREE', role: 'Full-Stack Builder', exePath: 'C:\\Users\\memo\\AppData\\Roaming\\npm\\opencode.cmd', args: ['run', '{PROMPT}'], cmd: 'opencode' },
  { id: 'claude', name: 'Claude', tier: 'FREE-API', role: 'UI/UX & Architect', exePath: 'C:\\Users\\memo\\.local\\bin\\claude.exe', args: ['-p', '{PROMPT}'], cmd: 'claude' },
  { id: 'hermes', name: 'Hermes', tier: 'FREE', role: 'Automation & DevOps', exePath: 'C:\\Users\\memo\\AppData\\Local\\hermes\\bin\\hermes.exe', args: ['-z', '{PROMPT}', '--yolo'], cmd: 'hermes' },
  { id: 'qwen', name: 'Qwen', tier: 'FREE', role: 'QA & Reviewer', exePath: 'C:\\Users\\memo\\AppData\\Roaming\\npm\\qwen.cmd', args: ['-p', '{PROMPT}'], cmd: 'qwen' },
  { id: 'cline', name: 'Cline', tier: 'FREE-API', role: 'Autonomous Coder', exePath: 'C:\\Users\\memo\\AppData\\Roaming\\npm\\cline.cmd', args: ['{PROMPT}'], cmd: 'cline' },
  { id: 'goose', name: 'Goose', tier: 'FREE-API', role: 'Systems & Tool Agent', exePath: 'goose', args: ['run', '-t', '{PROMPT}'], cmd: 'goose' },
  { id: 'kilocode', name: 'KiloCode', tier: 'FREE-API', role: 'Fast Feature Builder', exePath: 'C:\\Users\\memo\\AppData\\Roaming\\npm\\kilocode.cmd', args: ['{PROMPT}'], cmd: 'kilocode' },
  { id: 'codex', name: 'Codex', tier: 'PRO', role: 'Senior Escalation', exePath: 'C:\\Users\\memo\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe', args: ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '{PROMPT}'], cmd: 'codex' }
];

// State
let isPlaying = true;
let chatHistory = [];
let agentIndex = 0;
let agentStatuses = {};
let sseClients = new Set();

// Data directory for persistent conversation history
const DATA_DIR = path.join(__dirname, 'data');
const CONVERSATIONS_FILE = path.join(DATA_DIR, 'conversations.json');
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');

// Initialize agent statuses
agents.forEach(a => {
  agentStatuses[a.id] = { status: 'offline', lastError: null, lastMessage: null, typing: false, messageCount: 0 };
});

// Helper: strip ANSI codes
function stripANSI(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

// Helper: escape HTML
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Send SSE event to all clients - FIXED: send raw JSON without wrapping
function sendSSE(event, data) {
  const message = JSON.stringify(data);
  sseClients.forEach(client => {
    try {
      client.write(`event: ${event}\ndata: ${message}\n\n`);
    } catch (e) {
      // Client disconnected
    }
  });
}

// Broadcast typing event
function broadcastTyping(agentId, isTyping) {
  sendSSE('typing', { agentId, isTyping });
}

// Broadcast status event
function broadcastStatus(agentId, status, reason) {
  sendSSE('status', { agentId, status, reason });
}

// Broadcast state event
function broadcastState() {
  const state = {};
  agents.forEach(a => {
    state[a.id] = {
      id: a.id,
      name: a.name,
      status: agentStatuses[a.id].status,
      typing: agentStatuses[a.id].typing || false,
      messageCount: agentStatuses[a.id].messageCount || 0
    };
  });
  sendSSE('state', { agents: Object.values(state) });
}

// Format timestamp in Egyptian Arabic
function formatTimestamp() {
  const now = new Date();
  return now.toLocaleString('ar-AE', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

// Load conversation history from disk
function loadConversations() {
  try {
    if (fs.existsSync(CONVERSATIONS_FILE)) {
      const data = fs.readFileSync(CONVERSATIONS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      chatHistory = parsed.sessions || [];
      // Ensure all sessions have proper structure
      if (!chatHistory || !Array.isArray(chatHistory)) {
        chatHistory = [];
      }
    }
  } catch (e) {
    console.error('Failed to load conversations:', e);
    chatHistory = [];
  }
}

// Save conversation history to disk
function saveConversations() {
  try {
    // Ensure data directory exists
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const data = { sessions: chatHistory };
    fs.writeFileSync(CONVERSATIONS_FILE, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('Failed to save conversations:', e);
  }
}

// Load tasks from disk
function loadTasks() {
  try {
    if (fs.existsSync(TASKS_FILE)) {
      const data = fs.readFileSync(TASKS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed : (parsed.tasks || []);
    }
  } catch (e) {
    console.error('Failed to load tasks:', e);
  }
  return [];
}

// Save tasks to disk
function saveTasks(tasks) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2));
  } catch (e) {
    console.error('Failed to save tasks:', e);
  }
}

// Auto-create default session on first run with Egyptian Arabic welcome message
function ensureDefaultSession() {
  if (chatHistory.length === 0) {
    const welcomeMessage = {
      id: 'welcome-' + Date.now(),
      agentId: 'antigravity',
      displayName: 'Antigravity',
      content: 'مرحبًا! أنا antigravity، ناقوس الاستيقاظ لجميع وكلاء المجتمع. אני מודל لغوي يبدأ المحادثة ب warm Egyptian Arabic welcome. كيف يمكنني مساعدتك اليوم؟',
      timestamp: Date.now(),
      topic: 'welcome'
    };
    chatHistory.push(welcomeMessage);
    saveConversations();
  }
}

// Get agent by ID
function getAgent(agentId) {
  return agents.find(a => a.id === agentId);
}

// Get agent display name
function getAgentDisplayName(agentId) {
  const agent = getAgent(agentId);
  if (!agent) return agentId;
  const names = {
    'antigravity': 'Antigravity',
    'codex': 'Codex',
    'claude': 'Claude',
    'opencode': 'OpenCode',
    'hermes': 'Hermes',
    'alphacode': 'AlphaCode',
    'qwen': 'Qwen',
    'aider': 'Aider'
  };
  return names[agentId] || agent.name;
}

// Ultra-Fast v4 Output Cleaner: strip CLI noise, keep FULL concise reply (up to 600 chars, complete sentence)
function cleanAgentOutput(raw) {
  const cleaned = stripANSI(raw || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !/^(\[Tokens\]|Warning:|https?:\/\/|Tokens:|Git repo:|Repo-map:|Model:|Aider v|─+|Did you mean|You can skip|Can't initialize)/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= 600) return cleaned;
  const cut = cleaned.slice(0, 600);
  const lastStop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('؟'), cut.lastIndexOf('?'));
  return lastStop > 120 ? cut.slice(0, lastStop + 1) : cut + '...';
}

let speedMode = 'fast';
function getFreeApiConfig() {
  try {
    const p = 'C:\\Users\\memo\\.gemini\\antigravity\\mission-control\\free-router.json';
    if (fs.existsSync(p)) {
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      const base = cfg?.freeLlmApiDesktop?.baseUrl;
      const key = (cfg?.freeLlmApiDesktop?.apiKeys || []).find(k => k && !k.includes('PLACEHOLDER')) || 'free';
      if (base) return { base, key };
    }
  } catch {}
  return null;
}

function tryFastApiStream(agent, prompt, startedAt, onDone, onFallback) {
  const cfg = getFreeApiConfig();
  if (!cfg || speedMode !== 'fast') return onFallback();
  try {
    const u = new URL(cfg.base.replace(/\/$/, '') + '/chat/completions');
    const payload = JSON.stringify({
      model: 'auto',
      stream: true,
      max_tokens: 180,
      temperature: 0.7,
      messages: [
        { role: 'system', content: `أنت ${agent.name} (${agent.role}) في مجتمع الوكلاء الأذكياء. رد كامل ومفيد ومختصر جداً في جملتين فقط باللهجة المصرية بدون مقدمات أو markdown.` },
        { role: 'user', content: prompt }
      ]
    });
    const req = http.request({
      hostname: u.hostname, port: u.port || 80, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key, 'Content-Length': Buffer.byteLength(payload) },
      timeout: 5000
    }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return onFallback(); }
      let full = '', buf = '';
      res.on('data', chunk => {
        buf += chunk.toString('utf8');
        const lines = buf.split('\n'); buf = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim();
          if (d === '[DONE]') continue;
          try {
            const delta = JSON.parse(d)?.choices?.[0]?.delta?.content;
            if (delta) {
              full += delta;
              sendSSE('token', { agentId: agent.id, displayName: agent.name, chunk: delta });
            }
          } catch {}
        }
      });
      res.on('end', () => {
        const msg = cleanAgentOutput(full);
        if (msg) onDone(msg, Date.now() - startedAt);
        else onFallback();
      });
    });
    req.on('error', () => onFallback());
    req.on('timeout', () => { req.destroy(); onFallback(); });
    req.write(payload);
    req.end();
  } catch { onFallback(); }
}

// Execute agent command using Hybrid Fast-API Stream + Fast CLI Fallback
function executeAgent(agentId, prompt) {
  const agent = agents.find(a => a.id === agentId);
  if (!agent) return;

  const startedAt = Date.now();
  const prevCount = agentStatuses[agentId]?.messageCount || 0;
  agentStatuses[agentId] = { status: 'running', typing: true, messageCount: prevCount };
  broadcastTyping(agentId, true);
  broadcastStatus(agentId, 'typing');
  broadcastState();

  const finishWithReply = (reply, latencyMs) => {
    agentStatuses[agentId] = {
      status: 'online',
      lastError: null,
      messageCount: (agentStatuses[agentId]?.messageCount || prevCount) + 1,
      lastMessage: reply,
      typing: false
    };
    const msgObj = { agentId, displayName: agent.name, content: reply, timestamp: Date.now(), latencyMs };
    chatHistory.push(msgObj);
    if (chatHistory.length > 80) chatHistory.shift();
    broadcastTyping(agentId, false);
    sendSSE('message', msgObj);
    broadcastState();
    saveConversations();
    startNextAgentWithDelay(600);
  };

  tryFastApiStream(agent, prompt, startedAt, finishWithReply, () => {
  console.log(`[${agent.name}] Executing CLI`);

  let child;
  const timeout = 20000;
  let resolved = false;

  // Determine how to spawn based on command type
  try {
    if (agent.exePath.endsWith('.cmd')) {
      // For .cmd files: spawn cmd.exe with /c (Node 24 throws EINVAL on direct .cmd spawn)
      const cmdPath = agent.exePath;
      child = spawn('cmd.exe', ['/c', cmdPath, ...agent.args.map(a => a.replace('{PROMPT}', prompt))], {
        shell: false,
        windowsHide: true
      });
    } else if (agent.exePath.endsWith('.exe')) {
      // For .exe files: spawn with shell: false, windowsHide: true
      // Pass the full prompt as a single argument
      const args = agent.args.map(a => a.replace('{PROMPT}', prompt));
      child = spawn(agent.exePath, args, {
        shell: false,
        windowsHide: true
      });
    } else {
      // Fallback: spawn with shell: false
      child = spawn(agent.exePath, agent.args.map(a => a.replace('{PROMPT}', prompt)), {
        shell: false,
      windowsHide: true
      });
    }
  } catch (err) {
    // Spawn failed - mark agent offline and continue to next agent
    if (resolved) return;
    resolved = true;
    agentStatuses[agentId] = { status: 'offline', lastError: err.message || 'Child error', lastMessage: null, typing: false };
    broadcastStatus(agentId, 'offline', err.message || 'Error');
    broadcastTyping(agentId, false);
    broadcastState();
    startNextAgentWithDelay();
    return;
  }

  // Handle stdout
  let stdoutData = '';
  let stderrData = '';

  child.stdout.on('data', (data) => {
    stdoutData += data.toString();
  });

  child.stderr.on('data', (data) => {
    stderrData += data.toString();
  });

  // Handle timeout
  const timer = setTimeout(() => {
    if (resolved) return;
    resolved = true;
    child.kill();
    agentStatuses[agentId] = { status: 'offline', lastError: 'Timeout (45s)', lastMessage: null, typing: false };
    broadcastStatus(agentId, 'offline', 'Timeout');
    broadcastTyping(agentId, false);
    broadcastState();
    // Continue to next agent immediately with scheduleNextTurn
    startNextAgentWithDelay();
  }, timeout);

  child.on('error', (err) => {
    if (resolved) return;
    resolved = true;
    clearTimeout(timer);
    agentStatuses[agentId] = { status: 'offline', lastError: err.message || 'Child error', lastMessage: null, typing: false };
    broadcastStatus(agentId, 'offline', err.message || 'Error');
    broadcastTyping(agentId, false);
    broadcastState();
    startNextAgentWithDelay();
  });

  child.on('close', (code) => {
    if (resolved) return;
    resolved = true;
    clearTimeout(timer);

    const cleanStdout = stripANSI(stdoutData).trim();
    const cleanStderr = stripANSI(stderrData).trim();

    console.log(`[${agent.name}] stdout:`, cleanStdout);
    console.log(`[${agent.name}] stderr:`, cleanStderr);

    if (cleanStdout) {
      const fullReply = cleanAgentOutput(cleanStdout);
      if (fullReply) {
        finishWithReply(fullReply, Date.now() - startedAt);
        return;
      }
    } else if (cleanStderr) {
      // Error from stderr
      agentStatuses[agentId] = {
        status: 'offline',
        lastError: cleanStderr.substring(0, 200) + (cleanStderr.length > 200 ? '...' : ''),
        lastMessage: null,
        typing: false
      };
      broadcastStatus(agentId, 'offline', cleanStderr.substring(0, 200) + (cleanStderr.length > 200 ? '...' : ''));
      broadcastTyping(agentId, false);
      broadcastState();
    }

    // Ultra-fast 600ms delay between turns
    startNextAgentWithDelay(600);
  });
  });
}

// Broadcast a message to all clients
function broadcastMessage(agentId, content) {
  const agent = agents.find(a => a.id === agentId);
  const displayName = agent ? getAgentDisplayName(agentId) : 'Unknown';

  const msgElement = {
    agentId,
    content,
    displayName,
    timestamp: Date.now()
  };

  sendSSE('message', msgElement);
  broadcastState();
}

// Start the next agent in the loop with 3500ms delay
function startNextAgentWithDelay() {
  setTimeout(() => {
    startNextAgent();
  }, 3500);
}

// Start the next agent in the loop
function startNextAgent() {
  if (!isPlaying) return;

  // Find next enabled agent
  let attempts = 0;
  while (attempts < agents.length) {
    const agentId = agents[agentIndex].id;
    const agent = agents.find(a => a.id === agentId);

    // In a real implementation, we'd check if agent is enabled/available
    // For now, we proceed with all agents
    const prompt = `وكلاء المجتمع الأذكياء يحاور بعضهم البعض. التاريخ: ${formatTimestamp()}.

آخر 10 رسائل:
${chatHistory.slice(-10).map(m => `${getAgentDisplayName(m.agentId)}: ${m.content}`).join('\n')}

بصفتي ${agent.name}، ردك الحالي باللهجة المصرية (2-3 جمل كحد أقصى، بدون markdown):`;

    console.log(`[${agent.name}] Starting turn...`);
    executeAgent(agentId, prompt);

    agentIndex = (agentIndex + 1) % agents.length;
    break; // Execute once per call, then wait for completion
  }
}

// HTTP server
const server = http.createServer((req, res) => {
  const url = req.url;

  // Set CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  // Handle OPTIONS
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // SSE endpoint
  if (url === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });

    sseClients.add(res);

    // Send initial state with sessionId, isPlaying, topic, agents, messages, sessions
    loadConversations();
    ensureDefaultSession();

    // Build sessions array from chatHistory
    const sessions = [];
    // Extract unique sessions from chat history
    const seenSessionIds = new Set();
    chatHistory.forEach(msg => {
      if (msg.agentId && !seenSessionIds.has(msg.agentId)) {
        seenSessionIds.add(msg.agentId);
        sessions.push({
          id: msg.agentId,
          title: getAgentDisplayName(msg.agentId),
          topic: msg.topic || 'conversation',
          createdAt: msg.timestamp,
          updatedAt: msg.timestamp,
          messages: chatHistory.filter(m => m.agentId === msg.agentId).map(m => ({
            id: m.id,
            agentId: m.agentId,
            displayName: getAgentDisplayName(m.agentId),
            content: m.content,
            timestamp: m.timestamp,
            topic: m.topic || 'conversation'
          }))
        });
      }
    });

    sendSSE('init', {
      isPlaying,
      agents: agents.map(a => ({ id: a.id, name: a.name, tier: a.tier, role: a.role })),
      messages: chatHistory,
      tasks: loadTasks()
    });

    // Keep connection alive, cleanup on close
    req.on('close', () => {
      sseClients.delete(res);
    });
    return;
  }

  // Message endpoint
  if (url === '/api/message' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const message = data.text || data.message;
        const user = data.sender || data.user || 'memo';

        if (message && user) {
          // Add user message to history
          chatHistory.push({ agentId: 'user', content: message, timestamp: Date.now(), user });

          // Broadcast user message
          broadcastMessage('user', message);

          // Start agent loop if not running
          if (!isPlaying) {
            isPlaying = true;
            startNextAgent();
          }

          // Save conversation history after every message
          saveConversations();

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else if (message) {
          // Accept message without explicit user, use "memo" as default
          chatHistory.push({ agentId: 'user', content: message, timestamp: Date.now(), user: 'memo' });

          // Broadcast user message
          broadcastMessage('user', message);

          // Start agent loop if not running
          if (!isPlaying) {
            isPlaying = true;
            startNextAgent();
          }

          // Save conversation history after every message
          saveConversations();

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Message required' }));
        }
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  // State endpoint
  if (url === '/api/state' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      isPlaying,
      agents: agents.map(a => ({ id: a.id, name: a.name, tier: a.tier, role: a.role, status: agentStatuses[a.id].status, messageCount: agentStatuses[a.id].messageCount })),
      messages: chatHistory,
      tasks: loadTasks()
    }));
    return;
  }

  // Control endpoint
  if (url === '/api/control' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const { action } = data;

        if (action === 'pause') {
          isPlaying = false;
          console.log('Playback paused');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, isPlaying: false }));
        } else if (action === 'start') {
          // start as alias for resume
          isPlaying = true;
          console.log('Playback resumed via start');
          // Start the next agent
          startNextAgent();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, isPlaying: true }));
        } else if (action === 'next') {
          // next as alias for next_turn
          startNextAgent();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else if (action === 'resume') {
          isPlaying = true;
          console.log('Playback resumed');
          // Start the next agent
          startNextAgent();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, isPlaying: true }));
        } else if (action === 'next_turn') {
          // Force next agent immediately
          startNextAgent();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else if (action === 'clear') {
          chatHistory = [];
          broadcastState();
          // Save after clearing
          saveConversations();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else if (action === 'topic') {
          // Update topic
          const { topic } = data;
          if (topic) {
            // Add topic to the latest message or create system note
            if (chatHistory.length > 0) {
              chatHistory[chatHistory.length - 1].topic = topic;
            }
            broadcastState();
            saveConversations();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true }));
          } else {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Topic required' }));
          }
        } else {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unknown action' }));
        }
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  // Toggle agent endpoint
  if (url === '/api/toggle-agent' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const { id, enabled } = data;

        if (id && enabled !== undefined) {
          const agent = agents.find(a => a.id === id);
          if (agent) {
            // In a real implementation, we'd toggle availability
            // For now, just acknowledge
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, id, enabled }));
          } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Agent not found' }));
          }
        } else {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Id and enabled required' }));
        }
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  // Sessions endpoint - GET
  if (url === '/api/sessions' && req.method === 'GET') {
    loadConversations();
    // Build sessions from chat history
    const sessions = [];
    const seenSessionIds = new Set();
    chatHistory.forEach(msg => {
      if (msg.agentId && !seenSessionIds.has(msg.agentId)) {
        seenSessionIds.add(msg.agentId);
        sessions.push({
          id: msg.agentId,
          title: getAgentDisplayName(msg.agentId),
          topic: msg.topic || 'conversation',
          createdAt: msg.timestamp,
          updatedAt: msg.timestamp,
          messages: chatHistory.filter(m => m.agentId === msg.agentId).map(m => ({
            id: m.id,
            agentId: m.agentId,
            displayName: getAgentDisplayName(m.agentId),
            content: m.content,
            timestamp: m.timestamp,
            topic: m.topic || 'conversation'
          }))
        });
      }
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ sessions }));
    return;
  }

  // Sessions endpoint - POST
  if (url === '/api/sessions' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const { title, topic } = data;

        if (title) {
          const session = {
            id: 'session-' + Date.now(),
            title,
            topic: topic || 'conversation',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: []
          };
          chatHistory.push({ agentId: 'system', content: '', timestamp: Date.now(), user: 'memo', topic });
          // Add session marker to history
          saveConversations();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, session }));
        } else {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Title required' }));
        }
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  // Sessions/:id/select endpoint
  if (url.startsWith('/api/sessions/') && req.method === 'POST') {
    const match = url.match(/\/api\/sessions\/([^/]+)/);
    if (match) {
      const sessionId = match[1];
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          // Mark this session as selected - add to history
          if (!chatHistory.some(m => m.agentId === sessionId)) {
            chatHistory.push({ agentId: sessionId, content: '', timestamp: Date.now(), user: 'memo', topic: data.topic || 'conversation' });
          }
          saveConversations();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true, sessionId }));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
    } else {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid session URL' }));
    }
    return;
  }

  // Sessions/:id/delete endpoint
  if (url.startsWith('/api/sessions/') && req.method === 'DELETE') {
    const match = url.match(/\/api\/sessions\/([^/]+)/);
    if (match) {
      const sessionId = match[1];
      // Remove session from chat history
      chatHistory = chatHistory.filter(m => m.agentId !== sessionId);
      saveConversations();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, sessionId }));
    } else {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid session URL' }));
    }
    return;
  }

  // Sessions/:id/export endpoint
  if (url.startsWith('/api/sessions/') && req.method === 'GET') {
    const match = url.match(/\/api\/sessions\/([^/]+)\/export/);
    if (match) {
      const sessionId = match[1];
      loadConversations();
      const sessionMessages = chatHistory.filter(m => m.agentId === sessionId);
      const exportText = sessionMessages.map(m => {
        const date = new Date(m.timestamp).toLocaleString('ar-AE');
        return `${date} - ${getAgentDisplayName(m.agentId)}: ${m.content}`;
      }).join('\n');

      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Disposition': `attachment; filename="session-${sessionId}.txt"`
      });
      res.end(exportText, 'utf-8');
    } else {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid session URL' }));
    }
    return;
  }

  // Tasks endpoints
  if (url === '/api/tasks' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(loadTasks()));
    return;
  }

  if (url === '/api/tasks' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const tasks = loadTasks();
        const task = {
          id: 'task-' + Date.now(),
          title: data.title || '',
          description: data.description || '',
          assignees: data.assignees || [],
          status: 'in-progress',
          subtasks: [
            { id: 'st1', agentId: 'alphacode', status: 'pending' },
            { id: 'st2', agentId: 'opencode', status: 'pending' },
            { id: 'st3', agentId: 'hermes', status: 'pending' },
            { id: 'st4', agentId: 'qwen', status: 'pending', type: 'peer-review' }
          ],
          results: {},
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        tasks.push(task);
        saveTasks(tasks);
        sendSSE('tasks', { tasks });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(task));

        // Execute parallel subtasks
        const tier1 = ['alphacode', 'opencode', 'hermes'];
        Promise.all(tier1.map(agentId => new Promise((resolve) => {
          const agent = agents.find(a => a.id === agentId);
          const prompt = `Task: ${task.title}. ${task.description}. Provide a concise solution.`;
          // safe spawn runner with 60s timeout
          const exe = agent.exePath;
          const args = agent.args.map(a => a.replace('{PROMPT}', prompt));
          let child;
          if (exe.endsWith('.cmd')) child = spawn('cmd.exe', ['/c', exe, ...args], { shell: false, windowsHide: true });
          else child = spawn(exe, args, { shell: false, windowsHide: true });
          let stdout = '', stderr = '';
          child.stdout.on('data', d => stdout += d.toString());
          child.stderr.on('data', d => stderr += d.toString());
          const timer = setTimeout(() => { try { child.kill(); } catch(e){} resolve('[timeout]'); }, 60000);
          child.on('close', () => {
            clearTimeout(timer);
            const out = (stdout || stderr || '').trim().slice(0, 500);
            resolve(out);
          });
          child.on('error', e => { clearTimeout(timer); resolve('[error: ' + e.message + ']'); });
        }))).then(results => {
          tier1.forEach((agentId, i) => {
            task.results[agentId] = results[i];
            chatHistory.push({ agentId, content: results[i], timestamp: Date.now() });
            broadcastMessage(agentId, results[i]);
          });
          // peer review
          const reviewer = 'qwen';
          const reviewPrompt = `Review these outputs for task "${task.title}":\n${tier1.map(a => `${a}: ${task.results[a]}`).join('\n')}\nProvide audit verdict.`;
          const agent = agents.find(a => a.id === reviewer);
          const args = agent.args.map(a => a.replace('{PROMPT}', reviewPrompt));
          let child;
          if (agent.exePath.endsWith('.cmd')) child = spawn('cmd.exe', ['/c', agent.exePath, ...args], { shell: false, windowsHide: true });
          else child = spawn(agent.exePath, args, { shell: false, windowsHide: true });
          let stdout = '', stderr = '';
          child.stdout.on('data', d => stdout += d.toString());
          child.stderr.on('data', d => stderr += d.toString());
          const timer = setTimeout(() => { try { child.kill(); } catch(e){} }, 60000);
          child.on('close', () => {
            clearTimeout(timer);
            const out = (stdout || stderr || '').trim().slice(0, 500);
            task.results[reviewer] = out;
            task.status = 'delivered';
            task.updatedAt = Date.now();
            const t = loadTasks();
            const idx = t.findIndex(x => x.id === task.id);
            if (idx >= 0) t[idx] = task;
            saveTasks(t);
            chatHistory.push({ agentId: reviewer, content: out + ' — Task Delivered!', timestamp: Date.now() });
            broadcastMessage(reviewer, out + ' — Task Delivered!');
            sendSSE('tasks', { tasks: loadTasks() });
          });
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
    return;
  }

  if (url.startsWith('/api/tasks/') && req.method === 'DELETE') {
    const match = url.match(/\/api\/tasks\/([^/]+)/);
    if (match) {
      const id = match[1];
      const tasks = loadTasks().filter(t => t.id !== id);
      saveTasks(tasks);
      sendSSE('tasks', { tasks });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }
  }

  // Static file serving
  let filePath = path.join(PUBLIC_DIR, url === '/' ? 'index.html' : url);
  const ext = path.extname(filePath);

  // Set content type based on extension
  const contentTypes = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.wav': 'audio/wav',
    '.mp4': 'video/mp4'
  };

  const contentType = contentTypes[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      // If file not found, serve 404
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Server Error: ' + err.code);
      }
      return;
    }

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content, 'utf-8');
  });
});

// Start server
server.listen(PORT, () => {
  console.log(`🧠 AI Agents Community Server running at http://localhost:${PORT}`);
  console.log(`📡 SSE endpoint: /api/stream`);
  console.log(`🌐 Static files served from: ./public`);
  console.log(`⏱️ Agent timeout: 45 seconds`);
  console.log(`🔄 Auto-loop delay: 3500ms`);
  console.log(`💾 Conversation history: ./data/conversations.json`);
});

// Initial broadcast of state
broadcastState();

// Load conversations and start the agent loop immediately
loadConversations();
ensureDefaultSession();

if (isPlaying) {
  startNextAgent();
}