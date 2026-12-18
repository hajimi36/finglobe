/* ============================================================
 * Finglobe 数据模块（示例数据）
 * 注意：本文件所有数值均为【示例数据】，仅用于界面演示，
 * 不代表真实经济指标或行情，后续由 pipeline 真实数据替换。
 * 所有组件统一从这里读取数据，不要在组件内硬编码数字。
 * ============================================================ */
window.FG = (() => {
  // 确定性伪随机：保证每次打开页面示例数据一致
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const RANGES = ['1D', '1W', '1M', '1Y'];
  const RANGE_META = {
    '1D': { label: '近 24 小时', start: '24 小时前', points: 24 },
    '1W': { label: '近 7 天',   start: '7 天前',    points: 28 },
    '1M': { label: '近 30 天',  start: '30 天前',   points: 30 },
    '1Y': { label: '近 12 个月', start: '12 个月前', points: 12 },
  };

  const CONTINENTS = [
    { id: 'asia',          name: '亚洲' },
    { id: 'europe',        name: '欧洲' },
    { id: 'africa',        name: '非洲' },
    { id: 'north-america', name: '北美洲' },
    { id: 'south-america', name: '南美洲' },
    { id: 'oceania',       name: '大洋洲' },
  ];
  const CONTINENT_NAME = Object.fromEntries(CONTINENTS.map(c => [c.id, c.name]));

  // 经济实体：全球 / 国家 / 大洲，字段口径一致
  const RISK_VOL = { '低': 0.35, '中': 0.8, '高': 1.5 };
  const ENTITIES = {};
  function def(id, name, type, continent, eco) {
    ENTITIES[id] = Object.assign({ id, name, type, continent }, eco);
  }
  // tradeBalance 单位：亿美元；其余比率为 %
  def('global',         '全球',   'global',    null,            { gdpGrowth: 3.1, inflation: 4.3,  policyRate: 4.36, unemployment: 5.7, tradeBalance: -1820,  risk: '中' });
  def('CN',             '中国',   'country',   'asia',          { gdpGrowth: 5.0, inflation: 0.3,  policyRate: 3.10, unemployment: 5.0, tradeBalance: 8230,   risk: '中' });
  def('US',             '美国',   'country',   'north-america', { gdpGrowth: 2.5, inflation: 2.9,  policyRate: 4.50, unemployment: 4.1, tradeBalance: -9180,  risk: '低' });
  def('asia',           '亚洲',   'continent', null,            { gdpGrowth: 4.4, inflation: 2.6,  policyRate: 3.55, unemployment: 4.8, tradeBalance: 5120,   risk: '中' });
  def('europe',         '欧洲',   'continent', null,            { gdpGrowth: 1.1, inflation: 2.4,  policyRate: 3.15, unemployment: 6.4, tradeBalance: 2140,   risk: '中' });
  def('africa',         '非洲',   'continent', null,            { gdpGrowth: 3.6, inflation: 12.8, policyRate: 9.75, unemployment: 7.9, tradeBalance: -640,   risk: '高' });
  def('north-america',  '北美洲', 'continent', null,            { gdpGrowth: 2.3, inflation: 3.1,  policyRate: 4.42, unemployment: 4.5, tradeBalance: -10240, risk: '低' });
  def('south-america',  '南美洲', 'continent', null,            { gdpGrowth: 1.9, inflation: 6.7,  policyRate: 8.30, unemployment: 7.2, tradeBalance: 380,    risk: '高' });
  def('oceania',        '大洋洲', 'continent', null,            { gdpGrowth: 2.0, inflation: 3.4,  policyRate: 4.10, unemployment: 4.3, tradeBalance: 520,    risk: '低' });

  // 指数走势：按实体 + 时间区间确定性生成，保证四档切换显示不同数据
  for (const id in ENTITIES) {
    const e = ENTITIES[id];
    e.indexSeries = {};
    for (const r of RANGES) {
      const rand = mulberry32(hash(e.id + ':' + r));
      const n = RANGE_META[r].points;
      const vol = RISK_VOL[e.risk] || 0.8;
      const drift = e.gdpGrowth / 4000;
      let v = 100;
      const arr = [+v.toFixed(2)];
      for (let i = 1; i < n; i++) {
        v *= 1 + drift + (rand() - 0.48) * vol / 25;
        arr.push(+v.toFixed(2));
      }
      e.indexSeries[r] = arr;
    }
  }

  // 地图热点城市：target 为点击后选中的实体（中美城市→国家，其他→所在大洲）
  const HOTSPOTS = [
    { name: '纽约',     lon: -74.01,  lat: 40.71,  target: 'c:840' },
    { name: '芝加哥',   lon: -87.63,  lat: 41.88,  target: 'c:840' },
    { name: '伦敦',     lon: -0.13,   lat: 51.51,  target: 'c:826' },
    { name: '法兰克福', lon: 8.68,    lat: 50.11,  target: 'c:276' },
    { name: '巴黎',     lon: 2.35,    lat: 48.86,  target: 'c:250' },
    { name: '上海',     lon: 121.47,  lat: 31.23,  target: 'c:156' },
    { name: '深圳',     lon: 114.06,  lat: 22.54,  target: 'c:156' },
    { name: '北京',     lon: 116.40,  lat: 39.90,  target: 'c:156' },
    { name: '香港',     lon: 114.17,  lat: 22.32,  target: 'c:344' },
    { name: '东京',     lon: 139.69,  lat: 35.69,  target: 'c:392' },
    { name: '新加坡',   lon: 103.85,  lat: 1.29,   target: 'c:702' },
    { name: '悉尼',     lon: 151.21,  lat: -33.87, target: 'c:036' },
    { name: '迪拜',     lon: 55.27,   lat: 25.20,  target: 'c:784' },
    { name: '圣保罗',   lon: -46.63,  lat: -23.55, target: 'c:076' },
  ];

  // 市场行情：四类 × 五地区，行格式 [名称, 基准值, 单位, 小数位(可选)]
  const MARKET_TYPES = [
    { id: 'stock',   name: '股票' },
    { id: 'gold',    name: '黄金' },
    { id: 'futures', name: '期货' },
    { id: 'fx',      name: '外汇' },
  ];
  const MARKET_REGIONS = [
    { id: 'global', name: '全球' },
    { id: 'US',     name: '美国' },
    { id: 'CN',     name: '中国' },
    { id: 'HK',     name: '香港' },
    { id: 'JP',     name: '日本' },
    { id: 'UK',     name: '英国' },
    { id: 'DE',     name: '德国' },
    { id: 'FR',     name: '法国' },
    { id: 'SG',     name: '新加坡' },
    { id: 'AU',     name: '澳大利亚' },
    { id: 'CH',     name: '瑞士' },
    { id: 'europe', name: '欧洲综合', scope: '英国、德国、法国、瑞士' },
    { id: 'asia',   name: '亚洲综合', scope: '中国、香港、日本、新加坡、澳大利亚' },
  ];
  const REGION_TO_ENTITY = {
    global: 'global', US: 'c:840', CN: 'c:156',
    HK: 'c:344', JP: 'c:392', UK: 'c:826', DE: 'c:276',
    FR: 'c:250', SG: 'c:702', AU: 'c:036', CH: 'c:756',
    europe: 'europe', asia: 'asia',
  };

  const MARKET_ROWS = {
    stock: {
      global: [['MSCI 全球指数', 3745.28, '点'], ['富时全球指数', 5210.44, '点'], ['MSCI 新兴市场', 1085.63, '点']],
      US:     [['标普 500', 6012.45, '点'], ['纳斯达克综合', 19587.20, '点'], ['道琼斯工业', 43828.10, '点']],
      CN:     [['上证指数', 3268.52, '点'], ['深证成指', 10512.37, '点'], ['沪深 300', 3985.40, '点']],
      HK:     [['恒生指数', 19605.30, '点'], ['恒生科技指数', 4400.50, '点'], ['恒生中国企业指数', 7020.80, '点']],
      JP:     [['日经 225', 39082.10, '点'], ['东证 TOPIX', 2710.65, '点'], ['JPX 日经 400', 25500.40, '点']],
      UK:     [['英国富时 100', 8262.08, '点'], ['英国富时 250', 20600.50, '点'], ['英国富时全股', 4510.25, '点']],
      DE:     [['德国 DAX', 19626.45, '点'], ['德国 MDAX', 26750.30, '点'], ['德国 TecDAX', 3320.80, '点']],
      FR:     [['法国 CAC 40', 7550.20, '点'], ['法国 SBF 120', 5670.40, '点'], ['法国 CAC Mid 60', 13200.50, '点']],
      SG:     [['新加坡海峡时报指数', 3790.60, '点'], ['MSCI 新加坡', 7980.25, '点'], ['新加坡全股指数', 1030.85, '点']],
      AU:     [['S&P/ASX 200', 8280.35, '点'], ['S&P/ASX 50', 7660.10, '点'], ['澳大利亚全股指数', 8550.70, '点']],
      CH:     [['瑞士市场指数 SMI', 11650.30, '点'], ['瑞士表现指数 SPI', 14850.60, '点'], ['瑞士蓝筹指数 SLI', 1950.40, '点']],
      europe: [['欧洲 STOXX 50', 4875.66, '点'], ['德国 DAX', 19626.45, '点'], ['英国富时 100', 8262.08, '点']],
      asia:   [['日经 225', 39082.10, '点'], ['恒生指数', 19605.30, '点'], ['韩国 KOSPI', 2562.80, '点']],
    },
    gold: {
      global: [['伦敦金现', 2650.40, '美元/盎司'], ['COMEX 黄金', 2672.10, '美元/盎司'], ['上海金 Au99.99', 621.50, '元/克']],
      US:     [['COMEX 黄金主力', 2672.10, '美元/盎司'], ['SPDR 黄金 ETF', 243.85, '美元'], ['纽约期金主力', 2689.00, '美元/盎司']],
      CN:     [['沪金主力', 623.42, '元/克'], ['黄金 T+D', 620.85, '元/克'], ['Au99.95', 619.80, '元/克']],
      HK:     [['香港九九金', 24580, '港元/司马两', 0], ['香港伦敦金', 2650.40, '美元/盎司'], ['香港金条', 24500, '港元/两', 0]],
      JP:     [['东京金现', 13280, '日元/克', 0], ['田中贵金属黄金零售价', 13300, '日元/克', 0], ['东京金期货', 13250, '日元/克', 0]],
      UK:     [['伦敦金现', 2650.40, '美元/盎司'], ['伦敦金定盘价', 2651.20, '美元/盎司'], ['英镑计金价', 2100.50, '英镑/盎司']],
      DE:     [['法兰克福金现', 2650.90, '美元/盎司'], ['欧元计金价', 2515.30, '欧元/盎司'], ['德国金条', 2652.00, '美元/盎司']],
      FR:     [['巴黎金现', 2651.00, '美元/盎司'], ['欧元计金价', 2515.30, '欧元/盎司'], ['巴黎金条', 2650.60, '美元/盎司']],
      SG:     [['新加坡金现', 2650.80, '美元/盎司'], ['新加坡金条（1 公斤）', 85300, '美元/公斤', 0], ['新加坡黄金远期', 2660.25, '美元/盎司']],
      AU:     [['悉尼金现', 2651.10, '美元/盎司'], ['澳元计金价', 4075.50, '澳元/盎司'], ['珀斯铸币金价', 4070.00, '澳元/盎司']],
      CH:     [['苏黎世金现', 2650.90, '美元/盎司'], ['瑞士法郎计金价', 2350.40, '瑞郎/盎司'], ['瑞士金条（1 公斤）', 85500, '美元/公斤', 0]],
      europe: [['伦敦金定盘价', 2651.20, '美元/盎司'], ['苏黎世金现', 2650.90, '美元/盎司'], ['欧元计金价', 2515.30, '欧元/盎司']],
      asia:   [['东京金现', 13280, '日元/克', 0], ['上海金', 621.50, '元/克'], ['香港九九金', 24580, '港元/司马两', 0]],
    },
    futures: {
      global: [['WTI 原油', 69.85, '美元/桶'], ['布伦特原油', 73.42, '美元/桶'], ['LME 铜', 9152.00, '美元/吨']],
      US:     [['WTI 原油主力', 69.85, '美元/桶'], ['CBOT 大豆', 1052.25, '美分/蒲式耳'], ['NYMEX 天然气', 3.12, '美元/百万英热']],
      CN:     [['沪铜主力', 76850, '元/吨', 0], ['螺纹钢主力', 3425, '元/吨', 0], ['SC 原油主力', 538.6, '元/桶', 1]],
      HK:     [['恒指期货', 19620, '点', 0], ['恒生科技期货', 4405, '点', 0], ['恒生中国企业期货', 7030, '点', 0]],
      JP:     [['日经 225 期货', 39090, '点', 0], ['东京橡胶', 358.2, '日元/公斤', 1], ['东京原油', 67000, '日元/千升', 0]],
      UK:     [['布伦特原油主力', 73.42, '美元/桶'], ['富时 100 期货', 8265, '点', 0], ['LME 铜', 9152.00, '美元/吨']],
      DE:     [['DAX 期货', 19635, '点', 0], ['TTF 天然气', 45.8, '欧元/兆瓦时', 1], ['德国电力期货', 95.20, '欧元/兆瓦时', 2]],
      FR:     [['CAC 40 期货', 7555, '点', 0], ['欧洲小麦期货', 235.50, '欧元/吨', 2], ['法国基荷电力期货', 78.50, '欧元/兆瓦时', 2]],
      SG:     [['新加坡铁矿石', 104.35, '美元/吨'], ['新加坡原油期货', 73.20, '美元/桶'], ['新交所富时中国 A50 期货', 13450, '点', 0]],
      AU:     [['ASX 200 期货', 8285, '点', 0], ['澳洲动力煤', 135.50, '美元/吨'], ['澳洲焦煤', 205.00, '美元/吨']],
      CH:     [['SMI 期货', 11655, '点', 0], ['欧元/瑞士法郎期货', 0.9410, '', 4], ['瑞士法郎期货', 0.8892, '', 4]],
      europe: [['布伦特原油主力', 73.42, '美元/桶'], ['LME 铝', 2612.5, '美元/吨', 1], ['TTF 天然气', 45.8, '欧元/兆瓦时', 1]],
      asia:   [['东京橡胶', 358.2, '日元/公斤', 1], ['新加坡铁矿石', 104.35, '美元/吨'], ['迪拜原油', 72.10, '美元/桶']],
    },
    fx: {
      global: [['美元指数', 106.42, '点'], ['欧元/美元', 1.0542, '', 4], ['美元/离岸人民币', 7.2685, '', 4]],
      US:     [['美元指数', 106.42, '点'], ['美元/日元', 154.68, ''], ['欧元/美元', 1.0542, '', 4]],
      CN:     [['在岸人民币', 7.2420, '', 4], ['离岸人民币', 7.2685, '', 4], ['人民币中间价', 7.1879, '', 4]],
      HK:     [['美元/港元', 7.7710, '', 4], ['港元/人民币', 0.9310, '', 4], ['美元/离岸人民币', 7.2685, '', 4]],
      JP:     [['美元/日元', 154.68, ''], ['欧元/日元', 163.50, ''], ['日元/人民币', 0.0468, '', 4]],
      UK:     [['英镑/美元', 1.2698, '', 4], ['欧元/英镑', 0.8300, '', 4], ['英镑/日元', 196.40, '']],
      DE:     [['欧元/美元', 1.0542, '', 4], ['欧元/英镑', 0.8300, '', 4], ['欧元/瑞郎', 0.9410, '', 4]],
      FR:     [['欧元/美元', 1.0542, '', 4], ['欧元/日元', 163.50, ''], ['欧元/瑞郎', 0.9410, '', 4]],
      SG:     [['美元/新加坡元', 1.3425, '', 4], ['新加坡元/人民币', 5.3800, '', 4], ['欧元/新加坡元', 1.4150, '', 4]],
      AU:     [['澳元/美元', 0.6480, '', 4], ['澳元/日元', 99.50, ''], ['澳元/人民币', 4.6800, '', 4]],
      CH:     [['美元/瑞郎', 0.8892, '', 4], ['欧元/瑞郎', 0.9410, '', 4], ['瑞士法郎/人民币', 8.1000, '', 4]],
      europe: [['欧元/美元', 1.0542, '', 4], ['英镑/美元', 1.2698, '', 4], ['美元/瑞郎', 0.8892, '', 4]],
      asia:   [['美元/日元', 154.68, ''], ['美元/韩元', 1395.40, ''], ['美元/新加坡元', 1.3425, '', 4]],
    },
  };

  // 基准值上加确定性小抖动，生成"最新值 / 涨跌幅"
  const MARKETS = {};
  for (const t of MARKET_TYPES) {
    MARKETS[t.id] = { id: t.id, name: t.name, regions: {} };
    for (const r of MARKET_REGIONS) {
      const rows = MARKET_ROWS[t.id][r.id].map((row, i) => {
        const rand = mulberry32(hash(t.id + '/' + r.id + '/' + i));
        const dp = row[3] != null ? row[3] : 2;
        const value = row[1] * (1 + (rand() - 0.5) * 0.01);
        const change = (rand() - 0.45) * 2.4;
        return { name: row[0], value: +value.toFixed(dp), dp, change: +change.toFixed(2), unit: row[2] };
      });
      MARKETS[t.id].regions[r.id] = { id: r.id, name: r.name, rows };
    }
  }

  const UPDATE_TIME = '2026-12-16 09:30'; // 示例数据更新时间的占位展示

  return { RANGES, RANGE_META, CONTINENTS, CONTINENT_NAME, ENTITIES, HOTSPOTS, MARKETS, MARKET_TYPES, MARKET_REGIONS, REGION_TO_ENTITY, UPDATE_TIME };
})();
