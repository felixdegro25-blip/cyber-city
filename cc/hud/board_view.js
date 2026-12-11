// Bulletin board HUD module: renders 22 categories, a filter/viewer and status for the 76 seed tasks. Loaded by index.html; data from hud/board_data.json.
(function () {
  var state = { data: null, filter: "" };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]; }); }
  function $(id) { return document.getElementById(id); }
  function counts() {
    var c = {};
    state.data.tasks.forEach(function (t) { c[t.category] = (c[t.category] || 0) + 1; });
    return c;
  }
  function renderSummary() {
    var apex = state.data.tasks.filter(function (t) { return t.status === "FLAGGED_APEX"; }).length;
    $("board-summary").textContent = state.data.categories.length + " categories | " + state.data.tasks.length + " tasks | " + apex + " APEX-gated";
  }
  function renderFilter() {
    var sel = $("board-filter");
    sel.innerHTML = '<option value="">ALL CATEGORIES</option>' + state.data.categories.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.id) + '</option>';
    }).join("");
    sel.value = state.filter;
  }
  function renderCategories() {
    var c = counts();
    $("board-cats").innerHTML = state.data.categories.map(function (cat) {
      var on = state.filter === cat.id ? " on" : "";
      var lock = cat.permission === "APEX_LOCKED" ? "APEX" : "AUTO";
      return '<button class="cat' + on + '" data-cat="' + esc(cat.id) + '">' + esc(cat.id) + ' <span class="n">' + (c[cat.id] || 0) + '</span> <span class="lk">' + lock + '</span></button>';
    }).join("");
  }
  function renderTasks() {
    var list = state.data.tasks.filter(function (t) { return !state.filter || t.category === state.filter; });
    $("board-tasks").innerHTML = list.length ? list.map(function (t) {
      var cls = t.status === "FLAGGED_APEX" ? " issue" : "";
      return '<div class="task' + cls + '"><span class="badge info">' + esc(t.id) + '</span><span class="badge">' + esc(t.priority) + '</span>' +
        '<span class="badge">' + esc(t.status) + '</span><div>' + esc(t.title) + '</div><div class="muted">' + esc(t.category) + ' | ' + esc(t.phase) + ' | ' + esc(t.source) + '</div></div>';
    }).join("") : '<div class="muted">no tasks in this category</div>';
    $("board-count").textContent = list.length + " shown";
  }
  function renderAll() { renderSummary(); renderFilter(); renderCategories(); renderTasks(); }
  function init() {
    if (!$("board-cats")) return;
    fetch("hud/board_data.json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      state.data = d; renderAll();
    }).catch(function (e) {
      $("board-summary").innerHTML = '<span class="live-err">board data unavailable: ' + esc(e.message) + '</span>';
    });
    $("board-filter").addEventListener("change", function (e) { state.filter = e.target.value; renderAll(); });
    $("board-cats").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-cat]"); if (!b) return;
      var id = b.getAttribute("data-cat");
      state.filter = state.filter === id ? "" : id; renderAll();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
