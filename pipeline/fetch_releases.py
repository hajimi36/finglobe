# -*- coding: utf-8 -*-
"""FinGlobe - 官方机构近期发布抓取

只读取各机构官网公开的 RSS/Atom 订阅源，或明确配置的官方 API。
不抓取新闻媒体、商业聚合站，也不摘录来源正文；只保存标题、日期、链接和官方来源信息。
没有订阅源的机构由前端展示官网入口。

用法:
  python pipeline/fetch_releases.py
  python pipeline/fetch_releases.py --limit 4
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config

ROOT = Path(__file__).resolve().parent.parent
FEEDS_FILE = Path(__file__).resolve().parent / "release_feeds.json"
SOURCES_FILE = ROOT / "data" / "sources.json"
SOURCE_REGISTRY = Path(__file__).resolve().parent / "sources.json"
OUT_JSON = ROOT / "data" / "releases.json"
OUT_JS = ROOT / "data" / "releases.js"

UA = {
    "User-Agent": "FinGlobe/1.0 (official source directory; contact: local project)",
    "Accept": "application/rss+xml,application/atom+xml,text/xml,application/xml,application/json,*/*;q=0.8",
}
MAX_AGE_DAYS = 365
FUTURE_TOLERANCE = timedelta(days=1)

DATA_KEYWORDS = (
    "data", "statistic", "indicator", "gdp", "inflation", "cpi", "ppi", "price",
    "employment", "unemployment", "payroll", "job", "labour", "labor", "wage",
    "trade", "retail", "industrial", "manufactur", "production", "survey",
    "census", "population", "housing", "construction", "productivity", "money supply",
    "credit", "reserves", "debt", "balance of payments", "fiscal", "budget",
    "economic", "economy", "growth", "output", "index", "statistics",
    "统计", "数据", "物价", "就业", "经济", "增长", "通胀",
    "指标", "金融统计",
)
POLICY_KEYWORDS = (
    "policy", "regulation", "regulatory", "rule", "law", "act", "legislation",
    "directive", "decision", "rate", "interest rate", "monetary", "fiscal",
    "tax", "treasury", "sanction", "consultation", "guidance", "framework",
    "strategy", "plan", "order", "resolution", "statement", "speech", "minutes",
    "deliberation", "enforcement", "licence", "license", "supervision", "review",
    "reform", "proposal", "approval", "appointment", "announcement",
    "政策", "法规", "监管", "利率", "决议", "公告", "征求意见",
)


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def clean_text(value) -> str:
    if value is None:
        return ""
    text = "".join(value.itertext()) if not isinstance(value, str) else value
    return re.sub(r"\s+", " ", text).strip()


def parse_date(value: str):
    if not value:
        return None
    value = value.strip()
    dt = None
    try:
        dt = parsedate_to_datetime(value)
    except Exception:
        dt = None
    if dt is None:
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except Exception:
            dt = None
    if dt is None:
        for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"):
            try:
                dt = datetime.strptime(value, fmt)
                break
            except Exception:
                dt = None
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_url(base: str, link: str) -> str:
    if not link:
        return ""
    if link.startswith("//"):
        link = "https:" + link
    elif link.startswith("www."):
        link = "https://" + link
    url = urljoin(base, link.strip())
    p = urlparse(url)
    return url if p.scheme in ("http", "https") and p.netloc else ""


def item_date(el):
    for child in el:
        if local_name(child.tag) in ("pubdate", "published", "updated", "date", "dc:date"):
            dt = parse_date(clean_text(child))
            if dt:
                return dt
    # 有些官方 RSS 把日期放在 HTML 描述里的 <time datetime="..."> 中（如 ESMA）。
    for child in el:
        if local_name(child.tag) in ("description", "summary", "content"):
            text = "".join(child.itertext())
            m = re.search(r'datetime=["\']([^"\']+)["\']', text)
            if m:
                dt = parse_date(m.group(1))
                if dt:
                    return dt
    return None


def item_link(el, base: str) -> str:
    fallback = ""
    for child in el:
        if local_name(child.tag) != "link":
            continue
        href = child.attrib.get("href") or clean_text(child)
        rel = (child.attrib.get("rel") or "alternate").lower()
        if rel in ("alternate", "", "enclosure") or not fallback:
            fallback = normalize_url(base, href)
        if rel == "alternate" and fallback:
            return fallback
    if fallback:
        return fallback
    for child in el:
        if local_name(child.tag) in ("guid", "id"):
            u = normalize_url(base, clean_text(child))
            if u:
                return u
    return ""


def parse_feed(content: bytes, base_url: str):
    root = ET.fromstring(content)
    out = []
    for el in root.iter():
        if local_name(el.tag) not in ("item", "entry"):
            continue
        title = ""
        for child in el:
            if local_name(child.tag) == "title":
                title = clean_text(child)
                break
        if not title:
            continue
        url = item_link(el, base_url)
        if not url:
            continue
        pub = item_date(el)
        out.append({"title": title, "url": url, "published": pub})
    return out


def fetch_feed(url: str, timeout: int = 25):
    r = requests.get(url, headers=UA, timeout=timeout, allow_redirects=True)
    r.raise_for_status()
    ctype = (r.headers.get("content-type") or "").lower()
    if "json" in ctype:
        return [], True
    return parse_feed(r.content, r.url), True


def fetch_api(source_id: str, spec: dict, now_utc: datetime):
    kind = spec.get("type")
    if kind == "hkma_press":
        r = requests.get(spec["url"], headers=UA, timeout=25)
        r.raise_for_status()
        payload = r.json()
        out = []
        for row in payload.get("result", {}).get("records", []):
            title = clean_text(row.get("title") or "")
            url = row.get("link") or ""
            date = parse_date(row.get("date") or "")
            if not title or not date:
                continue
            out.append({"title": title, "url": url, "published": date})
        return out
    if kind != "federal_register":
        raise ValueError("unsupported api type: %r" % kind)
    per_page = int(spec.get("per_page", 5))
    days = int(spec.get("days", 365))
    since = (now_utc - timedelta(days=days)).strftime("%Y-%m-%d")
    params = {
        "per_page": per_page,
        "order": "newest",
        "conditions[publication_date][gte]": since,
    }
    r = requests.get(spec["url"], headers=UA, params=params, timeout=25)
    r.raise_for_status()
    payload = r.json()
    out = []
    for row in payload.get("results", []):
        title = clean_text(row.get("title") or "")
        url = row.get("html_url") or row.get("pdf_url") or ""
        date = parse_date(row.get("publication_date") or "")
        if not title or not date:
            continue
        out.append({"title": title, "url": url, "published": date})
    return out


def classify(title: str, forced: str | None, source_type: str) -> str:
    if forced in ("data", "policy", "news"):
        return forced
    text = title.lower()
    if any(k in text for k in DATA_KEYWORDS):
        return "data"
    if any(k in text for k in POLICY_KEYWORDS):
        return "policy"
    if source_type == "statistics":
        return "data"
    if source_type in ("central-bank", "policy", "regulator"):
        return "policy"
    return "news"


def make_item(source, title, url, date, kind, existing_ids, now_utc: datetime):
    age = now_utc - date
    if age > timedelta(days=MAX_AGE_DAYS) or age < -FUTURE_TOLERANCE:
        return None
    if not (url.startswith("http://") or url.startswith("https://")):
        return None
    raw = source["id"] + "|" + url + "|" + title
    iid = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]
    if iid in existing_ids:
        return None
    existing_ids.add(iid)
    return {
        "id": iid,
        "source_id": source["id"],
        "source_name": source.get("name", ""),
        "country": source.get("country", ""),
        "iso": source.get("iso", ""),
        "region": source.get("region", ""),
        "title": title,
        "url": url,
        "published_at": date.astimezone(timezone.utc).replace(microsecond=0).isoformat(),
        "kind": kind,
    }


def fetch_source(source, cfg, now_utc, limit=4):
    """返回 (items, ok)。ok=False 表示配置的源全部网络失败，可用于保留旧数据。"""
    feeds = cfg.get("feeds", {}).get(source["id"], [])
    apis = cfg.get("apis", {})
    found = []
    attempted = False
    ok = False
    for spec in feeds:
        attempted = True
        url = spec.get("url")
        if not url:
            continue
        try:
            rows, _ = fetch_feed(url)
            ok = True
            for row in rows:
                row["kind_forced"] = spec.get("kind")
                row["feed_url"] = url
                found.append(row)
        except Exception as e:
            print("[releases] feed failed %s %s: %s" % (source["id"], url, type(e).__name__))
    if source["id"] in apis:
        attempted = True
        spec = apis[source["id"]]
        try:
            rows = fetch_api(source["id"], spec, now_utc)
            ok = True
            for row in rows:
                row["kind_forced"] = spec.get("kind")
                row["feed_url"] = spec.get("url", "")
                found.append(row)
        except Exception as e:
            print("[releases] api failed %s: %s" % (source["id"], type(e).__name__))
    if not attempted or not ok:
        return [], False
    found = [row for row in found if row.get("published")]
    found.sort(key=lambda r: r["published"], reverse=True)
    existing = set()
    items = []
    for row in found:
        item = make_item(source, row["title"], row["url"], row["published"],
                         classify(row["title"], row.get("kind_forced"), source.get("type")), existing, now_utc)
        if item:
            items.append(item)
        if len(items) >= limit:
            break
    return items, True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=4, help="每个机构最多保留的条目数")
    args = ap.parse_args()

    cfg = json.loads(FEEDS_FILE.read_text(encoding="utf-8"))
    source_file = SOURCES_FILE if SOURCES_FILE.exists() else SOURCE_REGISTRY
    src_data = json.loads(source_file.read_text(encoding="utf-8"))
    sources = {s["id"]: s for s in src_data.get("items", [])}
    now_utc = datetime.now(timezone.utc)

    configured = set(cfg.get("feeds", {})) | set(cfg.get("apis", {}))
    missing = sorted(sid for sid in configured if sid not in sources)
    for sid in missing:
        print("[releases] warning: feed configured for unknown source %s" % sid)

    # 旧数据参与增量合并：旧条目即使不在最新 feed 中也参与合并，再按发布时间
    # 保留每源最新 limit 条；ID 与 source+url 去重。网络失败时同样作为兜底。
    old_items = {}
    if OUT_JSON.exists():
        try:
            old_payload = json.loads(OUT_JSON.read_text(encoding="utf-8"))
            for item in old_payload.get("items", []):
                old_items.setdefault(item.get("source_id"), []).append(item)
        except Exception:
            old_items = {}

    def worker(sid):
        source = sources.get(sid)
        if not source:
            return sid, [], False
        return sid, *fetch_source(source, cfg, now_utc, args.limit)

    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for sid, items, ok in pool.map(worker, sorted(configured)):
            results[sid] = (items, ok)

    items = []
    ok_count = 0
    new_count = 0
    for sid in sorted(results):
        got, ok = results[sid]
        if ok:
            ok_count += 1
        elif not got:
            got = []
        old = old_items.get(sid, [])
        old_ids = {it.get("id") for it in old}
        new_count += sum(1 for it in got if it.get("id") not in old_ids)
        # source + url 也必须唯一：避免同一条政策在标题/时间微调后重复进入列表。
        merged = {}
        for it in old + got:
            iid = it.get("id")
            if not iid or iid in merged:
                continue
            key = (it.get("source_id"), it.get("url"))
            if any((x.get("source_id"), x.get("url")) == key for x in merged.values()):
                continue
            published = parse_date(it.get("published_at") or "")
            if published and now_utc - published > timedelta(days=MAX_AGE_DAYS):
                continue
            merged[iid] = it
        combined = sorted(
            merged.values(),
            key=lambda x: x.get("published_at") or "",
            reverse=True,
        )
        for it in combined[: args.limit]:
            items.append(it)
    items.sort(key=lambda x: x.get("published_at") or "", reverse=True)

    payload = {
        "updated_at": config.now_cn().isoformat(timespec="seconds"),
        "note": "近期发布来自各机构官网公开的 RSS/Atom 或官方 API；其余机构由前端展示官网入口。",
        "feed_count": len(configured),
        "ok_count": ok_count,
        "configured_sources": sorted(configured),
        "items": items,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    OUT_JS.write_text(
        "/* FinGlobe 自动生成，请勿手工编辑；配置源 pipeline/release_feeds.json，由 pipeline/fetch_releases.py 生成 */\n"
        "window.RELEASES_DATA = %s;\n" % json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("[releases] 已写入 data/releases.json 与 data/releases.js，共 %d 条，新增 %d 条，源 %d/%d 成功" % (
        len(items), new_count, ok_count, len(configured),
    ))
    if not items:
        print("[releases] 当前没有可用条目", file=sys.stderr)


if __name__ == "__main__":
    main()
