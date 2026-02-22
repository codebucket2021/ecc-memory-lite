#!/usr/bin/env node
/**
 * PreCompact Hook - Save state before context compaction
 *
 * Runs before Claude compacts context. Two actions:
 * 1. Append a compaction timestamp to the session file (script-level)
 * 2. Output a prompt via stdout asking Claude to save key decisions
 *    to the session file before the compacted context loses detail
 */

const path = require('path');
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
  appendFile,
  log,
  output,
} = require('./lib/utils');

async function main() {
  const sessionsDir = getProjectSessionsDir();
  ensureDir(sessionsDir);

  const today = getDateString();
  const projectName = getProjectName();
  const sessionFile = path.join(sessionsDir, `${today}-${projectName}-session.tmp`);

  // Append compaction marker to session file
  const timestamp = getDateTimeString();
  const sessions = findFiles(sessionsDir, '*-session.tmp');

  if (sessions.length > 0) {
    appendFile(sessions[0].path, `\n---\n**[Compaction: ${timestamp}]** Context was summarized\n`);
    log(`[PreCompact] Marked compaction in: ${sessions[0].path}`);
  }

  // Output prompt to Claude via stdout
  const projectLearnedDir = getProjectLearnedDir();
  const globalLearnedDir = getGlobalLearnedDir();

  output(`[重要] 上下文即将被压缩，关键信息可能丢失。请立即将以下内容写入会话文件 ${sessionFile}：

1. **已验证有效的方法**（附简要证据）
2. **尝试过但无效的方法**（附失败原因）
3. **尚未尝试的方案**
4. **未完成的工作及当前进度**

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
