# -*- coding: utf-8 -*-
"""FinGlobe - 官方来源目录构建

读取 pipeline/sources.json，校验后生成前端使用的 data/sources.json 与 data/sources.js。
这里只维护“官方网站入口目录”，不抓取来源站点的页面内容。

用法:
  python build_sources.py
  python build_sources.py --check-links   # 可选：检查官网入口是否可访问
"""
import argparse
import concurrent.futures
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
SOURCE_JSON = Path(__file__).resolve().parent / "sources.json"
OUT_JSON = ROOT / "data" / "sources.json"
OUT_JS = ROOT / "data" / "sources.js"

REGIONS = {"global", "asia", "europe", "africa", "north-america", "south-america", "oceania"}
TYPES = {"international", "statistics", "central-bank", "policy", "regulator"}
REQUIRED = ("id", "name", "name_en", "country", "region", "type", "url", "language")


def load_registry():
    data = json.loads(SOURCE_JSON.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise ValueError("sources.json 顶层必须包含 items 数组")
    return data


def validate(data):
    errors = []
    ids = set()
    urls = set()
    for i, item in enumerate(data["items"]):
        where = "items[%d]" % i
        for key in REQUIRED:
            if not str(item.get(key, "")).strip():
                errors.append("%s 缺少字段 %s" % (where, key))
        if item.get("region") not in REGIONS:
            errors.append("%s 的 region 非法: %r" % (where, item.get("region")))
        if item.get("type") not in TYPES:
            errors.append("%s 的 type 非法: %r" % (where, item.get("type")))
        if item.get("id") in ids:
            errors.append("%s 的 id 重复: %s" % (where, item.get("id")))
        if item.get("url") in urls:
            errors.append("%s 的 url 重复: %s" % (where, item.get("url")))
        ids.add(item.get("id"))
        urls.add(item.get("url"))
        u = urlparse(str(item.get("url", "")))
        if u.scheme not in ("http", "https") or not u.netloc:
            errors.append("%s 的 url 不是完整网址: %r" % (where, item.get("url")))
    if not data.get("updated_at"):
        errors.append("缺少 updated_at")
    return errors


def write_outputs(data):
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    OUT_JS.write_text(
        "/* FinGlobe 自动生成，请勿手工编辑；源文件 pipeline/sources.json，由 pipeline/build_sources.py 生成 */\n"
        "window.SOURCES_DATA = %s;\n" % json.dumps(data, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("[sources] 已写入 data/sources.json 与 data/sources.js，共 %d 个来源" % len(data["items"]))


def check_links(data, workers=12, timeout=12):
    import requests

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                      "(KHTML, like Gecko) Chrome/120 Safari/537.36 FinGlobeSourceCheck/1.0"
    }

    def check(item):
        url = item["url"]
        try:
            r = requests.get(url, headers=headers, timeout=timeout, allow_redirects=True, stream=True)
            ok = 200 <= r.status_code < 400
            r.close()
            return item.get("id"), url, r.status_code, ok
        except Exception as e:
            return item.get("id"), url, None, False

    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        for iid, url, status, ok in pool.map(check, data["items"]):
            if not ok:
                failed.append((iid, url, status))
    for iid, url, status in failed:
        print("[sources] 无法访问: %s %s (%s)" % (iid, url, status))
    print("[sources] 链接检查完成：%d 成功 / %d 失败" % (len(data["items"]) - len(failed), len(failed)))
    return failed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check-links", action="store_true", help="请求每个来源网站入口并报告失败项")
    args = ap.parse_args()

    data = load_registry()
    errors = validate(data)
    if errors:
        print("[sources] 校验失败：", file=sys.stderr)
        for e in errors:
            print("  - " + e, file=sys.stderr)
        raise SystemExit(1)
    write_outputs(data)

    if args.check_links:
        # 这里只做人工巡检提示：部分官网会拦截自动请求（403/超时），
        # 因此不让链接检查失败阻断目录数据生成。
        check_links(data)


if __name__ == "__main__":
    main()
