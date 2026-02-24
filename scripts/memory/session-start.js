#!/usr/bin/env node
/**
 * SessionStart Hook - Load previous context on new session
 *
 * Finds the most recent session file and injects its content
 * into Claude's context via stdout. Also reports available
 * learned skills (project-level + global common).
 *
 * Now includes:
 * - Frontmatter parsing for skill relevance scoring
 * - Skills sorted by relevance (high-relevance first)
 * - Session metadata parsing for context
 * - Content hash deduplication (project skills override global duplicates)
 */

const path = require('path');
const {
  getProjectSessionsDir,
  getGlobalSessionsDir,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  getProjectName,
  ensureDir,
  findFiles,
  readFile,
  parseFrontmatter,
  scoreSkillRelevance,
  parseSessionMetadata,
  contentHash,
  normalizeForHash,
  log,
  output,
} = require('./lib/utils');

async function main() {
  const projectSessionsDir = getProjectSessionsDir();
  const globalSessionsDir = getGlobalSessionsDir();
  const projectLearnedDir = getProjectLearnedDir();
  const globalLearnedDir = getGlobalLearnedDir();
  const projectName = getProjectName();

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

  // Build context string for relevance scoring
  // Uses project name + recent session tasks
  let contextForScoring = projectName;

  // Load and output the most recent session
  if (recentSessions.length > 0) {
    const latest = recentSessions[0];
    log(`[SessionStart] Found ${recentSessions.length} recent session(s)`);
    log(`[SessionStart] Loading: ${latest.path}`);

    const content = readFile(latest.path);
    if (content && !content.includes('[Session context goes here]')) {
      output(`上次会话摘要:\n${content}`);

      // Extract session metadata for skill scoring context
      const meta = parseSessionMetadata(content);
      if (meta) {
        contextForScoring += ' ' + (meta.tags || []).join(' ');
        contextForScoring += ' ' + (meta.toolsUsed || []).join(' ');
        contextForScoring += ' ' + (meta.filesModified || []).join(' ');
      }

      // Also use task lines from session content for context
      const taskLines = content.match(/^- .+$/gm);
      if (taskLines) {
        contextForScoring += ' ' + taskLines.slice(-5).join(' ');
      }
    } else {
      log(`[SessionStart] Session file is empty template, skipping`);
    }
  } else {
    log(`[SessionStart] No recent sessions found`);
  }

  // Load learned skills with frontmatter parsing and relevance scoring
  const projectSkillFiles = findFiles(projectLearnedDir, '*.md');
  const globalSkillFiles = findFiles(globalLearnedDir, '*.md');

  // Track project-level content hashes for dedup
  const projectHashes = new Set();

  // Parse all skills with frontmatter
  const allSkills = [];

  // Process project skills first
  for (const file of projectSkillFiles) {
    const raw = readFile(file.path);
    if (!raw || !raw.trim()) continue;

    const { meta, content } = parseFrontmatter(raw);
    const hash = contentHash(normalizeForHash(raw));
    projectHashes.add(hash);

    const fileName = path.basename(file.path, '.md');
    const hasFrontmatter = Object.keys(meta).length > 0;

    // Score relevance using frontmatter triggers/tags + filename
    let score = 0;
    if (hasFrontmatter) {
      score = scoreSkillRelevance(meta.triggers || [], meta.tags || [], contextForScoring);
    } else {
      // No frontmatter: use filename tokens as fallback
      const nameTokens = fileName.split(/[-_]+/).filter((t) => t.length > 1);
      score = scoreSkillRelevance(nameTokens, [], contextForScoring);
    }

    allSkills.push({
      path: file.path,
      fileName,
      scope: '项目',
      meta,
      content: raw,
      score,
      hasFrontmatter,
    });
  }

  // Process global skills (skip duplicates that exist in project)
  for (const file of globalSkillFiles) {
    const raw = readFile(file.path);
    if (!raw || !raw.trim()) continue;

    // Dedup: skip if project already has same content
    const hash = contentHash(normalizeForHash(raw));
    if (projectHashes.has(hash)) {
      log(`[SessionStart] Skipping duplicate global skill: ${path.basename(file.path)}`);
      continue;
    }

    const { meta, content } = parseFrontmatter(raw);
    const fileName = path.basename(file.path, '.md');
    const hasFrontmatter = Object.keys(meta).length > 0;

    let score = 0;
    if (hasFrontmatter) {
      score = scoreSkillRelevance(meta.triggers || [], meta.tags || [], contextForScoring);
    } else {
      const nameTokens = fileName.split(/[-_]+/).filter((t) => t.length > 1);
      score = scoreSkillRelevance(nameTokens, [], contextForScoring);
    }

    allSkills.push({
      path: file.path,
      fileName,
      scope: '通用',
      meta,
      content: raw,
      score,
      hasFrontmatter,
    });
  }

  if (allSkills.length > 0) {
    // Sort: high relevance first, no-frontmatter files at the end
    allSkills.sort((a, b) => {
      // Skills with frontmatter always rank above those without (when scores are equal)
      if (a.hasFrontmatter !== b.hasFrontmatter) {
        return a.hasFrontmatter ? -1 : 1;
      }
      return b.score - a.score;
    });

    log(
      `[SessionStart] Loading learned skills: ${projectSkillFiles.length} project-level, ${globalSkillFiles.length} global common (${allSkills.length} after dedup)`
    );

    const parts = [];
    for (const skill of allSkills) {
      const content = skill.content.trim();
      if (!content) continue;

      let header = `### [${skill.scope}] ${skill.fileName}`;
      if (skill.hasFrontmatter && skill.meta.tags?.length) {
        header += ` (tags: ${skill.meta.tags.join(', ')})`;
      }
      parts.push(`${header}\n${content}`);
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
