# -*- coding: utf-8 -*-
"""生成前端地图数据（一次性构建脚本）

数据源（Natural Earth 1:50m，world-atlas 打包）：
  https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json
国名中文对照：
  https://cdn.jsdelivr.net/npm/world-countries@5.0.0/countries.json

输出：
  js/world_topo.js      window.WORLD_TOPO（TopoJSON，含 241 个国家边界）
  js/country_names.js   window.COUNTRY_ZH（ISO 数字码 -> 中文名）

用法：把两个源文件放到 data/vendor_tmp/，然后 python build_map_assets.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP = ROOT / "data" / "vendor_tmp"
OUT_TOPO = ROOT / "js" / "world_topo.js"
OUT_NAMES = ROOT / "js" / "country_names.js"


def main():
    topo = json.load(open(TMP / "world-50m.json", encoding="utf-8"))
    meta = json.load(open(TMP / "countries-meta.json", encoding="utf-8"))

    names = {}
    for m in meta:
        code = str(m.get("ccn3", "")).zfill(3)
        if not code:
            continue
        zh = (m.get("translations", {}).get("zho") or {}).get("common")
        en = (m.get("name") or {}).get("common")
        if zh:
            names[code] = zh
        elif en:
            names[code] = en

    body = json.dumps(topo, ensure_ascii=False, separators=(",", ":"))
    OUT_TOPO.write_text(
        "/* 世界国界数据：Natural Earth 1:50m / world-atlas，构建脚本 pipeline/build_map_assets.py */\n"
        "window.WORLD_TOPO = " + body + ";\n",
        encoding="utf-8",
    )
    OUT_NAMES.write_text(
        "/* 国名中文对照：world-countries，构建脚本 pipeline/build_map_assets.py */\n"
        "window.COUNTRY_ZH = " + json.dumps(names, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print("countries:", len(topo["objects"]["countries"]["geometries"]))
    print("zh names:", len(names))
    print("topo KB:", round(OUT_TOPO.stat().st_size / 1024, 1))
    print("names KB:", round(OUT_NAMES.stat().st_size / 1024, 1))


if __name__ == "__main__":
    main()
