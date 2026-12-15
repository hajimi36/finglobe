# -*- coding: utf-8 -*-
"""FinGlobe - DeepSeek AI 整理

一次批量调用完成两件事:
  1. 为每个热点事件生成 { 事件概述 / 对金融影响 / 相关概念 / 风险提示 }
  2. 生成本时段财经简报（Markdown 多行文本）

模块函数供 run_daily.py 直接调用；也可命令行单独调试:
  python ai_summarize.py events.json --window midday -o analyzed.json
"""
import argparse
import json
import time

import requests

import config


SYSTEM_PROMPT = (
    "你是面向财经专业学生的资深财经资讯分析师。"
    "你的任务是把财经热点事件整理成结构化分析：要求专业、客观、条理清晰，"
    "语言简洁（每段 2~4 句），适合金融、经济、会计专业学生阅读学习。"
    "输出必须是合法 JSON，不要输出任何 JSON 以外的内容。"
)

USER_PROMPT_TMPL = """请处理以下财经热点事件，输出一个 JSON 对象，结构如下：
{{
  "events": [
    {{
      "id": "与输入一致的事件id",
      "summary": "事件概述：发生了什么，2~3 句",
      "impact": "对金融市场的可能影响：涉及哪些资产、板块、方向与逻辑，2~3 句",
      "concepts": ["相关金融概念 3~4 个，如 降准、美债收益率"],
      "risk": "风险提示：1~2 句，说明不确定性"
    }}
  ],
  "report": "本时段财经简报，Markdown 文本，用 \\n 换行。要求包含以下小节：\\n# 标题（{report_title}）\\n## 本时段市场表现\\n- 每条一行\\n## 本时段热点事件及影响\\n- 每条一行，事件加 **加粗** 并附一句话影响\\n## 对下一时段的可能影响\\n1. 序号条目\\n## 学习要点（财经专业视角）\\n- 每条一行，讲清一个概念或逻辑"
}}

事件列表（JSON）：
{events_json}

注意：
- events 数组必须与输入事件一一对应，id 保持原样
- 每个字段务必精炼：summary/impact 各 1~2 句，risk 1 句，concepts 3~4 个词
- report 是单个字符串，内部换行用 \\n
- 只输出 JSON 对象本身"""


def build_events_payload(events):
    return [
        {
            "id": e["id"],
            "title": e["title"],
            "source": e["source"],
            "published_at": e.get("published_at", ""),
            "category": e.get("category", ""),
            "region": e.get("region", {}).get("name", ""),
            "brief": e.get("brief", ""),
        }
        for e in events
    ]


def template_analysis(event):
    """未接入 API 时的模板兜底，保证页面可用"""
    return {
        "summary": event.get("brief") or event["title"],
        "impact": "（等待 AI 整理：设置 DEEPSEEK_API_KEY 后，每天定时运行将自动生成影响分析。）",
        "concepts": [event.get("category", "财经")],
        "risk": "（等待 AI 整理）",
    }


def call_deepseek(events, report_title, model=None):
    """一次批量调用，返回 (events_map, report_lines, usage)"""
    if not config.DEEPSEEK_API_KEY:
        print("[ai] 未设置 DEEPSEEK_API_KEY，使用模板兜底")
        return None, None, None

    model = model or config.DEEPSEEK_MODEL
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": USER_PROMPT_TMPL.format(
                report_title=report_title,
                events_json=json.dumps(build_events_payload(events), ensure_ascii=False),
            )},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.3,
        "max_tokens": 8000,
    }
    headers = {
        "Authorization": "Bearer " + config.DEEPSEEK_API_KEY,
        "Content-Type": "application/json",
    }

    last_err = None
    for attempt in range(1, 4):
        try:
            print("[ai] 调用 %s（第 %d 次）... %d 个事件" % (model, attempt, len(events)))
            resp = requests.post(
                config.DEEPSEEK_BASE_URL + "/chat/completions",
                json=payload, headers=headers, timeout=180,
            )
            if resp.status_code != 200:
                last_err = "HTTP %s: %s" % (resp.status_code, resp.text[:300])
                print("[ai] 失败: " + last_err)
                time.sleep(3 * attempt)
                continue

            body = resp.json()
            content = body["choices"][0]["message"]["content"]
            usage = body.get("usage", {})
            result = json.loads(content)

            events_map = {e["id"]: e for e in result["events"]}
            report_lines = str(result["report"]).split("\n")
            _log_cost(usage, model)
            return events_map, report_lines, usage
        except Exception as e:
            last_err = str(e)
            print("[ai] 第 %d 次调用异常: %s" % (attempt, e))
            time.sleep(3 * attempt)

    raise RuntimeError("DeepSeek 调用失败: " + (last_err or "未知错误"))


def _log_cost(usage, model):
    if not usage:
        return
    price = config.PRICE_PER_M.get(model, {})
    pin = price.get("input", 0) / 1e6
    pout = price.get("output", 0) / 1e6
    cost = usage.get("prompt_tokens", 0) * pin + usage.get("completion_tokens", 0) * pout
    print("[ai] tokens: 输入 %s / 输出 %s，估算费用 ¥%.4f（按高峰价保守估算）"
          % (usage.get("prompt_tokens"), usage.get("completion_tokens"), cost))


def summarize_events(events, window_label):
    """主入口：返回 (带 analysis 的事件列表, 简报 Markdown 行列表)"""
    _, sh, eh, suffix = config.WINDOWS[window_label]
    title = "%s：%s" % (suffix, _window_text(sh, eh))

    events_map, report_lines, _ = call_deepseek(events, title)

    analyzed = []
    for e in events:
        if events_map and e["id"] in events_map:
            a = events_map[e["id"]]
            analysis = {
                "summary": str(a.get("summary", "")).strip(),
                "impact": str(a.get("impact", "")).strip(),
                "concepts": [str(c) for c in a.get("concepts", [])][:5],
                "risk": str(a.get("risk", "")).strip(),
            }
        else:
            analysis = template_analysis(e)
        e["analysis"] = analysis
        analyzed.append(e)
    return analyzed, report_lines


def _window_text(sh, eh):
    now = time.localtime()
    if sh > eh:
        return "%02d:00(昨) ~ %02d:00" % (sh, eh)
    return "%02d:00 ~ %02d:00" % (sh, eh)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("events_file", help="fetch_news.py 输出的事件 JSON 文件")
    ap.add_argument("--window", choices=list(config.WINDOWS.keys()), default="midday")
    ap.add_argument("-o", "--output", default="analyzed.json")
    args = ap.parse_args()

    with open(args.events_file, encoding="utf-8") as f:
        events = json.load(f)
    analyzed, report_lines = summarize_events(events, args.window)
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump({"events": analyzed, "report": report_lines}, f, ensure_ascii=False, indent=2)
    print("[ai] 已写入 " + args.output)
