/* FinGlobe · 金融中心城市本地官方机构与数据/政策入口 */
window.CITY_FINANCE = {
  '上海': {
    label: '上海金融中心',
    institutions: [
      {
        name: '上海证券交易所',
        abbr: 'SSE',
        kind: '证券交易所',
        url: 'https://www.sse.com.cn/',
        links: [
          { label: '规则政策', url: 'https://www.sse.com.cn/lawandrules/sselawsrules/' },
          { label: '市场数据', url: 'https://www.sse.com.cn/market/view/' },
        ],
      },
      {
        name: '中国人民银行上海总部',
        abbr: 'PBOC 上海总部',
        kind: '中央银行分支机构',
        url: 'https://shanghai.pbc.gov.cn/',
        links: [
          { label: '政务公开', url: 'https://shanghai.pbc.gov.cn/' },
        ],
      },
    ],
  },
  '深圳': {
    label: '深圳金融中心',
    institutions: [
      {
        name: '深圳证券交易所',
        abbr: 'SZSE',
        kind: '证券交易所',
        url: 'https://www.szse.cn/',
        links: [
          { label: '规则政策', url: 'https://www.szse.cn/lawrules/rules/index.html' },
          { label: '市场数据', url: 'https://www.szse.cn/market/overview/index.html' },
        ],
      },
      {
        name: '中国人民银行深圳市分行',
        abbr: 'PBOC 深圳市分行',
        kind: '中央银行分支机构',
        url: 'https://shenzhen.pbc.gov.cn/',
        links: [
          { label: '政务公开', url: 'https://shenzhen.pbc.gov.cn/' },
        ],
      },
    ],
  },
};
