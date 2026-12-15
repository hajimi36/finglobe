# -*- coding: utf-8 -*-
"""从海陆掩膜图生成大陆点阵数据（极简抽象艺术风地球）

掩膜: data/earth_water.png（three-globe 官方海陆掩膜，1600x800）
      白 = 海洋/湖泊，黑 = 陆地（无云、海岸线精确）

处理流程:
  1. 网格采样陆地
  2. 清除孤立噪斑（1 格孤岛）
  3. 填平 <=3 格的封闭小水域（噪点湖）；保留地中海/红海/里海等真实内海
  4. 连通区域聚成大洲组（悬停放大用）

输出 js/land_continents.js:
  window.LAND_CONTINENTS = {"groups": [[[lat,lng], ...], ...]}

用法: python generate_land_dots.py [采样步长px，默认5]
"""
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "earth_water.png"
OUT = ROOT / "js" / "land_continents.js"

STEP = int(sys.argv[1]) if len(sys.argv) > 1 else 5
MIN_GROUP_DOTS = 120   # 少于该点数的碎块并入最近的大洲组
TINY_WATER_MAX = 3     # 封闭水域 <= 该格数视为噪点，填平为陆地


def neighbors(ix, iy):
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if dx == 0 and dy == 0:
                continue
            yield ix + dx, iy + dy


def enclosed_water_components(cells, nx, ny):
    """洪泛找到所有未连通边界的水域连通块 -> [(size, [(x,y),...]), ...]"""
    water = {(x, y) for y in range(ny) for x in range(nx)} - cells
    visited = set()
    comps = []
    for start in water:
        if start in visited:
            continue
        stack = [start]
        visited.add(start)
        comp = []
        touches_border = False
        while stack:
            x, y = stack.pop()
            comp.append((x, y))
            if x in (0, nx - 1) or y in (0, ny - 1):
                touches_border = True
            for nb in neighbors(x, y):
                if 0 <= nb[0] < nx and 0 <= nb[1] < ny and nb in water and nb not in visited:
                    visited.add(nb)
                    stack.append(nb)
        if not touches_border:
            comps.append(comp)
    return comps


def cluster_components(cells):
    """8 邻域连通区域标记（陆地）"""
    visited = set()
    comps = []
    for c in cells:
        if c in visited:
            continue
        stack = [c]
        visited.add(c)
        comp = []
        while stack:
            x, y = stack.pop()
            comp.append((x, y))
            for nb in neighbors(x, y):
                if nb in cells and nb not in visited:
                    visited.add(nb)
                    stack.append(nb)
        comps.append(comp)
    return comps


def main():
    img = Image.open(SRC).convert("RGB")
    w, h = img.size
    nx, ny = w // STEP, h // STEP

    def cell_to_latlng(ix, iy):
        lat = round(90 - (iy + 0.5) / ny * 180, 2)
        lng = round((ix + 0.5) / nx * 360 - 180, 2)
        return [lat, lng]

    # 1. 采样：暗色 = 陆地
    cells = set()
    for iy in range(ny):
        for ix in range(nx):
            r, g, b = img.getpixel((ix * STEP, iy * STEP))
            if r < 128:
                cells.add((ix, iy))

    # 2. 清除孤立噪斑（1 格孤岛）
    to_sea = [c for c in cells
              if sum(1 for nb in neighbors(*c) if nb in cells) <= 1]
    cells.difference_update(to_sea)

    # 3. 填平 <=3 格的封闭小水域；保留地中海/红海/里海/黑海/五大湖等
    filled = 0
    for comp in enclosed_water_components(cells, nx, ny):
        if len(comp) <= TINY_WATER_MAX:
            cells.update(comp)
            filled += len(comp)
    print("噪点湖填平 %d 格" % filled)

    # 4. 连通区域聚类
    comps = cluster_components(cells)
    big = [c for c in comps if len(c) >= MIN_GROUP_DOTS]
    small = [c for c in comps if len(c) < MIN_GROUP_DOTS]

    def centroid(comp):
        s = [0, 0]
        for ix, iy in comp:
            lat, lng = cell_to_latlng(ix, iy)
            s[0] += lat
            s[1] += lng
        return (s[0] / len(comp), s[1] / len(comp))

    # 5. 碎块并入最近的大洲组
    groups = [[cell_to_latlng(ix, iy) for ix, iy in c] for c in big]
    centers = [centroid(c) for c in big]
    for comp in small:
        lat0, lng0 = centroid(comp)
        best = min(range(len(centers)),
                   key=lambda i: (centers[i][0] - lat0) ** 2 + (centers[i][1] - lng0) ** 2)
        groups[best].extend(cell_to_latlng(ix, iy) for ix, iy in comp)

    total = sum(len(g) for g in groups)
    body = json.dumps({"groups": groups}, separators=(",", ":"))
    OUT.write_text(
        "/* FinGlobe 自动生成的大陆点阵（海陆掩膜 earth_water.png，采样步长 %dpx）*/\nwindow.LAND_CONTINENTS = %s;\n"
        % (STEP, body), encoding="utf-8")
    print("land groups: %d 个大洲组, 共 %d 个点, 输出 %s (%.1f KB)"
          % (len(groups), total, OUT, OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()
