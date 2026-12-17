/* 示意数据：用于 Global Capital Flows 视觉网络，不代表真实跨境资金流。
   后续接入真实资金流数据时，只要保持 routes / from / to / weight 结构即可。 */
window.FLOWS_DATA = {
  "window": "24H",
  "illustrative": true,
  "note": "Illustrative capital-flow network for visual storytelling; replace with licensed/official cross-border flow data before claiming real-time values.",
  "routes": [
    {"from": "东京", "to": "纽约", "weight": 86},
    {"from": "伦敦", "to": "纽约", "weight": 78},
    {"from": "香港", "to": "伦敦", "weight": 74},
    {"from": "上海", "to": "香港", "weight": 58},
    {"from": "新加坡", "to": "伦敦", "weight": 52},
    {"from": "法兰克福", "to": "纽约", "weight": 44},
    {"from": "迪拜", "to": "伦敦", "weight": 38},
    {"from": "悉尼", "to": "新加坡", "weight": 34},
    {"from": "纽约", "to": "圣保罗", "weight": 27}
  ]
};
