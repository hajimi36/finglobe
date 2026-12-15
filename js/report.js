/* ==========================================================
   FinGlobe - 报告页逻辑：Markdown 轻量渲染 + 标签页切换
   ========================================================== */
(function () {
  "use strict";

  var REPORTS = (window.REPORTS_DATA && window.REPORTS_DATA.reports) || [];
  var listEl = document.getElementById("report-list");
  var tabs = document.querySelectorAll(".rtab");
  var currentTab = "session";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* 加粗内联 */
  function inline(text) {
    return esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  /* Markdown 轻量渲染：标题 / 无序列表 / 有序列表 / 段落 */
  function renderMarkdown(lines) {
    var html = "";
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];

      if (/^#\s+/.test(line)) {
        html += "<h3 class='md-h'>" + inline(line.replace(/^#\s+/, "")) + "</h3>";
        i++;
        continue;
      }
      if (/^##\s+/.test(line)) {
        html += "<h4 class='md-h2'>" + inline(line.replace(/^##\s+/, "")) + "</h4>";
        i++;
        continue;
      }
      if (/^-\s+/.test(line)) {
        html += "<ul class='md-ul'>";
        while (i < lines.length && /^-\s+/.test(lines[i])) {
          html += "<li>" + inline(lines[i].replace(/^-\s+/, "")) + "</li>";
          i++;
        }
        html += "</ul>";
        continue;
      }
      if (/^\d+\.\s+/.test(line)) {
        html += "<ol class='md-ol'>";
        while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
          html += "<li>" + inline(lines[i].replace(/^\d+\.\s+/, "")) + "</li>";
          i++;
        }
        html += "</ol>";
        continue;
      }
      if (line.trim() === "") { i++; continue; }

      // 普通段落：合并连续非空行
      var buf = [];
      while (i < lines.length && lines[i].trim() !== "" && !/^(#|##|\d+\.|-)\s*/.test(lines[i])) {
        buf.push(inline(lines[i].trim()));
        i++;
      }
      html += "<p class='md-p'>" + buf.join(" ") + "</p>";
    }
    return html;
  }

  function reportCard(r) {
    var icon = r.type === "weekly" ? "周" : "报";
    var card = document.createElement("article");
    card.className = "report-card";
    card.innerHTML =
      '<div class="rc-head">' +
        '<span class="rc-icon">' + icon + "</span>" +
        '<div class="rc-titles">' +
          '<h2>' + esc(r.title) + "</h2>" +
          '<span class="rc-time">生成时间 ' + esc(r.generated_at.replace("T", " ").slice(0, 16)) + "</span>" +
        "</div>" +
      "</div>" +
      '<div class="rc-body">' + renderMarkdown(r.markdown || []) + "</div>";
    return card;
  }

  function render() {
    var sessions = REPORTS.filter(function (r) { return r.type === "session"; })
      .sort(function (a, b) { return (a.generated_at < b.generated_at ? 1 : -1); });
    var weekly = REPORTS.filter(function (r) { return r.type === "weekly"; })
      .sort(function (a, b) { return (a.generated_at < b.generated_at ? 1 : -1); });

    listEl.innerHTML = "";
    var chosen = currentTab === "weekly" ? weekly : sessions;
    if (!chosen.length) {
      listEl.innerHTML = '<p class="empty-tip">暂无报告数据</p>';
      return;
    }
    chosen.forEach(function (r) { listEl.appendChild(reportCard(r)); });
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      tabs.forEach(function (t) { t.classList.remove("active"); });
      tab.classList.add("active");
      currentTab = tab.dataset.tab;
      render();
    });
  });

  render();
})();
