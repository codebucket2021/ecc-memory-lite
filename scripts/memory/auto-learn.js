#!/usr/bin/env node
/**
 * Auto-Learn Hook (Stop) - Prompt Claude to extract patterns
 *
 * Runs every time Claude finishes a response. When the session
 * is long enough (>= 15 user messages) and hasn't been prompted
 * today, outputs a learning prompt via stdout.
 *
 * Uses a marker file to avoid prompting more than once per day.
 * Updated: skill template now includes YAML frontmatter + dedup hint.
 */

const path = require('path');
const fs = require('fs');
const {
  getProjectSessionsDir,
  getProjectLearnedDir,
  getGlobalLearnedDir,
  getDateString,
  ensureDir,
  readFile,
  writeFile,
  countInFile,
  log,
  output,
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

  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    process.exit(0);
  }

  // Count user messages in transcript
  const messageCount = countInFile(transcriptPath, /"type"\s*:\s*"user"/g);

  // Skip short sessions
  const MIN_MESSAGES = 15;
  if (messageCount < MIN_MESSAGES) {
    process.exit(0);
  }

  // Check if we already prompted today (avoid spamming)
  const sessionsDir = getProjectSessionsDir();
  ensureDir(sessionsDir);
  const markerFile = path.join(sessionsDir, '.learn-prompted');
  const today = getDateString();

  if (fs.existsSync(markerFile)) {
    const markerContent = readFile(markerFile);
    if (markerContent && markerContent.trim() === today) {
      // Already prompted today
      process.exit(0);
    }
  }

  // Write marker to prevent re-prompting today
  writeFile(markerFile, today);

  const projectLearnedDir = getProjectLearnedDir();
  const globalLearnedDir = getGlobalLearnedDir();

  log(`[AutoLearn] Session has ${messageCount} messages - prompting for pattern extraction`);

  // Output learning prompt via stdout (injected into Claude context)
  output(`[学习提示] 本次会话已进行 ${messageCount} 轮交互，建议提取可复用的经验。

请回顾本次会话，如果有以下类型的模式值得记录：
- **错误解决方案** — 遇到并解决的非显而易见的错误
- **调试技巧** — 有效的诊断方法
- **框架/库特性** — 版本特定的坑或最佳实践
- **项目约定** — 重要的架构选择或编码规范

请将每个模式保存为独立的 Markdown 文件：
- 项目专属经验 → ${projectLearnedDir}/
- 跨项目通用经验 → ${globalLearnedDir}/

文件格式（包含 frontmatter）：
\`\`\`
---
name: "{模式名称}"
tags: [{相关标签，如 "node", "git", "debug"}]
triggers: ["{触发关键词1}", "{触发关键词2}"]
scope: project
created: ${today}
---
# {模式名称}

## 问题
{具体描述遇到的问题}

## 解决方案
{具体做法和关键代码}

## 代码示例
{如果有相关代码示例}
\`\`\`

保存前，请先检查目标目录中是否已有类似内容的文件，避免重复记录。
跳过简单拼写错误和一次性问题。如果没有值得记录的模式，忽略此提示继续工作。`);

  process.exit(0);
}

main().catch((err) => {
  log(`[AutoLearn] Error: ${err.message}`);
  process.exit(0);
});
