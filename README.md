# ecc-memory-lite

Claude Code 的轻量级记忆系统。解决两个核心问题：**跨会话遗忘**和**经验不积累**。

灵感来自 [everything-claude-code](https://github.com/affaan-m/everything-claude-code) 项目（Anthropic 黑客松冠军），但只聚焦记忆能力，做了关键改造。

---

## 为什么需要这个

### Claude Code 的记忆机制

Claude Code 的"大脑"是一个约 200k tokens 的 Context Window：

```
┌─────────────────────────────────────────────┐
│         Context Window（~200k tokens）        │
│                                             │
│  系统提示 + Rules + Skills + 对话历史         │
│                                             │
│  对话越来越长 → 窗口塞满 → 触发 Compact（压缩）│
└─────────────────────────────────────────────┘
```

这导致两个致命问题：

1. **会话内压缩丢失** — 对话太长触发压缩，压缩是摘要，摘要会丢细节。多次压缩后关键决策信息被"稀释"到消失
2. **跨会话完全失忆** — 关掉终端再开，新会话对之前做过什么一无所知

### 和 `claude -r` (resume) 有什么区别

| | `claude -r` | 本项目的记忆系统 |
|---|---|---|
| **加载内容** | 完整对话历史（冗余） | 提炼后的关键信息（精简） |
| **Token 消耗** | 大，吃掉大量 context | 小，几百 tokens |
| **对抗压缩** | 不能。压缩丢了就是丢了，resume 回来的是已经"失忆"的版本 | 能。压缩前抢救到外部文件，不受压缩影响 |
| **跨项目复用** | 不能 | learn 文件全局生效 |
| **连续性** | 只能线性续接上一次 | 任意会话都能加载任意 session |
| **知识积累** | 无 | learn 文件持续积累经验 |

简单说：`claude -r` 是"短期记忆"——原始录像回放；本项目是"外部笔记本"——精炼笔记 + 长期经验库。**两者互补，不是替代关系。**

- 短期中断（吃个饭回来） → `claude -r` 够用
- 长期/跨天工作（对话已被多次压缩） → session 文件更可靠
- 跨项目经验复用 → 只有 learn 文件能做到

---

## 核心架构：两层记忆模型

本项目的记忆系统由两层构成，解决两个不同的问题：

### 第一层：会话记录（Session）— "我在做什么"

解决**跨会话连续工作**的问题。好比下班前在便签上写：

> - 已完成：用户登录 API
> - 进行中：注册接口写了一半，验证逻辑还没加
> - 踩过的坑：bcrypt salt=10 会超时，改成 8 解决了
> - 明天要做：注册接口的邮箱验证

第二天（新会话）Claude 自动读这张便签，知道从哪继续。

**生命周期：**

```
新会话启动                    对话进行中                     会话结束
    │                            │                            │
    ▼                            ▼                            ▼
session-start.js             pre-compact.js              session-end.js
自动读取上次的                压缩前抢救重要信息            从 transcript 提取
session 文件                  写入 session 文件             摘要并保存
    │                            │                            │
    ▼                            ▼                            ▼
Claude 知道                  不怕压缩丢信息了              下次还能接上
"上次做到哪了"
```

- **存储位置**：`<项目>/.claude/sessions/2026-02-22-myproject-session.tmp`
- **特点**：临时的、具体的、每个项目独立

### 第二层：学习记录（Learn）— "我学到了什么"

解决**经验积累**的问题。好比团队 Wiki：

> - 工具描述要写"何时使用"而不是"做什么"
> - 这个项目的 API 返回格式统一用 `{ data, error, message }`
> - gorm 的 AutoMigrate 在有外键循环引用时会死锁，要手动建表

这些不是某次任务的状态，而是**跨所有任务都适用的经验**。

- **存储位置**：
  - 项目专属 → `<项目>/.claude/skills/learned/`
  - 全局通用 → `~/.claude/skills/learned/common/`
- **特点**：永久的、抽象的、持续积累

### 为什么要分两层

| 维度 | 会话记录 (Session) | 学习记录 (Learn) |
|------|-------------------|-----------------|
| 性质 | 局部、临时、具体的工作状态 | 全局、永久、抽象的知识规则 |
| 目的 | 跨会话的工作连续性 | 避免重复犯错，积累经验 |
| 生命周期 | 用完即弃，几天后过期 | 长期保留，持续进化 |
| 类比 | 下班前写的便签 | 团队的技术 Wiki |

---

## 多语言项目隔离

如果你同时做 Go 和 Java 项目，learn 文件全局生效会"串味"：

```
在 Go 项目学到："错误处理用 if err != nil 逐层返回"
切到 Java 项目：Claude 可能受影响，不用 try-catch 而到处 return error
```

本项目用**项目级目录 + 全局 common** 解决这个问题：

```
~/.claude/skills/learned/
└── common/                          # 跨语言通用（Git 规范、API 设计）
    └── api-pagination-pattern.md

<Go 项目>/.claude/skills/learned/
├── gorm-circular-fk-deadlock.md     # 只在 Go 项目生效
└── go-nil-slice-sort-panic.md

<Java 项目>/.claude/skills/learned/
├── spring-boot-slow-startup.md      # 只在 Java 项目生效
└── jpa-n-plus-one.md
```

Go 的经验不会影响 Java，Java 的不会影响 Go。通用经验放 common，所有项目共享。

---

## 项目结构

```
ecc-memory-lite/
├── scripts/memory/
│   ├── lib/utils.js          # 跨平台工具库（Windows/macOS/Linux）
│   ├── session-start.js      # SessionStart Hook - 加载上次会话上下文
│   ├── session-end.js        # SessionEnd Hook - 从 transcript 提取并保存摘要
│   ├── pre-compact.js        # PreCompact Hook - 压缩前抢救关键信息
│   └── auto-learn.js         # Stop Hook - 长会话自动提示提取经验
├── commands/
│   ├── learn.md              # /learn 手动命令 - 随时触发经验提取
│   └── init-lite.md          # /init-lite - 生成精简 CLAUDE.md
├── hooks/
│   └── hooks.json            # Hook 注册配置
└── install.js                # 跨平台安装/卸载脚本（Windows/macOS/Linux）
```

安装后在你的系统中产生的文件布局：

```
~/.claude/                                  # 全局
├── settings.json                           # hooks 配置被合并到这里
├── scripts/memory/                         # Hook 脚本
├── commands/learn.md                       # /learn 命令
├── commands/init-lite.md                   # /init-lite 命令
├── skills/learned/common/                  # 全局通用经验
└── sessions/                               # 全局 session（fallback）

<你的项目>/.claude/                          # 项目级（自动创建）
├── skills/learned/                         # 项目专属经验
└── sessions/                               # 项目 session 文件
```

---

## 四个 Hook 做了什么

### 1. SessionStart — 加载上次上下文

**触发时机**：新会话启动时

- 从 `<cwd>/.claude/sessions/` 查找最近 7 天的 session 文件
- 找不到则 fallback 到 `~/.claude/sessions/`
- 通过 stdout 注入 Claude 上下文：`"上次会话摘要: ..."`
- 跳过空模板，报告 learned skills 数量

**效果**：Claude 开始新会话自动知道上次做到哪了。

### 2. SessionEnd — 保存会话摘要

**触发时机**：会话关闭时

- 从 stdin 读取 `transcript_path`（Claude Code 提供）
- 解析 JSONL transcript，提取最近 10 条用户消息、使用的工具、修改的文件
- 写入 `<cwd>/.claude/sessions/{日期}-{项目名}-session.tmp`

**效果**：每次会话自动生成摘要，下次可加载。

### 3. PreCompact — 压缩前抢救

**触发时机**：Context 压缩前

- 在 session 文件中追加压缩时间标记
- 通过 stdout 输出提示，让 Claude 把四类关键信息写入文件：
  1. 哪些方法已验证有效
  2. 哪些尝试过但无效
  3. 尚未尝试的方案
  4. 未完成的工作及进度

**效果**：压缩前 Claude 主动把关键决策写入外部文件，压缩丢了也不怕。

### 4. Auto-Learn (Stop Hook) — 自动提取经验

**触发时机**：Claude 每次回复完成后

- 统计用户消息数，少于 15 条则跳过
- 检查今天是否已提示过（防重复，每天最多一次）
- 条件满足时通过 stdout 提示 Claude 提取经验：
  - 项目专属 → `<cwd>/.claude/skills/learned/`
  - 跨项目通用 → `~/.claude/skills/learned/common/`

**效果**：长会话自动提醒积累经验，Claude 判断有无值得记录的内容。

---

## 安装

**前提**：Claude Code CLI v2.1.0+、Node.js

```bash
git clone <this-repo>
cd ecc-memory-lite

# 安装
node install.js

# 预览（不实际执行）
node install.js --dry-run

# 卸载（保留已积累的经验和会话文件）
node install.js --uninstall
```

跨平台支持 Windows、macOS、Linux，只需 Node.js，无需 Bash。

安装脚本会：
1. 复制脚本到 `~/.claude/scripts/memory/`
2. 复制 `/learn`、`/init-lite` 命令到 `~/.claude/commands/`
3. 创建全局目录 `~/.claude/skills/learned/common/` 和 `~/.claude/sessions/`
4. 将 hooks 配置**合并**到已有的 `~/.claude/settings.json`（不覆盖你的其他配置）

卸载时会自动从 `settings.json` 中清理本项目注册的 hooks，同时保留你积累的 learned skills 和 session 文件。

---

## 使用

### 全自动（安装后无需操作）

安装完成后四个 Hook 自动运行，你正常使用 Claude Code 即可：

- 新会话 → 自动加载上次进度
- 对话很长触发压缩 → 自动提醒 Claude 保存关键信息
- 退出会话 → 自动保存摘要
- 15+ 轮对话后 → 自动提醒 Claude 提取经验

### 手动触发（随时可用）

在会话中觉得某个经验值得记录：

```
/learn
```

Claude 会分析当前会话，提取错误解决方案、调试技巧、框架特性、项目约定，保存到正确目录。

### 实际效果示例

**第 1 天（Go 项目）：**
```
你：帮我实现用户注册功能
Claude：（过程中发现 gorm 的坑并解决了）

会话结束时自动发生：
├── session 文件保存了：
│   "注册 API 已完成，下一步做邮箱验证"
└── learn 文件保存了：
    "gorm AutoMigrate 循环外键会死锁，要手动建表"
    → 保存到 <go-project>/.claude/skills/learned/
```

**第 2 天（Go 项目）：**
```
新会话启动 → 自动加载昨天的 session

Claude 知道：注册 API 已完成，下一步是邮箱验证
你：继续昨天的工作
Claude：好的，接下来实现邮箱验证...
```

**第 30 天（Java 项目）：**
```
Go 项目的 gorm 经验不会出现在这里 ← 项目级隔离
但 common/ 里的 API 设计经验仍然生效 ← 全局通用
```

---

## 与原项目 (everything-claude-code) 的区别

| | everything-claude-code | ecc-memory-lite |
|---|---|---|
| 定位 | 全功能插件合集（43 Skills, 31 Commands, 13 Agents） | 只聚焦记忆能力 |
| Learn 自动化 | 实际只输出 stderr 日志，不真正触发 Claude 提取 | 通过 stdout 注入提示，Claude 真正执行提取和保存 |
| 多语言隔离 | 扁平全局目录，无隔离 | 项目级 + 全局 common 双层结构 |
| 复杂度 | 需要理解 43+ 个技能和 31 个命令 | 4 个 Hook + 1 个命令，概念清晰 |
| 依赖 | 包管理器检测、tmux、Prettier 等 | 仅需 Node.js |

---

## 关键概念：四类必须保留的信息

跨会话记忆的核心是保留这四类信息（来自 everything-claude-code 的设计哲学）：

1. **哪些方法已验证有效**（附证据）
2. **哪些尝试过但无效**（附原因）
3. **哪些方法尚未尝试**
4. **哪些工作未完成**

PreCompact Hook 在压缩前会明确提示 Claude 保存这四类信息。这是对抗 context 压缩丢失的关键防线。

---

## 技术细节

### Hook 的 stdout vs stderr

- `console.log()` (stdout) → 注入 Claude 上下文，Claude 能读到并据此行动
- `console.error()` (stderr) → 调试日志，不影响 Claude

这是本项目让 learn 真正自动化的关键：原项目的 evaluate-session.js 只用 `log()`（stderr），所以 Claude 读不到提示。本项目的 auto-learn.js 用 `output()`（stdout），Claude 能读到并主动执行提取。

### 跨平台兼容

所有脚本用 Node.js 编写，通过 `os.homedir()` 和 `path.join()` 处理路径，支持 Windows、macOS、Linux。

### 防重复机制

auto-learn.js 使用标记文件 `.learn-prompted` 记录当天是否已提示过，避免每次 Claude 回复都触发学习提示。

---

## /init-lite — 代替 /init 的精简方案

### 为什么不用 /init

`/init` 的问题是它把**所有能扫到的东西**都塞进 CLAUDE.md：项目结构、依赖列表、代码示例、设计解释……结果动辄 500-700 行。

但 CLAUDE.md 在每次对话的**每一轮**都会被加载。700 行约 3500 tokens，50 轮对话就是 175,000 tokens——几乎吃光整个 context window。更糟的是，这些内容大部分是 Claude 通过读代码就能自己发现的。

### /init-lite 的做法

```
/init-lite
```

它不会生成一个"大而全"的文档，而是：

1. 扫描项目配置文件（package.json、go.mod、pom.xml 等），**只提取**构建/测试命令
2. 生成一个 **< 60 行**的精简骨架
3. 需要人填的地方标 `TODO`（规则、踩坑记录、架构决策）
4. 主动删掉 Claude 能自己发现的内容（文件树、依赖列表、代码示例）

### CLAUDE.md 只该写三类内容

| 该写 | 不该写 |
|------|-------|
| 构建/测试/部署命令 | 项目文件结构（Claude 用 Glob 就能看） |
| 项目特殊规则和约定 | 依赖列表（读 lock 文件就知道） |
| 容易踩的坑 | 代码实现细节（读源码就知道） |
| 非显而易见的术语定义 | 环境变量列表（读 .env.example） |
| | 版本历史 / changelog |

### 写 CLAUDE.md 的三问检验

对每一行内容问：
1. **Claude 读代码能自己发现吗？** → 能就删
2. **不写这条 Claude 会犯错吗？** → 不会就删
3. **这条信息每轮对话都需要吗？** → 不需要就删

---

## 致谢

- [everything-claude-code](https://github.com/affaan-m/everything-claude-code) — Anthropic 黑客马拉松冠军项目，本项目的记忆系统设计受其启发
- [Anthropic 黑客马拉松冠军 - Claude Code 配置整理和补充](https://github.com/WakeUp-Jin/Practical-Guide-to-Context-Engineering/blob/main/docs/AI%E5%8D%8F%E4%BD%9C%E7%BC%96%E7%A0%81%E4%B8%8E%E4%B8%8A%E4%B8%8B%E6%96%87%E5%B7%A5%E7%A8%8B/Anthropic%20%E9%BB%91%E5%AE%A2%E9%A9%AC%E6%8B%89%E6%9D%BE%E5%86%A0%E5%86%9B-%20ClaudeCode%E9%85%8D%E7%BD%AE%E6%95%B4%E7%90%86%E5%92%8C%E8%A1%A5%E5%85%85.md) — 对原项目的深度分析文章，帮助理解了 Hook 机制的设计思路

---

## License

MIT
