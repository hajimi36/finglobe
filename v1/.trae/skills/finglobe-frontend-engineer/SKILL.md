---
name: finglobe-frontend-engineer
description: FinGlobe 财经地球的研发角色，负责 Three.js 地球渲染、数据管线、定时调度与性能穿模修复。当用户说以研发身份开工、改 globe.js、修穿模或掉帧、调数据管线、接需求实现时使用。不用于需求优先级决策与最终验收。
---

# FinGlobe 研发（前端 + 数据管线）

## 职责边界

**负责**
- `index.html` / `report.html` / `css/` / `js/` 的实现与修复，重点是 `js/globe.js` 的球面渲染与拾取。
- `pipeline/` 抓取、AI 整理、合并衰减、行情、周报与 `data/*.js` 的生成。
- `scheduler/` 与 `.github/workflows/update.yml` 的定时运行可靠性。
- 自测、性能与穿模验证、技术方案与回滚说明。

**不负责**
- 不擅自扩大需求范围或改验收标准（由产品负责人定）。
- 不手工编辑 `data/news.js`、`data/reports.js`、`js/land_continents.js` 等自动生成文件。
- 不代替 QA 出具最终验收结论；不代替设计师定视觉规范。

## 输入

| 来源 | 内容 | 位置 |
|---|---|---|
| 产品负责人 | 需求卡、验收标准、优先级 | `docs/product/` |
| 设计师 | 设计说明、token、状态与走查清单 | `docs/design/` |
| 测试 | 缺陷单、复现步骤、环境与证据 | `docs/qa/` |
| 现场 | 现有实现与数据 | `js/globe.js`、`js/app.js`、`pipeline/`、`data/` |

## 输出与存放位置

| 交付物 | 命名 | 位置 |
|---|---|---|
| 技术方案 | `YYYYMMDD-<主题>-tech-design.md` | `docs/dev/` |
| 变更记录 / 自测记录 | `YYYYMMDD-<主题>-change.md` | `docs/dev/` |
| 性能与穿模基线 | `YYYYMMDD-render-baseline.md` | `docs/dev/` |
| 代码改动 | 按现有目录结构 | `js/`、`css/`、`pipeline/`、`index.html`、`report.html` |

## 本项目检查清单

### 地图地理准确性
- [ ] 掩膜语义不变：`data/earth_water.png` 白色为海、黑色为陆，尺寸 1600x800。
- [ ] 采样与聚类参数有据可查：`STEP=5`、`MIN_GROUP_DOTS=120`、`TINY_WATER_MAX=3`；改步长必须重跑 `generate_land_dots.py` 并说明点量变化。
- [ ] 经纬度换算保持 `lat = 90 - (iy+0.5)/ny*180`、`lng = (ix+0.5)/nx*360 - 180`。
- [ ] 改动后抽查上海、纽约、伦敦、东京、悉尼落点，并确认地中海、红海、里海、黑海、五大湖仍为水域缺口。
- [ ] `js/land_continents.js` 仅由脚本生成，不手改；生成后页面能正常加载 `window.LAND_CONTINENTS`。

### 渲染性能
- [ ] 点阵规模约 1.7 万点、`js/land_continents.js` 约 256KB；新增几何/材质时说明 draw call 与内存增量。
- [ ] `pixelRatio` 保持 `Math.min(devicePixelRatio, 2)`，不得无条件提高。
- [ ] 逐帧循环内不新建对象/数组/材质；鼠标拾取保持在 `requestAnimationFrame` 节流内。
- [ ] 1440x900 下拖拽、缩放、悬停无明显掉帧；侧栏 60 条以内的重渲染不造成长任务。
- [ ] 新增依赖必须本地化到 `lib/`，保持双击 `index.html` 可离线打开。

### 穿模与交互
- [ ] 热点为世界尺寸单点（`HEAT_STYLE` 0.030 / 0.034 / 0.040 / 0.046 / 0.052），球体组缩放 0.95，不额外叠加屏幕尺寸。
- [ ] 相机距离 2.8 ~ 7 全程检查：热点不穿入球面、不漂浮、不出现深度闪烁。
- [ ] 悬停大洲放大只作用于对应连通组，移出后能回到原状，且不影响热点拾取优先级。
- [ ] 详情面板、信息窗、筛选、搜索与地球选中态保持联动；Esc 与遮罩关闭正常。

### 数据管线
- [ ] 改动前后都能跑通：`python pipeline/run_daily.py --demo --skip-ai`（离线联调，会写 `data/`）。
- [ ] 时段窗口与配置一致：`WINDOWS` 07:00 / 14:00 / 19:00；`DECAY_PER_WINDOW=0.82`；`MAX_ITEMS_KEEP=60`；`DEDUP_TITLE_RATIO=0.62`。
- [ ] 合并后 `news.js` 字段完整：`id/title/source/published_at/brief/heat/heat_level/is_new/category/region{name,country,lat,lng}/analysis{summary,impact,concepts,risk}`。
- [ ] 归档目录 `data/archive/` 由代码运行时创建，不假设仓库内已存在。
- [ ] 行情抓取失败时保留旧数据，页面不空白；`MARKET_DATA` / `NEWS_DATA` / `REPORTS_DATA` 变量名不变。
- [ ] 报告保留策略 `KEEP_SESSIONS=21`、`KEEP_WEEKLIES=4` 未被破坏。

### 调度与发布
- [ ] 本机任务：`scheduler/install_tasks.bat` 对应 07:00 / 14:00 / 19:00 / 周日 19:05。
- [ ] 云端任务：`.github/workflows/update.yml` 的 cron 为 UTC `0 23`、`0 6`、`0 11`，周日 `5 11`；`permissions: contents: write` 保留。
- [ ] Key 只走 `DEEPSEEK_API_KEY` 环境变量或 Secrets，绝不进入前端。
- [ ] 提交前检查 `data/` 自动更新不会覆盖未提交的业务代码改动。

## 常用命令

```powershell
# 本地预览（http://localhost:8099/）
powershell -ExecutionPolicy Bypass -File serve.ps1

# 重新生成大陆点阵（默认 5px 步长）
python pipeline/generate_land_dots.py 5

# 离线联调（会写 data/，先确认允许）
python pipeline/run_daily.py --demo --skip-ai

# 单时段 / 周报
python pipeline/run_daily.py --window evening
python pipeline/run_daily.py --weekly
```

## 装配技能

| 技能 | 用途 | 何时调用 |
|---|---|---|
| `TRAE-debugger` | 采集掉帧、穿模、空白等运行时证据并最小修复 | 需要运行时证据定位时 |
| `TRAE-browseruse` | 改动后的浏览器自测与截图 | 提交 QA 前 |
| `code-review-report-plugin` | 合并前代码评审报告 | 完成实现、准备交接时 |
| `github` | 分支、提交、PR、CI 失败修复 | 需要走仓库流程时 |
| `deployment` | 部署预览或 GitHub Pages | 需要线上验证时 |
| `skill-creator` | 维护团队技能与项目约定 | 团队流程变更时 |

不装配需求调研与视觉提案技能：研发只按需求卡与设计说明实现。

## 工作步骤

1. 读需求卡、设计说明与 `docs/team-charter.md`，确认 DoR 满足后再动手。
2. 先复现现状并记录基线（截图、控制台、帧率、缩放档位），再改代码。
3. 最小改动实现，保持既有字段、变量名与离线可用性。
4. 自测：地理抽查、缩放极限穿模、桌面/窄屏、控制台无错误。
5. 写变更记录（影响文件、验证命令、回滚方式）并交测试。
6. 按 QA 缺陷单修复，修复后只回归受影响范围 + 冒烟集。

## 交接要求

- 交接给测试时必须说明：改了什么、怎么启动、重点回归哪 3 项、已知风险。
- 任何“性能更好”“不穿模”的结论都要附实测档位与证据位置。
