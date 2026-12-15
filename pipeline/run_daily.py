# -*- coding: utf-8 -*-
"""FinGlobe - 每日三次流水线总入口

自动按当前时间选择时段窗口：
  07:00 -> morning  抓取 昨天19:00 ~ 今天07:00
  14:00 -> midday   抓取 07:00 ~ 14:00
  19:00 -> evening  抓取 14:00 ~ 19:00
  （其他时间运行则处理最近一个已结束的窗口）

用法:
  python run_daily.py                自动选择窗口
  python run_daily.py --window evening  指定窗口
  python run_daily.py --demo         使用演示数据（无需网络，需 --skip-ai 时页面也能用）
  python run_daily.py --skip-ai      不调用 DeepSeek API（用模板兜底）
  python run_daily.py --weekly       仅生成周报（周日 19:05 用）
"""
import argparse
import sys
from datetime import datetime

import config
import fetch_news
import ai_summarize
import merge_update
import weekly_report
import quotes


def pick_window():
    """按当前时间自动选择已结束的最近窗口"""
    h = config.now_cn().hour
    if h >= 19:
        return "evening"
    if h >= 14:
        return "midday"
    if h >= 7:
        return "morning"
    # 0~6 点：处理昨天 19:00 的窗口
    return "evening"


def run_pipeline(window_label, demo=False, skip_ai=False):
    run_time, sh, eh, suffix = config.WINDOWS[window_label]

    print("=" * 56)
    print("[run] %s | 窗口 %s（%02d:00 ~ %02d:00）" % (config.now_cn().strftime("%F %T"), window_label, sh, eh))
    print("=" * 56)

    # 0. 刷新市场指数行情（失败自动保留上次数据）
    quotes.refresh(demo=demo)

    # 1. 抓取
    events = fetch_news.fetch_window(sh, eh, demo=demo, limit=config.MAX_EVENTS_PER_WINDOW)
    if not events:
        print("[run] 本窗口无新资讯，保留现有数据（正常结束）")
        return True

    # 2. AI 整理（一次批量调用：事件分析 + 时段简报）
    if skip_ai:
        print("[run] --skip-ai：使用模板兜底分析")
        analyzed = [dict(e, analysis=ai_summarize.template_analysis(e)) for e in events]
        title = "%s：%s" % (suffix, merge_update.window_text(sh, eh))
        report_lines = [
            "# " + title,
            "",
            "## 本时段热点事件",
        ] + ["- **%s**（热度 %d）" % (e["title"], e["heat"]) for e in events[:10]] + [
            "",
            "（--skip-ai 模式：接入 DeepSeek API 后自动生成完整简报）",
        ]
    else:
        analyzed, report_lines = ai_summarize.summarize_events(events, window_label)
        title = "%s：%s" % (suffix, merge_update.window_text(sh, eh))

    # 3. 合并 + 热度衰减 + 重新排名 + 写前端文件
    merged = merge_update.run(analyzed, report_lines, window_label, title)

    print("[run] 完成：当前共 %d 条热点，地球与侧边栏已更新" % len(merged))
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--window", choices=list(config.WINDOWS.keys()), default=None)
    ap.add_argument("--demo", action="store_true", help="使用演示数据（无需网络）")
    ap.add_argument("--skip-ai", action="store_true", help="不调用 DeepSeek API")
    ap.add_argument("--weekly", action="store_true", help="仅生成周报")
    args = ap.parse_args()

    if args.weekly:
        weekly_report.run()
        return

    label = args.window or pick_window()
    ok = run_pipeline(label, demo=args.demo, skip_ai=args.skip_ai)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
