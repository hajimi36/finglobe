# -*- coding: utf-8 -*-
"""FinGlobe - 市场指数行情抓取

数据源: 东方财富公开行情接口（无需鉴权）:
  https://push2.eastmoney.com/api/qt/ulist.np/get
容错策略: 失败/限频时保留上一次数据（data/market.json），绝不写空数据。

用法:
  python quotes.py            # 抓取并写入 data/market.js + market.json
  python quotes.py --demo     # 写演示行情（无网络联调用）
"""
import argparse
import json
import re
import time
from datetime import datetime

import requests

import config

MARKET_JSON = config.DATA_DIR / "market.json"
MARKET_JS = config.DATA_DIR / "market.js"

# secid -> 展示名称
INDEX_LIST = [
    ("1.000001", "上证指数"),
    ("0.399001", "深证成指"),
    ("0.399006", "创业板指"),
    ("1.000300", "沪深300"),
    ("1.000688", "科创50"),
    ("100.HSI", "恒生指数"),
    ("100.HSTECH", "恒生科技"),
    ("100.NDX", "纳斯达克"),
    ("100.DJIA", "道琼斯"),
    ("100.SPX", "标普500"),
    ("100.N225", "日经225"),
    ("100.GDAXI", "德国DAX30"),
]

URL = "https://push2.eastmoney.com/api/qt/ulist.np/get"


def fetch_quotes():
    """返回 [{code,name,price,change_pct,change}]，失败抛异常"""
    secids = ",".join(code for code, _ in INDEX_LIST)
    name_map = dict(INDEX_LIST)
    last_err = None
    for attempt in range(1, 4):
        try:
            resp = requests.get(URL, params={
                "secids": secids, "fields": "f2,f3,f4,f12,f14",
                "fltt": "2", "invt": "2",
            }, timeout=10, headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
                "Referer": "https://quote.eastmoney.com/",
            })
            diff = resp.json()["data"]["diff"]
            out = []
            for x in diff:
                if x.get("f2") is None or x.get("f14") is None:
                    continue  # 该代码无行情（如非交易时段的新品种），跳过
                out.append({
                    "code": x["f12"],
                    "name": name_map.get(x["f12"], x["f14"]),
                    "price": round(float(x["f2"]), 2),
                    "change_pct": round(float(x.get("f3") or 0), 2),
                    "change": round(float(x.get("f4") or 0), 2),
                })
            if out:
                return out
            last_err = "返回空数据"
        except Exception as e:
            last_err = str(e)
            print("[quotes] 第 %d 次抓取失败: %s" % (attempt, e))
            time.sleep(4 * attempt)
    raise RuntimeError("行情抓取失败: " + (last_err or "未知错误"))


def fetch_sina():
    """新浪财经行情（备用源，需 Referer）"""
    symbols = [
        ("s_sh000001", "上证指数", "cn"),
        ("s_sz399001", "深证成指", "cn"),
        ("s_sz399006", "创业板指", "cn"),
        ("s_sh000300", "沪深300", "cn"),
        ("s_sh000688", "科创50", "cn"),
        ("int_hangseng", "恒生指数", "int"),
        ("rt_hkHSTECH", "恒生科技", "hk"),
        ("int_nasdaq", "纳斯达克", "int"),
        ("int_dji", "道琼斯", "int"),
        ("int_sp500", "标普500", "int"),
        ("int_nikkei", "日经225", "int"),
        ("int_dax30", "德国DAX30", "int"),
    ]
    url = "https://hq.sinajs.cn/list=" + ",".join(s[0] for s in symbols)
    resp = requests.get(url, timeout=10, headers={
        "User-Agent": "Mozilla/5.0",
        "Referer": "https://finance.sina.com.cn",
    })
    resp.encoding = "gbk"
    out = []
    for sym, disp, kind in symbols:
        m = re.search(r'hq_str_%s="([^"]*)"' % re.escape(sym), resp.text)
        if not m or not m.group(1):
            continue
        parts = m.group(1).split(",")
        try:
            if kind == "hk":
                price, chg, pct = float(parts[6]), float(parts[7]), float(parts[8])
            else:  # cn / int 均为: 名称,最新,涨跌额,涨跌幅
                price, chg, pct = float(parts[1]), float(parts[2]), float(parts[3])
            out.append({
                "code": sym,
                "name": disp,
                "price": round(price, 2),
                "change_pct": round(pct, 2),
                "change": round(chg, 2),
            })
        except Exception:
            continue
    if not out:
        raise RuntimeError("新浪行情解析为空")
    return out


def demo_quotes():
    """演示行情（固定样例，仅供联调）"""
    return [
        {"code": "000001", "name": "上证指数", "price": 3629.10, "change_pct": -0.65, "change": -23.61},
        {"code": "399001", "name": "深证成指", "price": 10684.36, "change_pct": -1.03, "change": -110.74},
        {"code": "399006", "name": "创业板指", "price": 2316.96, "change_pct": -0.96, "change": -22.35},
        {"code": "000300", "name": "沪深300", "price": 3989.75, "change_pct": -0.68, "change": -27.20},
        {"code": "000688", "name": "科创50", "price": 1012.33, "change_pct": 1.28, "change": 12.80},
        {"code": "HSI", "name": "恒生指数", "price": 22227.41, "change_pct": -0.88, "change": -197.02},
        {"code": "HSTECH", "name": "恒生科技", "price": 5870.44, "change_pct": 3.02, "change": 172.05},
        {"code": "NDX", "name": "纳斯达克", "price": 23587.96, "change_pct": 1.09, "change": 253.62},
        {"code": "DJIA", "name": "道琼斯", "price": 48993.88, "change_pct": -0.31, "change": -154.71},
        {"code": "SPX", "name": "标普500", "price": 7066.17, "change_pct": 0.28, "change": 19.60},
        {"code": "N225", "name": "日经225", "price": 57564.61, "change_pct": -3.76, "change": -2249.43},
        {"code": "GDAXI", "name": "德国DAX30", "price": 25315.60, "change_pct": -1.13, "change": -289.45},
    ]


def _load_last():
    try:
        return json.loads(MARKET_JSON.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write(data):
    MARKET_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    MARKET_JS.write_text(
        "/* FinGlobe 自动生成的市场行情数据 */\nwindow.MARKET_DATA = %s;\n"
        % json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def refresh(demo=False):
    """主入口：双源抓取并写入；全部失败时保留旧数据"""
    if demo:
        quotes = demo_quotes()
        print("[quotes] 使用演示行情")
    else:
        quotes = None
        for name, fn in (("东方财富", fetch_quotes), ("新浪财经", fetch_sina)):
            try:
                quotes = fn()
                print("[quotes] %s 抓取到 %d 个指数" % (name, len(quotes)))
                break
            except Exception as e:
                print("[quotes] %s 失败: %s" % (name, str(e)[:120]))
        if quotes is None:
            last = _load_last()
            if last:
                print("[quotes] 双源失败，保留上次数据（%s）" % last.get("updated_at", ""))
                return last["quotes"]
            print("[quotes] 双源失败且无历史数据，写入演示行情兜底")
            quotes = demo_quotes()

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
