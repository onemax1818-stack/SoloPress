<div align="center">

# SoloPress · 独印

**Local-first AI Studio & Analytics Workbench for Solo Creators**  
**面向独立创作者的本地优先 AI 内容与数据工作台**

[![License: MIT](https://img.shields.io/badge/License-MIT-111827.svg?style=flat-square)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.9+-111827.svg?style=flat-square)](https://www.python.org/)
[![Local-First](https://img.shields.io/badge/Architecture-Local--First%20SQLite-d95d39.svg?style=flat-square)](#architecture)

</div>

---

## 为什么做 SoloPress · 独印？

市面上大多数矩阵运营工具要么是重型多容器 SaaS，要么只管“批量铺量”，很少真正帮创作者解决 **“上一篇为什么没跑起来 → 下一篇该改哪个变量”** 的核心问题。

**SoloPress · 独印** 坚持 **Local-First（本地优先）** 路线：零 Docker、单机 Python + SQLite 即可启动，所有账号会话、真实作品数据、复盘记录和草稿 100% 留在你自己的电脑里。

- **国内 + 海外 14 大平台自由选配**：
  - **国内**：抖音 · 小红书 · 微信视频号 · B 站 · 快手 · 公众号 · 知乎 · 今日头条
  - **海外**：YouTube · TikTok · X (Twitter) · Instagram · Threads · LinkedIn（在账号登录选择界面按需一键接入，支持同平台多账号）
- **克制、清爽的工作台界面**：白底 + 墨黑 + 暖陶红，按「看数据 → 找爆款 → 写/改稿 → 制图 → 发稿」自然流转

---

## 核心功能 / Key Features

### 1. 数据展板 & 深度复盘（Analytics & P75 Baseline）
- **单账号冷静概览**：按渠道胶囊一键切换账号，展示核心体量（总粉丝 / 7 日净增 / 累计播放）、6 列平台自适应数据概况（小红书曝光/观看/CTR/停留/赞藏；抖音播放/5s 完播/2s 跳出/赞评藏转）与全宽流量趋势图。
- **P75 基线与红灯诊断**：自动计算当前账号 P75 基线与时段中位数，标出 CTR / 完播 / 跳出异常红灯，并支持「单变量实验」追踪。
- **多通道数据同步**：支持隔离 Chrome 持久会话静默同步、官方 `douyin-open-cli` 接入、B 站 / YouTube OAuth 同步，以及 CSV / TSV 表格批量导入。

### 2. 低粉爆款雷达 & 跨平台爆款选题（Viral Ratio Radar & Monid Cover Wall）
- **跨平台免费扒爆款 & 一键出 10 个选题（Monid / `freeapi.so`）**：零本地爬虫部署，YouTube / TikTok / Reddit 每日 200 次免费抓取高播视频、开头字幕与高赞热评，可选低价按次抓取 X / 小红书 / 抖音；直观呈现「封面墙 + 热评痛点 + 调用账单」，一键蒸馏 10 个带数据出处的选题并直接送进创作台开写（灵感参考开源项目 [viral-topic-distill](https://github.com/lonely-dance-lab/viral-topic-distill)）。
- **低粉爆款赞粉比雷达**：自动发现「低粉高赞」的跨圈爆款样本，按爆款倍率排序；也支持接入本机 MediaCrawler 或配套 Chrome 扩展一键收录对标博主。

### 3. 三步极简创作台 & AI 改写质检（Creator Studio & Rewrite Canvas）
- **创作台 V2**：选题定稿 → 封面与本地素材预览 → 平台分发，减少界面干扰。
- **AI 改写与质检画布**：左右对照原稿与改写稿，围绕目标账号人设、历史基线与单变量实验自动润色质检。
- **多模型通道自动路由**：支持标准 OpenAI 兼容 API（含 Gemini / DeepSeek / OpenAI）、本机 Codex 订阅桥接与官方 Gemini CLI 桥接。

### 4. 小红书 3:4 套图工坊（3:4 Card Deck Studio）
- 内置 5 套高点击视觉主题，纯本机 `1080×1440` Canvas 高清渲染。
- 支持 AI 一键正文拆页、末页 `1/2/3` 互动投票卡、ZIP 批量打包导出，以及一键设为手机端预览封面。

### 5. 安全半自动发稿（Safe Publish Workflow）
- **抖音官方 CLI 原生投稿**：上传前核验本地视频/封面并展示二次确认单。
- **Chrome 同步助手侧边栏（`chrome-extension/`）**：支持国内与海外主流平台一稿多发进队列、账号窗口锁定防发错号，切到平台发布页一键填入标题正文（不模拟自动点击最终发布，降低风控风险）。

---

## 快速开始 / Quick Start

### 环境要求
- **Python 3.9+**（仅使用标准库，无需繁重后端依赖）
- **Node.js 18+**（可选，用于浏览器无头数据同步脚本 `account_sync.mjs`）
- **Google Chrome**（可选，用于独立账号会话与配套侧边栏扩展）

### 启动工作台

```bash
git clone https://github.com/onemax1818-stack/SoloPress.git
cd SoloPress

# 方式一：直接启动（默认监听 http://localhost:4190）
python3 -B sync_server.py --port 4190

# 方式二：使用一键启动脚本
bash start-all.sh
```

启动后在浏览器打开：`http://localhost:4190/offline-preview.html`

> **数据存储位置**：默认保存在项目同级数据目录的 `studio.sqlite3` 中（可通过环境变量 `SOLOPRESS_DATA_DIR` 自定义），与源码完全分离。

### 安装配套 Chrome 侧边栏扩展（可选）
1. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择本仓库内的 `chrome-extension/` 目录。
3. 将 **SoloPress · 独印 同步助手** 固定到工具栏即可配合工作台使用。

---

## 目录结构 / Architecture

```text
SoloPress/
├── offline-preview.html      # 前端单页外壳与基础视图
├── pianshang-matrix.js       # 数据展板 V2、账号矩阵、对标雷达与设置中心
├── pianshang-studio-v2.js    # 三步极简创作台
├── pianshang-studio-next.js  # 低粉爆款雷达 & AI 改写质检画布
├── pianshang-topic-radar.js  # Monid 跨平台封面墙 & 一键出 10 个选题
├── pianshang-cards.js        # 小红书 3:4 套图工坊（Canvas 批量导出）
├── pianshang-douyin-cli.js   # 抖音官方 CLI 前端交互面板
├── pianshang-matrix.css      # 统一设计系统样式表
├── sync_server.py            # 本机 HTTP 服务与 API 路由（默认 :4190）
├── studio_store.py           # SQLite 数据层、P75 基线与复盘统计引擎
├── learning_engine.py        # 多模型路由、爆款拆解与 AI 改写引擎
├── monid_topic_engine.py     # Monid 跨平台免费抓取与选题蒸馏引擎
├── browser_profiles.py       # 多账号独立 Chrome Profile 管理
├── account_sync.mjs          # 创作者后台只读同步脚本
├── douyin_cli_bridge.py      # 抖音开放平台 CLI 桥接层
├── codex_subscription.py     # 本机 Codex 桥接
├── gemini_cli_bridge.py      # 官方 Gemini CLI 桥接
├── mediacrawler_manager.py   # MediaCrawler 本机采集桥接
├── chrome-extension/         # Chrome 侧边栏同步助手（Manifest V3）
├── start-all.sh              # 一键启动脚本
└── launch-gui.sh             # macOS 桌面快捷启动脚本
```

---

## 隐私与安全声明 / Privacy & Local-First

- 服务默认仅绑定本机 `127.0.0.1` / `localhost`，不向任何第三方中继服务器上报你的账号数据或草稿。
- 平台 OAuth 凭证、数据库文件、个人草稿与浏览器会话目录均已通过 `.gitignore` 严格隔离，请勿将本地数据目录提交至公开仓库。

---

## License

[MIT License](LICENSE)
