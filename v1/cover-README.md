# FinGlobe 开始封面 · 交付包

给 `https://hajimi36.github.io/finglobe/` 增加一个开始封面：访问根入口先看到封面，**只有点击“进入 FinGlobe”按钮才进入现有网站**。

风格与当前线上 v1 保持一致：深色液态玻璃 + 浅色纸雕世界地图 + 品牌蓝 `#2F6BFF`，并直接复用官网现有的地图、数据与统计口径。
**官方数据版：封面背景只保留官方来源节点与标签，不加载、不显示资金流图层。**

## 目录内容

```text
finglobe-cover/
├── README.md                 本说明
├── apply-cover.ps1           一键复制脚本（可选）
├── files/
│   ├── index.html            → 替换仓库根 index.html（改为跳转 v1/cover.html）
│   └── v1/
│       ├── cover.html        新增：开始封面页
│       ├── css/cover.css     新增：封面样式
│       └── js/cover.js       新增：封面数据、时钟、进入逻辑
└── preview/
    ├── cover-1440.png        1440×900 效果
    ├── cover-1366.png        1366×768 效果
    ├── cover-1920.png        1920×1080 效果
    └── cover-mobile.png      390×844 手机效果
```

只有 4 个文件，**不修改**现有 `v1/index.html`、`v1/js/map.js`、`v1/css/dashboard.css`、`v1/data/`、pipeline、v2/v3 等任何文件。

## 应用步骤（给执行窗口）

1. 确认当前仓库根目录下存在 `v1/index.html`、`v1/css/dashboard.css`、`v1/js/map.js`、`v1/js/glass.js`、`v1/data/`、`v1/lib/`。
2. 将 `files/` 里的文件按相对路径复制到仓库根目录：
   - `files/index.html` → `<repo>/index.html`（覆盖当前根跳转页）
   - `files/v1/cover.html` → `<repo>/v1/cover.html`
   - `files/v1/css/cover.css` → `<repo>/v1/css/cover.css`
   - `files/v1/js/cover.js` → `<repo>/v1/js/cover.js`
3. 或直接运行（PowerShell）：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\apply-cover.ps1 -RepoRoot "C:\path\to\finglobe"
   ```
   脚本会先把原根 `index.html` 备份为 `index.html.bak-<时间戳>`，再复制上述 4 个文件。
4. 提交并推送到 GitHub Pages（如由执行窗口负责部署）。
5. 线上验证：
   - 访问 `https://hajimi36.github.io/finglobe/` → 跳到 `/finglobe/v1/cover.html`
   - 页面应显示“以官方为源，看见世界此刻。”与三张数据卡（会自动读取数据：当前为 112 / 38 / 9）
   - 封面上的“官方发布热度榜”会自动轮播真实官方发布标题（当前第一条为 美联储 FOMC 声明）
- 只有点击“进入 FinGlobe”按钮 → 进入 `/finglobe/v1/official/index.html`（官方发布热度版）
   - 手机宽度（≥390px）不出现横向滚动，卡片完整可读

## 实现说明

- **顶部栏**：直接使用 `dashboard.css` 的 `#topbar` / `.glass` / `.brand` / `.brand-dot` / `.tb-meta` / `.live` 样式与结构，保持与官网一致。
- **背景地图**：复用 `v1/js/map.js` 的 `MapView.init()`，加载现有 `v1/data/` 中的官方来源、官方发布、社区热度与 geo 数据，渲染官网同一套纸雕世界地图、官方来源节点与标签；**不加载 `data/flows.js`，并用 CSS 隐藏 `.flows` 图层，封面没有任何资金流向连线**。封面中地图 `pointer-events: none`（不可拖拽/缩放），初始化后调用 `MapView.reset()` 拉远到全球视角。
- **数据口径**（`v1/js/cover.js`）：
  - 官方来源 = `SOURCES_DATA.items.length`
  - 国家/地区 = 非“国际组织”的唯一 `country` 数
  - 国际组织 = `type === 'international'` 的数量
  - 官方发布条 = `RELEASES_DATA.items` 按 `SOCIAL_DATA.items[id].heat` 降序取前 5 条轮播；无热度数据时按发布时间降序
  - 更新时间 = `RELEASES_DATA.updated_at || SOURCES_DATA.updated_at` 的日期部分
- **进入行为**：只有点击 `#enter-btn` 才进入；封面背景、文字和顶部栏均不触发跳转；带 520ms 离场动效（透明度、位移、轻微模糊）后跳转到 `official/index.html`；`prefers-reduced-motion` 下立即跳转。监听 `pageshow`，从网站返回命中 bfcache 时复位离场状态。
- **根入口**：`files/index.html` 是纯静态 `meta refresh`，`url=v1/cover.html`；无自动进入网站逻辑。

## 本地验证记录

使用本地 HTTP 服务（`python -m http.server`）+ Chrome headless 对“当前 v1 + 本包文件”的副本进行测试：

- 1440×900、1366×768、1920×1080、390×844 渲染通过，无横向滚动；无控制台错误、无未处理 Promise 拒绝。
- 页面加载后：`map-ready = true`，地图节点 14 个、国家路径 175 个、资金流节点 0 条（已移除）；统计数字 `112 / 38 / 9`；官方发布第一条成功读取。
- 访问根 `/`：正确重定向到 `/v1/cover.html`。
- 真实鼠标点击“进入 FinGlobe”按钮：正确进入 `/v1/official/index.html`，官方发布热度地图、节点与顶栏正常加载，封面已消失；新页面右上角“经典版”可回到 `/v1/index.html`。
- 封面中文字号、玻璃纹理、品牌蓝按钮、地图背景与官网 `dashboard.css` 一致；移动端卡片单列完整展示。

## 注意事项

- `cover.html` 依赖 `fetch('data/geo/...')`（与现有官网一致），请通过 HTTP(S) 访问（GitHub Pages 正常）；直接 `file://` 双击打开时地图背景不会加载，但封面静态内容仍可用。
- `files/index.html` 会替换现有根跳转页；若之后要切换默认版本，请同步修改其中的 `url=v1/cover.html`。
- 封面复用 `v1/js/map.js` 与相关数据，**不要**在封面里重复加载 `v1/js/glassfx.js`（避免 WebGL 折射层叠加与额外开销）。
- 根 `index.html` 被覆盖前请保留备份（脚本已自动备份）。
