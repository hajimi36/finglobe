/* FinGlobe · 金融中心城市本地官方机构与数据/政策入口 */
window.CITY_FINANCE = {
  '北京': {
    label: '北京金融中心',
    institutions: [
      {
        name: '北京证券交易所',
        abbr: 'BSE',
        kind: '证券交易所',
        url: 'https://www.bse.cn/',
        links: [
          { label: '规则政策', url: 'https://www.bse.cn/business/jygl_list.html' },
          { label: '市场数据', url: 'https://www.bse.cn/static/statisticdata.html' },
        ],
      },
      {
        name: '中国人民银行北京市分行',
        abbr: 'PBOC 北京市分行',
        kind: '中央银行分支机构',
        url: 'https://beijing.pbc.gov.cn/',
        links: [
          { label: '政务公开', url: 'https://beijing.pbc.gov.cn/' },
        ],
      },
      {
        name: '北京市地方金融管理局',
        abbr: 'BMBLFR',
        kind: '地方金融管理机构',
        url: 'https://jrj.beijing.gov.cn/',
        links: [
          { label: '政务公开', url: 'https://jrj.beijing.gov.cn/zfxxgk/' },
        ],
      },
      {
        name: '国家金融监督管理总局北京监管局',
        abbr: 'NFRA 北京监管局',
        kind: '金融监管机构',
        url: 'https://www.nfra.gov.cn/branch/beijing/view/pages/index/index.html',
        links: [],
      },
    ],
  },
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
  '香港': {
    label: '香港金融中心',
    institutions: [
      {
        name: '香港金融管理局',
        abbr: 'HKMA',
        kind: '中央银行 / 金融监管机构',
        url: 'https://www.hkma.gov.hk/',
        links: [
          { label: '新闻与公告', url: 'https://www.hkma.gov.hk/eng/news-and-media/press-releases/' },
          { label: '数据与统计', url: 'https://www.hkma.gov.hk/eng/data-publications-and-research/data-and-statistics/' },
        ],
      },
      {
        name: '香港证券及期货事务监察委员会',
        abbr: 'SFC',
        kind: '金融监管机构',
        url: 'https://www.sfc.hk/',
        links: [
          { label: '新闻及公告', url: 'https://www.sfc.hk/en/News-and-announcements' },
        ],
      },
      {
        name: '香港交易及结算所有限公司',
        abbr: 'HKEX',
        kind: '证券交易所',
        url: 'https://www.hkex.com.hk/',
        links: [
          { label: '市场数据', url: 'https://www.hkex.com.hk/Market-Data?sc_lang=en' },
        ],
      },
      {
        name: '香港特别行政区政府财经事务及库务局',
        abbr: 'FSTB',
        kind: '财政与金融政策部门',
        url: 'https://www.fstb.gov.hk/',
        links: [],
      },
    ],
  },
  '新加坡': {
    label: '新加坡金融中心',
    institutions: [
      {
        name: '新加坡金融管理局',
        abbr: 'MAS',
        kind: '中央银行 / 金融监管机构',
        url: 'https://www.mas.gov.sg/',
        links: [
          { label: '货币政策', url: 'https://www.mas.gov.sg/monetary-policy' },
          { label: '统计数据', url: 'https://www.mas.gov.sg/statistics' },
        ],
      },
      {
        name: '新加坡交易所',
        abbr: 'SGX',
        kind: '证券交易所',
        url: 'https://www.sgx.com/',
        links: [
          { label: '市场数据', url: 'https://www.sgx.com/securities/market-data' },
        ],
      },
      {
        name: '新加坡财政部',
        abbr: 'MOF',
        kind: '财政主管部门',
        url: 'https://www.mof.gov.sg/',
        links: [],
      },
      {
        name: '新加坡统计局',
        abbr: 'SingStat',
        kind: '统计机构',
        url: 'https://www.singstat.gov.sg/',
        links: [
          { label: '统计数据', url: 'https://www.singstat.gov.sg/find-data' },
        ],
      },
    ],
  },
  '纽约': {
    label: '纽约金融中心',
    institutions: [
      {
        name: '纽约联邦储备银行',
        abbr: 'FRBNY',
        kind: '地区联邦储备银行',
        url: 'https://www.newyorkfed.org/',
        links: [
          { label: '公开市场操作', url: 'https://www.newyorkfed.org/markets' },
          { label: '研究数据', url: 'https://www.newyorkfed.org/research' },
        ],
      },
      {
        name: '纽约州金融服务局',
        abbr: 'NYDFS',
        kind: '州金融监管机构',
        url: 'https://www.dfs.ny.gov/',
        links: [
          { label: '监管信息', url: 'https://www.dfs.ny.gov/industry_guidance' },
        ],
      },
      {
        name: '纽约证券交易所',
        abbr: 'NYSE',
        kind: '证券交易所',
        url: 'https://www.nyse.com/',
        links: [
          { label: '市场数据', url: 'https://www.nyse.com/market-data' },
        ],
      },
    ],
  },
  '芝加哥': {
    label: '芝加哥金融中心',
    institutions: [
      {
        name: '芝加哥联邦储备银行',
        abbr: 'FRB Chicago',
        kind: '地区联邦储备银行',
        url: 'https://www.chicagofed.org/',
        links: [
          { label: '数据发布', url: 'https://www.chicagofed.org/research/data/data-release-calendar' },
        ],
      },
      {
        name: '芝加哥商业交易所集团',
        abbr: 'CME Group',
        kind: '交易所集团',
        url: 'https://www.cmegroup.com/',
        links: [
          { label: '市场数据', url: 'https://www.cmegroup.com/market-data.html' },
        ],
      },
    ],
  },
  '伦敦': {
    label: '伦敦金融中心',
    institutions: [
      {
        name: '英格兰银行',
        abbr: 'BoE',
        kind: '中央银行',
        url: 'https://www.bankofengland.co.uk/',
        links: [
          { label: '货币政策', url: 'https://www.bankofengland.co.uk/monetary-policy' },
          { label: '统计数据', url: 'https://www.bankofengland.co.uk/statistics' },
        ],
      },
      {
        name: '英国金融行为监管局',
        abbr: 'FCA',
        kind: '金融监管机构',
        url: 'https://www.fca.org.uk/',
        links: [
          { label: '监管动态', url: 'https://www.fca.org.uk/news' },
          { label: '数据', url: 'https://www.fca.org.uk/data' },
        ],
      },
      {
        name: '伦敦证券交易所',
        abbr: 'LSE',
        kind: '证券交易所',
        url: 'https://www.londonstockexchange.com/',
        links: [
          { label: '交易统计', url: 'https://www.londonstockexchange.com/en/reports/secondary-markets' },
        ],
      },
    ],
  },
  '法兰克福': {
    label: '法兰克福金融中心',
    institutions: [
      {
        name: '欧洲中央银行',
        abbr: 'ECB',
        kind: '中央银行',
        url: 'https://www.ecb.europa.eu/',
        links: [
          { label: '货币政策', url: 'https://www.ecb.europa.eu/mopo/html/index.en.html' },
          { label: '统计数据', url: 'https://www.ecb.europa.eu/stats/html/index.en.html' },
        ],
      },
      {
        name: '德意志联邦银行',
        abbr: 'Deutsche Bundesbank',
        kind: '中央银行',
        url: 'https://www.bundesbank.de/en',
        links: [
          { label: '货币政策', url: 'https://www.bundesbank.de/en/tasks/monetary-policy' },
          { label: '统计数据', url: 'https://www.bundesbank.de/en/statistics' },
        ],
      },
      {
        name: '法兰克福证券交易所',
        abbr: 'Börse Frankfurt',
        kind: '证券交易所',
        url: 'https://www.boerse-frankfurt.de/en',
        links: [
          { label: '市场数据', url: 'https://www.boerse-frankfurt.de/en/markets' },
        ],
      },
    ],
  },
  '巴黎': {
    label: '巴黎金融中心',
    institutions: [
      {
        name: '法兰西银行',
        abbr: 'Banque de France',
        kind: '中央银行',
        url: 'https://www.banque-france.fr/en',
        links: [
          { label: '货币政策', url: 'https://www.banque-france.fr/en/monetary-policy' },
          { label: '统计数据', url: 'https://www.banque-france.fr/en/statistics' },
        ],
      },
      {
        name: '法国金融市场管理局',
        abbr: 'AMF',
        kind: '金融监管机构',
        url: 'https://www.amf-france.org/en',
        links: [],
      },
      {
        name: '泛欧交易所巴黎市场',
        abbr: 'Euronext Paris',
        kind: '证券交易所',
        url: 'https://www.euronext.com/en/markets/paris',
        links: [],
      },
    ],
  },
  '东京': {
    label: '东京金融中心',
    institutions: [
      {
        name: '日本银行',
        abbr: 'BoJ',
        kind: '中央银行',
        url: 'https://www.boj.or.jp/en/',
        links: [
          { label: '货币政策', url: 'https://www.boj.or.jp/en/mopo/index.htm' },
          { label: '统计数据', url: 'https://www.boj.or.jp/en/statistics/index.htm' },
        ],
      },
      {
        name: '日本金融厅',
        abbr: 'FSA',
        kind: '金融监管机构',
        url: 'https://www.fsa.go.jp/en/',
        links: [],
      },
      {
        name: '东京证券交易所',
        abbr: 'TSE',
        kind: '证券交易所',
        url: 'https://www.jpx.co.jp/english/',
        links: [],
      },
    ],
  },
  '悉尼': {
    label: '悉尼金融中心',
    institutions: [
      {
        name: '澳大利亚储备银行',
        abbr: 'RBA',
        kind: '中央银行',
        url: 'https://www.rba.gov.au/',
        links: [
          { label: '货币政策', url: 'https://www.rba.gov.au/monetary-policy/' },
          { label: '统计数据', url: 'https://www.rba.gov.au/statistics/' },
        ],
      },
      {
        name: '澳大利亚证券和投资委员会',
        abbr: 'ASIC',
        kind: '金融监管机构',
        url: 'https://asic.gov.au/',
        links: [
          { label: '监管资源', url: 'https://asic.gov.au/regulatory-resources/' },
        ],
      },
      {
        name: '澳大利亚证券交易所',
        abbr: 'ASX',
        kind: '证券交易所',
        url: 'https://www.asx.com.au/',
        links: [],
      },
    ],
  },
  '迪拜': {
    label: '迪拜金融中心',
    institutions: [
      {
        name: '迪拜金融服务管理局',
        abbr: 'DFSA',
        kind: '金融监管机构',
        url: 'https://www.dfsa.ae/',
        links: [],
      },
      {
        name: '迪拜金融市场',
        abbr: 'DFM',
        kind: '证券交易所',
        url: 'https://www.dfm.ae/',
        links: [],
      },
      {
        name: '迪拜国际金融中心管理局',
        abbr: 'DIFC Authority',
        kind: '金融自由区管理机构',
        url: 'https://www.difc.ae/',
        links: [],
      },
    ],
  },
  '圣保罗': {
    label: '圣保罗金融中心',
    institutions: [
      {
        name: '巴西证券交易所',
        abbr: 'B3',
        kind: '证券交易所',
        url: 'https://www.b3.com.br/en_us/',
        links: [],
      },
      {
        name: '巴西证券交易委员会',
        abbr: 'CVM',
        kind: '金融监管机构',
        url: 'https://www.gov.br/cvm/pt-br',
        links: [],
      },
    ],
  },
};
