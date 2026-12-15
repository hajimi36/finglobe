# -*- coding: utf-8 -*-
"""FinGlobe 数据管道 - 全局配置

用法:
  export DEEPSEEK_API_KEY=sk-xxx        (Windows: set DEEPSEEK_API_KEY=sk-xxx)
  python run_daily.py --window morning  (morning / midday / evening)
"""
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path


# ---------- 时间基准 ----------
# 云端（GitHub Actions）系统时区是 UTC，所有时段计算必须固定按北京时间，否则窗口会算错一天
CN_TZ = timezone(timedelta(hours=8))


def now_cn():
    """当前北京时间（naive datetime，方便与抓取到的时间直接比较）"""
    return datetime.now(CN_TZ).replace(tzinfo=None)

# ---------- 路径 ----------
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
ARCHIVE_DIR = DATA_DIR / "archive"
NEWS_JSON = DATA_DIR / "news.json"          # 数据源（真源）
NEWS_JS = DATA_DIR / "news.js"              # 前端加载文件（由 news.json 生成）
REPORTS_JSON = DATA_DIR / "reports.json"    # 报告源（真源）
REPORTS_JS = DATA_DIR / "reports.js"        # 前端加载文件（由 reports.json 生成）

# ---------- DeepSeek API ----------
DEEPSEEK_API_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
DEEPSEEK_BASE_URL = "https://api.deepseek.com"
# 默认用最便宜的 deepseek-flash；需要更好质量时设 DEEPSEEK_MODEL=deepseek-chat
DEEPSEEK_MODEL = os.environ.get("DEEPSEEK_MODEL", "deepseek-flash")

# 价格参考（元 / 百万 token，按高峰时段保守估算，以官网实时价格为准）
PRICE_PER_M = {
    "deepseek-chat":  {"input": 9.0, "output": 27.0},
    "deepseek-flash": {"input": 2.0, "output": 8.0},
}

# ---------- 每天三个更新时段 ----------
# label -> (运行时刻, 窗口起止小时, 简报标题后缀)
# 起 > 止 表示跨夜窗口（前一天起点 ~ 当天终点）
WINDOWS = {
    "morning": ("07:00", 19, 7, "早间简报"),
    "midday":  ("14:00", 7, 14, "午间简报"),
    "evening": ("19:00", 14, 19, "收盘简报"),
}

# ---------- 热度与合并策略 ----------
MAX_ITEMS_KEEP = 60        # 前端最多保留的热点数量
MAX_EVENTS_PER_WINDOW = 20 # 单窗口送 AI 整理的事件上限（控制单次调用输出量）
DECAY_PER_WINDOW = 0.82    # 每次流水线运行后，旧热点热度保留系数（时间衰减）
DEDUP_TITLE_RATIO = 0.62   # 标题相似度超过该值视为同一事件
HEAT_LEVEL_THRESHOLDS = [88, 70, 50, 30]  # >=88 极热 / >=70 火热 / >=50 升温 / >=30 关注 / 其余平静
KEEP_SESSIONS = 21         # 报告页保留的时段简报数量
KEEP_WEEKLIES = 4          # 报告页保留的周报数量
