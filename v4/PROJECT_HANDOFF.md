# FinGlobe 财讯地球 —— 项目交接文档（AgentTeam 专用）

> 本文件供 TRAE AgentTeam 中的智能体接手项目时阅读。包含项目全貌、当前状态、技术决策、视觉规范与常用命令。
> 项目路径（本机）：`C:\Users\31272\Documents\Trae-CN\temp_20261213_01\finglobe`
> 最后更新：2026-12-14
>
> **版本状态（2026-12-15）**：本文档主体描述的是已归档的 3D 地球版本，仅作历史记录。
> 当前线上版本为「瑞士国际主义 · 2D 真实国界地图」重构版（见 README）；3D 相关代码与数据已从仓库移除，旧版完整快照保存在本机 `finglobe_v1_swiss_20261215`。

---

## 1. 项目一句话定位

面向经济、金融、会计专业学生的**全球财经热点 3D 可视化工具**（TRAE 全国大学生创造力大赛 · 学习科研赛道参赛作品）。
3D 点状地球展示全球财经热点地区，侧边栏按热度排行，每条热点含 AI 整理的「事件概述/对金融市场的影响/相关概念/风险提示」，每天 07:00/14:00/19:00 三次自动生成时段简报，周日生成周报。

## 2. 当前状态（全部已完成并浏览器实测通过）

- 主页面：3D 点状地球（悬停大洲放大、热点悬停信息窗、点击详情面板）、热度侧边栏（分类筛选/搜索/联动）、市场行情卡片（12 个指数）、来源与免责声明
- 报告页：三份时段简报 + 周报（Markdown 轻渲染、标签切换）
- 数据管道：抓取 → 热度打分（含跨平台话题关注度）→ DeepSeek 批量整理 → 合并去重/时间衰减/重排名 → 写出前端数据文件；行情双源抓取（东财+新浪，失败兜底）；周报；Windows 定时任务 + GitHub Actions 双方案
- 本机环境：Python 3.12 已装（winget），`requests`、`pillow` 已装；**akshare 未装**（依赖重，安装见下）；DeepSeek API Key **尚未配置**；GitHub 仓库 **尚未创建**

## 3. 技术栈

- 前端：纯静态 HTML/CSS/JS（无框架），Three.js r128 + OrbitControls r128（本地化于 lib/），双击 index.html 即开（数据以 `window.*` 全局变量注入，规避 file:// 的 fetch 限制）
- 管道：Python 3.9+，requests + akshare（可选），DeepSeek API（openai 兼容 /chat/completions）
- 部署：GitHub Pages + GitHub Actions（已写好 workflow，未启用）

## 4. 目录结构与文件职责

```
finglobe/
├── index.html            # 主页：3D 地球 + 热点榜 + 行情卡片 + 详情面板 + 免责声明
├── report.html           # 报告页：时段简报 + 周报
├── serve.ps1             # 本地静态服务器：powershell -ExecutionPolicy Bypass -File serve.ps1 → http://localhost:8099/
├── README.md             # 面向用户的说明文档
├── css/style.css         # 全站样式（TRAE 黑白绿 + 热点红橙蓝）
├── js/
│   ├── globe.js          # Three.js 地球引擎 v3（核心）：点阵大陆/大洲悬停放大/单点热点/拾取/飞行/有限摆动自转/视口偏移
│   ├── land_continents.js# 大陆点阵数据（自动生成，勿手改）：window.LAND_CONTINENTS = {groups:[[[lat,lng]...]...]}
│   ├── app.js            # 主页逻辑：列表/筛选/搜索/信息窗/详情面板/行情卡片/悬停联动
│   └── report.js         # 报告页 Markdown 轻渲染 + 标签切换
├── lib/                  # three.min.js (r128 UMD) + OrbitControls.js (examples/js UMD)
├── data/                 # ★ 前端数据（流水线自动更新；示例数据已内置）
│   ├── news.js           # window.NEWS_DATA：热点（含 analysis 字段）
│   ├── reports.js        # window.REPORTS_DATA：简报/周报
│   ├── market.js         # window.MARKET_DATA：指数行情（当前为真实周五收盘数据）
│   ├── earth_water.png   # 海陆掩膜源图（白=海、黑=陆，无云，1600x800）
│   └── archive/          # 被挤出榜单的旧热点归档（周报素材）
├── pipeline/
│   ├── config.py         # 配置：路径/API/三时段窗口/衰减系数0.82/热度阈值[88,70,50,30]
│   ├── fetch_news.py     # 抓取（财联社/东财 via akshare + 新浪 feed 免鉴权）→ 跨平台话题聚类 → 热度打分
│   ├── ai_summarize.py   # DeepSeek 一次批量调用：事件分析 + 时段简报（JSON 模式，3 次重试，模板兜底）
│   ├── merge_update.py   # 合并去重(difflib>0.62)/时间衰减/重排名/写 news.js+json、reports.js+json/归档
│   ├── quotes.py         # 行情双源（东财 ulist.np → 新浪 hq.sinajs 兜底 → 再兜底演示数据，绝不写空）
│   ├── weekly_report.py  # 周日周报（汇总 7 天归档+热点+简报，1 次 API 调用）
│   ├── run_daily.py      # 总入口：python run_daily.py [--window morning|midday|evening] [--demo] [--skip-ai] [--weekly]
│   ├── generate_land_dots.py # 大陆点阵生成器：掩膜采样→去噪斑→填≤3格小湖(保留地中海/红海/里海/黑海/五大湖)→连通聚类
│   ├── requirements.txt  # requests + akshare（注释说明 akshare 可选）
│   └── .env.example      # DEEPSEEK_API_KEY / DEEPSEEK_MODEL 模板
├── scheduler/
│   ├── install_tasks.bat # 管理员运行：注册 07:00/14:00/19:00/周日19:05 计划任务
│   └── run_pipeline.bat  # 计划任务入口
└── .github/workflows/update.yml # GitHub Actions：UTC 23:00/06:00/11:00(=北京 07/14/19 点) + 周日周报，自动提交 data/
```

## 5. 数据 schema（前端契约，改动需同步前端与管道）

```jsonc
// news.js → window.NEWS_DATA
{ "updated_at": "ISO", "last_window": "2026-12-13 14:00~19:00",
  "items": [{ "id": "evt_...", "title", "source", "platforms": 3, "published_at", "window",
              "is_new": true, "category": "宏观|股市|公司|国际|大宗|汇率", "heat": 97,
              "heat_level": 4,           // 0~4
              "region": {"name","country","lat","lng"},
              "brief": "...",
              "analysis": {"summary","impact","concepts":[],"risk"} }] }

// reports.js → window.REPORTS_DATA
{ "reports": [{ "id","type":"session|weekly","title","window","generated_at","markdown": ["行数组"] }] }

// market.js → window.MARKET_DATA
{ "updated_at", "quotes": [{"code","name","price","change_pct","change"}] }
```

## 6. 热度算法（可解释，README 已写）

热度 = 来源权重(新华社/财联社>东财>新浪) + 标题情绪词加成 + 东财热股榜加成 + **跨平台话题关注度（同一话题每多一个平台报道 +10，difflib 聚类）**；每次运行旧热点 ×0.82 时间衰减；等级 ≥88 极热 / ≥70 火热 / ≥50 升温 / ≥30 关注 / 其余平静。

## 7. ★ 视觉设计规范（用户多次迭代敲定，接手后不要再改回）

- 整体：**TRAE 黑白绿**——近黑背景 #0a0a0a、白字、TRAE 绿 #0FDC78 强调；UI 借鉴 TRAE 简洁风格
- 地球：**点状抽象风**——墨黑微透球体(opacity 0.85) + 高密度绿色大陆点阵(约1.7万点，掩膜精确采样) + 极细绿色经纬网格；**无装饰环**；**北半球倾向观众**(rotation.x=+0.3)，自转是 ±24° 有限摆动（全周自转会周期性露出南极洲，用户明确否定）
- 大陆：按连通区域分组（4~6 组），**悬停大洲 → 该组点阵放大 15% + 暂停摆动**
- 热点：**贴球面的单个柔边点**（Points + 世界尺寸 sizeAttenuation），**红/橙/蓝三色**（红=极热·火热，橙=升温，蓝=关注·平静），点径随热度增大，高热度呼吸动画
- 内海/大湖（地中海、红海、里海、黑海、五大湖等）**必须保留为水域缺口**——曾经被"填平"，用户明确要求恢复真实地理
- 行情涨跌：涨=绿、跌=灰（配合黑白绿基调，不用国内红涨绿跌惯例）
- 免责声明：主页底部固定两行小字（来源 + 仅供学习科研使用，不构成投资建议）

## 8. 常用命令（AgentTeam 接手可直接用）

```powershell
# 预览
powershell -ExecutionPolicy Bypass -File finglobe\serve.ps1     # http://localhost:8099/

# 流水线测试（离线，不调 API）
python finglobe\pipeline\run_daily.py --demo --skip-ai

# 真实运行（先配 key）
setx DEEPSEEK_API_KEY "sk-xxxx"
setx DEEPSEEK_MODEL "deepseek-flash"      # 省钱；质量优先 deepseek-chat
python finglobe\pipeline\run_daily.py --window evening

# 行情单独刷新 / 周报
python finglobe\pipeline\quotes.py
python finglobe\pipeline\run_daily.py --weekly

# 大陆点阵重新生成（改步长可调密度，默认 5）
python finglobe\pipeline\generate_land_dots.py 5

# 安装 akshare（启用财联社/东财/热股榜数据源，依赖较重）
pip install akshare
```

## 9. 待办 / 建议的下一步（按优先级）

1. **配置 DeepSeek API Key** 并真实跑一轮 `run_daily.py --window evening` 验证 AI 整理链路
2. **创建 GitHub 仓库 + Pages + Secrets**，启用 `.github/workflows/update.yml`（实现电脑关机也能自动更新，公网可访问）
3. （可选）akshare 安装后测试财联社/东财/热股榜源
4. （可选）手机端侧边栏抽屉已做，可再测窄屏细节
5. （可选）热度算法扩展互动量维度（评论/阅读数）

## 10. 已知注意点 / 踩坑记录

- **canvas 交互无法用自动化测试**：Three.js 射线拾取需要真实鼠标事件，browser 自动化 dispatchEvent 无效。验证大洲放大/信息窗需人工，或只做代码复核 + 截图比对
- **东财行情接口对高频请求限频**（本机实测被封过）：quotes.py 已做双源兜底（新浪 hq.sinajs 需 Referer: finance.sina.com.cn，GBK 编码）
- **数据文件加载顺序**：index.html 必须按 lib → land_continents → news → market → globe → app 顺序引入
- **file:// 协议限制**：数据用 `window.*` 全局变量注入而非 fetch，改数据加载方式前先确认双击打开仍可用
- **地球视口偏移**：宽屏（>1000px）时 camera.setViewOffset 把地球居中到侧边栏(392px)左侧区域；pick/projectToScreen 都依赖 viewRegion，改布局需同步
- **管道幂等**：同一窗口重跑会去重合并（标题相似度>0.62 视为同一事件），不会产生重复条目
- 周报生成在周日 19:05（GitHub Actions cron `5 11 * * 0` = UTC 周日 11:05）
