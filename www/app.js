const FIREBASE_DB_URL = "https://creative-education-online-default-rtdb.firebaseio.com";
const TEACHER_PASS = "SonyPhuphi";
let db, currentUser = null, currentFilter = "All", currentSearchQuery = "", activeVideo = null, activeStatsKey = null, controlsHideTimer = null, pendingAction = null, remoteVideoCatalog = [], customIntroUrl = null;
let likedKeys = JSON.parse(localStorage.getItem("ceo_liked_keys") || "{}");

async function fbGet(p) { try { const r = await fetch(`${FIREBASE_DB_URL}/${p}.json`); return await r.json(); } catch (_) { return null; } }
async function fbPut(p, d) { try { await fetch(`${FIREBASE_DB_URL}/${p}.json`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }); } catch (_) {} }
async function fbDelete(p) { try { await fetch(`${FIREBASE_DB_URL}/${p}.json`, { method: "DELETE" }); } catch (_) {} }
function gmailKey(e) { return String(e || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "_"); }
function fmtTime(s) { s = Math.floor(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }

function initDB() {
  return new Promise((res) => {
    const req = indexedDB.open("CEO_DB_v1", 1);
    req.onupgradeneeded = (ev) => { const d = ev.target.result; if (!d.objectStoreNames.contains("videos")) d.createObjectStore("videos", { keyPath: "id", autoIncrement: true }); };
    req.onsuccess = (ev) => { db = ev.target.result; res(); };
    req.onerror = () => res();
  });
}
function saveVideoToDB(rec) { return new Promise((res) => { if (!db) return res(); const tx = db.transaction("videos", "readwrite"); tx.objectStore("videos").add(rec); tx.oncomplete = () => res(); }); }
function getAllVideosFromDB() { return new Promise((res) => { if (!db) return res([]); const tx = db.transaction("videos", "readonly"); const req = tx.objectStore("videos").getAll(); req.onsuccess = () => res(req.result || []); req.onerror = () => res([]); }); }
function deleteVideoFromDB(id) { return new Promise((res) => { if (!db) return res(); const tx = db.transaction("videos", "readwrite"); tx.objectStore("videos").delete(id); tx.oncomplete = () => res(); }); }

function switchView(viewId, navIdx) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  const el = document.getElementById(viewId);
  if (el) el.classList.add("active");
  if (typeof navIdx === "number") {
    const slider = document.getElementById("nav-pill-slider");
    if (slider) slider.style.transform = `translateX(${navIdx * 100}%)`;
    document.querySelectorAll(".nav-item").forEach((n, i) => n.classList.toggle("active", i === navIdx));
  }
  if (viewId !== "login-view") { try { history.pushState({ view: viewId }, ""); } catch (_) {} }
}

function showControlsTemp() {
  const chrome = document.getElementById("yt-player-chrome"), cBtn = document.getElementById("yt-center-play-btn"), vid = document.getElementById("yt-recorded-video");
  if (chrome) chrome.classList.remove("controls-hidden");
  if (cBtn) cBtn.classList.remove("controls-hidden");
  clearTimeout(controlsHideTimer);
  controlsHideTimer = setTimeout(() => { if (vid && !vid.paused) { if (chrome) chrome.classList.add("controls-hidden"); if (cBtn) cBtn.classList.add("controls-hidden"); } }, 3000);
}

function play10SecIntro(cb) {
  const overlay = document.getElementById("ceo-3d-intro"), cVid = document.getElementById("ceo-custom-intro-vid"), stage = overlay ? overlay.querySelector(".ceo-intro-stage") : null;
  if (!overlay) return cb && cb();
  overlay.classList.remove("hidden");
  if (customIntroUrl && cVid) { if (stage) stage.classList.add("hidden"); cVid.src = customIntroUrl; cVid.classList.remove("hidden"); cVid.currentTime = 0; cVid.play().catch(() => {}); }
  else { if (cVid) cVid.classList.add("hidden"); if (stage) stage.classList.remove("hidden"); }
  setTimeout(() => { if (cVid) { cVid.pause(); cVid.classList.add("hidden"); } overlay.classList.add("hidden"); if (cb) cb(); }, 10000);
}
async function openWatchVideo(v) {
  activeVideo = v; switchView("yt-watch-view", null);
  document.getElementById("yt-watch-title").textContent = v.title || "Lecture";
  document.getElementById("yt-watch-meta").textContent = `${v.subject || "General"} • ${v.date || ""}`;
  const vid = document.getElementById("yt-recorded-video");
  vid.src = v.blob ? URL.createObjectURL(v.blob) : (v.url || "");
  vid.onloadedmetadata = () => { const h = vid.videoHeight || 720; const q = h >= 1080 ? "1080p" : h >= 720 ? "720p" : h >= 480 ? "480p" : "360p"; document.getElementById("yt-quality-btn").textContent = `${q} (Source) ▾`; };
  activeStatsKey = gmailKey(v.title || "video");
  const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 0, likes: 0, comments: 0 };
  st.views = (st.views || 0) + 1; fbPut(`stats/${activeStatsKey}`, st); renderStats(st); renderSuggestions(v);
  play10SecIntro(() => { vid.play().catch(() => {}); showControlsTemp(); });
}

function renderStats(st) {
  document.getElementById("stat-views").textContent = st.views || 0;
  document.getElementById("stat-likes").textContent = st.likes || 0;
  document.getElementById("stat-comments").textContent = st.comments || 0;
  const isLiked = !!likedKeys[activeStatsKey];
  document.getElementById("yt-like-btn").classList.toggle("liked-active", isLiked);
  document.getElementById("yt-like-count").textContent = isLiked ? "Liked" : "Like";
}

async function renderVideos(filter = "All") {
  currentFilter = filter;
  const local = (await getAllVideosFromDB()).filter(x => !x.isIntro);
  const fbVids = await fbGet("videos");
  remoteVideoCatalog = fbVids && typeof fbVids === "object" ? Object.keys(fbVids).map(k => ({ id: k, ...fbVids[k] })).reverse() : [];
  let list = [...local, ...remoteVideoCatalog];
  if (filter !== "All") list = list.filter(x => x.subject === filter);
  if (currentSearchQuery) list = list.filter(x => String(x.title || "").toLowerCase().includes(currentSearchQuery) || String(x.subject || "").toLowerCase().includes(currentSearchQuery));
  const grid = document.getElementById("video-grid"); grid.innerHTML = list.length ? "" : `<p class="muted-sm">No videos found.</p>`;
  list.forEach(item => {
    const card = document.createElement("div"); card.className = "video-card";
    card.innerHTML = `<div class="thumb-box"><img src="${item.thumb || "logo.svg"}" alt="thumb" />${item.duration ? `<span class="vid-duration-badge">${fmtTime(item.duration)}</span>` : ""}</div><div class="video-meta"><strong>${item.title || "Untitled"}</strong><div class="muted-sm">${item.subject || "General"}</div><button type="button" class="btn-ghost-sm del-btn" style="margin-top:8px;">Delete</button></div>`;
    card.querySelector(".thumb-box").onclick = () => openWatchVideo(item);
    card.querySelector(".del-btn").onclick = async (e) => { e.stopPropagation(); if (typeof item.id === "number") await deleteVideoFromDB(item.id); else await fbDelete(`videos/${item.id}`); renderVideos(currentFilter); };
    grid.appendChild(card);
  });
}

function renderSuggestions(curr) {
  const box = document.getElementById("suggested-videos"); box.innerHTML = "";
  remoteVideoCatalog.filter(v => v.title !== curr.title).forEach(v => {
    const d = document.createElement("div"); d.className = "video-card";
    d.innerHTML = `<div class="video-meta"><strong>${v.title}</strong><div class="muted-sm">${v.subject || ""}</div></div>`;
    d.onclick = () => openWatchVideo(v); box.appendChild(d);
  });
}

function enterApp() {
  document.getElementById("main-top-bar").classList.remove("hidden"); document.getElementById("main-bottom-nav").classList.remove("hidden");
  document.getElementById("profile-name").textContent = `Name: ${currentUser.name}`;
  document.getElementById("profile-roll").textContent = `Roll: ${currentUser.roll}`;
  document.getElementById("profile-email").textContent = `Email: ${currentUser.email}`;
  switchView("home-view", 0); renderVideos("All");
}

function handleBackNav() {
  const c = document.getElementById("yt-player-container");
  if (c && c.classList.contains("is-fullscreen")) { c.classList.remove("is-fullscreen"); return true; }
  const wv = document.getElementById("yt-watch-view");
  if (wv && wv.classList.contains("active")) { const vid = document.getElementById("yt-recorded-video"); if (vid) vid.pause(); switchView("home-view", 0); return true; }
  const sv = document.getElementById("settings-view"), pv = document.getElementById("profile-view"), lv = document.getElementById("teacher-live-view");
  if ((sv && sv.classList.contains("active")) || (pv && pv.classList.contains("active")) || (lv && lv.classList.contains("active"))) { switchView("home-view", 0); return true; }
  return false;
}

document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  const subSel = document.getElementById("upload-subject-select");
  ["Mathematics","Science","Physics","Chemistry","Biology","History","Geography","Civics","Economics","English","Hindi","Sanskrit","Computer","General Knowledge","Live Replay"].forEach(s => { const opt = document.createElement("option"); opt.value = s; opt.textContent = s; subSel.appendChild(opt); });
  const savedSession = JSON.parse(localStorage.getItem("ceo_user") || "null");
  if (savedSession && savedSession.email && savedSession.name) { currentUser = savedSession; enterApp(); }

  document.getElementById("confirm-gmail-btn").onclick = async () => {
    const email = document.getElementById("new-gmail-input").value.trim().toLowerCase(), pass = document.getElementById("new-gmail-pass").value, err = document.getElementById("gmail-auth-err");
    err.classList.add("hidden");
    if (!email.includes("@") || pass.length < 4) return alert("Valid Gmail and password (4+ chars) required.");
    const k = gmailKey(email), rec = await fbGet(`users/${k}`);
    if (rec && rec.password && rec.password !== pass) { err.classList.remove("hidden"); return; }
    if (rec && rec.name && rec.roll) { currentUser = { email, name: rec.name, roll: rec.roll }; localStorage.setItem("ceo_user", JSON.stringify(currentUser)); return enterApp(); }
    document.getElementById("new-user-fields").classList.remove("hidden");
    const name = document.getElementById("student-name-input").value.trim(), roll = document.getElementById("student-roll-input").value.trim();
    if (!name || !roll) return alert("New user: please enter Full Name and Roll Number.");
    currentUser = { email, name, roll }; localStorage.setItem("ceo_user", JSON.stringify(currentUser));
    await fbPut(`users/${k}`, { email, password: pass, name, roll }); enterApp();
  };

  document.getElementById("home-video-search").oninput = (e) => { currentSearchQuery = e.target.value.trim().toLowerCase(); renderVideos(currentFilter); };
  document.querySelectorAll(".tab").forEach(t => t.onclick = () => { document.querySelectorAll(".tab").forEach(x => x.classList.remove("active")); t.classList.add("active"); renderVideos(t.dataset.filter); });
  document.getElementById("nav-home").onclick = () => switchView("home-view", 0);
  document.getElementById("nav-search-btn").onclick = () => { switchView("home-view", 1); document.getElementById("home-video-search").focus(); };
  document.getElementById("upload-video-btn").onclick = () => { pendingAction = "UPLOAD"; document.getElementById("password-modal").classList.remove("hidden"); };
  document.getElementById("nav-profile").onclick = () => switchView("profile-view", 3);
  document.getElementById("settings-btn").onclick = () => switchView("settings-view", null);
  document.getElementById("profile-open-settings-btn").onclick = () => switchView("settings-view", null);
  document.getElementById("logout-btn").onclick = () => { localStorage.removeItem("ceo_user"); location.reload(); };

  document.getElementById("confirm-pass-btn").onclick = () => {
    if (document.getElementById("teacher-pass-input").value !== TEACHER_PASS) return alert("Wrong password!");
    document.getElementById("password-modal").classList.add("hidden"); document.getElementById("teacher-pass-input").value = "";
    if (pendingAction === "UPLOAD") document.getElementById("upload-modal").classList.remove("hidden");
    if (pendingAction === "INTRO") document.getElementById("custom-intro-file-input").click();
  };
  document.getElementById("cancel-pass-btn").onclick = () => document.getElementById("password-modal").classList.add("hidden");
  document.getElementById("custom-intro-setting-row").onclick = () => { pendingAction = "INTRO"; document.getElementById("password-modal").classList.remove("hidden"); };
  document.getElementById("custom-intro-file-input").onchange = (e) => { const f = e.target.files[0]; if (f) { customIntroUrl = URL.createObjectURL(f); document.getElementById("custom-intro-status").textContent = `Active (10s): ${f.name}`; } };

  document.getElementById("close-upload-btn").onclick = () => document.getElementById("upload-modal").classList.add("hidden");
  document.getElementById("submit-upload-btn").onclick = async () => {
    const title = document.getElementById("upload-title-input").value.trim(), subject = document.getElementById("upload-subject-select").value, file = document.getElementById("upload-file-input").files[0];
    if (!title || !file) return alert("Title and video file required.");
    const tempV = document.createElement("video"); tempV.src = URL.createObjectURL(file);
    tempV.onloadedmetadata = async () => {
      await saveVideoToDB({ title, subject, blob: file, duration: tempV.duration || 0, date: new Date().toLocaleDateString() });
      await fbPut(`videos/${Date.now()}`, { title, subject, duration: tempV.duration || 0, date: new Date().toLocaleDateString() });
      document.getElementById("upload-modal").classList.add("hidden"); document.getElementById("upload-title-input").value = ""; renderVideos(currentFilter);
    };
  };

  const cBtn = document.getElementById("yt-center-play-btn"), recVid = document.getElementById("yt-recorded-video"), playerBox = document.getElementById("yt-player-container");
  cBtn.onclick = (e) => { e.stopPropagation(); if (recVid.paused) { recVid.play(); cBtn.textContent = "❚❚"; } else { recVid.pause(); cBtn.textContent = "▶"; } showControlsTemp(); };
  playerBox.onclick = () => showControlsTemp();
  document.getElementById("yt-open-settings-btn").onclick = (e) => { e.stopPropagation(); document.getElementById("yt-settings-backdrop").classList.remove("hidden"); };
  document.getElementById("yt-close-sheet-btn").onclick = () => document.getElementById("yt-settings-backdrop").classList.add("hidden");

  let rIdx = 0;
  const rModes = [{ cls: "", lbl: "16:9 Fit ▾" }, { cls: "ratio-fill", lbl: "16:9 Fill ▾" }, { cls: "ratio-1-1", lbl: "1:1 Square ▾" }, { cls: "ratio-1-1 ratio-fill", lbl: "1:1 Fill ▾" }];
  document.getElementById("yt-aspect-btn").onclick = () => { rIdx = (rIdx + 1) % rModes.length; playerBox.classList.remove("ratio-1-1", "ratio-fill"); if (rModes[rIdx].cls) rModes[rIdx].cls.split(" ").forEach(x => playerBox.classList.add(x)); document.getElementById("yt-aspect-btn").textContent = rModes[rIdx].lbl; };
  document.getElementById("yt-fullscreen-btn").onclick = async (e) => { e.stopPropagation(); const en = !playerBox.classList.contains("is-fullscreen"); playerBox.classList.toggle("is-fullscreen", en); try { if (en && playerBox.requestFullscreen) await playerBox.requestFullscreen(); else if (!en && document.fullscreenElement) await document.exitFullscreen(); } catch (_) {} };
  document.getElementById("yt-quality-btn").onclick = () => { const mode = recVid.preload === "none" ? "auto" : "none"; recVid.preload = mode; document.getElementById("yt-quality-btn").textContent = mode === "none" ? "Data Saver ▾" : "Source Auto ▾"; };
  document.getElementById("yt-loop-toggle").onclick = () => { recVid.loop = !recVid.loop; document.getElementById("yt-loop-toggle").textContent = recVid.loop ? "On" : "Off"; };

  document.getElementById("yt-like-btn").onclick = async () => {
    if (!activeStatsKey) return; const was = !!likedKeys[activeStatsKey]; likedKeys[activeStatsKey] = !was; localStorage.setItem("ceo_liked_keys", JSON.stringify(likedKeys));
    const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 1, likes: 0, comments: 0 }; st.likes = Math.max(0, (st.likes || 0) + (was ? -1 : 1)); await fbPut(`stats/${activeStatsKey}`, st); renderStats(st);
  };
  document.getElementById("comment-send-btn").onclick = async () => {
    const inp = document.getElementById("comment-input"), txt = inp.value.trim(); if (!txt || !activeStatsKey) return;
    const p = document.createElement("p"); p.textContent = `${currentUser ? currentUser.name : "Student"}: ${txt}`; document.getElementById("comments-list").appendChild(p); inp.value = "";
    const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 1, likes: 0, comments: 0 }; st.comments = (st.comments || 0) + 1; await fbPut(`stats/${activeStatsKey}`, st); renderStats(st);
  };

  document.getElementById("yt-back-home-btn").onclick = () => { recVid.pause(); switchView("home-view", 0); };
  document.getElementById("yt-back-home-btn-2").onclick = () => { recVid.pause(); switchView("home-view", 0); };
  document.getElementById("go-live-btn").onclick = async () => { switchView("teacher-live-view", null); try { const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); document.getElementById("local-live-video").srcObject = stream; } catch (_) {} };
  document.getElementById("end-live-btn").onclick = () => switchView("home-view", 0);

  window.addEventListener("popstate", () => { if (handleBackNav()) history.pushState(null, "", location.href); });
  document.addEventListener("backbutton", (e) => { if (handleBackNav()) e.preventDefault(); }, false);
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) { window.Capacitor.Plugins.App.addListener("backButton", () => { if (!handleBackNav()) window.Capacitor.Plugins.App.exitApp(); }); }
});
(function() {
  const v = document.getElementById("yt-recorded-video"), p = document.getElementById("yt-player-container");
  if (v) { v.classList.add("all-color-fade-timeline"); v.removeAttribute("autoplay"); v.addEventListener("webkitbeginfullscreen", (e) => { if (p && !p.classList.contains("is-fullscreen")) e.preventDefault(); }, true); }
})();
(function() {
  const b = document.getElementById("go-live-btn"), u = document.getElementById("confirm-pass-btn");
  if (b) b.onclick = (e) => { e.preventDefault(); e.stopImmediatePropagation(); window.pendingAction = "LIVE"; document.getElementById("password-modal").classList.remove("hidden"); };
  if (u) u.addEventListener("click", async () => { if (window.pendingAction === "LIVE" && document.getElementById("teacher-pass-input").value === "SonyPhuphi") { window.pendingAction = null; switchView("teacher-live-view", null); try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); document.getElementById("local-live-video").srcObject = s; } catch (_) {} } }, true);
})();
(function() {
  const lv = document.getElementById("teacher-live-view"), card = lv && lv.querySelector(".card-box");
  if (!card || document.getElementById("cam-smart-controls")) return;
  const bar = document.createElement("div"); bar.id = "cam-smart-controls"; bar.className = "live-mode-bar";
  bar.innerHTML = `<button type="button" id="mode-cam-only" class="btn-ghost-sm">Cam Only</button><button type="button" id="mode-cam-smart" class="btn-primary">Cam + Smart Board</button><button type="button" id="clear-smart-board" class="btn-ghost-sm">Clear Board</button>`;
  const cv = document.createElement("canvas"); cv.id = "smart-board-canvas"; cv.className = "smart-board-pad hidden"; cv.width = 640; cv.height = 240;
  card.insertBefore(bar, card.children[2] || null); card.insertBefore(cv, card.children[3] || null);
  const ctx = cv.getContext("2d"); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 3; ctx.lineCap = "round";
  let on = false, draw = false;
  const pos = (ev) => { const r = cv.getBoundingClientRect(), t = ev.touches ? ev.touches[0] : ev; return { x: ((t.clientX - r.left) / r.width) * cv.width, y: ((t.clientY - r.top) / r.height) * cv.height }; };
  cv.addEventListener("pointerdown", (ev) => { if (!on) return; draw = true; const p = pos(ev); ctx.beginPath(); ctx.moveTo(p.x, p.y); });
  cv.addEventListener("pointermove", (ev) => { if (!on || !draw) return; const p = pos(ev); ctx.lineTo(p.x, p.y); ctx.stroke(); });
  window.addEventListener("pointerup", () => { draw = false; });
  document.getElementById("mode-cam-only").onclick = () => { on = false; cv.classList.add("hidden"); };
  document.getElementById("mode-cam-smart").onclick = () => { on = true; cv.classList.remove("hidden"); };
  document.getElementById("clear-smart-board").onclick = () => ctx.clearRect(0, 0, cv.width, cv.height);
})();
