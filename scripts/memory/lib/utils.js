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

// ── Path helpers ──────────────────────────────────────────────

function getHomeDir() {
  return os.homedir();
}

function getClaudeDir() {
  return path.join(getHomeDir(), '.claude');
}

/**
 * Get the sessions directory for the current project.
 * Priority: <cwd>/.claude/sessions/ → ~/.claude/sessions/ (fallback)
 */
function getProjectSessionsDir() {
  const projectDir = path.join(process.cwd(), '.claude', 'sessions');
  return projectDir;
}

function getGlobalSessionsDir() {
  return path.join(getClaudeDir(), 'sessions');
}

/**
 * Get the learned skills directory for the current project.
 * Returns: <cwd>/.claude/skills/learned/
 */
function getProjectLearnedDir() {
  return path.join(process.cwd(), '.claude', 'skills', 'learned');
}

/**
 * Get the global common learned skills directory.
 * Returns: ~/.claude/skills/learned/common/
 */
function getGlobalLearnedDir() {
  return path.join(getClaudeDir(), 'skills', 'learned', 'common');
}

// ── Project info ──────────────────────────────────────────────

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

function getProjectName() {
  return getGitRepoName() || path.basename(process.cwd()) || 'default';
}

function getSessionIdShort() {
  const sessionId = process.env.CLAUDE_SESSION_ID;
  if (sessionId && sessionId.length > 0) {
    return sessionId.slice(-8);
  }
  return getProjectName();
}

// ── Date/time helpers ─────────────────────────────────────────

function getDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTimeString() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function getDateTimeString() {
  return `${getDateString()} ${getTimeString()}`;
}

// ── File operations ───────────────────────────────────────────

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

function readFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function writeFile(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, 'utf8');
}

function appendFile(filePath, content) {
  ensureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, content, 'utf8');
}

/**
 * Find files matching a glob-like pattern in a directory.
 * Returns array of { path, mtime } sorted by mtime descending (newest first).
 *
 * @param {string} dir - Directory to search
 * @param {string} pattern - Glob pattern (supports * and ?)
 * @param {Object} options
 * @param {number} [options.maxAge] - Max age in days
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
 * Returns a promise that resolves to the parsed object.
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

/** Debug log → stderr (not injected into Claude context) */
function log(message) {
  console.error(message);
}

/** Output → stdout (injected into Claude context) */
function output(text) {
  console.log(text);
}

// ── Exports ───────────────────────────────────────────────────

module.exports = {
  getHomeDir,
  getClaudeDir,
  getProjectSessionsDir,
  getGlobalSessionsDir,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  getGitRepoName,
  getProjectName,
  getSessionIdShort,
  getDateString,
  getTimeString,
  getDateTimeString,
  ensureDir,
  readFile,
  writeFile,
  appendFile,
  findFiles,
  replaceInFile,
  countInFile,
  readStdinJson,
  log,
  output,
};
