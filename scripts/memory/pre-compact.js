#!/usr/bin/env node
/**
 * PreCompact Hook - Save state before context compaction
 *
 * Runs before Claude compacts context. Actions:
 * 1. Read transcript and extract current session statistics
 * 2. Write statistics to session file (not just a timestamp)
 * 3. Append a compaction marker to the session file
 * 4. Output a structured prompt via stdout asking Claude to save
 *    a detailed state snapshot before the compacted context loses detail
 */

const path = require('path');
const fs = require('fs');
const {
  getProjectSessionsDir,
  getDateTimeString,
  getTimeString,
  getProjectName,
  getDateString,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  findFiles,
  ensureDir,
  readFile,
  appendFile,
  parseSessionMetadata,
  buildSessionMetadata,
  extractSessionSummary,
  buildSummarySection,
  writeFile,
  log,
  output,
} = require('./lib/utils');

async function main() {
  // Read stdin JSON for transcript_path (same as auto-learn.js)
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
  ensureDir(sessionsDir);

  const today = getDateString();
  const projectName = getProjectName();
  const sessionFile = path.join(sessionsDir, `${today}-${projectName}-session.tmp`);
  const timestamp = getDateTimeString();

  // Extract transcript statistics and write to session file
  let summary = null;
  if (transcriptPath && fs.existsSync(transcriptPath)) {
    summary = extractSessionSummary(transcriptPath);
  }

  const sessions = findFiles(sessionsDir, '*-session.tmp');

  if (sessions.length > 0) {
    const targetFile = sessions[0].path;
    const existing = readFile(targetFile);

    // Update metadata: increment compactions count
    if (existing) {
      const oldMeta = parseSessionMetadata(existing);
      if (oldMeta) {
        const updatedMeta = {
          ...oldMeta,
          lastUpdated: getTimeString(),
          compactions: (oldMeta.compactions || 0) + 1,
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
          writeFile(targetFile, newContent);
        }
      }
    }

    // Append compaction marker with statistics
    let compactionBlock = `\n---\n**[Compaction: ${timestamp}]** Context was summarized\n`;
    if (summary) {
      compactionBlock += `\n**Pre-compaction stats:**\n`;
      compactionBlock += `- User messages: ${summary.totalMessages}\n`;
      if (summary.toolsUsed.length > 0) {
        compactionBlock += `- Tools used: ${summary.toolsUsed.join(', ')}\n`;
      }
      if (summary.filesModified.length > 0) {
        compactionBlock += `- Files modified: ${summary.filesModified.join(', ')}\n`;
      }
    }
    appendFile(targetFile, compactionBlock);
    log(`[PreCompact] Marked compaction in: ${targetFile}`);
  }

  // Output structured prompt to Claude via stdout
  const projectLearnedDir = getProjectLearnedDir();
  const globalLearnedDir = getGlobalLearnedDir();

  output(`[重要] 上下文即将被压缩。请立即将以下内容以 Markdown 格式写入会话文件 ${sessionFile}：

## 压缩前状态快照

### 目标与约束
- 本次会话要解决的核心问题是什么？
- 有哪些必须遵守的约束条件？

### 当前进展
- 已完成的工作（附关键结果）
- 进行中的工作（附当前进度百分比或步骤）

### 关键决策
- 已验证有效的方法（附简要证据）
- 尝试过但无效的方法（附失败原因，避免重复）

### 下一步计划
- 尚未尝试的方案
- 接下来应该做什么？按优先级排列

### 关键文件与代码
- 正在修改的文件路径列表
- 关键代码片段或行号（如果需要）

使用简洁的 Markdown 列表格式。写入后再继续工作。

另外，如果会话中有值得长期记忆的经验模式，也请保存：
- 项目专属经验 → ${projectLearnedDir}/
- 跨项目通用经验 → ${globalLearnedDir}/`);

  process.exit(0);
}

main().catch((err) => {
  log(`[PreCompact] Error: ${err.message}`);
  process.exit(0);
});
