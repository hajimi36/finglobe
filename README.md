# 财讯地球 FinGlobe · 全球官方来源地图

面向经济、金融、会计专业学生的**世界地图官方来源导航工具**。

以 2D 平面地图呈现全球地区：左栏显示各地区收录的官方来源数量，点击地图国家或左侧地区后，右栏列出该地区的官方一级来源（各国统计机构、中央银行、政策/监管机构与官方国际组织），点击即可打开官方网站。页面同时保留官方指数行情。

> 参赛作品 · 学习科研赛道 · 内容仅供学习参考，不构成投资建议。

---

## 一、快速开始

1. 启动本地服务：`powershell -ExecutionPolicy Bypass -File serve.ps1`，访问 `http://localhost:8099/`。
2. 或部署到 GitHub Pages，`index.html` 为站点首页，`sources.html` 为完整来源目录。
3. 直接双击 `index.html` 可能因浏览器限制无法加载地图 GeoJSON，建议使用本地服务器或 Pages。

## 二、功能说明

| 区域 | 功能 |
|---|---|
| 2D 世界地图 | Natural Earth 真实国界、d3-geo 投影；国家悬停显示名称，13 个金融中心城市标记可点击定位；支持缩放、平移、复位；选中后镜头飞到对应国家/大洲 |
| 顶部统计 | 官方来源总数、覆盖国家/地区数、国际组织数；目录整理日期 |
| 左侧栏 | 全球 / 中国 / 美国 / 各大洲的官方来源数量；支持收起/展开、拖拽收起/展开 |
| 右侧栏 | 当前选中地区的官方来源列表：机构名、类型、国家/地区、语言；点击打开官方网站；支持收起/展开、拖拽收起/展开 |
| 官方来源目录 | `sources.html`：95 个官方来源，支持关键词搜索和按类型/地区筛选；只提供目录与官网跳转，不采集页面内容 |
| 官方指数行情 | 底部 Dock → 开放指数面板，展示 9 个官方公开源指数：上证、深证成指、创业板指、沪深300、科创50、纳斯达克100、纳斯达克综合、日经225、德国DAX30 |
| 图例 | 官方来源类型计数：统计 / 央行 / 政策 / 监管 / 国际组织 |

说明：

- 当前官方来源共 95 个，覆盖 34 个国家/地区，另有 9 个官方国际组织。
- 恒生指数、恒生科技、道琼斯、标普500 暂无稳定可用的免费官方接口，暂未展示；没有使用东方财富、新浪等非官方行情回填。
- 市场抽屉中的 4×5 分类行情表仍是 `js/data.js` 的示例数据；官方行情仅指上方的官方指数卡片。
- 已彻底移除新闻抓取、AI 摘要、热点事件、周报，以及相关的 `news` / `reports` 数据。

## 三、官方来源目录

源数据维护在 `pipeline/sources.json`，字段包括：

- `id`：来源唯一标识
- `name` / `name_en`：机构名称
- `country` / `region`：国家或地区、所属大区
- `type`：统计机构 / 中央银行 / 政策法规 / 监管机构 / 国际组织
- `url`：官方网站入口
- `language`：官网主要语言

修改后运行：

```powershell
python pipeline/build_sources.py
```

会校验必填字段、ID/URL 唯一性和 URL 格式，然后生成 `data/sources.json` 与 `data/sources.js`。

可选链接检查（部分官网会拦截自动请求）：

```powershell
python pipeline/build_sources.py --check-links
```

## 四、官方指数行情

`pipeline/quotes.py` 从官方公开源读取指数：

- 上海证券交易所：上证指数、沪深300、科创50
- 深圳证券交易所：深证成指、创业板指
- Nasdaq：纳斯达克100、纳斯达克综合
- 日本经济新闻社指数：日经225
- 德意志交易所：德国DAX30

用法：

```powershell
pip install -r pipeline/requirements.txt
python pipeline/quotes.py
```

失败项会保留上一次的官方值；全部官方源不可用时保留旧数据。写入 `data/market.json` 与 `data/market.js`。

## 五、每日自动更新

`.github/workflows/update.yml` 每天北京时间 07:00 / 14:00 / 19:00 自动：

1. 构建官方来源目录；
2. 刷新官方指数行情；
3. 提交 `data/` 更新。

整个流程不需要 DeepSeek API Key、不需要付费数据接口。

## 六、目录结构

```
finglobe/
├── index.html            # 主页面：官方来源地图
├── sources.html          # 完整官方来源目录
├── css/
│   ├── dashboard.css     # 主页面样式（液态玻璃、动效、抽屉）
│   ├── style.css         # 来源目录页基础样式
│   └── sources.css       # 来源目录页样式
├── js/
│   ├── data.js           # 地图热点城市、分类行情示例表
│   ├── map.js            # 2D 地图、Tooltip、地图快照
│   ├── app.js            # 主页面交互：地区选择 / 来源列表 / 行情抽屉
│   ├── motion.js         # 面板弹簧与拖拽
│   ├── glassfx.js        # WebGL 实时折射层
│   ├── glass.js          # 按面板独立的高光
│   └── sources.js        # 来源目录渲染与筛选
├── lib/                  # 本地化 d3 / topojson-client
├── data/
│   ├── market.js/json    # 官方公开源指数行情
│   ├── sources.js/json   # 官方来源目录数据
│   └── geo/              # 地图底图与中文国名索引
├── pipeline/
│   ├── config.py         # 数据目录与北京时间工具
│   ├── quotes.py         # 官方指数行情
│   ├── sources.json      # 官方来源注册表
│   ├── build_sources.py  # 校验并生成来源目录数据
│   ├── build_map_assets.py # 地图资产构建脚本
│   └── requirements.txt  # Python 依赖（仅 requests）
├── docs/                 # 团队与 Agent 文档（部分内容可能滞后）
├── .github/workflows/    # GitHub Actions 自动更新
└── serve.ps1             # 本地静态服务器
```

## 七、合规与注意

- 来源目录只索引官方网站入口，不采集、不转载来源站点内容；
- 官方指数来自交易所/官方指数发布机构公开数据；使用任何来源数据前请逐站核对官网条款与许可；
- `js/data.js` 中的分类行情表为示例数据，不代表真实行情；
- 官方来源目录收录不等于官方认可，内容仅供学习、科研使用。
