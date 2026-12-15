# -*- coding: utf-8 -*-
"""FinGlobe - 周报生成（每周日 19:05 运行一次）

汇总最近 7 天：归档热点 + 当前热点 + 时段简报，调用一次 DeepSeek API 生成周报。
"""
import json
from datetime import datetime, timedelta

import config
import merge_update

SYSTEM_PROMPT = (
    "你是面向财经专业学生的资深财经分析师，擅长撰写周度财经复盘报告。"
    "输出必须是合法 JSON，不要输出任何 JSON 以外的内容。"
)

USER_PROMPT_TMPL = """请基于以下一周的财经数据，撰写本周财经周报，输出 JSON 对象：
{{
  "report": "周报 Markdown 文本，用 \\n 换行。要求包含小节：\\n# 本周财经周报（日期范围）\\n## 一周市场回顾\\n- 每条一行\\n## 本周核心事件复盘\\n1. 事件加 **加粗**，附一句话影响\\n## 事件对金融市场的持续性影响评估\\n- 每条一行\\n## 下周关注日历\\n- 每条一行\\n## 学习要点（财经专业视角）\\n- 每条一行"
}}

素材（JSON）：
{data_json}

注意：report 是单个字符串，内部换行用 \\n，只输出 JSON 对象本身。"""


def _collect_week_material():
    """收集本周素材：归档 + 当前热点 + 时段简报"""
    material = {"hot_events": [], "session_reports": [], "note": "素材按时间倒序排列"}

    # 当前热点
    data = merge_update._load_json(config.NEWS_JSON, {"items": []})
    for it in data.get("items", [])[:20]:
        material["hot_events"].append({
            "title": it["title"], "heat": it["heat"],
            "category": it["category"], "published_at": it["published_at"],
        })

    # 归档（最近 7 天）
    since = config.now_cn() - timedelta(days=7)
    config.ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    for f in sorted(config.ARCHIVE_DIR.glob("news_*.json"), reverse=True):
        try:
            stamp = datetime.strptime(f.stem.replace("news_", ""), "%Y%m%d_%H%M%S")
            if stamp < since:
                continue
            arch = json.loads(f.read_text(encoding="utf-8"))
            for it in arch.get("items", [])[:10]:
                material["hot_events"].append({
                    "title": it["title"], "heat": it["heat"],
                    "category": it["category"], "published_at": it["published_at"],
                })
        except Exception:
            continue

    # 简报
    reports = merge_update._load_json(config.REPORTS_JSON, {"reports": []})
    for r in reports["reports"]:
        if r["type"] == "session":
            material["session_reports"].append({
                "title": r["title"], "generated_at": r["generated_at"],
                "lines": r.get("markdown", [])[:40],
            })

    return material


def _call_weekly(material):
    import requests
    if not config.DEEPSEEK_API_KEY:
        print("[weekly] 未设置 DEEPSEEK_API_KEY，跳过周报生成")
        return None

    payload = {
        "model": config.DEEPSEEK_MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": USER_PROMPT_TMPL.format(
                data_json=json.dumps(material, ensure_ascii=False))},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.3,
        "max_tokens": 4000,
    }
    headers = {"Authorization": "Bearer " + config.DEEPSEEK_API_KEY,
               "Content-Type": "application/json"}

    import time
    for attempt in range(1, 4):
        try:
            print("[weekly] 调用 DeepSeek（第 %d 次）" % attempt)
            resp = requests.post(config.DEEPSEEK_BASE_URL + "/chat/completions",
                                 json=payload, headers=headers, timeout=180)
            if resp.status_code != 200:
                print("[weekly] HTTP %s: %s" % (resp.status_code, resp.text[:200]))
                time.sleep(3 * attempt)
                continue
            body = resp.json()
            content = body["choices"][0]["message"]["content"]
            return str(json.loads(content)["report"]).split("\n")
        except Exception as e:
            print("[weekly] 第 %d 次异常: %s" % (attempt, e))
            time.sleep(3 * attempt)
    return None


def run():
    now = config.now_cn()
    week_start = (now - timedelta(days=now.weekday())).strftime("%m-%d")
    week_end = now.strftime("%m-%d")
    title = "本周财经周报：%s ~ %s" % (week_start, week_end)

    material = _collect_week_material()
    lines = _call_weekly(material)
    if lines:
        merge_update.add_weekly(title, "%s ~ %s" % (week_start, week_end), lines)
        print("[weekly] 周报已生成并写入前端数据")
    return lines


if __name__ == "__main__":
    run()
