#!/usr/bin/env python3
"""Aggregate public community discussion around official releases.

Data sources (public, no credentials):
- Hacker News: Algolia Search API (preferred) / official Firebase API fallback
- Lemmy: multiple public Lemmy instances (rotated with per-instance rate limiting)

The UI only receives aggregate heat values. Platform breakdown, search queries
and matched public posts are saved in data/social_heat.json for auditing.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
RELEASES_PATH = DATA_DIR / "releases.json"
SOURCES_PATH = DATA_DIR / "sources.json"
SOCIAL_JS_PATH = DATA_DIR / "social.js"
SOCIAL_DETAIL_PATH = DATA_DIR / "social_heat.json"

WINDOW_DAYS = 30
MAX_QUERY_TOKENS = 6
SEARCH_LIMIT = 20
UA = {
    "User-Agent": "FinGlobe/1.0 (public community discussion aggregation for a study project)"
}

HN_ALGOLIA = "https://hn.algolia.com/api/v1/search"
HN_FIREBASE = "https://hacker-news.firebaseio.com/v0"
LEMMY_INSTANCES = [
    "lemmy.world",
    "programming.dev",
    "lemmy.blahaj.zone",
    "sh.itjust.works",
    "lemmy.zip",
    "lemmy.eco.br",
    "discuss.tchncs.de",
]
LEMMY_SEARCH_PATH = "/api/v3/search"

# Short public-facing search names for the sources that currently have feeds.
SOURCE_ALIASES = {
    "ae-dfsa": "DFSA",
    "br-bcb": "Banco Central do Brasil",
    "ca-boc": "Bank of Canada",
    "cn-nbs": "China NBS",
    "cn-pbc": "PBOC",
    "de-bundesbank": "Bundesbank",
    "eu-ecb": "ECB",
    "eu-esma": "ESMA",
    "hk-censtatd": "Hong Kong Census",
    "hk-hkma": "HKMA",
    "hk-sfc": "SFC",
    "it-istat": "ISTAT",
    "jp-boj": "BOJ",
    "kr-bok": "Bank of Korea",
    "lu-bcl": "Luxembourg Central Bank",
    "lu-cssf": "CSSF",
    "lu-mfin": "Luxembourg Ministry of Finance",
    "nz-rbnz": "RBNZ",
    "se-riksbank": "Riksbank",
    "uk-boe": "Bank of England",
    "uk-gov": "UK government",
    "uk-hmt": "HM Treasury",
    "uk-ons": "ONS",
    "us-bea": "BEA",
    "us-fed": "Federal Reserve",
    "us-federal-register": "Federal Register",
    "us-sec": "SEC",
    "who": "WHO",
    "wto": "WTO",
}

# Topic hints keep social queries short and human-readable. They are only used
# to choose a public search query; the matched post itself is still filtered.
TOPIC_RULES = [
    (r"\bfomc\b|\bfederal open market committee\b", ["fomc"]),
    (r"\beuro banknotes?\b", ["euro", "banknotes"]),
    (r"\bbanknotes?\b", ["banknotes"]),
    (r"\bpolicy rate\b|\bkey policy rate\b", ["policy", "rate"]),
    (r"\binterest rates?\b", ["interest", "rate"]),
    (r"\bconsumer prices?\b", ["consumer", "prices"]),
    (r"\binflation\b", ["inflation"]),
    (r"\bcpi\b", ["cpi"]),
    (r"\bgdp\b|\bgross domestic product\b", ["gdp"]),
    (r"\bpcaob\b", ["pcaob"]),
    (r"\btrade policy\b", ["trade", "policy"]),
    (r"\btariffs?\b", ["tariff"]),
    (r"\benforcement\b", ["enforcement"]),
    (r"\bcapital requirements?\b|\bbank capital\b", ["capital", "requirements"]),
    (r"\bstablecoins?\b", ["stablecoin"]),
    (r"\bdigital euro\b", ["digital", "euro"]),
    (r"\bmonetary policy\b", ["monetary", "policy"]),
    (r"\bunemployment\b", ["unemployment"]),
    (r"\bhouse prices?\b|\bhousing\b", ["house", "prices"]),
    (r"\brent\b", ["rent"]),
    (r"\bpayments?\b", ["payments"]),
    (r"\bsanctions?\b", ["sanctions"]),
    (r"\bbans?\b", ["ban"]),
    (r"\bcharges?\b", ["charges"]),
    (r"\bcyber\b|\bcybersecurity\b", ["cyber"]),
    (r"\bdigital\b", ["digital"]),
    (r"\btax(?:es)?\b", ["tax"]),
]
TOPIC_RULES = [(re.compile(p, re.I), terms) for p, terms in TOPIC_RULES]

STOPWORDS = set(
    "the a an and or of to in on for with by from at as is are was were be been "
    "being this that these those it its their our your we you they he she not no "
    "has have had do does did will would can could should may might must".split()
)

# Words that describe the publishing act rather than the topic.
RELEASE_WORDS = set(
    "press release releases statement statements announced announces announcement "
    "publish publishes published publication report reports results result data "
    "official statistics media interview speech meeting minutes board committee "
    "chair governor member members news update updates latest new future annual "
    "quarterly monthly weekly two three first second third issue issues says said "
    "launch launches launched approve approves approved adopt adopts adopted hold "
    "holds held keep keeps kept meet meets met january february march "
    "april may june july august september october november december 2024 2025 2026".split()
)

# Normalize common aliases before token matching. This does not alter the
# published title; it only improves title-to-title matching.
SYNONYM_PHRASES = [
    (r"\bfed\b(?=\s+(?:governor|chair|official|rate|rates|policy|decision|meeting|fomc|interest|funds|cuts|hikes|raises|holds|keeps|expected))", " federal reserve "),
    (r"\beuropean central bank\b", " ecb "),
    (r"\bbank of japan\b", " boj "),
    (r"\bbank of england\b", " boe "),
    (r"\bhong kong monetary authority\b", " hkma "),
    (r"\bsecurities and futures commission\b", " sfc "),
    (r"\bworld trade organization\b", " wto "),
    (r"\bworld health organization\b", " who "),
    (r"\bpeople's bank of china\b", " pboc "),
    (r"\bpeoples bank of china\b", " pboc "),
    (r"\bfederal open market committee\b", " fomc "),
    (r"\beuropean securities and markets authority\b", " esma "),
    (r"\bdubai financial services authority\b", " dfsa "),
    (r"\bcommission de surveillance du secteur financier\b", " cssf "),
    (r"\bbanque centrale du luxembourg\b", " bcl "),
    (r"\breserve bank of new zealand\b", " rbnz "),
    (r"\bbureau of economic analysis\b", " bea "),
    (r"\boffice for national statistics\b", " ons "),
    (r"\bhm treasury\b", " hmt "),
]

_thread_local = threading.local()
_lemmy_lock = threading.Lock()
_lemmy_hosts: list[str] = []
_lemmy_next_ok: dict[str, float] = {}
LEMMY_MIN_INTERVAL = 3.0


def session() -> requests.Session:
    s = getattr(_thread_local, "session", None)
    if s is None:
        s = requests.Session()
        s.trust_env = False
        s.headers.update(UA)
        _thread_local.session = s
    return s


def get_json(url: str, params: dict | None = None, timeout: int = 15, retries: int = 2):
    last = None
    for attempt in range(retries + 1):
        try:
            r = session().get(url, params=params, timeout=timeout)
            r.raise_for_status()
            return r.json()
        except Exception as exc:  # noqa: BLE001
            last = exc
            if attempt < retries:
                time.sleep(0.4 * (attempt + 1))
    raise RuntimeError(f"{url}: {type(last).__name__}: {last}")


def discover_lemmy_hosts() -> list[str]:
    def check(host):
        try:
            s = requests.Session()
            s.trust_env = False
            r = s.get(
                f"https://{host}{LEMMY_SEARCH_PATH}",
                params={"q": "ECB euro banknotes", "type_": "Posts", "sort": "TopMonth", "limit": 3},
                headers=UA,
                timeout=12,
            )
            return host if r.status_code == 200 else None
        except Exception:  # noqa: BLE001
            return None
    with ThreadPoolExecutor(max_workers=len(LEMMY_INSTANCES)) as pool:
        results = list(pool.map(check, LEMMY_INSTANCES))
    return [h for h in results if h]


def lemmy_get_json(params: dict, timeout: int = 20):
    """Search multiple public Lemmy instances; per-instance rate limit keeps it polite."""
    with _lemmy_lock:
        if not _lemmy_hosts:
            raise RuntimeError("no Lemmy instance available")
        last_error = None
        for _ in range(12):
            now = time.monotonic()
            host = min(_lemmy_hosts, key=lambda h: _lemmy_next_ok.get(h, 0.0))
            wait = _lemmy_next_ok.get(host, 0.0) - now
            if wait > 0:
                time.sleep(wait)
            try:
                r = session().get(f"https://{host}{LEMMY_SEARCH_PATH}", params=params, timeout=timeout)
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                _lemmy_next_ok[host] = time.monotonic() + 5
                continue
            _lemmy_next_ok[host] = time.monotonic() + LEMMY_MIN_INTERVAL
            if r.status_code == 200:
                return r.json(), host
            if r.status_code == 400 and "rate_limit_error" in r.text:
                _lemmy_next_ok[host] = time.monotonic() + 20
                continue
            last_error = RuntimeError(f"{host} HTTP {r.status_code}: {r.text[:120]}")
            _lemmy_next_ok[host] = time.monotonic() + 5
        raise RuntimeError(f"Lemmy search failed: {last_error}")


def normalize(text: str) -> str:
    t = (text or "").lower().replace("’", "'").replace("–", " ").replace("—", " ")
    for pattern, replacement in SYNONYM_PHRASES:
        t = re.sub(pattern, replacement, t)
    t = re.sub(r"\bu\.s\.", " us ", t)
    t = re.sub(r"\bsveriges riksbank\b", " riksbank ", t)
    t = re.sub(r"\bnational bureau of statistics of china\b", " china nbs ", t)
    return t


def tokenize(text: str, drop_release_words: bool = True) -> list[str]:
    parts = re.findall(r"[a-z0-9]+(?:'[a-z]+)?|[\u4e00-\u9fff]{2,}", normalize(text))
    out = []
    for token in parts:
        if token in STOPWORDS:
            continue
        if drop_release_words and token in RELEASE_WORDS:
            continue
        if len(token) == 1 and not token.isdigit():
            continue
        out.append(token)
    return out


def unique(seq):
    seen = set()
    out = []
    for item in seq:
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def topic_terms(title: str) -> list[str]:
    normalized = normalize(title)
    for pattern, terms in TOPIC_RULES:
        if pattern.search(normalized):
            return terms
    return []


def prepare_release(item: dict):
    alias = SOURCE_ALIASES.get(item.get("source_id", ""), "")
    alias_tokens = tokenize(alias, drop_release_words=False)
    title_tokens = tokenize(item.get("title", ""))
    topics = topic_terms(item.get("title", ""))
    query_tokens = unique(alias_tokens + (topics or title_tokens))[:MAX_QUERY_TOKENS]
    # Fallback: keep the source and add the first two title words not already
    # in the source name (avoids degenerating to a broad source-only query).
    extra_title_tokens = [t for t in title_tokens if t not in set(alias_tokens)]
    fallback_tokens = unique(alias_tokens + extra_title_tokens[:2])[:5]
    if fallback_tokens == query_tokens:
        fallback_tokens = []
    match_tokens = sorted(
        unique(alias_tokens + title_tokens + topics), key=lambda t: (-len(t), t)
    )[:8]
    return {
        "alias": alias,
        "alias_tokens": alias_tokens,
        "query": " ".join(query_tokens),
        "fallback": " ".join(fallback_tokens) if fallback_tokens else "",
        "match_tokens": match_tokens,
        "title_tokens": title_tokens,
        "topic_terms": topics,
    }


def parse_dt(value: str | None):
    if not value:
        return None
    try:
        d = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:  # noqa: BLE001
        return None


def title_matches(match_tokens: list[str], alias_tokens: list[str], title: str) -> tuple[bool, list[str]]:
    if not match_tokens:
        return False, []
    result_tokens = set(tokenize(title))
    if alias_tokens and any(t not in result_tokens for t in alias_tokens):
        return False, []
    shared = [t for t in match_tokens if t in result_tokens]
    need = 2 if len(match_tokens) >= 2 else 1
    return len(shared) >= need, shared


def result_text(row: dict, platform: str) -> str:
    if platform == "hn":
        return row.get("title") or ""
    post = row.get("post") or {}
    return post.get("name") or ""


def result_date(row: dict, platform: str):
    if platform == "hn":
        if row.get("created_at_i"):
            return datetime.fromtimestamp(int(row["created_at_i"]), tz=timezone.utc)
        return parse_dt(row.get("created_at"))
    return parse_dt((row.get("post") or {}).get("published"))


def result_engagement(row: dict, platform: str) -> tuple[int, int, int, int, str, str]:
    if platform == "hn":
        score = int(row.get("points") or 0)
        comments = int(row.get("num_comments") or 0)
        ident = str(row.get("objectID") or row.get("id") or "")
        title = row.get("title") or ""
        url = row.get("url") or (f"https://news.ycombinator.com/item?id={ident}" if ident else "")
        date = result_date(row, platform)
        return max(0, score), max(0, comments), ident, title, url, date.isoformat() if date else ""
    post = row.get("post") or {}
    counts = row.get("counts") or {}
    score = int(counts.get("score") or 0)
    comments = int(counts.get("comments") or 0)
    ident = str(post.get("id") or "")
    title = post.get("name") or ""
    url = post.get("url") or ""
    date = result_date(row, platform)
    return max(0, score), max(0, comments), ident, title, url, date.isoformat() if date else ""


def engage(score: int, comments: int) -> int:
    return max(0, score) + 2 * max(0, comments)


def hn_algolia_available() -> bool:
    try:
        get_json(
            HN_ALGOLIA,
            {"query": "Federal Reserve", "tags": "story", "hitsPerPage": 1},
            timeout=10,
            retries=1,
        )
        return True
    except Exception:  # noqa: BLE001
        return False


def hn_search_algolia(query: str, start_ts: int, match_tokens: list[str], alias_tokens: list[str], limit: int = SEARCH_LIMIT):
    payload = get_json(
        HN_ALGOLIA,
        {
            "query": query,
            "tags": "story",
            "hitsPerPage": limit,
            "numericFilters": f"created_at_i>{start_ts}",
        },
    )
    rows = payload.get("hits") or []
    accepted = []
    seen = set()
    for row in rows:
        ident = str(row.get("objectID") or "")
        if not ident or ident in seen:
            continue
        date = result_date(row, "hn")
        if not date or date.timestamp() < start_ts:
            continue
        ok, shared = title_matches(match_tokens, alias_tokens, row.get("title") or "")
        if not ok:
            continue
        seen.add(ident)
        accepted.append({"row": row, "shared": shared})
    return accepted


def hn_corpus_firebase(start_ts: int):
    ids = []
    for endpoint in ("topstories", "newstories"):
        try:
            payload = get_json(f"{HN_FIREBASE}/{endpoint}.json", timeout=20, retries=2)
            if isinstance(payload, list):
                ids.extend(payload[:500])
        except Exception as exc:  # noqa: BLE001
            print(f"[social] HN Firebase {endpoint} 失败：{exc}", file=sys.stderr)
    ids = unique(ids)

    def fetch_item(item_id):
        try:
            return get_json(f"{HN_FIREBASE}/item/{item_id}.json", timeout=12, retries=1)
        except Exception:  # noqa: BLE001
            return None

    stories = []
    with ThreadPoolExecutor(max_workers=24) as pool:
        futures = [pool.submit(fetch_item, i) for i in ids]
        for fut in as_completed(futures):
            row = fut.result()
            if not row or row.get("type") != "story" or row.get("deleted") or row.get("dead"):
                continue
            if int(row.get("time") or 0) < start_ts or not row.get("title"):
                continue
            stories.append({
                "objectID": row.get("id"),
                "title": row.get("title"),
                "url": row.get("url"),
                "points": row.get("score") or 0,
                "num_comments": row.get("descendants") or 0,
                "created_at_i": row.get("time"),
                "id": row.get("id"),
            })
    return stories


def lemmy_search(query: str, start_ts: int, match_tokens: list[str], alias_tokens: list[str], limit: int = SEARCH_LIMIT):
    payload, host = lemmy_get_json(
        {"q": query, "type_": "Posts", "sort": "TopMonth", "limit": limit},
    )
    rows = payload.get("posts") or []
    accepted = []
    seen = set()
    for row in rows:
        post = row.get("post") or {}
        ident = str(post.get("id") or "")
        if not ident or ident in seen:
            continue
        date = result_date(row, "lemmy")
        if not date or date.timestamp() < start_ts:
            continue
        ok, shared = title_matches(match_tokens, alias_tokens, post.get("name") or "")
        if not ok:
            continue
        seen.add(ident)
        accepted.append({"row": row, "shared": shared, "instance": host})
    return accepted


def summarize(platform: str, accepted: list[dict]):
    breakdown = {"posts": 0, "score": 0, "comments": 0, "engagement": 0}
    matches = []
    for entry in accepted:
        row = entry["row"]
        score, comments, ident, title, url, date = result_engagement(row, platform)
        breakdown["posts"] += 1
        breakdown["score"] += score
        breakdown["comments"] += comments
        breakdown["engagement"] += engage(score, comments)
        matches.append({
            "id": ident,
            "title": title,
            "url": url,
            "instance": entry.get("instance"),
            "score": score,
            "comments": comments,
            "engagement": engage(score, comments),
            "date": date,
            "shared_tokens": entry["shared"],
        })
    matches.sort(key=lambda m: (m["engagement"], m["date"]), reverse=True)
    breakdown["engagement"] = max(0, breakdown["engagement"])
    return breakdown, matches


def search_with_fallback(search_fn, prep: dict, start_ts: int, platform: str):
    queries = []
    used = ""
    accepted = []
    for query in [prep["query"], prep["fallback"]]:
        if not query or query in queries:
            continue
        queries.append(query)
        accepted = search_fn(query, start_ts, prep["match_tokens"], prep["alias_tokens"])
        if accepted:
            used = query
            break
    if not used and queries:
        used = queries[-1]
    breakdown, matches = summarize(platform, accepted)
    return breakdown, matches, {"queries": queries, "used_query": used}


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_outputs(releases, sources, item_results, country_rows, platform_status, now, window_days):
    now_iso = now.isoformat()
    source_by_id = {s["id"]: s for s in sources.get("items", [])}
    release_by_id = {r["id"]: r for r in releases["items"]}

    ranked = sorted(
        releases["items"],
        key=lambda r: (
            item_results.get(r["id"], {}).get("heat", 0),
            r.get("published_at", ""),
        ),
        reverse=True,
    )
    rank_by_id = {r["id"]: i + 1 for i, r in enumerate(ranked)}
    max_heat = max((item_results.get(r["id"], {}).get("heat", 0) for r in releases["items"]), default=0)
    active_platforms = [p for p in platform_status if p.get("status") == "ok"]

    detail_items = []
    ui_items = {}
    for rel in releases["items"]:
        rid = rel["id"]
        res = item_results.get(rid, {})
        heat = int(res.get("heat", 0))
        breakdowns = res.get("breakdown") or {}
        matches = res.get("matches") or {}
        ui_items[rid] = {
            "heat": heat,
            "rank": rank_by_id.get(rid, 0),
            "posts": sum(int((breakdowns.get(p) or {}).get("posts", 0)) for p in ("hn", "lemmy")),
            "comments": sum(int((breakdowns.get(p) or {}).get("comments", 0)) for p in ("hn", "lemmy")),
        }
        detail_items.append({
            "release_id": rid,
            "title": rel.get("title"),
            "source_id": rel.get("source_id"),
            "source_name": rel.get("source_name"),
            "country": rel.get("country"),
            "country_key": country_key(rel, source_by_id),
            "published_at": rel.get("published_at"),
            "heat": heat,
            "rank": rank_by_id.get(rid, 0),
            "queries": res.get("queries") or {},
            "breakdown": breakdowns,
            "matches": matches,
        })

    countries = []
    heat_by_country = defaultdict(int)
    name_by_country = {}
    for rel in releases["items"]:
        key = country_key(rel, source_by_id)
        name_by_country[key] = rel.get("country") or ""
        heat_by_country[key] += int(item_results.get(rel["id"], {}).get("heat", 0))
    for key, heat in heat_by_country.items():
        countries.append({"key": key, "name": name_by_country[key], "heat": heat})
    countries.sort(key=lambda x: (-x["heat"], x["name"]))

    ui = {
        "updated_at": now_iso,
        "window_days": window_days,
        "available": bool(active_platforms),
        "platform_count": len(active_platforms),
        "matched_release_count": sum(1 for r in releases["items"] if item_results.get(r["id"], {}).get("heat", 0) > 0),
        "max_heat": max_heat,
        "items": ui_items,
        "countries": countries,
    }
    SOCIAL_JS_PATH.write_text(
        "window.SOCIAL_DATA = " + json.dumps(ui, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf-8",
    )

    detail = {
        "updated_at": now_iso,
        "window_days": window_days,
        "available": bool(active_platforms),
        "note": "后台审计文件：包含平台名称、搜索词与公开帖子明细；页面只加载 data/social.js 的聚合值。",
        "platforms": platform_status,
        "items": detail_items,
        "countries": countries,
    }
    SOCIAL_DETAIL_PATH.write_text(
        json.dumps(detail, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return ui


def country_key(rel: dict, source_by_id: dict) -> str:
    s = source_by_id.get(rel.get("source_id"))
    country = rel.get("country") or ""
    if country == "国际组织":
        return "intl"
    if country == "欧盟":
        return "c:eu"
    iso = rel.get("iso") or (s or {}).get("iso")
    if iso:
        return "c:" + str(iso)
    return "c:name:" + country


def result_from_detail(item: dict):
    breakdown = item.get("breakdown") or {}
    empty = {"posts": 0, "score": 0, "comments": 0, "engagement": 0}
    return {
        "heat": int(item.get("heat") or 0),
        "queries": item.get("queries") or {},
        "breakdown": {
            "hn": breakdown.get("hn") or dict(empty),
            "lemmy": breakdown.get("lemmy") or dict(empty),
        },
        "matches": item.get("matches") or {"hn": [], "lemmy": []},
    }


def main():
    global _lemmy_hosts
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="忽略已有缓存，重新查询全部官方发布")
    args = ap.parse_args()

    releases = load_json(RELEASES_PATH)
    sources = load_json(SOURCES_PATH)
    items = releases.get("items", [])
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=WINDOW_DAYS)
    start_ts = int(start.timestamp())

    old_detail = {}
    if SOCIAL_DETAIL_PATH.exists():
        try:
            old_detail = load_json(SOCIAL_DETAIL_PATH)
        except Exception as exc:  # noqa: BLE001
            print(f"[social] 旧热度缓存不可读，重新查询：{exc}", file=sys.stderr)
    old_by_id = {
        it.get("release_id"): it
        for it in old_detail.get("items", [])
        if it.get("release_id")
    }
    old_available = bool(old_detail.get("available")) or any(
        p.get("status") == "ok" for p in old_detail.get("platforms", [])
    )
    force = bool(args.force or not old_detail or not old_available)
    new_items = [rel for rel in items if force or rel["id"] not in old_by_id]
    cached_count = len(items) - len(new_items)
    print(
        f"[social] 窗口 {WINDOW_DAYS} 天；官方发布 {len(items)} 条，"
        f"新增 {len(new_items)} 条，复用缓存 {cached_count} 条"
    )
    if not new_items:
        stale = [rid for rid in old_by_id if rid not in {rel["id"] for rel in items}]
        if stale and old_available:
            print(f"[social] 没有新发布，仅清理 {len(stale)} 条已下线条目")
            item_results = {
                rel["id"]: result_from_detail(old_by_id[rel["id"]])
                for rel in items
                if rel["id"] in old_by_id
            }
            platform_status = old_detail.get("platforms") or []
            ui = write_outputs(releases, sources, item_results, [], platform_status, now, WINDOW_DAYS)
            print(
                f"[social] 清理后 {ui['matched_release_count']} 条发布有讨论热度，最高 {ui['max_heat']}"
            )
        else:
            print("[social] 没有新的官方发布，跳过热度查询与写入（复用已有数据）")
        return

    hn_ok = hn_algolia_available()
    hn_mode = "algolia" if hn_ok else "firebase-fallback"
    hn_corpus = []
    hn_status = {"id": "hn", "name": "Hacker News", "status": "failed", "mode": hn_mode, "error": ""}
    if hn_ok:
        print("[social] HN: 使用 Algolia 搜索")
    else:
        print("[social] HN: Algolia 不可达，改用 Firebase top/new 故事回退")
        try:
            hn_corpus = hn_corpus_firebase(start_ts)
            print(f"[social] HN: Firebase 回退拿到 {len(hn_corpus)} 条近期故事")
        except Exception as exc:  # noqa: BLE001
            hn_status["error"] = f"firebase: {exc}"
            print(f"[social] HN 回退失败：{exc}", file=sys.stderr)
    _lemmy_hosts = discover_lemmy_hosts()
    lemmy_ok = bool(_lemmy_hosts)
    lemmy_status = {
        "id": "lemmy",
        "name": "Lemmy",
        "status": "failed",
        "mode": "multi-instance-search",
        "instances": _lemmy_hosts,
        "error": "",
    }
    print(f"[social] Lemmy: {'可用实例 ' + ', '.join(_lemmy_hosts) if lemmy_ok else '不可达'}")

    if not hn_ok and not lemmy_ok:
        if old_available:
            print("[social] 所有平台不可达，保留已有热度数据，不覆盖排行榜与地图", file=sys.stderr)
            return
        print("[social] 所有平台不可达，本次不会写入热度", file=sys.stderr)

    prepared = {rel["id"]: prepare_release(rel) for rel in new_items}
    new_ids = {rel["id"] for rel in new_items}
    item_results = {
        rel["id"]: result_from_detail(old_by_id[rel["id"]])
        for rel in items
        if rel["id"] not in new_ids and rel["id"] in old_by_id
    }

    def process(rel):
        rid = rel["id"]
        prep = prepared[rid]
        pub = parse_dt(rel.get("published_at"))
        result = {
            "heat": 0,
            "queries": {},
            "breakdown": {
                "hn": {"posts": 0, "score": 0, "comments": 0, "engagement": 0},
                "lemmy": {"posts": 0, "score": 0, "comments": 0, "engagement": 0},
            },
            "matches": {"hn": [], "lemmy": []},
        }
        if not pub or pub < start:
            return rid, result
        if hn_ok:
            try:
                breakdown, matches, qinfo = search_with_fallback(
                    hn_search_algolia, prep, start_ts, "hn"
                )
                result["breakdown"]["hn"] = breakdown
                result["matches"]["hn"] = matches[:10]
                result["queries"]["hn"] = qinfo
            except Exception as exc:  # noqa: BLE001
                result["queries"]["hn"] = {"error": f"{type(exc).__name__}: {exc}"}
        elif hn_corpus:
            for story in hn_corpus:
                ok, shared = title_matches(
                    prep["match_tokens"], prep["alias_tokens"], story.get("title") or ""
                )
                if not ok:
                    continue
                result["matches"]["hn"].append({"row": story, "shared": shared})
            breakdown, matches = summarize("hn", result["matches"]["hn"])
            result["breakdown"]["hn"] = breakdown
            result["matches"]["hn"] = matches[:10]
            result["queries"]["hn"] = {"queries": [], "used_query": "firebase top/new stories"}
        if lemmy_ok:
            try:
                breakdown, matches, qinfo = search_with_fallback(
                    lemmy_search, prep, start_ts, "lemmy"
                )
                result["breakdown"]["lemmy"] = breakdown
                result["matches"]["lemmy"] = matches[:10]
                result["queries"]["lemmy"] = qinfo
            except Exception as exc:  # noqa: BLE001
                result["queries"]["lemmy"] = {"error": f"{type(exc).__name__}: {exc}"}
        result["heat"] = int(result["breakdown"]["hn"]["engagement"] + result["breakdown"]["lemmy"]["engagement"])
        return rid, result

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(process, rel) for rel in new_items]
        done = 0
        for fut in as_completed(futures):
            rid, result = fut.result()
            item_results[rid] = result
            done += 1
            if done % 20 == 0 or done == len(futures):
                print(f"[social] 已处理 {done}/{len(futures)} 条发布")

    if hn_ok:
        hn_status.update({"status": "ok", "matched_stories": sum(len(v.get("matches", {}).get("hn", [])) for v in item_results.values())})
    elif hn_corpus:
        hn_status.update({"status": "ok", "matched_stories": sum(len(v.get("matches", {}).get("hn", [])) for v in item_results.values())})
    if lemmy_ok:
        lemmy_status.update({"status": "ok", "matched_posts": sum(len(v.get("matches", {}).get("lemmy", [])) for v in item_results.values())})
    platform_status = [hn_status, lemmy_status]

    ui = write_outputs(releases, sources, item_results, [], platform_status, now, WINDOW_DAYS)
    print(
        f"[social] 写入 data/social.js 与 data/social_heat.json："
        f"{ui['matched_release_count']} 条发布有讨论热度，最高 {ui['max_heat']}"
    )
    print(f"[social] 平台状态：HN={hn_status['status']} ({hn_mode}) / Lemmy={lemmy_status['status']}")


if __name__ == "__main__":
    main()
