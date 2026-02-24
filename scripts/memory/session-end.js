#!/usr/bin/env node
/**
 * SessionEnd Hook - Save session summary when session closes
 *
 * Reads the JSONL transcript, extracts key info (user messages,
 * tools used, files modified), and writes a session summary file
 * for cross-session continuity.
 *
 * Session files go to <cwd>/.claude/sessions/ (project-level).
 * Now includes structured metadata block for cross-hook reuse.
 */

const path = require('path');
const fs = require('fs');
const {
  getProjectSessionsDir,
  getDateString,
  getTimeString,
  getProjectName,
  ensureDir,
  readFile,
  writeFile,
  replaceInFile,
  parseSessionMetadata,
  buildSessionMetadata,
  extractSessionSummary,
  buildSummarySection,
  log,
} = require('./lib/utils');

async function main() {
  // Read stdin JSON for transcript_path
  let transcriptPath = null;
  try {
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    transcriptPath = input.transcript_path;
  } catch {
    transcriptPath = process.env.CLAUDE_TRANSCRIPT_PATH;
  }

  const sessionsDir = getProjectSessionsDir();
  const today = getDateString();
  const projectName = getProjectName();
  const sessionFile = path.join(sessionsDir, `${today}-${projectName}-session.tmp`);

  ensureDir(sessionsDir);

  const currentTime = getTimeString();

  // Extract summary from transcript
  let summary = null;
  if (transcriptPath && fs.existsSync(transcriptPath)) {
    summary = extractSessionSummary(transcriptPath);
  } else {
    log(`[SessionEnd] No transcript found`);
  }

  if (fs.existsSync(sessionFile)) {
    // Update existing session file
    const existing = readFile(sessionFile);

    // Update metadata block if present
    const oldMeta = parseSessionMetadata(existing);
    if (oldMeta) {
      const updatedMeta = {
        ...oldMeta,
        lastUpdated: currentTime,
        totalMessages: summary ? summary.totalMessages : oldMeta.totalMessages,
        toolsUsed: summary
          ? [...new Set([...oldMeta.toolsUsed, ...summary.toolsUsed])]
          : oldMeta.toolsUsed,
        filesModified: summary
          ? [...new Set([...oldMeta.filesModified, ...summary.filesModified])]
          : oldMeta.filesModified,
      };
      const oldMetaBlock = existing.match(/<!-- metadata\n[\s\S]*?\n-->/);
      if (oldMetaBlock) {
        const newContent = existing.replace(oldMetaBlock[0], buildSessionMetadata(updatedMeta));
        writeFile(sessionFile, newContent);
      }
    }

    // Update timestamp in Markdown header
    replaceInFile(
      sessionFile,
      /\*\*Last Updated:\*\*.*/,
      `**Last Updated:** ${currentTime}`
    );

    // Replace blank template with actual summary
    if (summary) {
      const current = readFile(sessionFile);
      if (current && current.includes('[Session context goes here]')) {
        const updatedContent = current.replace(
          /## Current State\s*\n\s*\[Session context goes here\][\s\S]*?### Context to Load\s*\n```\s*\n\[relevant files\]\s*\n```/,
          buildSummarySection(summary)
        );
        writeFile(sessionFile, updatedContent);
      }
    }

    log(`[SessionEnd] Updated: ${sessionFile}`);
  } else {
    // Create new session file with metadata block
    const meta = {
      project: projectName,
      date: today,
      started: currentTime,
      lastUpdated: currentTime,
      compactions: 0,
      totalMessages: summary ? summary.totalMessages : 0,
      tags: [],
      toolsUsed: summary ? summary.toolsUsed : [],
      filesModified: summary ? summary.filesModified : [],
    };

    const summarySection = summary
      ? buildSummarySection(summary)
      : `## Current State\n\n[Session context goes here]\n\n### Completed\n- [ ]\n\n### In Progress\n- [ ]\n\n### Notes for Next Session\n-\n\n### Context to Load\n\`\`\`\n[relevant files]\n\`\`\``;

    const template = `${buildSessionMetadata(meta)}
# Session: ${projectName} (${today})
**Project:** ${projectName}
**Date:** ${today}
**Started:** ${currentTime}
**Last Updated:** ${currentTime}

---

${summarySection}
`;

    writeFile(sessionFile, template);
    log(`[SessionEnd] Created: ${sessionFile}`);
  }

  process.exit(0);
}

main().catch((err) => {
  log(`[SessionEnd] Error: ${err.message}`);
  process.exit(0);
});
