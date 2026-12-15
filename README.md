# 财讯地球 FinGlobe

面向经济、金融、会计专业学生的**全球财经热点可视化工具**。
采用瑞士国际主义平面设计风格（12 栏网格、常规/粗体两字重、液态玻璃面板），
以真实国界的 2D 平面地图呈现全球财经热点：国家悬停显示名称，热点按经纬度精准落点，
侧边栏按热度排列资讯，每条热点由 AI 自动整理出「事件概述 / 对金融市场的影响 / 相关概念 / 风险提示」，
并每天 07:00 / 14:00 / 19:00 三次自动生成时段简报，周日生成周报。

> 参赛作品 · 学习科研赛道 · 内容仅供学习参考，不构成投资建议。

---

## 一、快速开始（无需安装任何东西）

1. **双击 `index.html`** 即可打开（所有资源已本地化，离线可用）。
2. 或启动本地服务预览：`powershell -ExecutionPolicy Bypass -File serve.ps1`，访问 `http://localhost:8099/`。
3. 也可把整个目录发布到 GitHub Pages，`index.html` 即站点首页。

## 二、功能说明

| 区域 | 功能 |
|---|---|
| 2D 世界地图 | 基于 Natural Earth 1:50m 真实国界（241 个国家）与 d3-geo 等距圆柱投影；鼠标悬停国家显示中英文名，主要金融市场国界加深；标注纽约、伦敦、法兰克福、东京、上海、香港、新加坡等 13 个金融中心；热点按经纬度精准落点，红/橙/蓝三色区分热度（红=火热·极热，橙=升温，蓝=关注·平静），单点白描边、无光晕脏边 |
| 市场行情卡片 | 底部实时展示 11 个全球核心指数（上证/深成/创业板/沪深300/科创50/恒生/纳指/道指/标普/日经/DAX），涨跌随行情着色，每次流水线运行自动刷新 |
| 悬停热点 | 弹出信息窗：热度、分类、地区、来源与简介 |
| 点击热点 | 以径向扩散动画打开 AI 整理详情面板 |
| 侧边栏 | 热度降序排行榜；分类筛选（宏观/股市/公司/国际/大宗/汇率）；关键词搜索；点击条目在图中高亮对应热点；支持收起 / 展开 |
| 报告页 | 「今日报告」按钮进入：三份时段简报 + 本周周报 |

> 地图数据由 `pipeline/build_map_assets.py` 生成：从 Natural Earth 1:50m TopoJSON 提取 241 国边界（`js/world_topo.js`），并从 world-countries 生成中文国名对照（`js/country_names.js`）；d3-geo、d3-array 与 topojson-client 均已本地化到 `lib/`，离线可用。
> 页面底部已标注资讯来源与免责声明：内容由 AI 整理，仅供学习、科研使用，不构成投资建议。

## 三、每日自动更新机制

每天三次流水线，**每次只调用一次 DeepSeek API**，网页访问者零 API 消耗：

| 运行时间 | 抓取窗口 | 内容 |
|---|---|---|
| 07:00 | 昨日 19:00 ~ 今日 07:00 | 隔夜美股、外盘、早间政策 |
| 14:00 | 07:00 ~ 14:00 | 上午盘、盘中热点 |
| 19:00 | 14:00 ~ 19:00 | A 股收盘、盘后公告 |
| 周日 19:05 | 本周汇总 | 周报 |

每次运行：抓取 → 批量 AI 整理（事件分析 + 时段简报）→ 与旧数据**合并去重** →
旧热点**热度按时间衰减** → **重新排名并刷新颜色等级** → 写出 `data/news.js` 与 `data/reports.js`。

## 四、数据管道使用（需要 Python 3.9+ 与 DeepSeek API Key）

```powershell
# 1. 安装依赖（akshare 依赖较重，若只想用新浪源可注释掉 requirements.txt 中 akshare 一行）
pip install -r pipeline/requirements.txt

# 2. 设置 API Key（https://platform.deepseek.com 申请，费用极低）
setx DEEPSEEK_API_KEY "sk-xxxx"
setx DEEPSEEK_MODEL "deepseek-flash"   # 省钱；质量优先用 deepseek-chat

# 3. 手动运行一次（无网络联调用 --demo，不调 API 用 --skip-ai）
python pipeline/run_daily.py --window evening
python pipeline/run_daily.py --demo --skip-ai   # 全离线联调

# 4. 生成周报
python pipeline/run_daily.py --weekly
```

**定时运行（二选一）**

- 本机 Windows 计划任务：管理员运行 `scheduler\install_tasks.bat`（07:00 / 14:00 / 19:00 / 周日 19:05）。
- GitHub Actions：推送仓库后，在 Settings → Secrets 添加 `DEEPSEEK_API_KEY`，`.github/workflows/update.yml` 自动每天运行三次并提交数据（无需开机）。

## 五、热度算法（可解释）

```
热度 = 来源权重(新华社/财联社>东财>新浪)
      + 标题情绪词加成(暴涨/历史新高/突发…)
      + 热门个股加成(命中东财热股榜前20)
      + 跨平台话题关注度(同一话题每多一个平台报道 +10)
时间衰减：每次流水线运行后，旧热点热度 × 0.82，直至跌出榜单被归档。
颜色等级：≥88 极热(红) / ≥70 火热(红) / ≥50 升温(橙) / ≥30 关注(蓝) / 其余 平静(蓝)
```

「跨平台话题关注度」：抓取结果先按标题相似度聚类，同一话题被财联社、东方财富、新浪等多个媒体与专业财经渠道同时报道时，视为话题关注度更高，热度相应加成——这就是"各大新闻媒体平台和专业财经资讯渠道的话题关注度"的落地实现。如需进一步引入互动量（评论数/阅读量），在 `fetch_news.py` 的 `score_heat()` 中扩展数据源即可。

## 六、云端自动更新（电脑关机也能更新）

本地双击打开的网页读的是本地文件，电脑关机后无法自己更新。要让网页**随时最新**：

1. 把项目推到 GitHub 仓库（免费）；
2. 仓库 Settings → Secrets 添加 `DEEPSEEK_API_KEY`；
3. 仓库 Settings → Pages 开启 `main` 分支部署，得到公网网址；
4. 已配置好的 `.github/workflows/update.yml` 会在 GitHub 云端每天 07:00 / 14:00 / 19:00 自动运行三次流水线并提交数据——**与你的电脑开关机完全无关**，访问者打开网址始终是最新数据。

（本地文件想同步最新数据时，`git pull` 一下即可。）

## 六、目录结构

```
finglobe/
├── index.html            # 主页：2D 国界地图 + 热点榜 + 详情面板
├── report.html           # 报告页：时段简报 + 周报
├── css/style.css         # 样式（瑞士风格 · 液态玻璃 · 12 栏网格）
├── js/
│   ├── map2d.js          # 2D 地图引擎（d3-geo 投影 / 国界 / 热点 / 自适应尺寸）
│   ├── app.js            # 主页交互逻辑（筛选 / 搜索 / 详情 / 右栏收起）
│   ├── world_topo.js     # 世界国界数据（Natural Earth 1:50m，自动生成）
│   ├── country_names.js  # 中文国名对照（自动生成）
│   └── report.js         # 报告页渲染（Markdown 轻渲染）
├── lib/                  # 本地化 d3-geo / d3-array / topojson-client
├── data/
│   ├── news.js           # 热点数据（流水线自动更新）
│   ├── reports.js        # 报告数据（流水线自动更新）
│   ├── market.js         # 行情数据（流水线自动更新）
│   └── archive/          # 被挤出榜单的旧热点归档（周报素材）
├── pipeline/             # Python 数据管道
│   ├── config.py         # 配置：API/时段/衰减/阈值
│   ├── fetch_news.py     # 抓取（akshare 财联社/东财 + 新浪）与打分
│   ├── ai_summarize.py   # DeepSeek 批量整理（一次调用）
│   ├── merge_update.py   # 合并去重/衰减/重排名/写前端文件
│   ├── weekly_report.py  # 周日周报
│   ├── quotes.py         # 市场指数行情（东财公开接口，失败自动保留旧数据）
│   ├── build_map_assets.py    # 生成国界与中文国名数据（一次性）
│   └── run_daily.py      # 总入口（自动判断时段）
├── scheduler/            # Windows 定时任务
├── .github/workflows/    # GitHub Actions 每日自动更新
└── serve.ps1             # 本地静态服务器（测试用）
```

## 七、合规与注意

- 爬虫仅用于学习科研，控制抓取频率，页面注明资讯来源；
- AI 生成内容仅供学习参考，不构成投资建议；
- API Key 只保存在本机/Secrets 环境变量中，**绝不写入前端代码**。
