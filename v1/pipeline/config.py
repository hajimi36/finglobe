# -*- coding: utf-8 -*-
"""FinGlobe 数据管道 - 全局配置

当前仅保留：
  - 官方行情抓取（pipeline/quotes.py）
  - 官方来源目录构建（pipeline/build_sources.py）
  - 官方机构近期发布抓取（pipeline/fetch_releases.py）

用法:
  python pipeline/quotes.py
  python pipeline/build_sources.py
  python pipeline/fetch_releases.py
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path

# 时间统一按北京时间
CN_TZ = timezone(timedelta(hours=8))


def now_cn():
    """当前北京时间（naive datetime）"""
    return datetime.now(CN_TZ).replace(tzinfo=None)


# ---------- 路径 ----------
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
