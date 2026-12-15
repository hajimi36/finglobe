# -*- coding: utf-8 -*-
"""FinGlobe - 合并去重 / 热度衰减 / 重新排名 / 写出前端数据文件

每次流水线运行后调用:
  merge_update.run(new_items, report_lines, window_label)
  -> 更新 data/news.json + data/news.js + data/reports.json + data/reports.js
"""
import difflib
import json
from datetime import datetime

import config


def _load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _write_json(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)


def _write_js(path, var, obj):
    body = json.dumps(obj, ensure_ascii=False, indent=2)
    with open(path, "w", encoding="utf-8") as f:
        f.write("/* FinGlobe 自动生成，请勿手工编辑；由 pipeline/merge_update.py 每次更新后写入 */\n")
        f.write("window.%s = %s;\n" % (var, body))


def _same_event(a_title, b_title):
    return difflib.SequenceMatcher(None, a_title[:40], b_title[:40]).ratio() > config.DEDUP_TITLE_RATIO


def merge_events(existing, new_items):
    """旧热点按时间衰减；新热点去重合并；返回 (merged, archived)"""
    # 上窗口的"新热点"标记失效
    for it in existing:
        it["is_new"] = False

    matched_old = set()
    for new in new_items:
        hit = None
        for old in existing:
            if old["id"] in matched_old:
                continue
            if _same_event(old["title"], new["title"]):
                hit = old
                break
        if hit is not None:
            # 同一事件：保留旧 id 与旧分析，刷新热度/时间/标记
            hit["heat"] = max(hit["heat"], new["heat"])
            hit["published_at"] = new["published_at"]
            hit["is_new"] = True
            hit["brief"] = new["brief"] or hit["brief"]
            matched_old.add(hit["id"])
        else:
            new["is_new"] = True
            existing.append(new)

    # 未刷新的旧热点衰减
    for it in existing:
        if not it["is_new"]:
            it["heat"] = round(it["heat"] * config.DECAY_PER_WINDOW, 1)

    # 重新排名
    existing.sort(key=lambda x: x["heat"], reverse=True)
    kept = existing[: config.MAX_ITEMS_KEEP]
    archived = existing[config.MAX_ITEMS_KEEP:]
    for it in kept:
        it["heat_level"] = _heat_level(it["heat"])
    return kept, archived


def _heat_level(heat):
    for lv, th in enumerate(config.HEAT_LEVEL_THRESHOLDS):
        if heat >= th:
            return 4 - lv
    return 0


def window_text(start_h, end_h):
    from datetime import timedelta
    now = config.now_cn()
    if start_h > end_h:
        start = (now - timedelta(days=1)).strftime("%Y-%m-%d") + " %02d:00" % start_h
        end = now.strftime("%Y-%m-%d") + " %02d:00" % end_h
        return "%s~%s" % (start, end)
    day = (now - timedelta(days=1)) if now.hour < end_h else now
    start = day.strftime("%Y-%m-%d") + " %02d:00" % start_h
    end = day.strftime("%Y-%m-%d") + " %02d:00" % end_h
    return "%s~%s" % (start, end)


def write_news(items, updated_at, last_window):
    config.ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    data = {
        "updated_at": updated_at,
        "last_window": last_window,
        "items": items,
    }
    _write_json(config.NEWS_JSON, data)
    _write_js(config.NEWS_JS, "NEWS_DATA", data)


def archive_items(archived):
    if not archived:
        return
    config.ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    stamp = config.now_cn().strftime("%Y%m%d_%H%M%S")
    _write_json(config.ARCHIVE_DIR / ("news_%s.json" % stamp), {"items": archived})
    print("[merge] 归档 %d 条旧热点" % len(archived))


def update_reports(report_lines, window_label, title, window_str):
    reports = _load_json(config.REPORTS_JSON, {"reports": []})
    session = {
        "id": "r_%s" % config.now_cn().strftime("%Y%m%d_%H%M%S"),
        "type": "session",
        "title": title,
        "window": window_str,
        "generated_at": config.now_cn().isoformat(timespec="seconds"),
        "markdown": report_lines,
    }
    sessions = [r for r in reports["reports"] if r["type"] == "session"]
    weeklies = [r for r in reports["reports"] if r["type"] == "weekly"]
    sessions.insert(0, session)
    reports["reports"] = sessions[: config.KEEP_SESSIONS] + weeklies[: config.KEEP_WEEKLIES]
    _write_json(config.REPORTS_JSON, reports)
    _write_js(config.REPORTS_JS, "REPORTS_DATA", reports)


def add_weekly(title, window_str, markdown_lines):
    reports = _load_json(config.REPORTS_JSON, {"reports": []})
    weekly = {
        "id": "r_wk_%s" % config.now_cn().strftime("%Y%m%d"),
        "type": "weekly",
        "title": title,
        "window": window_str,
        "generated_at": config.now_cn().isoformat(timespec="seconds"),
        "markdown": markdown_lines,
    }
    sessions = [r for r in reports["reports"] if r["type"] == "session"]
    weeklies = [r for r in reports["reports"] if r["type"] == "weekly"]
    # 同一周重复生成时覆盖
    weeklies = [w for w in weeklies if w["id"] != weekly["id"]]
    weeklies.insert(0, weekly)
    reports["reports"] = sessions[: config.KEEP_SESSIONS] + weeklies[: config.KEEP_WEEKLIES]
    _write_json(config.REPORTS_JSON, reports)
    _write_js(config.REPORTS_JS, "REPORTS_DATA", reports)


def run(new_items, report_lines, window_label, report_title):
    """流水线末段统一入口"""
    now = config.now_cn()
    data = _load_json(config.NEWS_JSON, {"updated_at": "", "last_window": "", "items": []})
    existing = data.get("items", [])

    merged, archived = merge_events(existing, new_items)
    _, sh, eh, _ = config.WINDOWS[window_label]
    win_str = window_text(sh, eh)

    updated_at = now.isoformat(timespec="seconds")
    write_news(merged, updated_at, win_str)
    archive_items(archived)
    update_reports(report_lines, window_label, report_title, win_str)
    print("[merge] 前端数据已更新：%d 条热点，窗口 %s" % (len(merged), win_str))
    return merged
