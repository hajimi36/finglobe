# -*- coding: utf-8 -*-
"""FinGlobe - 市场指数行情（官方公开源）

只从官方交易所/官方指数发布机构公开接口读取指数数据：
  - 上海证券交易所（上证指数、沪深300、科创50）
  - 深圳证券交易所（深证成指、创业板指）
  - Nasdaq（纳斯达克100、纳斯达克综合）
  - 日本经济新闻社官方指数站点（日经225）
  - 德意志交易所官方站点（德国DAX30）

容错策略：逐个来源抓取；失败项优先保留上一次的官方数据；
全部官方源都失败时保留上次数据，不写入演示数据；--demo 才写演示。
"""
import argparse
import json
import re
import time
from html import unescape

import requests

import config

MARKET_JSON = config.DATA_DIR / "market.json"
MARKET_JS = config.DATA_DIR / "market.js"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120 Safari/537.36",
}

# 保留原看板中的指数名称，把抓取来源全部换成官方公开源。
# 恒生指数/恒生科技/道琼斯/标普500 目前没有稳定可用的免费官方接口，暂不列入。
INDEX_LIST = [
    {"code": "000001", "name": "上证指数", "provider": "sse", "source": "上海证券交易所"},
    {"code": "399001", "name": "深证成指", "provider": "szse", "source": "深圳证券交易所"},
    {"code": "399006", "name": "创业板指", "provider": "szse", "source": "深圳证券交易所"},
    {"code": "000300", "name": "沪深300", "provider": "sse", "source": "上海证券交易所"},
    {"code": "000688", "name": "科创50", "provider": "sse", "source": "上海证券交易所"},
    {"code": "NDX", "name": "纳斯达克100", "provider": "nasdaq", "source": "Nasdaq"},
    {"code": "COMP", "name": "纳斯达克综合", "provider": "nasdaq", "source": "Nasdaq"},
    {"code": "N225", "name": "日经225", "provider": "nikkei", "source": "日本经济新闻社指数"},
    {"code": "GDAXI", "name": "德国DAX30", "provider": "dax", "source": "德意志交易所"},
]

NAME_BY_CODE = {x["code"]: x["name"] for x in INDEX_LIST}
PROVIDER_BY_CODE = {x["code"]: x["provider"] for x in INDEX_LIST}
SOURCE_BY_CODE = {x["code"]: x["source"] for x in INDEX_LIST}


def _session_get(url, params=None, headers=None, timeout=20, retries=3):
    """官方接口请求：带有限重试。"""
    h = dict(HEADERS)
    if headers:
        h.update(headers)
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.get(url, params=params, headers=h, timeout=timeout)
            resp.raise_for_status()
            return resp
        except Exception as e:  # noqa: BLE001 - 网络源失败时统一降级
            last_err = e
            if attempt < retries:
                time.sleep(2 * attempt)
    raise RuntimeError(str(last_err))


def _num(value):
    return float(str(value).replace(",", "").replace("%", "").replace("+", "").strip())


def fetch_sse(codes):
    """上海证券交易所官方快照接口。"""
    out = {}
    for code in codes:
        r = _session_get(
            "https://yunhq.sse.com.cn:32042/v1/sh1/snap/%s" % code,
            params={"select": "name,last,chg_rate,change,prev_close"},
            headers={"Referer": "https://www.sse.com.cn/"},
        )
        j = r.json()
        snap = j.get("snap") or []
        if len(snap) < 4:
            raise RuntimeError("上交所返回空快照: %s" % code)
        out[code] = {
            "code": code,
            "name": NAME_BY_CODE[code],
            "price": round(_num(snap[1]), 2),
            "change_pct": round(_num(snap[2]), 2),
            "change": round(_num(snap[3]), 2),
        }
    return out


def fetch_szse(codes):
    """深圳证券交易所官方行情接口。"""
    out = {}
    for code in codes:
        r = _session_get(
            "https://www.szse.cn/api/market/ssjjhq/getTimeData",
            params={"marketId": "1", "code": code},
            headers={"Referer": "https://www.szse.cn/market/trend/index.html"},
        )
        data = (r.json() or {}).get("data") or {}
        if not data or data.get("now") in (None, ""):
            raise RuntimeError("深交所返回空行情: %s" % code)
        out[code] = {
            "code": code,
            "name": NAME_BY_CODE[code],
            "price": round(_num(data["now"]), 2),
            "change_pct": round(_num(data.get("deltaPercent", 0)), 2),
            "change": round(_num(data.get("delta", 0)), 2),
        }
    return out


def fetch_nasdaq(codes):
    """Nasdaq 官方指数快照接口。"""
    out = {}
    for code in codes:
        r = _session_get(
            "https://api.nasdaq.com/api/quote/%s/info?assetclass=index" % code,
            headers={"Referer": "https://www.nasdaq.com/"},
        )
        j = r.json()
        data = j.get("data") or {}
        p = data.get("primaryData") or {}
        if not p.get("lastSalePrice"):
            raise RuntimeError("Nasdaq 返回空行情: %s" % code)
        out[code] = {
            "code": code,
            "name": NAME_BY_CODE[code],
            "price": round(_num(p["lastSalePrice"]), 2),
            "change_pct": round(_num(p.get("percentageChange", 0)), 2),
            "change": round(_num(p.get("netChange", 0)), 2),
        }
    return out


def fetch_nikkei(codes):
    """Nikkei 官方指数站点。当前页面包含指数表，解析日经225行。"""
    r = _session_get("https://indexes.nikkei.co.jp/en/nkave/index")
    html = unescape(r.text)
    m = re.search(
        r'<div class="name">\s*<a[^>]*>Nikkei Stock Average \(Nikkei 225\)</a>.*?'
        r'<div class="value">([\d,.]+)</div>.*?'
        r'<span class="change">([-+]?[\d,.]+)</span>\s*'
        r'<span class="range">([-+]?[\d.]+%)</span>',
        html,
        re.S,
    )
    if not m:
        raise RuntimeError("Nikkei 页面未找到日经225行情")
    out = {}
    for code in codes:
        if code != "N225":
            continue
        out[code] = {
            "code": code,
            "name": NAME_BY_CODE[code],
            "price": round(_num(m.group(1)), 2),
            "change": round(_num(m.group(2)), 2),
            "change_pct": round(_num(m.group(3)), 2),
        }
    return out


def fetch_dax(codes):
    """德意志交易所官方指数页面。读取页面内嵌的 XETR DAX 报价对象。"""
    r = _session_get("https://www.boerse-frankfurt.de/index/dax")
    html = r.text
    m = re.search(r'price_information[^"]*DE0008469008[^"]*":\{([^{}]+)\}', html)
    if not m:
        raise RuntimeError("德意志交易所页面未找到 DAX 报价")
    obj = json.loads("{" + m.group(1) + "}")
    out = {}
    for code in codes:
        if code != "GDAXI":
            continue
        out[code] = {
            "code": code,
            "name": NAME_BY_CODE[code],
            "price": round(_num(obj["lastPrice"]), 2),
            "change_pct": round(_num(obj.get("changeToPrevDayInPercent", 0)), 2),
            "change": round(_num(obj.get("changeToPrevDayAbsolute", 0)), 2),
        }
    return out


PROVIDERS = {
    "sse": fetch_sse,
    "szse": fetch_szse,
    "nasdaq": fetch_nasdaq,
    "nikkei": fetch_nikkei,
    "dax": fetch_dax,
}


def fetch_live():
    """按 provider 分组抓取；返回 {code: quote}，失败的 provider 不抛出。"""
    grouped = {}
    for item in INDEX_LIST:
        grouped.setdefault(item["provider"], []).append(item["code"])
    out = {}
    for provider, codes in grouped.items():
        try:
            got = PROVIDERS[provider](codes)
            out.update(got)
            print("[quotes] %s -> %d 个指数" % (provider, len(got)))
        except Exception as e:  # noqa: BLE001
            print("[quotes] %s 失败: %s" % (provider, str(e)[:160]))
    return out


def demo_quotes():
    """演示行情（固定样例，仅供联调，不代表真实数据）。"""
    rows = [
        ("000001", "上证指数", 3629.10, -0.65, -23.61),
        ("399001", "深证成指", 10684.36, -1.03, -110.74),
        ("399006", "创业板指", 2316.96, -0.96, -22.35),
        ("000300", "沪深300", 3989.75, -0.68, -27.20),
        ("000688", "科创50", 1012.33, 1.28, 12.80),
        ("NDX", "纳斯达克100", 23587.96, 1.09, 253.62),
        ("COMP", "纳斯达克综合", 21000.00, 0.50, 104.50),
        ("N225", "日经225", 57564.61, -3.76, -2249.43),
        ("GDAXI", "德国DAX30", 25315.60, -1.13, -289.45),
    ]
    return [
        {"code": c, "name": n, "price": p, "change_pct": pct, "change": ch,
         "source": SOURCE_BY_CODE[c]}
        for c, n, p, pct, ch in rows
    ]


def _load_last():
    try:
        return json.loads(MARKET_JSON.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write(data):
    MARKET_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    MARKET_JS.write_text(
        "/* FinGlobe 自动生成的市场行情数据（官方公开源） */\nwindow.MARKET_DATA = %s;\n"
        % json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def refresh(demo=False):
    """主入口：抓取官方指数并写入；失败项保留旧数据和可用来源。"""
    last = _load_last()
    if demo:
        quotes = demo_quotes()
        print("[quotes] 使用演示行情")
    else:
        fetched = fetch_live()
        old_map = {q.get("code"): q for q in (last or {}).get("quotes", [])}
        if not fetched and last:
            print("[quotes] 官方源全部失败，保留上次数据（%s）" % last.get("updated_at", ""))
            return last.get("quotes", [])
        if not fetched and not last:
            raise RuntimeError("所有官方行情源均不可用，且没有历史数据")

        quotes = []
        for spec in INDEX_LIST:
            code = spec["code"]
            q = fetched.get(code) or old_map.get(code)
            if not q:
                print("[quotes] 缺少行情且无历史值，跳过: %s" % code)
                continue
            q = dict(q)
            q["name"] = spec["name"]
            q["source"] = spec["source"]
            quotes.append(q)
        if not quotes:
            raise RuntimeError("官方源没有可用行情，且历史数据中也没有可用指数")
        if len(fetched) < len(INDEX_LIST):
            print("[quotes] 使用官方源 %d/%d 个指数已更新，其余保留旧值"
                  % (len(fetched), len(INDEX_LIST)))

    data = {
        "updated_at": config.now_cn().isoformat(timespec="seconds"),
        "quotes": quotes,
    }
    _write(data)
    return quotes


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true")
    args = ap.parse_args()
    refresh(demo=args.demo)
