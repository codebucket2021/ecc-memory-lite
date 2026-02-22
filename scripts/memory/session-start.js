#!/usr/bin/env node
/**
 * SessionStart Hook - Load previous context on new session
 *
 * Finds the most recent session file and injects its content
 * into Claude's context via stdout. Also reports available
 * learned skills (project-level + global common).
 */

const {
  getProjectSessionsDir,
  getGlobalSessionsDir,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  ensureDir,
  findFiles,
  readFile,
  log,
  output,
} = require('./lib/utils');

async function main() {
  const projectSessionsDir = getProjectSessionsDir();
  const globalSessionsDir = getGlobalSessionsDir();
  const projectLearnedDir = getProjectLearnedDir();
  const globalLearnedDir = getGlobalLearnedDir();

  // Ensure directories exist
  ensureDir(projectSessionsDir);
  ensureDir(globalSessionsDir);
  ensureDir(projectLearnedDir);
  ensureDir(globalLearnedDir);

  // Find recent sessions - project-level first, then global fallback
  let recentSessions = findFiles(projectSessionsDir, '*-session.tmp', { maxAge: 7 });

  if (recentSessions.length === 0) {
    recentSessions = findFiles(globalSessionsDir, '*-session.tmp', { maxAge: 7 });
    if (recentSessions.length > 0) {
      log(`[SessionStart] No project sessions found, using global fallback`);
    }
  }

  // Load and output the most recent session
  if (recentSessions.length > 0) {
    const latest = recentSessions[0];
    log(`[SessionStart] Found ${recentSessions.length} recent session(s)`);
    log(`[SessionStart] Loading: ${latest.path}`);

    const content = readFile(latest.path);
    if (content && !content.includes('[Session context goes here]')) {
      output(`上次会话摘要:\n${content}`);
    } else {
      log(`[SessionStart] Session file is empty template, skipping`);
    }
  } else {
    log(`[SessionStart] No recent sessions found`);
  }

  // Load learned skills into context
  const projectSkills = findFiles(projectLearnedDir, '*.md');
  const globalSkills = findFiles(globalLearnedDir, '*.md');

  const allSkills = [
    ...projectSkills.map(s => ({ ...s, scope: '项目' })),
    ...globalSkills.map(s => ({ ...s, scope: '通用' })),
  ];

  if (allSkills.length > 0) {
    log(`[SessionStart] Loading learned skills: ${projectSkills.length} project-level, ${globalSkills.length} global common`);

    const parts = [];
    for (const skill of allSkills) {
      const content = readFile(skill.path);
      if (content && content.trim()) {
        const fileName = require('path').basename(skill.path, '.md');
        parts.push(`### [${skill.scope}] ${fileName}\n${content.trim()}`);
      }
    }

    if (parts.length > 0) {
      output(`\n已积累的经验:\n${parts.join('\n\n---\n\n')}`);
    }
  }

  process.exit(0);
}

main().catch((err) => {
  log(`[SessionStart] Error: ${err.message}`);
  process.exit(0);
});
