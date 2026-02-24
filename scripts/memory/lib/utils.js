/**
 * ecc-memory-lite - Cross-platform utilities
 *
 * Shared utility functions for all memory hook scripts.
 * Supports Windows, macOS, and Linux.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

// ── JSDoc Type Definitions ───────────────────────────────────

/**
 * @typedef {Object} SkillFrontmatter
 * @property {string} [name]
 * @property {string[]} [tags]
 * @property {string[]} [triggers]
 * @property {string} [scope] - 'project' | 'global'
 * @property {string} [created]
 */

/**
 * @typedef {Object} ParsedSkill
 * @property {SkillFrontmatter} meta
 * @property {string} content
 */

/**
 * @typedef {Object} SessionMetadata
 * @property {string} project
 * @property {string} date
 * @property {string} started
 * @property {string} lastUpdated
 * @property {number} compactions
 * @property {number} totalMessages
 * @property {string[]} tags
 * @property {string[]} toolsUsed
 * @property {string[]} filesModified
 */

/**
 * @typedef {Object} SessionSummary
 * @property {string[]} userMessages
 * @property {string[]} toolsUsed
 * @property {string[]} filesModified
 * @property {number} totalMessages
 */

/**
 * @typedef {Object} SearchResult
 * @property {string} path
 * @property {number} score
 * @property {string} preview
 * @property {string} source - 'project' | 'global' | 'session'
 */

// ── Path helpers ──────────────────────────────────────────────

/** @returns {string} User home directory */
function getHomeDir() {
  return os.homedir();
}

/** @returns {string} ~/.claude/ directory */
function getClaudeDir() {
  return path.join(getHomeDir(), '.claude');
}

/**
 * Get the sessions directory for the current project.
 * @returns {string} <cwd>/.claude/sessions/
 */
function getProjectSessionsDir() {
  const projectDir = path.join(process.cwd(), '.claude', 'sessions');
  return projectDir;
}

/** @returns {string} ~/.claude/sessions/ */
function getGlobalSessionsDir() {
  return path.join(getClaudeDir(), 'sessions');
}

/**
 * Get the learned skills directory for the current project.
 * @returns {string} <cwd>/.claude/skills/learned/
 */
function getProjectLearnedDir() {
  return path.join(process.cwd(), '.claude', 'skills', 'learned');
}

/**
 * Get the global common learned skills directory.
 * @returns {string} ~/.claude/skills/learned/common/
 */
function getGlobalLearnedDir() {
  return path.join(getClaudeDir(), 'skills', 'learned', 'common');
}

// ── Project info ──────────────────────────────────────────────

/** @returns {string|null} Git repository name or null */
function getGitRepoName() {
  try {
    const result = execSync('git rev-parse --show-toplevel', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return path.basename(result.trim());
  } catch {
    return null;
  }
}

/** @returns {string} Project name (git repo name > dir name > 'default') */
function getProjectName() {
  return getGitRepoName() || path.basename(process.cwd()) || 'default';
}

/** @returns {string} Short session ID (last 8 chars) or project name */
function getSessionIdShort() {
  const sessionId = process.env.CLAUDE_SESSION_ID;
  if (sessionId && sessionId.length > 0) {
    return sessionId.slice(-8);
  }
  return getProjectName();
}

// ── Date/time helpers ─────────────────────────────────────────

/** @returns {string} YYYY-MM-DD */
function getDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** @returns {string} HH:MM */
function getTimeString() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

/** @returns {string} YYYY-MM-DD HH:MM */
function getDateTimeString() {
  return `${getDateString()} ${getTimeString()}`;
}

// ── File operations ───────────────────────────────────────────

/**
 * Ensure a directory exists, creating it recursively if needed.
 * @param {string} dirPath
 */
function ensureDir(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  } catch (err) {
    if (err.code !== 'EEXIST') {
      throw new Error(`Failed to create directory '${dirPath}': ${err.message}`);
    }
  }
}

/**
 * Read a file, returning null on error.
 * @param {string} filePath
 * @returns {string|null}
 */
function readFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Write content to a file, creating parent dirs as needed.
 * @param {string} filePath
 * @param {string} content
 */
function writeFile(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf8');
}

/**
 * Append content to a file, creating parent dirs as needed.
 * @param {string} filePath
 * @param {string} content
 */
function appendFile(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, content, 'utf8');
}

/**
 * Find files matching a glob-like pattern in a directory.
 * Returns array of { path, mtime } sorted by mtime descending (newest first).
 * @param {string} dir - Directory to search
 * @param {string} pattern - Glob pattern (supports * and ?)
 * @param {Object} [options]
 * @param {number} [options.maxAge] - Max age in days
 * @returns {Array<{path: string, mtime: number}>}
 */
function findFiles(dir, pattern, options = {}) {
  if (!dir || !pattern) return [];
  if (!fs.existsSync(dir)) return [];

  const { maxAge = null } = options;
  const results = [];

  const regexPattern = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  const regex = new RegExp(`^${regexPattern}$`);

  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !regex.test(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      let stats;
      try {
        stats = fs.statSync(fullPath);
      } catch {
        continue;
      }

      if (maxAge !== null) {
        const ageInDays = (Date.now() - stats.mtimeMs) / (1000 * 60 * 60 * 24);
        if (ageInDays > maxAge) continue;
      }

      results.push({ path: fullPath, mtime: stats.mtimeMs });
    }
  } catch {
    // Ignore permission errors
  }

  results.sort((a, b) => b.mtime - a.mtime);
  return results;
}

/**
 * Replace a pattern in a file.
 * @param {string} filePath
 * @param {string|RegExp} search
 * @param {string} replace
 * @returns {boolean} true if successful
 */
function replaceInFile(filePath, search, replace) {
  const content = readFile(filePath);
  if (content === null) return false;
  try {
    const newContent = content.replace(search, replace);
    writeFile(filePath, newContent);
    return true;
  } catch {
    return false;
  }
}

/**
 * Count regex matches in a file.
 * @param {string} filePath
 * @param {string|RegExp} pattern
 * @returns {number}
 */
function countInFile(filePath, pattern) {
  const content = readFile(filePath);
  if (content === null) return 0;

  let regex;
  try {
    if (pattern instanceof RegExp) {
      regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    } else {
      regex = new RegExp(pattern, 'g');
    }
  } catch {
    return 0;
  }

  const matches = content.match(regex);
  return matches ? matches.length : 0;
}

// ── Stdin helpers ─────────────────────────────────────────────

/**
 * Read JSON from stdin (Claude Code hook input).
 * @param {Object} [options]
 * @param {number} [options.timeoutMs=5000]
 * @param {number} [options.maxSize=1048576]
 * @returns {Promise<Object>}
 */
function readStdinJson(options = {}) {
  const { timeoutMs = 5000, maxSize = 1024 * 1024 } = options;

  return new Promise((resolve) => {
    let data = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        process.stdin.removeAllListeners();
        if (process.stdin.unref) process.stdin.unref();
        try {
          resolve(data.trim() ? JSON.parse(data) : {});
        } catch {
          resolve({});
        }
      }
    }, timeoutMs);

    process.stdin.setEncoding('utf8');

    process.stdin.on('data', (chunk) => {
      if (data.length < maxSize) data += chunk;
    });

    process.stdin.on('end', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        resolve(data.trim() ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });

    process.stdin.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({});
    });
  });
}

// ── Output helpers ────────────────────────────────────────────

/**
 * Debug log to stderr (not injected into Claude context).
 * @param {string} message
 */
function log(message) {
  console.error(message);
}

/**
 * Output to stdout (injected into Claude context).
 * @param {string} text
 */
function output(text) {
  console.log(text);
}

// ── Frontmatter parsing ──────────────────────────────────────

/**
 * Parse YAML frontmatter from text (simplified, no external deps).
 * Supports format: --- ... ---
 * @param {string} text
 * @returns {ParsedSkill} { meta, content }
 */
function parseFrontmatter(text) {
  if (!text || typeof text !== 'string') {
    return { meta: {}, content: text || '' };
  }

  const match = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) {
    return { meta: {}, content: text };
  }

  const yamlBlock = match[1];
  const content = match[2];
  const meta = {};

  for (const line of yamlBlock.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;

    const key = trimmed.slice(0, colonIdx).trim();
    let value = trimmed.slice(colonIdx + 1).trim();

    // Parse array values: [item1, item2] or ["item1", "item2"]
    if (value.startsWith('[') && value.endsWith(']')) {
      const inner = value.slice(1, -1);
      meta[key] = inner
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      // Remove surrounding quotes
      meta[key] = value.replace(/^["']|["']$/g, '');
    }
  }

  return { meta, content };
}

/**
 * Simple keyword matching score for skill relevance.
 * @param {string[]} triggers - Skill trigger keywords
 * @param {string[]} tags - Skill tags
 * @param {string} context - Current context (project name + recent session content)
 * @returns {number} 0-1 relevance score
 */
function scoreSkillRelevance(triggers, tags, context) {
  if (!context || (!triggers?.length && !tags?.length)) return 0;

  const contextLower = context.toLowerCase();
  const allKeywords = [
    ...(triggers || []).map((t) => t.toLowerCase()),
    ...(tags || []).map((t) => t.toLowerCase()),
  ];

  if (allKeywords.length === 0) return 0;

  let hits = 0;
  for (const keyword of allKeywords) {
    if (contextLower.includes(keyword)) {
      hits++;
    }
  }

  // Base score: hit ratio
  const hitRatio = hits / allKeywords.length;

  // Bonus for trigger matches (triggers are weighted more than tags)
  let triggerHits = 0;
  for (const t of (triggers || []).map((t) => t.toLowerCase())) {
    if (contextLower.includes(t)) triggerHits++;
  }
  const triggerBonus = triggers?.length ? (triggerHits / triggers.length) * 0.3 : 0;

  return Math.min(1, hitRatio * 0.7 + triggerBonus);
}

// ── Session metadata ─────────────────────────────────────────

/**
 * Parse session file metadata from HTML comment block.
 * @param {string} content - Session file content
 * @returns {SessionMetadata|null} Parsed metadata or null
 */
function parseSessionMetadata(content) {
  if (!content || typeof content !== 'string') return null;

  const match = content.match(/<!--\s*metadata\s*\n([\s\S]*?)\n-->/);
  if (!match) return null;

  try {
    return JSON.parse(match[1].trim());
  } catch {
    return null;
  }
}

/**
 * Build or update the metadata HTML comment block.
 * @param {SessionMetadata} meta
 * @returns {string} The metadata block string
 */
function buildSessionMetadata(meta) {
  return `<!-- metadata\n${JSON.stringify(meta)}\n-->`;
}

// ── Transcript summary (moved from session-end.js) ───────────

/**
 * Extract summary information from a JSONL transcript file.
 * @param {string} transcriptPath - Path to the JSONL transcript
 * @returns {SessionSummary|null} Extracted summary or null
 */
function extractSessionSummary(transcriptPath) {
  const content = readFile(transcriptPath);
  if (!content) return null;

  const lines = content.split('\n').filter(Boolean);
  const userMessages = [];
  const toolsUsed = new Set();
  const filesModified = new Set();
  let parseErrors = 0;

  for (const line of lines) {
    try {
      const entry = JSON.parse(line);

      // Collect user messages
      if (entry.type === 'user' || entry.role === 'user' || entry.message?.role === 'user') {
        const rawContent = entry.message?.content ?? entry.content;
        const text =
          typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent.map((c) => (c && c.text) || '').join(' ')
              : '';
        if (text.trim()) {
          userMessages.push(text.trim().slice(0, 200));
        }
      }

      // Collect tool names & modified files (direct tool_use entries)
      if (entry.type === 'tool_use' || entry.tool_name) {
        const toolName = entry.tool_name || entry.name || '';
        if (toolName) toolsUsed.add(toolName);

        const filePath = entry.tool_input?.file_path || entry.input?.file_path || '';
        if (filePath && (toolName === 'Edit' || toolName === 'Write')) {
          filesModified.add(filePath);
        }
      }

      // Extract tool uses from assistant content blocks
      if (entry.type === 'assistant' && Array.isArray(entry.message?.content)) {
        for (const block of entry.message.content) {
          if (block.type === 'tool_use') {
            const toolName = block.name || '';
            if (toolName) toolsUsed.add(toolName);

            const filePath = block.input?.file_path || '';
            if (filePath && (toolName === 'Edit' || toolName === 'Write')) {
              filesModified.add(filePath);
            }
          }
        }
      }
    } catch {
      parseErrors++;
    }
  }

  if (parseErrors > 0) {
    log(`[utils] Skipped ${parseErrors}/${lines.length} unparseable transcript lines`);
  }

  if (userMessages.length === 0) return null;

  return {
    userMessages: userMessages.slice(-10),
    toolsUsed: Array.from(toolsUsed).slice(0, 20),
    filesModified: Array.from(filesModified).slice(0, 30),
    totalMessages: userMessages.length,
  };
}

/**
 * Format a session summary as a Markdown section.
 * @param {SessionSummary} summary
 * @returns {string} Markdown-formatted summary
 */
function buildSummarySection(summary) {
  let section = '## Session Summary\n\n';

  section += '### Tasks\n';
  for (const msg of summary.userMessages) {
    section += `- ${msg.replace(/\n/g, ' ').replace(/`/g, '\\`')}\n`;
  }
  section += '\n';

  if (summary.filesModified.length > 0) {
    section += '### Files Modified\n';
    for (const f of summary.filesModified) {
      section += `- ${f}\n`;
    }
    section += '\n';
  }

  if (summary.toolsUsed.length > 0) {
    section += `### Tools Used\n${summary.toolsUsed.join(', ')}\n\n`;
  }

  section += `### Stats\n- Total user messages: ${summary.totalMessages}\n`;
  return section;
}

// ── Search (simplified BM25-inspired) ────────────────────────

/**
 * Tokenize a query string into search terms.
 * @param {string} query
 * @returns {string[]}
 */
function tokenize(query) {
  return query
    .toLowerCase()
    .split(/[\s,.\-_/\\:;!?'"()[\]{}|&+=#@~`]+/)
    .filter((t) => t.length > 1);
}

/**
 * Search files in directories, returning matches with scores.
 * Uses a simplified BM25-inspired scoring algorithm.
 * @param {string[]} dirs - Directories to search (with source labels)
 * @param {string} query - Search keywords (space-separated)
 * @param {Object} [options]
 * @param {number} [options.maxAge] - Max file age in days
 * @param {number} [options.maxResults=10] - Max results to return
 * @param {string} [options.filePattern='*.md'] - File glob pattern
 * @returns {SearchResult[]} Sorted by score descending
 */
function searchFiles(dirs, query, options = {}) {
  const { maxAge = null, maxResults = 10, filePattern = '*.md' } = options;
  const terms = tokenize(query);
  if (terms.length === 0) return [];

  const results = [];

  for (const { dir, source } of dirs) {
    const files = findFiles(dir, filePattern, maxAge !== null ? { maxAge } : {});

    for (const file of files) {
      const content = readFile(file.path);
      if (!content || !content.trim()) continue;

      const { meta, content: body } = parseFrontmatter(content);
      const textLower = (body || content).toLowerCase();
      const fileName = path.basename(file.path, '.md').toLowerCase();

      // Count term hits and frequencies
      let termHits = 0;
      let totalFreq = 0;

      for (const term of terms) {
        const inBody = textLower.includes(term);
        const inName = fileName.includes(term);
        const inTriggers = (meta.triggers || []).some((t) => t.toLowerCase().includes(term));
        const inTags = (meta.tags || []).some((t) => t.toLowerCase().includes(term));

        if (inBody || inName || inTriggers || inTags) {
          termHits++;
          // Count frequency with saturation (1 + log(1 + count))
          const bodyCount = (textLower.match(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
          totalFreq += 1 + Math.log(1 + bodyCount);
          // Bonus for trigger/tag matches
          if (inTriggers) totalFreq += 0.5;
          if (inTags) totalFreq += 0.3;
        }
      }

      if (termHits === 0) continue;

      // Score: term coverage * frequency saturation * length normalization
      const termCoverage = termHits / terms.length;
      const freqScore = totalFreq / terms.length;
      const lengthNorm = 1 / (1 + Math.log(1 + textLower.length / 500));
      const score = termCoverage * 0.5 + freqScore * 0.3 + lengthNorm * 0.2;

      // Extract preview: find first paragraph containing a hit term
      const paragraphs = (body || content).split(/\n\n+/);
      let preview = '';
      for (const p of paragraphs) {
        const pLower = p.toLowerCase();
        if (terms.some((t) => pLower.includes(t))) {
          preview = p.trim().split('\n').slice(0, 5).join('\n');
          break;
        }
      }
      if (!preview && paragraphs.length > 0) {
        preview = paragraphs[0].trim().split('\n').slice(0, 3).join('\n');
      }

      results.push({
        path: file.path,
        score,
        preview,
        source,
        meta: meta || null,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, maxResults);
}

// ── Content hash & deduplication ─────────────────────────────

/**
 * Simple string hash using djb2 algorithm.
 * Not cryptographically secure, used for content deduplication.
 * @param {string} str
 * @returns {string} Hex hash string
 */
function contentHash(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) & 0xffffffff;
  }
  // Convert to unsigned 32-bit and then to hex
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Normalize content for deduplication: strip frontmatter, lowercase, remove whitespace.
 * @param {string} text
 * @returns {string}
 */
function normalizeForHash(text) {
  const { content } = parseFrontmatter(text);
  return content.toLowerCase().replace(/\s+/g, '');
}

/**
 * Check if a directory contains a file with similar content.
 * @param {string} dir - Directory to check
 * @param {string} content - Content to check against
 * @returns {string|null} Path of duplicate file, or null
 */
function findDuplicateSkill(dir, content) {
  if (!dir || !content) return null;

  const newHash = contentHash(normalizeForHash(content));
  const files = findFiles(dir, '*.md');

  for (const file of files) {
    const existing = readFile(file.path);
    if (!existing) continue;

    const existingHash = contentHash(normalizeForHash(existing));
    if (existingHash === newHash) {
      return file.path;
    }
  }

  return null;
}

// ── Exports ───────────────────────────────────────────────────

module.exports = {
  // Path helpers
  getHomeDir,
  getClaudeDir,
  getProjectSessionsDir,
  getGlobalSessionsDir,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  // Project info
  getGitRepoName,
  getProjectName,
  getSessionIdShort,
  // Date/time
  getDateString,
  getTimeString,
  getDateTimeString,
  // File operations
  ensureDir,
  readFile,
  writeFile,
  appendFile,
  findFiles,
  replaceInFile,
  countInFile,
  // Stdin/Output
  readStdinJson,
  log,
  output,
  // Frontmatter
  parseFrontmatter,
  scoreSkillRelevance,
  // Session metadata
  parseSessionMetadata,
  buildSessionMetadata,
  // Transcript summary
  extractSessionSummary,
  buildSummarySection,
  // Search
  searchFiles,
  tokenize,
  // Hash & dedup
  contentHash,
  normalizeForHash,
  findDuplicateSkill,
};
