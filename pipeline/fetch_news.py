# -*- coding: utf-8 -*-
"""FinGlobe - 资讯抓取与热度打分

数据源（按优先级）:
  1. akshare 财联社电报    ak.stock_info_global_cls()
  2. akshare 东财全球快讯  ak.stock_info_global_em()
  3. 新浪财经滚动新闻      feed.mix.sina.com.cn（无需鉴权）
  4. akshare 东财热股榜    用于给涉及热门个股的事件加权

热度打分（0~100，可解释）:
  来源权重 + 标题情绪词加成 + 热门个股加成，再做对数平滑

用法:
  python fetch_news.py --window morning  抓取 19:00~07:00 窗口
  python fetch_news.py --window midday --demo  无网络时使用演示数据
"""
import argparse
import difflib
import json
from datetime import datetime, timedelta

import config

# ---------------- 分类关键词 ----------------
CATEGORY_RULES = [
    ("宏观", ["央行", "MLF", "LPR", "降准", "降息", "财政部", "发改委", "统计局", "CPI", "PPI", "GDP",
              "国债", "专项债", "货币政策", "财政政策", "PMI", "社融", "信贷", "利率"]),
    ("股市", ["A股", "沪指", "上证", "深成", "创业板", "科创板", "涨停", "跌停", "成交额", "IPO",
              "北向资金", "南向资金", "券商", "两融", "指数", "收盘"]),
    ("公司", ["公司", "集团", "发布", "公告", "财报", "业绩", "回购", "增持", "减持", "裁员", "量产",
              "发布会", "融资", "收购", "并购", "上市"]),
    ("国际", ["美联储", "美国", "欧盟", "欧洲央行", "日本央行", "英国", "IMF", "世界银行", "白宫",
              "关税", "制裁", "出口管制", "议息"]),
    ("大宗", ["原油", "油价", "黄金", "铜价", "天然气", "OPEC", "铁矿石", "煤炭", "农产品", "期货",
              "布伦特", "WTI"]),
    ("汇率", ["汇率", "人民币", "美元指数", "日元", "欧元", "英镑", "离岸", "在岸", "外汇", "贬值", "升值"]),
]

# ---------------- 地区映射（关键词 -> 名称/国家/经纬度） ----------------
REGION_RULES = [
    (["美联储", "白宫", "华盛顿"], ("华盛顿", "美国", 38.90, -77.04)),
    (["纽约", "华尔街", "美股"], ("纽约", "美国", 40.71, -74.01)),
    (["硅谷", "旧金山", "加州"], ("旧金山", "美国", 37.77, -122.42)),
    (["北京", "央行", "财政部", "证监会", "发改委", "统计局"], ("北京", "中国", 39.90, 116.41)),
    (["上海", "上交所", "陆家嘴"], ("上海", "中国", 31.23, 121.47)),
    (["深圳", "深交所"], ("深圳", "中国", 22.54, 114.06)),
    (["香港", "恒生", "港股"], ("香港", "中国", 22.32, 114.17)),
    (["杭州"], ("杭州", "中国", 30.27, 120.16)),
    (["宁德"], ("宁德", "中国", 26.66, 119.55)),
    (["合肥"], ("合肥", "中国", 31.82, 117.23)),
    (["成都", "重庆"], ("成都", "中国", 30.57, 104.07)),
    (["广州"], ("广州", "中国", 23.13, 113.26)),
    (["东京", "日本"], ("东京", "日本", 35.68, 139.69)),
    (["伦敦", "英国", "英格兰"], ("伦敦", "英国", 51.51, -0.13)),
    (["法兰克福", "德国", "欧洲央行"], ("法兰克福", "德国", 50.11, 8.68)),
    (["巴黎", "法国"], ("巴黎", "法国", 48.86, 2.35)),
    (["布鲁塞尔", "欧盟"], ("布鲁塞尔", "比利时", 50.85, 4.35)),
    (["维也纳", "OPEC"], ("维也纳", "奥地利", 48.21, 16.37)),
    (["莫斯科", "俄罗斯"], ("莫斯科", "俄罗斯", 55.76, 37.62)),
    (["首尔", "韩国"], ("首尔", "韩国", 37.57, 126.98)),
    (["新加坡"], ("新加坡", "新加坡", 1.35, 103.82)),
    (["孟买", "印度"], ("孟买", "印度", 19.08, 72.88)),
    (["悉尼", "澳大利亚"], ("悉尼", "澳大利亚", -33.87, 151.21)),
    (["利雅得", "沙特"], ("利雅得", "沙特", 24.71, 46.68)),
    (["迪拜", "阿联酋"], ("迪拜", "阿联酋", 25.20, 55.27)),
]

# 标题情绪词（热度加成）
BUZZ_WORDS = ["暴涨", "暴跌", "历史新高", "创纪录", "紧急", "突发", "重磅", "首度", "首次", "涨停", "跌停"]
SOURCE_WEIGHT = {"财联社": 72, "东方财富": 66, "新浪财经": 58, "新华社": 78, "路透": 74, "彭博": 74, "界面": 60, "证券时报": 66, "default": 55}


def infer_category(text):
    score = {}
    for cat, words in CATEGORY_RULES:
        score[cat] = sum(1 for w in words if w in text)
    best = max(score.items(), key=lambda kv: kv[1])
    return best[0] if best[1] > 0 else "宏观"


def infer_region(text):
    for words, reg in REGION_RULES:
        if any(w in text for w in words):
            return reg
    return ("北京", "中国", 39.90, 116.41)


def score_heat(title, source, hot_stocks):
    heat = SOURCE_WEIGHT.get(source, SOURCE_WEIGHT["default"])
    heat += sum(6 for w in BUZZ_WORDS if w in title)
    heat += 10 if any(s and s in title for s in hot_stocks) else 0
    return min(100, max(0, int(heat)))


# ---------------- 各数据源 ----------------
def fetch_cls(start, end):
    """财联社电报（akshare）"""
    import akshare as ak
    df = ak.stock_news_global_cls(symbol="全部")
    out = []
    for _, row in df.iterrows():
        ts = _parse_cn_time(row.get("发布日期"), row.get("发布时间"))
        if ts and start <= ts < end:
            out.append({
                "title": str(row.get("标题", "")).strip(),
                "source": "财联社",
                "published_at": ts.isoformat(timespec="seconds"),
                "brief": str(row.get("内容", "")).strip()[:120],
            })
    return out


def fetch_em(start, end):
    """东方财富全球财经快讯（akshare，新版列: 标题/摘要/发布时间/链接）"""
    import akshare as ak
    df = ak.stock_news_global_em()
    out = []
    for _, row in df.iterrows():
        ts = _parse_em_time(row.get("发布时间"))
        if ts and start <= ts < end:
            out.append({
                "title": str(row.get("标题", "")).strip(),
                "source": "东方财富",
                "published_at": ts.isoformat(timespec="seconds"),
                "brief": str(row.get("摘要", "")).strip()[:120],
            })
    return out


def _parse_em_time(val):
    """新版东财快讯 发布时间 为 'YYYY-MM-DD HH:MM:SS' 字符串"""
    try:
        return datetime.strptime(str(val).strip(), "%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def fetch_sina(start, end):
    """新浪财经滚动新闻（无需鉴权）"""
    import requests
    url = "https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2516&k=&num=50&page=1"
    resp = requests.get(url, timeout=10, headers={"User-Agent": "Mozilla/5.0"})
    data = resp.json().get("result", {}).get("data", [])
    out = []
    for it in data:
        ts = datetime.fromtimestamp(int(it.get("ctime", 0)))
        if start <= ts < end:
            out.append({
                "title": str(it.get("title", "")).strip(),
                "source": str(it.get("media_name", "新浪财经")),
                "published_at": ts.isoformat(timespec="seconds"),
                "brief": str(it.get("intro", "")).strip()[:120],
            })
    return out


def fetch_hot_stocks():
    """东财热股榜前 20 名称（用于热度加权）"""
    try:
        import akshare as ak
        df = ak.stock_hot_rank_em()
        col = "股票名称" if "股票名称" in df.columns else df.columns[1]
        return [str(n) for n in df[col].head(20).tolist()]
    except Exception:
        return []


def _parse_cn_time(day, tm):
    """把 akshare 的 日期/时间 字段解析为 datetime"""
    try:
        if day is None or tm is None:
            return None
        s = "%s %s" % (str(day).strip(), str(tm).strip())
        return datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def window_range(start_h, end_h):
    """按配置的起止小时计算本窗口的 datetime 范围"""
    now = config.now_cn()
    if start_h > end_h:  # 跨夜窗口
        start = (now - timedelta(days=1)).replace(hour=start_h, minute=0, second=0, microsecond=0)
        end = now.replace(hour=end_h, minute=0, second=0, microsecond=0)
    else:
        # 当前时刻早于窗口结束点（如凌晨补跑），窗口属于前一天
        day = (now - timedelta(days=1)) if now.hour < end_h else now
        start = day.replace(hour=start_h, minute=0, second=0, microsecond=0)
        end = day.replace(hour=end_h, minute=0, second=0, microsecond=0)
    return start, end


def demo_items(n=4):
    """演示模式：生成几条带当前时间的模拟资讯，便于无网络联调"""
    now = config.now_cn()
    samples = [
        ("【演示】两市成交额再破 2 万亿，券商板块走强", "东方财富"),
        ("【演示】央行开展逆回购操作，维护流动性合理充裕", "财联社"),
        ("【演示】国际油价上涨 2%，能源板块活跃", "新浪财经"),
        ("【演示】离岸人民币汇率日内波动加大", "新浪财经"),
    ]
    out = []
    for i, (title, source) in enumerate(samples[:n]):
        ts = now - timedelta(minutes=20 + i * 15)
        out.append({
            "title": title,
            "source": source,
            "published_at": ts.isoformat(timespec="seconds"),
            "brief": "演示数据：由 fetch_news.py --demo 生成，用于联调数据管道。",
        })
    return out


def cluster_topics(raw, ratio=0.6):
    """跨平台话题聚合：标题相似度超过阈值的报道归为同一话题。

    同一话题被越多媒体平台/专业财经渠道报道，代表话题关注度越高，
    热度加成 = (报道平台数 - 1) * 10。
    """
    topics = []
    for it in raw:
        matched = None
        for tp in topics:
            if difflib.SequenceMatcher(None, tp["items"][0]["title"][:40], it["title"][:40]).ratio() > ratio:
                matched = tp
                break
        if matched is not None:
            matched["items"].append(it)
            matched["sources"].add(it["source"])
        else:
            topics.append({"items": [it], "sources": {it["source"]}})
    return topics


def fetch_window(start_h, end_h, limit=40, demo=False):
    """主入口：抓取一个时间窗口内的资讯并打分"""
    if demo:
        raw = demo_items()
    else:
        start, end = window_range(start_h, end_h)
        print("[fetch] window: %s ~ %s" % (start.strftime("%m-%d %H:%M"), end.strftime("%m-%d %H:%M")))
        raw = []
        for fn in (fetch_cls, fetch_em, fetch_sina):
            try:
                items = fn(start, end)
                print("[fetch] %s -> %d 条" % (fn.__name__, len(items)))
                raw.extend(items)
            except Exception as e:
                print("[fetch] %s 失败: %s" % (fn.__name__, e))

        # 去重（同源同标题）
        seen, uniq = set(), []
        for it in raw:
            key = (it["source"], it["title"][:30])
            if key not in seen:
                seen.add(key)
                uniq.append(it)
        raw = uniq

    # 跨平台话题聚合：同一话题被越多平台报道，话题关注度加成越高
    topics = cluster_topics(raw)

    hot_stocks = fetch_hot_stocks() if not demo else []
    events = []
    for i, tp in enumerate(topics[:limit]):
        # 取话题内来源权重最高的报道作为标题与来源代表
        best = max(tp["items"], key=lambda x: SOURCE_WEIGHT.get(x["source"], SOURCE_WEIGHT["default"]))
        text = " ".join(it["title"] for it in tp["items"]) + best.get("brief", "")
        name, country, lat, lng = infer_region(text)
        platforms = len(tp["sources"])
        now = config.now_cn()
        base = score_heat(best["title"], best["source"], hot_stocks)
        events.append({
            "id": "evt_%s_%03d" % (now.strftime("%Y%m%d%H%M%S"), i),
            "title": best["title"],
            "source": best["source"],
            "platforms": platforms,
            "published_at": best["published_at"],
            "category": infer_category(text),
            "heat": min(100, base + (platforms - 1) * 10),  # 跨平台话题关注度加成
            "region": {"name": name, "country": country, "lat": lat, "lng": lng},
            "brief": best.get("brief", ""),
        })
    # 按热度排序
    events.sort(key=lambda e: e["heat"], reverse=True)
    print("[fetch] 共得到 %d 条待 AI 整理事件" % len(events))
    return events


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--window", choices=list(config.WINDOWS.keys()), default="midday")
    ap.add_argument("--demo", action="store_true", help="使用演示数据（无需网络）")
    args = ap.parse_args()

    label = args.window
    _, sh, eh, _ = config.WINDOWS[label]
    events = fetch_window(sh, eh, demo=args.demo)
    print(json.dumps(events[:5], ensure_ascii=False, indent=2))
