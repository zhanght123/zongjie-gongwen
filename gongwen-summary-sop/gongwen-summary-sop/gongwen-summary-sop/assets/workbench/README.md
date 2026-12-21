# 本地公文写作工作台

总结类公文人机协同写作的可运行本地 Web 应用。八步工作台、素材库、档案库、模板库、API 设置、Markdown→公文格式 DOCX、SQLite 归档与复用。

## 环境

- Node.js 22.5+（使用内置 `node:sqlite`，需要 `--experimental-sqlite` 标志）
- 依赖：`express`、`docx`（安装见下）

## 安装

在本目录执行：

```bash
npm install --no-audit --no-fund
```

## 启动

直接启动（推荐）：

```bash
node --experimental-sqlite server.js
```

默认监听 `http://127.0.0.1:4173`，浏览器打开即可使用。数据保存在本目录 `data.db`，导出文件在 `exports/`。

## 使用要点

1. 打开后在"API 设置"填写兼容 OpenAI `/chat/completions` 协议的供应商：Base URL、API Key、模型名，并设为默认。支持 OpenAI、DeepSeek、通义、Kimi 及自定义兼容接口。
2. 在工作台按 Step 0→7 操作；每步的"AI 协助"按钮使用内置提示词自动带上已填字段与纳入池素材。
3. Step 5 用 Markdown 写作（`#` 总标题、`##` 一级标题、`###` 二级标题、`####` 三级标题、`-` 列表、`**加粗**`），点"导出 DOCX"生成带公文格式的 Word。导出格式遵循 `../../references/format-spec.md`：页边距 3.7/3.5/2.8/2.6 cm、固定 28 磅行距、宋体四号奇偶页外侧页码 `- 1 -`、西文 Times New Roman。
4. 归档文档可设为模板，素材可复用为下一篇的起点。

## 故障提示

- **进程异常退出**：本机内存紧张时，Node 内置 `fetch`（undici）实例化 WASM 会失败并崩掉进程。本应用已将服务端 LLM 代理改为 Node 原生 `http/https` 请求并加异常兜底；如仍遇退出，直接重新执行启动命令即可。
- **禁止脚本内启动 node**：部分受限环境（KYSEC）不允许在 shell 脚本内启动 node，会报"权限不够"。此时直接执行上面的 `node --experimental-sqlite server.js`，不要通过 shell 脚本转调。
- **初始供应商**：首次启动会写入 5 个供应商预设，默认选中 DeepSeek 但无 Key；需自行填写。

## 安全

API Key 仅保存在本机 `data.db`，不会外传。请勿把 `data.db` 随应用分发。
