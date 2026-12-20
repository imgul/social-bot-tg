/* ============ SocialBot admin SPA ============ */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let currentPostId = null;
let stagesCache = [];

// ------------------------------------------------------------------ helpers
const TOKEN_KEY = "sb_token";

function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}
function setToken(t) {
  try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
}

async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json" };
  const tok = getToken();
  if (tok) headers["Authorization"] = "Bearer " + tok;
  const res = await fetch("/api" + path, {
    headers,
    credentials: "same-origin",
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) {
    // token/cookie expired or invalid — only then fall back to login
    setToken("");
    showLogin();
    throw new Error("unauthorized");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || res.statusText);
  return data;
}

function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast " + kind;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("hidden"), 3200);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function pill(status) {
  return `<span class="pill ${esc(status)}">${esc(status)}</span>`;
}

function timeAgo(iso) {
  if (!iso) return "";
  const d = (Date.now() - new Date(iso + (iso.endsWith("Z") ? "" : "Z")).getTime()) / 1000;
  if (d < 60) return "just now";
  if (d < 3600) return Math.floor(d / 60) + "m ago";
  if (d < 86400) return Math.floor(d / 3600) + "h ago";
  return Math.floor(d / 86400) + "d ago";
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast("Copied ✓", "ok")).catch(() => toast("Copy failed", "err"));
}

// ------------------------------------------------------------------ auth
function showLogin() {
  $("#login-view").classList.remove("hidden");
  $("#app-view").classList.add("hidden");
}
function showApp() {
  $("#login-view").classList.add("hidden");
  $("#app-view").classList.remove("hidden");
}

$("#login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("#login-error");
  err.classList.add("hidden");
  const btn = e.target.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    const data = await api("/login", { method: "POST", body: { password: $("#login-password").value } });
    if (data.token) setToken(data.token);
    showApp();
    route();
  } catch (ex) {
    err.textContent = ex.message === "invalid password" ? "Invalid password" : (ex.message === "unauthorized" ? "Invalid password" : ex.message);
    err.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
});

$("#logout-btn").addEventListener("click", async () => {
  setToken("");
  try { await api("/logout", { method: "POST" }); } catch { /* already logged out */ }
  showLogin();
});

// ------------------------------------------------------------------ router
const VIEWS = ["dashboard", "inbox", "published", "workflow", "channels", "categories", "accounts"];

function route() {
  const hash = (location.hash || "#dashboard").slice(1);
  const view = VIEWS.includes(hash) ? hash : "dashboard";
  $$(".view").forEach(v => v.classList.add("hidden"));
  $("#view-" + view).classList.remove("hidden");
  $$("#nav a").forEach(a => a.classList.toggle("active", a.dataset.view === view));
  const loaders = {
    dashboard: loadDashboard, inbox: loadInbox, published: loadPublished,
    workflow: loadWorkflow, channels: loadChannels, categories: loadCategories,
    accounts: loadAccounts,
  };
  loaders[view]();
}
window.addEventListener("hashchange", route);

// ------------------------------------------------------------------ dashboard
async function loadDashboard() {
  try {
    const s = await api("/stats");
    $("#stat-grid").innerHTML = `
      <div class="stat blue"><div class="num">${s.total_posts}</div><div class="lbl">Total posts</div></div>
      <div class="stat amber"><div class="num">${s.ready}</div><div class="lbl">Needs review</div></div>
      <div class="stat purple"><div class="num">${s.approved}</div><div class="lbl">Approved</div></div>
      <div class="stat green"><div class="num">${s.published}</div><div class="lbl">Published</div></div>
      <div class="stat red"><div class="num">${s.filtered}</div><div class="lbl">Filtered out</div></div>
      <div class="stat"><div class="num">${s.channels}</div><div class="lbl">Channels</div></div>`;

    const max = Math.max(1, ...s.top_categories.map(c => c.count));
    $("#cat-bars").innerHTML = s.top_categories.length
      ? s.top_categories.map(c => `
        <div class="cat-bar-row">
          <span class="name">${esc(c.name)}</span>
          <span class="cat-bar-track"><span class="cat-bar-fill" style="width:${(c.count / max) * 100}%"></span></span>
          <span class="val">${c.count}</span>
        </div>`).join("")
      : `<div class="muted small">No categorized posts yet.</div>`;

    $("#recent-list").innerHTML = s.recent.length
      ? s.recent.map(p => `
        <div class="recent-item" data-id="${p.id}">
          <span class="t">${esc(p.title)}</span>${pill(p.status)}
        </div>`).join("")
      : `<div class="muted small">Nothing yet — simulate a post below.</div>`;
    $$("#recent-list .recent-item").forEach(el =>
      el.addEventListener("click", () => { location.hash = "#inbox"; setTimeout(() => openPost(el.dataset.id), 250); }));

    const conn = $("#conn-status");
    const parts = [];
    parts.push(s.telegram_connected ? `<span class="conn on">Telegram connected</span>` : `<span class="conn off">Telegram: demo mode</span>`);
    parts.push(s.llm_available ? `<span class="conn on">LLM active</span>` : `<span class="conn off">LLM: heuristic mode</span>`);
    conn.innerHTML = parts.join("<br>");

    const inboxN = s.ready;
    const b = $("#badge-inbox");
    b.textContent = inboxN;
    b.classList.toggle("hidden", inboxN === 0);
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#sim-run").addEventListener("click", async () => {
  const btn = $("#sim-run");
  btn.disabled = true; btn.textContent = "⏳ Running…";
  try {
    const r = await api("/simulate", { method: "POST", body: {
      channel: $("#sim-channel").value, username: $("#sim-username").value,
      text: $("#sim-text").value, description: "",
    }});
    toast(`Post #${r.id} ingested — pipeline running`, "ok");
    setTimeout(() => { location.hash = "#inbox"; setTimeout(() => openPost(r.id), 300); }, 900);
  } catch (ex) { toast(ex.message, "err"); }
  finally { btn.disabled = false; btn.textContent = "▶ Run through pipeline"; }
});

// ------------------------------------------------------------------ inbox
let inboxTimer = null;

async function loadInbox() {
  const status = $("#inbox-status").value;
  const q = $("#inbox-search").value;
  try {
    const data = await api(`/posts?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}&limit=60`);
    const list = $("#inbox-list");
    list.innerHTML = data.items.length ? data.items.map(p => `
      <div class="inbox-item ${p.id === currentPostId ? "active" : ""}" data-id="${p.id}">
        <div class="row1"><span class="title">${esc(p.title)}</span>${pill(p.status)}</div>
        <div class="meta"><span>📡 ${esc(p.channel)}</span>${p.category ? `<span>🏷 ${esc(p.category)}</span>` : ""}<span>${timeAgo(p.created_at)}</span></div>
      </div>`).join("")
      : `<div class="empty-state">No posts match.</div>`;
    $$(".inbox-item", list).forEach(el => el.addEventListener("click", () => openPost(el.dataset.id)));
    // poll while the view is visible
    clearTimeout(inboxTimer);
    inboxTimer = setTimeout(() => { if (!$("#view-inbox").classList.contains("hidden")) loadInbox(); }, 8000);
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#inbox-status").addEventListener("change", loadInbox);
let searchDebounce;
$("#inbox-search").addEventListener("input", () => { clearTimeout(searchDebounce); searchDebounce = setTimeout(loadInbox, 350); });

async function openPost(id) {
  currentPostId = id;
  $$(".inbox-item").forEach(el => el.classList.toggle("active", el.dataset.id == id));
  const box = $("#inbox-detail");
  box.innerHTML = `<div class="empty-state">Loading…</div>`;
  try {
    const p = await api(`/posts/${id}`);
    const g = p.generated || {};
    const fv = p.filter_verdict || {};
    const hasGen = p.generated && p.generated.engine;

    const verdictCls = fv.keep === false ? "bad" : "";
    const verdictText = fv.reason
      ? `${fv.keep === false ? "🚫 Filtered out" : "✅ Passed filter"} — ${esc(fv.reason)} ${fv.score != null ? `(score ${fv.score})` : ""} <span class="muted">· ${esc(fv.engine || "")}</span>`
      : `<span class="muted">No filter verdict.</span>`;

    const platforms = ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"];
    const platLabel = { blog: "📝 Blog", x: "𝕏 X / Twitter", linkedin: "💼 LinkedIn", whatsapp: "💬 WhatsApp", instagram: "📸 Instagram", facebook: "👤 Facebook" };

    const genHtml = hasGen ? `
      ${g.blog ? `
      <div class="section">
        <div class="section-label">📝 Blog post <span class="copy-btn" data-copy="blog">copy</span></div>
        <div class="content-box blog" id="gen-blog">${esc(typeof g.blog === "object" ? (g.blog.content_md || JSON.stringify(g.blog, null, 2)) : g.blog)}</div>
      </div>` : ""}
      <div class="section">
        <div class="section-label">Social posts</div>
        <div class="plat-grid">
        ${platforms.filter(p2 => p2 !== "blog" && g[p2]).map(p2 => {
          const body = Array.isArray(g[p2]) ? g[p2].join("\n\n—\n\n") : g[p2];
          return `<div class="plat-card">
            <div class="plat-name">${platLabel[p2]} <span class="copy-btn" data-copy="${p2}">copy</span></div>
            <div class="plat-body" id="gen-${p2}">${esc(body)}</div>
          </div>`;
        }).join("")}
        </div>
      </div>` : `<div class="muted small" style="margin-bottom:12px">No generated content yet.</div>`;

    box.innerHTML = `
      <div class="detail-head">
        <h3>${esc(p.title || "Untitled")}</h3>
        ${pill(p.status)}
      </div>
      <div class="detail-meta">
        <span>📡 ${esc(p.channel?.title || "?")}${p.channel?.username ? " (@" + esc(p.channel.username) + ")" : ""}</span>
        <span>🌐 ${esc(p.source_language || "?")} → ${esc(p.target_language || "en")}</span>
        ${p.telegram_url ? `<a href="${esc(p.telegram_url)}" target="_blank" rel="noopener" style="color:var(--accent2)">view on Telegram ↗</a>` : ""}
        <span>${timeAgo(p.created_at)}</span>
      </div>
      ${p.error ? `<div class="verdict bad">⚠️ ${esc(p.error)}</div>` : ""}
      <div class="verdict ${verdictCls}">${verdictText}</div>

      <div class="detail-actions">
        ${p.status === "ready" ? `<button class="btn primary" data-act="approve">✅ Approve</button>` : ""}
        ${p.status === "approved" ? `<button class="btn primary" data-act="publish">🚀 Publish</button>` : ""}
        ${!["filtered", "published"].includes(p.status) ? `<button class="btn" data-act="reject">🗑 Reject</button>` : ""}
        <button class="btn" data-act="reprocess">🔁 Re-run pipeline</button>
      </div>

      <div class="section">
        <div class="section-label">Category & tags</div>
        <div>
          ${p.category ? `<span class="chip cat">${esc(p.category)}${p.category_confidence != null ? " · " + Math.round(p.category_confidence * 100) + "%" : ""}</span>` : `<span class="muted small">uncategorized</span>`}
          ${(p.tags || []).map(t => `<span class="chip">#${esc(t)}</span>`).join("")}
        </div>
      </div>

      <div class="section">
        <div class="section-label">Original post <span class="copy-btn" data-copy="raw">copy</span></div>
        <div class="content-box" id="gen-raw">${esc(p.raw_text)}</div>
      </div>

      ${p.translated_text && p.translated_text !== p.raw_text ? `
      <div class="section">
        <div class="section-label">Translated (${esc(p.target_language || "en")}) <span class="copy-btn" data-copy="translated">copy</span></div>
        <div class="content-box" id="gen-translated">${esc(p.translated_text)}</div>
      </div>` : ""}

      ${p.rewritten_text && p.rewritten_text !== p.translated_text ? `
      <div class="section">
        <div class="section-label">Rewritten / edited <span class="copy-btn" data-copy="rewritten">copy</span></div>
        <div class="content-box" id="gen-rewritten">${esc(p.rewritten_text)}</div>
      </div>` : ""}

      ${genHtml}

      ${p.deliveries?.length ? `
      <div class="section">
        <div class="section-label">Delivery log</div>
        ${p.deliveries.map(d => `
          <div class="plat-card" style="margin-bottom:6px">
            <div class="plat-name">${esc(d.platform)} ${pill(d.status)} ${d.error ? `<span style="color:var(--red)">${esc(d.error.slice(0, 120))}</span>` : ""}</div>
            <div class="plat-body muted small">${d.external_id ? "id: " + esc(d.external_id) : ""} ${d.sent_at ? "· " + timeAgo(d.sent_at) : ""}</div>
          </div>`).join("")}
      </div>` : ""}
    `;

    // wire actions
    $$("[data-act]", box).forEach(btn => btn.addEventListener("click", async () => {
      const act = btn.dataset.act;
      btn.disabled = true;
      try {
        if (act === "approve") { await api(`/posts/${id}/approve`, { method: "POST" }); toast("Approved ✓", "ok"); }
        if (act === "reject") { await api(`/posts/${id}/reject`, { method: "POST" }); toast("Rejected"); }
        if (act === "reprocess") { await api(`/posts/${id}/reprocess`, { method: "POST" }); toast("Re-processed ✓", "ok"); }
        if (act === "publish") {
          btn.textContent = "⏳ Publishing…";
          const r = await api(`/posts/${id}/publish`, { method: "POST" });
          const sent = r.results.filter(x => x.status === "sent").length;
          const dry = r.results.filter(x => x.dry_run).length;
          toast(`Published to ${sent} platform${sent !== 1 ? "s" : ""}${dry ? ` (${dry} dry-run)` : ""}`, "ok");
        }
        await openPost(id);
        loadInbox();
      } catch (ex) { toast(ex.message, "err"); btn.disabled = false; }
    }));

    $$(".copy-btn", box).forEach(el => el.addEventListener("click", () => {
      const key = el.dataset.copy;
      const map = { blog: "#gen-blog", x: "#gen-x", linkedin: "#gen-linkedin", whatsapp: "#gen-whatsapp",
                    instagram: "#gen-instagram", facebook: "#gen-facebook", raw: "#gen-raw",
                    translated: "#gen-translated", rewritten: "#gen-rewritten" };
      const node = $(map[key]);
      if (node) copyText(node.innerText);
    }));
  } catch (ex) { box.innerHTML = `<div class="empty-state">${esc(ex.message)}</div>`; }
}

// ------------------------------------------------------------------ published
async function loadPublished() {
  try {
    const data = await api(`/posts?status=published&limit=60`);
    $("#published-list").innerHTML = data.items.length ? data.items.map(p => `
      <div class="inbox-item" data-id="${p.id}">
        <div class="row1"><span class="title">${esc(p.title)}</span>${pill(p.status)}</div>
        <div class="meta"><span>📡 ${esc(p.channel)}</span>${p.category ? `<span>🏷 ${esc(p.category)}</span>` : ""}<span>${timeAgo(p.created_at)}</span></div>
      </div>`).join("")
      : `<div class="empty-state">Nothing published yet — approve a post and hit Publish.</div>`;
    $$("#published-list .inbox-item").forEach(el =>
      el.addEventListener("click", () => { location.hash = "#inbox"; setTimeout(() => openPost(el.dataset.id), 250); }));
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

// ------------------------------------------------------------------ workflow
async function loadWorkflow() {
  try {
    const wf = await api("/workflow");
    stagesCache = wf.stages;
    const s = wf.settings || {};
    $("#set-auto-approve").checked = !!s.auto_approve;
    $("#set-auto-publish").checked = !!s.auto_publish;
    $("#set-target-lang").value = s.target_language || "en";

    const stageList = $("#stage-list");
    stageList.innerHTML = wf.stages.map((st, i) => `
      <div class="stage-card" data-id="${st.id}">
        <div class="stage-head" data-toggle="${st.id}">
          <span class="stage-pos">${i + 1}</span>
          <span class="stage-name">${esc(st.name)} <span class="stage-key">${esc(st.key)}</span></span>
          <label class="switch" title="enable/disable" onclick="event.stopPropagation()">
            <input type="checkbox" class="stage-en" data-id="${st.id}" ${st.enabled ? "checked" : ""}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="stage-body hidden" id="stage-body-${st.id}">
          ${st.prompt ? `
            <div class="field-label">Prompt template</div>
            <textarea class="stage-prompt" data-id="${st.id}">${esc(st.prompt)}</textarea>
            <div class="muted small">Available variables depend on the stage ({text}, {channel}, {cats}, {target}, …).</div>
          ` : `<div class="muted small" style="margin-top:12px">This stage has no prompt — it uses its config only.</div>`}
          ${st.key === "generate" ? `
            <div class="field-label">Platforms</div>
            <div class="plat-toggles" data-stage="${st.id}">
              ${["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"].map(p => `
                <span class="plat-toggle ${(st.config?.platforms || []).includes(p) ? "on" : ""}" data-plat="${p}">${p}</span>`).join("")}
            </div>` : ""}
          ${st.key === "translate" ? `
            <div class="field-label">Target language</div>
            <input class="stage-target" data-id="${st.id}" value="${esc(st.config?.target_language || "en")}">` : ""}
          ${st.key === "filter" ? `
            <div class="field-label">Min score to keep (0–1)</div>
            <input class="stage-minscore" data-id="${st.id}" type="number" min="0" max="1" step="0.05" value="${st.config?.min_score ?? 0.3}" style="width:120px">` : ""}
          ${st.key === "publish" ? `
            <div class="field-label">Mode</div>
            <select class="stage-mode" data-id="${st.id}" style="width:220px">
              <option value="manual" ${st.config?.mode !== "auto" ? "selected" : ""}>manual — approve first</option>
              <option value="auto" ${st.config?.mode === "auto" ? "selected" : ""}>auto — publish immediately</option>
            </select>` : ""}
        </div>
      </div>`).join("");

    $$(".stage-head").forEach(h => h.addEventListener("click", () => {
      $("#stage-body-" + h.dataset.toggle).classList.toggle("hidden");
    }));
    $$(".plat-toggle").forEach(t => t.addEventListener("click", () => t.classList.toggle("on")));
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#wf-save").addEventListener("click", async () => {
  try {
    const stages = stagesCache.map(st => {
      const prompt = $(`.stage-prompt[data-id="${st.id}"]`);
      const en = $(`.stage-en[data-id="${st.id}"]`);
      const cfg = { ...(st.config || {}) };
      const target = $(`.stage-target[data-id="${st.id}"]`);
      if (target) cfg.target_language = target.value;
      const minscore = $(`.stage-minscore[data-id="${st.id}"]`);
      if (minscore) cfg.min_score = parseFloat(minscore.value) || 0;
      const mode = $(`.stage-mode[data-id="${st.id}"]`);
      if (mode) cfg.mode = mode.value;
      if (st.key === "generate") {
        const box = $(`.plat-toggles[data-stage="${st.id}"]`);
        cfg.platforms = $$(".plat-toggle.on", box).map(t => t.dataset.plat);
      }
      return { id: st.id, enabled: en ? en.checked : st.enabled,
               prompt: prompt ? prompt.value : st.prompt, config: cfg };
    });
    const settings = {
      auto_approve: $("#set-auto-approve").checked,
      auto_publish: $("#set-auto-publish").checked,
      target_language: $("#set-target-lang").value,
    };
    await api("/workflow", { method: "PUT", body: { stages, settings } });
    toast("Workflow saved ✓", "ok");
    loadWorkflow();
  } catch (ex) { toast(ex.message, "err"); }
});

// ------------------------------------------------------------------ channels
async function loadChannels() {
  try {
    const rows = await api("/channels");
    $("#channel-list").innerHTML = rows.length ? rows.map(c => `
      <div class="table-row">
        <div class="grow">
          <div class="name">${c.enabled ? "📡" : "⏸"} ${esc(c.title)} ${c.username ? `<span class="muted">@${esc(c.username)}</span>` : ""}</div>
          <div class="sub">${esc(c.description || c.chat_id)} · ${c.post_count} posts · lang: ${esc(c.default_language)}</div>
        </div>
        <div class="actions">
          <button class="btn small" data-edit="${c.id}">Edit</button>
          <button class="btn small danger" data-del="${c.id}">Delete</button>
        </div>
      </div>`).join("")
      : `<div class="empty-state">No channels yet. Add one or let the bot auto-register channels it's added to.</div>`;

    $$("[data-del]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("Delete this channel and all its posts?")) return;
      try { await api(`/channels/${b.dataset.del}`, { method: "DELETE" }); toast("Deleted"); loadChannels(); }
      catch (ex) { toast(ex.message, "err"); }
    }));
    $$("[data-edit]").forEach(b => b.addEventListener("click", () => {
      const c = rows.find(r => r.id == b.dataset.edit);
      channelModal(c);
    }));
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#ch-add").addEventListener("click", () => channelModal(null));

function channelModal(c) {
  openModal(c ? `Edit @${esc(c.username || c.title)}` : "Add channel", `
    <div class="field"><label>Chat ID</label><input id="m-ch-chat" value="${esc(c?.chat_id || "")}" ${c ? "disabled" : ""} placeholder="-1001234567890"></div>
    <div class="field"><label>Title</label><input id="m-ch-title" value="${esc(c?.title || "")}"></div>
    <div class="field"><label>Username (no @)</label><input id="m-ch-user" value="${esc(c?.username || "")}"></div>
    <div class="field"><label>Description / topic (used for filtering context)</label><textarea id="m-ch-desc" rows="2">${esc(c?.description || "")}</textarea></div>
    <div class="field"><label>Default language</label>
      <select id="m-ch-lang">
        ${["auto", "en", "fa", "ar", "ru", "es", "de", "zh", "hi"].map(l => `<option ${c?.default_language === l ? "selected" : ""}>${l}</option>`).join("")}
      </select></div>
    <div class="field"><label><input type="checkbox" id="m-ch-en" ${c?.enabled !== false ? "checked" : ""}> Enabled</label></div>
  `, async () => {
    const body = {
      chat_id: $("#m-ch-chat").value.trim(),
      title: $("#m-ch-title").value.trim(),
      username: $("#m-ch-user").value.trim() || null,
      description: $("#m-ch-desc").value.trim() || null,
      default_language: $("#m-ch-lang").value,
      enabled: $("#m-ch-en").checked,
    };
    if (!body.chat_id) { toast("Chat ID required", "err"); return false; }
    try {
      if (c) await api(`/channels/${c.id}`, { method: "PATCH", body });
      else await api("/channels", { method: "POST", body });
      toast("Saved ✓", "ok"); loadChannels(); return true;
    } catch (ex) { toast(ex.message, "err"); return false; }
  });
}

// ------------------------------------------------------------------ categories
async function loadCategories() {
  try {
    const rows = await api("/categories");
    $("#category-list").innerHTML = rows.map(c => `
      <div class="table-row">
        <span class="swatch" style="background:${esc(c.color)}"></span>
        <div class="grow">
          <div class="name">${esc(c.name)} ${c.enabled ? "" : `<span class="pill filtered">disabled</span>`}</div>
          <div class="sub">${esc(c.description || "")}</div>
        </div>
        <div class="actions">
          <button class="btn small" data-edit="${c.id}">Edit</button>
          <button class="btn small danger" data-del="${c.id}">Delete</button>
        </div>
      </div>`).join("");

    $$("[data-del]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("Delete category?")) return;
      try { await api(`/categories/${b.dataset.del}`, { method: "DELETE" }); loadCategories(); }
      catch (ex) { toast(ex.message, "err"); }
    }));
    $$("[data-edit]").forEach(b => b.addEventListener("click", () => {
      const c = rows.find(r => r.id == b.dataset.edit);
      catModal(c);
    }));
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#cat-add").addEventListener("click", () => catModal(null));

function catModal(c) {
  openModal(c ? `Edit category` : "Add category", `
    <div class="field"><label>Name</label><input id="m-cat-name" value="${esc(c?.name || "")}"></div>
    <div class="field"><label>Description</label><textarea id="m-cat-desc" rows="2">${esc(c?.description || "")}</textarea></div>
    <div class="field"><label>Color</label><input id="m-cat-color" type="color" value="${esc(c?.color || "#5b8def")}"></div>
    <div class="field"><label><input type="checkbox" id="m-cat-en" ${c?.enabled !== false ? "checked" : ""}> Enabled</label></div>
  `, async () => {
    const body = {
      name: $("#m-cat-name").value.trim(),
      description: $("#m-cat-desc").value.trim() || null,
      color: $("#m-cat-color").value,
      enabled: $("#m-cat-en").checked,
    };
    if (!body.name) { toast("Name required", "err"); return false; }
    try {
      if (c) await api(`/categories/${c.id}`, { method: "PATCH", body });
      else await api("/categories", { method: "POST", body });
      toast("Saved ✓", "ok"); loadCategories(); return true;
    } catch (ex) { toast(ex.message, "err"); return false; }
  });
}

// ------------------------------------------------------------------ social accounts
const PLATFORMS = ["x", "linkedin", "instagram", "facebook", "whatsapp", "telegram"];
const PLATFORM_LABEL = { x: "𝕏 X / Twitter", linkedin: "💼 LinkedIn", instagram: "📸 Instagram",
                        facebook: "👤 Facebook", whatsapp: "💬 WhatsApp Channel", telegram: "✈️ Telegram channel" };
const PLATFORM_HINT = {
  x: "access_token (OAuth2 user context bearer)",
  linkedin: "access_token + author_urn (urn:li:person:xxxx)",
  instagram: "access_token + user_id + image_url",
  facebook: "page_access_token + page_id",
  whatsapp: "webhook_url (bridge to WhatsApp Business API)",
  telegram: "chat_id (target channel) + bot_token",
};

async function loadAccounts() {
  try {
    const rows = await api("/social-accounts");
    $("#account-list").innerHTML = rows.length ? rows.map(a => `
      <div class="table-row">
        <div class="grow">
          <div class="name">${a.enabled ? "🔗" : "⏸"} ${PLATFORM_LABEL[a.platform] || esc(a.platform)} — ${esc(a.name || "default")}</div>
          <div class="sub">${esc(PLATFORM_HINT[a.platform] || "")} · ${a.has_credentials ? "credentials set" : "dry-run (no credentials)"}</div>
        </div>
        <div class="actions">
          <button class="btn small" data-edit="${a.id}">Edit</button>
          <button class="btn small danger" data-del="${a.id}">Delete</button>
        </div>
      </div>`).join("")
      : `<div class="empty-state">No social accounts connected yet.</div>`;

    $$("[data-del]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("Disconnect this account?")) return;
      try { await api(`/social-accounts/${b.dataset.del}`, { method: "DELETE" }); loadAccounts(); }
      catch (ex) { toast(ex.message, "err"); }
    }));
    $$("[data-edit]").forEach(b => b.addEventListener("click", () => {
      const a = rows.find(r => r.id == b.dataset.edit);
      accModal(a);
    }));
  } catch (ex) { if (ex.message !== "unauthorized") toast(ex.message, "err"); }
}

$("#acc-add").addEventListener("click", () => accModal(null));

function accModal(a) {
  openModal(a ? "Edit account" : "Connect social account", `
    <div class="field"><label>Platform</label>
      <select id="m-acc-plat" ${a ? "disabled" : ""}>
        ${PLATFORMS.map(p => `<option value="${p}" ${a?.platform === p ? "selected" : ""}>${PLATFORM_LABEL[p]}</option>`).join("")}
      </select></div>
    <div class="field"><label>Label</label><input id="m-acc-name" value="${esc(a?.name || "")}" placeholder="My brand account"></div>
    <div class="field"><label>Config (JSON) — keys: ${esc(PLATFORM_HINT[a?.platform] || "see platform docs")}</label>
      <textarea id="m-acc-config" rows="6" placeholder='{"access_token": "..."}'>${esc(JSON.stringify(a?.config || {}, null, 2))}</textarea></div>
    <div class="field"><label><input type="checkbox" id="m-acc-en" ${a?.enabled !== false ? "checked" : ""}> Enabled</label></div>
  `, async () => {
    let cfg;
    try { cfg = JSON.parse($("#m-acc-config").value || "{}"); }
    catch { toast("Invalid JSON", "err"); return false; }
    const body = { platform: a?.platform || $("#m-acc-plat").value,
                   name: $("#m-acc-name").value.trim(), enabled: $("#m-acc-en").checked, config: cfg };
    try {
      if (a) await api(`/social-accounts/${a.id}`, { method: "PATCH", body });
      else await api("/social-accounts", { method: "POST", body });
      toast("Saved ✓", "ok"); loadAccounts(); return true;
    } catch (ex) { toast(ex.message, "err"); return false; }
  }, () => { if (!a) accModalRefresh(); });
}

function accModalRefresh() {
  // re-render modal when platform changes (updates hint text)
  const sel = $("#m-acc-plat");
  if (!sel) return;
  sel.addEventListener("change", () => {
    const p = sel.value;
    const name = $("#m-acc-name").value, en = $("#m-acc-en").checked;
    const cfg = $("#m-acc-config").value;
    $("#modal").querySelector("label[for], .field:nth-child(3) label");
    // simplest: rebuild
    accModal(null);
    $("#m-acc-plat").value = p;
    $("#m-acc-name").value = name;
    $("#m-acc-en").checked = en;
    $("#m-acc-config").value = cfg;
  }, { once: true });
}

// ------------------------------------------------------------------ modal
function openModal(title, bodyHtml, onSave, onOpen) {
  const m = $("#modal");
  m.innerHTML = `
    <h3>${title}</h3>
    ${bodyHtml}
    <div class="modal-actions">
      <button class="btn" id="modal-cancel">Cancel</button>
      <button class="btn primary" id="modal-save">Save</button>
    </div>`;
  $("#modal-backdrop").classList.remove("hidden");
  $("#modal-cancel").onclick = closeModal;
  $("#modal-save").onclick = async () => {
    const ok = await onSave();
    if (ok !== false) closeModal();
  };
  if (onOpen) onOpen();
}
function closeModal() { $("#modal-backdrop").classList.add("hidden"); }
$("#modal-backdrop").addEventListener("click", e => { if (e.target.id === "modal-backdrop") closeModal(); });

// ------------------------------------------------------------------ boot
(async function boot() {
  try {
    const me = await api("/me");
    if (me.authorized) { showApp(); route(); return; }
  } catch { /* fall through */ }
  showLogin();
})();
