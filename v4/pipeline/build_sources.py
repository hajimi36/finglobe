# -*- coding: utf-8 -*-
"""FinGlobe - 官方来源目录构建

读取 pipeline/sources.json，校验后生成前端使用的 data/sources.json 与 data/sources.js。
这里只维护“官方网站入口目录”，不抓取来源站点的页面内容；同时为每个机构生成 ISO 归属与职能简介。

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
COUNTRY_INDEX = ROOT / "data" / "geo" / "country-index.json"

REGIONS = {"global", "asia", "europe", "africa", "north-america", "south-america", "oceania"}
TYPES = {"international", "statistics", "central-bank", "policy", "regulator"}
REQUIRED = ("id", "name", "name_en", "country", "region", "type", "url", "language")

# 机构职能简介：默认按类型生成，重点机构使用人工文案覆盖。
ROLE_BY_TYPE = {
    "statistics": "负责{country}官方统计调查、国民经济核算与数据发布，定期公布经济增长、物价、就业、人口等统计资料。",
    "central-bank": "负责{country}货币政策、金融稳定、支付体系与外汇储备管理，发布利率决议、金融统计和货币政策报告。",
    "policy": "负责{country}政策法规、规划与政务信息的发布，提供法律文件、政策解读和公共服务信息。",
    "regulator": "负责{country}相关行业的监管规则、许可审批、风险监测与执法公告。",
    "international": "官方国际组织，负责全球统计、政策研究或国际标准制定，向公众发布数据、报告和政策建议。",
}
ROLE_OVERRIDES = {
    "worldbank": "世界银行集团公开数据平台，提供全球发展指标、国别数据与研究报告。",
    "imf": "国际货币基金组织数据门户，提供宏观经济、金融、国际收支与官方统计。",
    "oecd": "经济合作与发展组织数据平台，发布成员国及主要经济体的比较统计与政策研究。",
    "unstats": "联合国统计司，负责国际统计标准、全球统计数据和可持续发展指标。",
    "undata": "联合国统一数据门户，汇总联合国系统及成员国的官方统计数据。",
    "bis": "国际清算银行统计门户，发布银行业、跨境信贷与金融稳定官方统计。",
    "ilostat": "国际劳工组织劳动力统计数据库，发布全球就业、工资、劳动参与等数据。",
    "who": "世界卫生组织数据门户，发布全球卫生、疾病、寿命与卫生系统统计。",
    "wto": "世界贸易组织统计门户，发布全球商品与服务贸易、关税与贸易政策数据。",
    "cn-nbs": "国家统计局是中国官方统计机构，负责全国统计调查与国民经济核算，发布GDP、CPI、PPI、就业等官方统计数据。",
    "cn-pbc": "中国人民银行是中国的中央银行，负责货币政策、金融稳定、支付体系与外汇管理，发布利率、金融统计与政策公告。",
    "cn-gov": "中国政府网是国务院官方门户，发布国务院政策文件、政务信息与政策解读。",
    "cn-ndrc": "国家发展改革委负责宏观经济调控、发展规划、投资与产业政策，发布规划文件与政策公告。",
    "cn-mof": "财政部负责财政预算、税收政策、政府债务与财政管理，发布财政数据和政策文件。",
    "us-fed": "美国联邦储备系统理事会，负责美国货币政策和金融监管，发布FOMC决议、经济数据与监管公告。",
    "us-bls": "美国劳工统计局，负责就业、物价、工资与生产率等官方统计，发布就业报告和CPI等数据。",
    "us-bea": "美国经济分析局，负责GDP、个人收入、消费与对外贸易等国民经济核算数据。",
    "us-census": "美国人口普查局，负责人口、住房、企业与社区调查，发布人口普查和经济统计资料。",
    "us-sec": "美国证券交易委员会，负责证券市场监管、信息披露与执法，发布规则、执法公告和投资者信息。",
    "eu-ecb": "欧洲中央银行，负责欧元区货币政策、金融稳定与银行监管，发布利率决议、经济公报和监管信息。",
    "eu-eurostat": "欧盟统计局，负责欧盟官方统计与成员国数据对比，发布 GDP、价格、贸易、人口等统计资料。",
    "eu-eurlex": "欧盟官方法律数据库，发布欧盟条约、法规、指令、决定及立法动态。",
    "uk-ons": "英国国家统计局，负责英国官方统计，发布GDP、通胀、就业、人口等数据与发布日历。",
    "uk-boe": "英格兰银行，负责英国货币政策、金融稳定与审慎监管，发布利率决议、金融稳定报告和监管公告。",
    "uk-gov": "英国政府官方网站，发布政策文件、政府新闻、咨询文件与公共服务信息。",
    "jp-boj": "日本银行，负责日本货币政策、金融稳定与支付体系，发布利率决议、经济展望和金融统计。",
    "de-bundesbank": "德意志联邦银行，负责德国货币政策执行、金融稳定与支付系统，发布经济统计与政策研究。",
    "ca-boc": "加拿大银行，负责加拿大货币政策、金融稳定与支付系统，发布利率决议、货币政策报告和金融统计。",
    "hk-censtatd": "香港政府统计处负责编制和发布香港人口、劳工、物价、贸易与国民经济核算等官方统计。",
    "hk-hkma": "香港金融管理局是香港的中央银行机构，负责货币稳定、金融体系稳定、银行业监管与外汇基金管理。",
    "hk-sfc": "香港证券及期货事务监察委员会负责证券、期货及资产管理市场的信息披露、牌照与执法监管。",
    "hk-fstb": "香港财经事务及库务局负责财经政策、金融监管协调、税收、公司与破产管理及政府财政。",
    "ae-fcsc": "阿联酋联邦竞争力与统计中心负责国家统计、竞争力指标与政府数据发布。",
    "ae-cbuae": "阿联酋中央银行负责货币政策、金融稳定、支付体系与银行业监管，发布利率和金融统计。",
    "ae-cma": "阿联酋资本市场管理局负责证券与商品市场的监管、许可、信息披露与执法。",
    "ae-dfsa": "迪拜金融服务管理局负责迪拜国际金融中心（DIFC）的金融服务监管与执法。",
    "ae-mof": "阿联酋财政部负责联邦财政政策、预算、税收、公共债务与国际金融事务。",
    "lu-statec": "卢森堡统计局负责官方统计、经济与人口数据发布。",
    "lu-bcl": "卢森堡中央银行是卢森堡的中央银行，参与欧元区货币政策并负责金融稳定与统计。",
    "lu-cssf": "卢森堡金融业监管委员会（CSSF）负责银行、证券和保险等金融业的监管。",
    "lu-mfin": "卢森堡财政部负责财政预算、金融政策、税收与国际金融事务。",
    "ie-cso": "爱尔兰中央统计局负责爱尔兰官方统计，发布人口、就业、物价与国民经济核算数据。",
    "ie-cbi": "爱尔兰中央银行负责货币政策、金融稳定、支付体系与金融监管。",
    "ie-finance": "爱尔兰财政部负责财政政策、预算、税收与金融服务政策。",
    "ie-ntma": "爱尔兰国家财政管理局负责政府债务、国库管理和战略资产管理。",
}
COUNTRY_ALIASES = {"阿联酋": "阿拉伯联合酋长国", "中国香港": "香港"}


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


def build_country_iso_map():
    """从地图国名索引反查 ISO 数字码。欧盟 / 国际组织没有单一 ISO，保持为空。"""
    if not COUNTRY_INDEX.exists():
        return {}
    index = json.loads(COUNTRY_INDEX.read_text(encoding="utf-8"))
    return {meta.get("n"): iso for iso, meta in index.items() if meta.get("n")}


def enrich(data):
    """补充前端需要的派生字段：ISO 代码与机构职能简介。"""
    name_to_iso = build_country_iso_map()
    for item in data["items"]:
        country_name = COUNTRY_ALIASES.get(item.get("country"), item.get("country"))
        item["iso"] = name_to_iso.get(country_name, "")
        item["role"] = ROLE_OVERRIDES.get(item["id"]) or ROLE_BY_TYPE[item["type"]].format(
            country=item.get("country") or "该地区",
        )
    return data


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
    enrich(data)
    write_outputs(data)

    if args.check_links:
        # 这里只做人工巡检提示：部分官网会拦截自动请求（403/超时），
        # 因此不让链接检查失败阻断目录数据生成。
        check_links(data)


if __name__ == "__main__":
    main()
