根据用户提供的关键词，搜索历史经验和会话记录。

搜索范围：
1. 项目经验: `<cwd>/.claude/skills/learned/`
2. 通用经验: `~/.claude/skills/learned/common/`
3. 最近会话: `<cwd>/.claude/sessions/`（最近 30 天）

对每个搜索到的文件：
- 显示文件名、来源（项目/通用/会话）
- 显示相关段落摘要（不超过 5 行）
- 如果有 frontmatter，显示 tags 和 triggers

按相关性排序输出，最多 10 条结果。

输出格式示例：
```
### 搜索结果: "{关键词}"

1. **[项目] gorm-circular-fk-deadlock** (tags: gorm, database)
   > GORM 循环外键导致迁移死锁，需要分步迁移...

2. **[通用] node-esm-import-gotcha** (tags: node, esm)
   > ESM 模块中使用 require() 会导致...

3. **[会话] 2026-02-24-myproject-session**
   > 修复了数据库连接池超时问题...
```

如果没有找到结果，告知用户并建议调整关键词。
