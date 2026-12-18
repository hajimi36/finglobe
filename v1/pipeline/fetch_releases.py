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
import html
import json
import re
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from defusedxml import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config

ROOT = Path(__file__).resolve().parent.parent
FEEDS_FILE = Path(__file__).resolve().parent / "release_feeds.json"
SOURCES_FILE = ROOT / "data" / "sources.json"
SOURCE_REGISTRY = Path(__file__).resolve().parent / "sources.json"
OUT_JSON = ROOT / "data" / "releases.json"
OUT_JS = ROOT / "data" / "releases.js"

UA = {
    "User-Agent": "FinGlobe/1.0 (open-source official-source directory; contact: https://github.com/hajimi36/finglobe/issues)",
    "Accept": "application/rss+xml,application/atom+xml,text/xml,application/xml,application/json,*/*;q=0.8",
}
REQUEST_INTERVAL_SECONDS = 1.0
REQUEST_MAX_ATTEMPTS = 3
MAX_FEED_BYTES = 4 * 1024 * 1024
_REQUEST_LOCK = threading.Lock()
_HOST_LAST_REQUEST = {}


def polite_get(url: str, **kwargs):
    """Small open-source crawler etiquette: identify, pace each host, and back off on retryable responses.

    It never bypasses logins, CAPTCHAs, or access controls. A 403/404 is returned to the caller.
    """
    host = urlparse(url).netloc.lower()
    response = None
    for attempt in range(REQUEST_MAX_ATTEMPTS):
        with _REQUEST_LOCK:
            wait = _HOST_LAST_REQUEST.get(host, 0.0) + REQUEST_INTERVAL_SECONDS - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            _HOST_LAST_REQUEST[host] = time.monotonic()
        response = requests.get(url, **kwargs)
        if response.status_code not in (429, 500, 502, 503, 504):
            return response
        if attempt + 1 >= REQUEST_MAX_ATTEMPTS:
            break
        retry_after = response.headers.get("Retry-After", "")
        try:
            delay = float(retry_after)
        except (TypeError, ValueError):
            delay = 1.5 * (attempt + 1)
        response.close()
        time.sleep(min(30.0, max(1.0, delay)))
    return response


def read_limited_bytes(response, limit=MAX_FEED_BYTES):
    """Read a streaming response with a hard byte cap before XML parsing."""
    declared = response.headers.get("Content-Length")
    if declared:
        try:
            if int(declared) > limit:
                raise ValueError("feed too large: declared %s bytes" % declared)
        except ValueError:
            raise
    chunks = []
    total = 0
    for chunk in response.iter_content(64 * 1024):
        if not chunk:
            continue
        total += len(chunk)
        if total > limit:
            raise ValueError("feed too large: exceeded %d bytes" % limit)
        chunks.append(chunk)
    return b"".join(chunks)
MAX_AGE_DAYS = 365
FUTURE_TOLERANCE = timedelta(days=1)
TRANSLATE_URL = "https://clients5.google.com/translate_a/t"
TRANSLATE_FALLBACK_URL = "https://api.mymemory.translated.net/get"
TRANSLATE_TIMEOUT = 25
TRANSLATE_BATCH_ITEMS = 12
TRANSLATE_BATCH_CHARS = 2200
CJK_RE = re.compile(r"[\u3400-\u9fff]")
KANA_RE = re.compile(r"[\u3040-\u30ff]")
HANGUL_RE = re.compile(r"[\u1100-\u11ff\uac00-\ud7af]")
TRUNCATED_TITLE_RE = re.compile(r"(?:\.\.\.|…)\s*$")
# 机器翻译后的金融术语校正；只在标题中文结果上做轻量后处理。
TRANSLATION_FIXES = (
    ("总督采访笔录", "行长采访实录"),
    ("总督", "行长"),
    ("副州长", "副行长"),
    ("州长", "行长"),
    ("指数挂钩库存股", "通胀挂钩国债"),
    ("综合磁带提供商", "统一行情数据提供商"),
    ("资助再保险", "融资型再保险"),
    ("香港年会", "香港年金公司"),
    ("考试峰会", "检查峰会"),
    ("媒体报道：大温哥华", "媒体见面会：大温哥华"),
)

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
    r = polite_get(url, headers=UA, timeout=timeout, allow_redirects=True, stream=True)
    try:
        r.raise_for_status()
        ctype = (r.headers.get("content-type") or "").lower()
        if "json" in ctype:
            return [], True
        content = read_limited_bytes(r)
        return parse_feed(content, r.url), True
    finally:
        r.close()


def fetch_api(source_id: str, spec: dict, now_utc: datetime):
    kind = spec.get("type")
    if kind == "hkma_press":
        r = polite_get(spec["url"], headers=UA, timeout=25)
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
    r = polite_get(spec["url"], headers=UA, params=params, timeout=25)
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


def translation_batches(titles: list[str]):
    batch = []
    size = 0
    for title in titles:
        add = len(title) + 12
        if batch and (len(batch) >= TRANSLATE_BATCH_ITEMS or size + add > TRANSLATE_BATCH_CHARS):
            yield batch
            batch = []
            size = 0
        batch.append(title)
        size += add
    if batch:
        yield batch


def translate_google(titles: list[str]) -> list[str]:
    params = [("client", "dict-chrome-ex"), ("sl", "auto"), ("tl", "zh-CN")]
    params += [("q", title) for title in titles]
    r = polite_get(TRANSLATE_URL, params=params, headers=UA, timeout=TRANSLATE_TIMEOUT)
    r.raise_for_status()
    data = r.json()
    if isinstance(data, str):
        data = [data]
    if isinstance(data, list) and data and isinstance(data[0], list):
        data = [row[0] if isinstance(row, list) and row else row for row in data]
    if not isinstance(data, list) or len(data) != len(titles):
        raise ValueError("translation response shape mismatch")
    return [html.unescape(str(value)).strip() for value in data]


def translate_mymemory(title: str) -> str:
    r = polite_get(
        TRANSLATE_FALLBACK_URL,
        params={"q": title, "langpair": "autodetect|zh-CN"},
        headers=UA,
        timeout=TRANSLATE_TIMEOUT,
    )
    r.raise_for_status()
    data = r.json()
    if str(data.get("responseStatus")) != "200":
        raise ValueError("mymemory status %s" % data.get("responseStatus"))
    return html.unescape((data.get("responseData") or {}).get("translatedText") or "").strip()


def normalize_title_zh(value: str) -> str:
    text = html.unescape(str(value or "")).strip()
    for old, new in TRANSLATION_FIXES:
        text = text.replace(old, new)
    return text


def translate_titles(titles: list[str]) -> dict[str, str]:
    unique = []
    for title in titles:
        if title and title not in unique:
            unique.append(title)
    result: dict[str, str] = {}
    for batch in translation_batches(unique):
        try:
            translated = translate_google(batch)
        except Exception as exc:  # noqa: BLE001
            print("[releases] 主翻译接口失败，回退逐条翻译：%s" % exc, file=sys.stderr)
            continue
        for title, value in zip(batch, translated):
            if value:
                result[title] = normalize_title_zh(value)
    for title in unique:
        if title in result:
            continue
        try:
            value = translate_mymemory(title)
            if value:
                result[title] = normalize_title_zh(value)
        except Exception as exc:  # noqa: BLE001
            print("[releases] 标题翻译失败：%s (%s)" % (title[:80], exc), file=sys.stderr)
        time.sleep(0.12)
    return result


def is_chinese_title(title: str) -> bool:
    return bool(CJK_RE.search(title)) and not KANA_RE.search(title) and not HANGUL_RE.search(title)


def resolve_full_title(title: str, url: str) -> str:
    """官方 RSS 偶尔把标题截断成 "..."，此时从官方文章页 <title> 取回完整标题。"""
    if not title or not url or not TRUNCATED_TITLE_RE.search(title):
        return title
    prefix = TRUNCATED_TITLE_RE.sub("", title).strip()
    try:
        r = polite_get(url, headers=UA, timeout=TRANSLATE_TIMEOUT)
        r.raise_for_status()
        if not r.encoding or r.encoding.lower() == "iso-8859-1":
            r.encoding = r.apparent_encoding
        m = re.search(r"<title[^>]*>(.*?)</title>", r.text, re.S | re.I)
        if not m:
            return title
        full = clean_text(html.unescape(m.group(1)))
        if prefix and prefix not in full:
            return title
        return full
    except Exception as exc:  # noqa: BLE001
        print("[releases] 完整标题读取失败：%s (%s)" % (url, exc), file=sys.stderr)
        return title


def expand_truncated_titles(items: list[dict]):
    for item in items:
        old = (item.get("title") or "").strip()
        full = resolve_full_title(old, item.get("url") or "")
        if full and full != old:
            item["title"] = full
            item.pop("title_zh", None)


def ensure_title_zh(items: list[dict]):
    pending = []
    for item in items:
        title = (item.get("title") or "").strip()
        if item.get("title_zh"):
            item["title_zh"] = normalize_title_zh(item["title_zh"])
            continue
        if not title:
            continue
        if is_chinese_title(title):
            item["title_zh"] = title
        else:
            pending.append(title)
    translations = translate_titles(pending)
    for item in items:
        if item.get("title_zh"):
            continue
        title = (item.get("title") or "").strip()
        if title in translations:
            item["title_zh"] = translations[title]
    translated = sum(1 for item in items if item.get("title_zh"))
    if pending:
        print("[releases] 标题翻译：本次请求 %d 条，当前 %d/%d 条有中文标题" % (
            len(set(pending)), translated, len(items)
        ))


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
    ap.add_argument("--retranslate", action="store_true", help="忽略已有 title_zh，重新翻译全部标题")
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
    old_payload = {}
    old_all_ids = set()
    if OUT_JSON.exists():
        try:
            old_payload = json.loads(OUT_JSON.read_text(encoding="utf-8"))
            old_all_ids = {it.get("id") for it in old_payload.get("items", []) if it.get("id")}
            for item in old_payload.get("items", []):
                old_items.setdefault(item.get("source_id"), []).append(item)
        except Exception:
            old_items = {}
            old_payload = {}
            old_all_ids = set()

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
    expand_truncated_titles(items)
    if args.retranslate:
        for item in items:
            item.pop("title_zh", None)
    ensure_title_zh(items)

    # 本轮更新批次：只比较进入最终发布列表的新增条目，按发布时间从新到旧去重国家。
    new_items = [it for it in items if it.get("id") and it.get("id") not in old_all_ids]
    batch_countries = []
    batch_sources = []
    for it in new_items:
        country = (it.get("country") or "").strip()
        source_name = (it.get("source_name") or "").strip()
        if country and country not in batch_countries:
            batch_countries.append(country)
        if source_name and source_name not in batch_sources:
            batch_sources.append(source_name)
    batch = {
        "new_count": len(new_items),
        "countries": batch_countries,
        "sources": batch_sources,
        "previous_updated_at": old_payload.get("updated_at", "") if old_payload else "",
    } if old_payload else None
    if batch is not None:
        new_count = batch["new_count"]

    payload = {
        "updated_at": config.now_cn().isoformat(timespec="seconds"),
        "note": "近期发布来自各机构官网公开的 RSS/Atom 或官方 API；标题中文由机器自动翻译，仅供阅读参考，以官方原文为准；其余机构由前端展示官网入口。",
        "translation": {
            "field": "title_zh",
            "note": "标题中文翻译由机器翻译生成，仅供阅读参考，以官方原文为准。",
        },
        "feed_count": len(configured),
        "ok_count": ok_count,
        **({"batch": batch} if batch is not None else {}),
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
