#!/usr/bin/env node
//
// ecc-memory-lite cross-platform installer
//
// Works on Windows, macOS, and Linux with Node.js only.
//
// Usage:
//   node install.js              # Install everything
//   node install.js --dry-run    # Preview what would be done
//   node install.js --uninstall  # Remove installed files (preserves learned skills)
//   node install.js --help       # Show help

const fs = require("fs");
const path = require("path");
const os = require("os");

// ── Config ──────────────────────────────────────────────

const SCRIPT_DIR = __dirname;
const CLAUDE_DIR = path.join(os.homedir(), ".claude");

// ── Parse arguments ─────────────────────────────────────

const args = process.argv.slice(2);
let dryRun = false;
let uninstall = false;

for (const arg of args) {
  switch (arg) {
    case "--dry-run":
      dryRun = true;
      break;
    case "--uninstall":
      uninstall = true;
      break;
    case "--help":
    case "-h":
      console.log("ecc-memory-lite installer");
      console.log("");
      console.log("Usage: node install.js [OPTIONS]");
      console.log("");
      console.log("Options:");
      console.log("  --dry-run     Preview changes without modifying files");
      console.log("  --uninstall   Remove installed memory scripts and hooks");
      console.log("  --help, -h    Show this help message");
      process.exit(0);
    default:
      console.log(`Unknown option: ${arg}`);
      console.log("Use --help for usage information");
      process.exit(1);
  }
}

// ── Helpers ─────────────────────────────────────────────

function info(msg) {
  console.log(`[INFO]  ${msg}`);
}
function warn(msg) {
  console.log(`[WARN]  ${msg}`);
}
function ok(msg) {
  console.log(`[OK]    ${msg}`);
}

function copyFileSync(src, dst) {
  if (dryRun) {
    info(`Would copy: ${src} -> ${dst}`);
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  ok(`Copied: ${dst}`);
}

function copyDirSync(src, dst) {
  if (dryRun) {
    info(`Would copy directory: ${src} -> ${dst}`);
    return;
  }
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
  ok(`Copied directory: ${dst}`);
}

function removeSync(target) {
  if (!fs.existsSync(target)) return;
  if (dryRun) {
    info(`Would remove: ${target}`);
    return;
  }
  fs.rmSync(target, { recursive: true, force: true });
  ok(`Removed: ${target}`);
}

function readJSON(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJSON(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

// ── Paths ───────────────────────────────────────────────

const paths = {
  scriptsMemorySrc: path.join(SCRIPT_DIR, "scripts", "memory"),
  scriptsMemoryDst: path.join(CLAUDE_DIR, "scripts", "memory"),
  learnSrc: path.join(SCRIPT_DIR, "commands", "learn.md"),
  learnDst: path.join(CLAUDE_DIR, "commands", "learn.md"),
  recallSrc: path.join(SCRIPT_DIR, "commands", "recall.md"),
  recallDst: path.join(CLAUDE_DIR, "commands", "recall.md"),
  initLiteSrc: path.join(SCRIPT_DIR, "commands", "init-lite.md"),
  initLiteDst: path.join(CLAUDE_DIR, "commands", "init-lite.md"),
  skillsDir: path.join(CLAUDE_DIR, "skills", "learned", "common"),
  sessionsDir: path.join(CLAUDE_DIR, "sessions"),
  hooksJson: path.join(SCRIPT_DIR, "hooks", "hooks.json"),
  settingsJson: path.join(CLAUDE_DIR, "settings.json"),
};

// ── Uninstall ───────────────────────────────────────────

if (uninstall) {
  info("Uninstalling ecc-memory-lite...");
  console.log("");

  // 1. Remove files
  removeSync(paths.scriptsMemoryDst);
  removeSync(paths.learnDst);
  removeSync(paths.recallDst);
  removeSync(paths.initLiteDst);

  // 2. Remove hooks from settings.json
  const settings = readJSON(paths.settingsJson);

  if (settings && settings.hooks) {
    // Match our hooks by command path (works for both old and new formats)
    const isOurHook = (entry) => {
      if (!entry.hooks) return false;
      return entry.hooks.some(
        (h) => h.command && h.command.includes("scripts/memory/")
      );
    };

    if (dryRun) {
      let count = 0;
      for (const entries of Object.values(settings.hooks)) {
        count += entries.filter(isOurHook).length;
      }
      info(`Would remove ${count} hook entries from settings.json`);
    } else {
      let changed = false;
      for (const hookType of Object.keys(settings.hooks)) {
        const before = settings.hooks[hookType].length;
        settings.hooks[hookType] = settings.hooks[hookType].filter(
          (h) => !isOurHook(h)
        );
        if (settings.hooks[hookType].length !== before) changed = true;
        if (settings.hooks[hookType].length === 0) {
          delete settings.hooks[hookType];
        }
      }
      if (Object.keys(settings.hooks).length === 0) {
        delete settings.hooks;
      }
      if (changed) {
        writeJSON(paths.settingsJson, settings);
        ok(`Hooks removed from: ${paths.settingsJson}`);
      }
    }
  }

  console.log("");
  warn("Learned skills in ~/.claude/skills/learned/ are preserved.");
  warn("Session files in project .claude/sessions/ are preserved.");
  console.log("");
  ok("=== Uninstall complete! ===");
  process.exit(0);
}

// ── Install ─────────────────────────────────────────────

info(`Installing ecc-memory-lite to ${CLAUDE_DIR} ...`);
console.log("");

// Step 1: Copy hook scripts
info("Step 1/4: Installing hook scripts...");
copyDirSync(paths.scriptsMemorySrc, paths.scriptsMemoryDst);

// Step 2: Copy commands
info("Step 2/4: Installing commands...");
copyFileSync(paths.learnSrc, paths.learnDst);
copyFileSync(paths.recallSrc, paths.recallDst);
copyFileSync(paths.initLiteSrc, paths.initLiteDst);

// Step 3: Create directories
info("Step 3/4: Creating directories...");
if (dryRun) {
  info(`Would create: ${paths.skillsDir}`);
  info(`Would create: ${paths.sessionsDir}`);
} else {
  fs.mkdirSync(paths.skillsDir, { recursive: true });
  fs.mkdirSync(paths.sessionsDir, { recursive: true });
  ok(`Created: ${paths.skillsDir}`);
  ok(`Created: ${paths.sessionsDir}`);
}

// Step 4: Merge hooks into settings.json
info("Step 4/4: Configuring hooks in settings.json...");

if (dryRun) {
  info(`Would merge hooks into: ${paths.settingsJson}`);
  console.log("");
  info("=== Dry run complete. No files were modified. ===");
  process.exit(0);
}

const hookDefs = readJSON(paths.hooksJson);
if (!hookDefs) {
  console.error(`[ERROR] Cannot read ${paths.hooksJson}`);
  process.exit(1);
}

let settings = readJSON(paths.settingsJson) || {};
if (!settings.hooks) settings.hooks = {};

for (const [hookType, hookEntries] of Object.entries(hookDefs.hooks)) {
  if (!settings.hooks[hookType]) {
    settings.hooks[hookType] = [];
  }
  for (const entry of hookEntries) {
    const exists = settings.hooks[hookType].some(
      (h) => h.description === entry.description
    );
    if (!exists) {
      settings.hooks[hookType].push(entry);
    }
  }
}

writeJSON(paths.settingsJson, settings);
ok(`Hooks merged into: ${paths.settingsJson}`);

// Done
console.log("");
ok("=== Installation complete! ===");
console.log("");
console.log("What was installed:");
console.log(`  - Hook scripts:  ${paths.scriptsMemoryDst}`);
console.log(`  - Learn command: ${paths.learnDst}`);
console.log(`  - Recall command:${paths.recallDst}`);
console.log(`  - Init command:  ${paths.initLiteDst}`);
console.log(`  - Global dirs:   ${paths.skillsDir}`);
console.log(`                   ${paths.sessionsDir}`);
console.log(`  - Hooks config:  merged into ${paths.settingsJson}`);
console.log("");
console.log("How it works:");
console.log(
  "  - SessionStart:  Loads your last session context automatically"
);
console.log(
  "  - PreCompact:    Prompts Claude to save key info before compression"
);
console.log("  - SessionEnd:    Saves session summary from transcript");
console.log(
  "  - Stop:          Auto-prompts experience extraction for long sessions"
);
console.log(
  "  - /learn:        Manually trigger experience extraction anytime"
);
console.log(
  "  - /recall:       Search past experiences and session history"
);
console.log(
  "  - /init-lite:    Generate a concise CLAUDE.md for any project"
);
console.log("");
console.log("Session files:  <project>/.claude/sessions/");
console.log("Project learns: <project>/.claude/skills/learned/");
console.log("Global learns:  ~/.claude/skills/learned/common/");
