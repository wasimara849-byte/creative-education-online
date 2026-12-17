const FIREBASE_DB_URL = "https://creative-education-online-default-rtdb.firebaseio.com";
const TEACHER_PASS = "SonyPhuphi";
let db, currentUser = null, currentFilter = "All", currentSearchQuery = "", activeVideo = null, activeStatsKey = null, controlsHideTimer = null, pendingAction = null, remoteVideoCatalog = [], customIntroUrl = null, generatedResetCode = "";
let likedKeys = JSON.parse(localStorage.getItem("ceo_liked_keys") || "{}");
let archiveList = JSON.parse(localStorage.getItem("ceo_video_archive") || "[]");

function playSfx(type = "click") {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type === "alert" ? "sawtooth" : "sine";
    osc.frequency.setValueAtTime(type === "alert" ? 260 : type === "success" ? 680 : 480, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.13);
  } catch (_) {}
}

async function fbGet(p) { try { const r = await fetch(`${FIREBASE_DB_URL}/${p}.json`); return await r.json(); } catch (_) { return null; } }
async function fbPut(p, d) { try { await fetch(`${FIREBASE_DB_URL}/${p}.json`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }); } catch (_) {} }
async function fbDelete(p) { try { await fetch(`${FIREBASE_DB_URL}/${p}.json`, { method: "DELETE" }); } catch (_) {} }
function gmailKey(e) { return String(e || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "_"); }
function fmtDurationSec(s) { return `${Math.max(1, Math.round(Number(s || 0)))}s`; }

function renderFormattedDesc(text) {
  const safe = String(text || "No description provided.").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return safe.replace(/(https?:\/\/[^\s]+)/g, `<a href="$1" target="_blank" rel="noopener" style="color:#60a5fa;">$1</a>`).replace(/\n/g, "<br>");
}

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
  playSfx("click");
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  const el = document.getElementById(viewId);
  if (el) el.classList.add("active");
  if (typeof navIdx === "number") {
    const slider = document.getElementById("nav-pill-slider");
    if (slider) slider.style.transform = `translateX(${navIdx * 100}%)`;
    document.querySelectorAll(".nav-item").forEach((n, i) => n.classList.toggle("active", i === navIdx));
  }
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
  playSfx("click");
  activeVideo = v; switchView("yt-watch-view", null);
  document.getElementById("yt-watch-title").textContent = v.title || "Lecture";
  document.getElementById("yt-watch-meta").textContent = `${v.subject || "General"} • ${v.date || ""}`;
  document.getElementById("yt-video-desc").innerHTML = renderFormattedDesc(v.desc);
  const vid = document.getElementById("yt-recorded-video");
  vid.removeAttribute("autoplay");
  vid.src = v.blob ? URL.createObjectURL(v.blob) : (v.url || "");
  vid.onloadedmetadata = () => {
    const h = vid.videoHeight || 720;
    const q = h >= 1080 ? "1080p" : h >= 720 ? "720p" : h >= 480 ? "480p" : "360p";
    document.getElementById("yt-quality-btn").textContent = `${q} SOURCE`;
    document.getElementById("yt-time-label").textContent = `0:00 / ${fmtDurationSec(vid.duration)}`;
  };
  vid.ontimeupdate = () => { document.getElementById("yt-time-label").textContent = `${Math.floor(vid.currentTime)}s / ${fmtDurationSec(vid.duration)}`; };
  activeStatsKey = gmailKey(v.title || "video");
  const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 0, likes: 0, comments: 0 };
  st.views = (st.views || 0) + 1; fbPut(`stats/${activeStatsKey}`, st); renderStats(st); renderSuggestions(v);
  play10SecIntro(() => { vid.play().catch(() => {}); showControlsTemp(); });
}

function renderStats(st) {
  document.getElementById("stat-views").textContent = st.views || 0;
  document.getElementById("stat-likes").textContent = st.likes || 0;
  document.getElementById("stat-comments").textContent = st.comments || 0;
  document.getElementById("yt-like-count").textContent = st.likes || 0;
  document.getElementById("yt-like-btn").classList.toggle("liked-active", !!likedKeys[activeStatsKey]);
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
    card.innerHTML = `<div class="thumb-box"><img src="${item.thumb || "logo.svg"}" alt="thumb" /><span class="vid-duration-badge">${fmtDurationSec(item.duration)}</span></div><div class="video-meta"><strong>${item.title || "Untitled"}</strong><div class="muted-sm">${item.subject || "General"}</div><button type="button" class="btn-ghost-sm del-btn" style="margin-top:8px;">ARCHIVE / DELETE</button></div>`;
    card.querySelector(".thumb-box").onclick = () => openWatchVideo(item);
    card.querySelector(".del-btn").onclick = async (e) => {
      e.stopPropagation(); playSfx("alert");
      archiveList.unshift({ title: item.title, subject: item.subject, date: new Date().toLocaleDateString() });
      localStorage.setItem("ceo_video_archive", JSON.stringify(archiveList));
      if (typeof item.id === "number") await deleteVideoFromDB(item.id); else await fbDelete(`videos/${item.id}`);
      renderVideos(currentFilter);
    };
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
  playSfx("success");
  document.getElementById("main-top-bar").classList.remove("hidden"); document.getElementById("main-bottom-nav").classList.remove("hidden");
  document.getElementById("profile-name").textContent = `Name: ${currentUser.name}`;
  document.getElementById("profile-roll").textContent = `Roll: ${currentUser.roll}`;
  document.getElementById("profile-email").textContent = `Email: ${currentUser.email}`;
  switchView("home-view", 0); renderVideos("All");
}

function isVideoPlayingView() {
  const wv = document.getElementById("yt-watch-view");
  return !!(wv && wv.classList.contains("active"));
}

function handleBackRequest() {
  const c = document.getElementById("yt-player-container");
  if (c && c.classList.contains("is-fullscreen")) { c.classList.remove("is-fullscreen"); return true; }
  if (isVideoPlayingView()) { playSfx("alert"); document.getElementById("back-confirm-modal").classList.remove("hidden"); return true; }
  const sv = document.getElementById("settings-view"), pv = document.getElementById("profile-view"), lv = document.getElementById("teacher-live-view");
  if ((sv && sv.classList.contains("active")) || (pv && pv.classList.contains("active")) || (lv && lv.classList.contains("active"))) { switchView("home-view", 0); return true; }
  return false;
}

document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  const subSel = document.getElementById("upload-subject-select");
  ["Mathematics","Science","Physics","Chemistry","Biology","History","Geography","Civics","Economics","English","Hindi","Sanskrit","Computer","General Knowledge","Live Replay"].forEach(s => { const opt = document.createElement("option"); opt.value = s; opt.textContent = s; subSel.appendChild(opt); });

  const presetSel = document.getElementById("preset-50-select");
  for (let i = 1; i <= 50; i++) { const op = document.createElement("option"); op.value = `Preset ${i}`; op.textContent = `Preset ${i}`; presetSel.appendChild(op); }

  document.querySelectorAll(".toggle-pass-btn").forEach(btn => {
    btn.onclick = () => {
      playSfx("click");
      const inp = document.getElementById(btn.dataset.target);
      if (!inp) return;
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.textContent = show ? "HIDE" : "SHOW";
    };
  });

  document.getElementById("forgot-pass-link-btn").onclick = () => { playSfx("click"); document.getElementById("auth-login-box").classList.add("hidden"); document.getElementById("auth-forgot-box").classList.remove("hidden"); };
  document.getElementById("back-to-login-btn").onclick = () => { playSfx("click"); document.getElementById("auth-forgot-box").classList.add("hidden"); document.getElementById("auth-login-box").classList.remove("hidden"); };

  document.getElementById("send-reset-code-btn").onclick = async () => {
    const em = document.getElementById("reset-email-input").value.trim().toLowerCase();
    if (!em.includes("@")) return alert("Enter valid email.");
    generatedResetCode = String(Math.floor(100000 + Math.random() * 900000));
    await fbPut(`password_resets/${gmailKey(em)}`, { email: em, code: generatedResetCode, createdAt: Date.now() });
    playSfx("success");
    document.getElementById("reset-code-hint").textContent = `Recovery code sent to ${em}: ${generatedResetCode}`;
  };

  document.getElementById("apply-new-pass-btn").onclick = async () => {
    const em = document.getElementById("reset-email-input").value.trim().toLowerCase();
    const code = document.getElementById("reset-code-input").value.trim();
    const p1 = document.getElementById("reset-new-pass").value, p2 = document.getElementById("reset-confirm-pass").value;
    const saved = await fbGet(`password_resets/${gmailKey(em)}`);
    if (!saved || code !== String(saved.code)) return alert("Invalid verification code.");
    if (p1.length < 4 || p1 !== p2) return alert("Passwords must match and be 4+ chars.");
    const k = gmailKey(em), u = (await fbGet(`users/${k}`)) || { email: em, name: "Student", roll: "01" };
    u.password = p1; await fbPut(`users/${k}`, u);
    playSfx("success"); alert("Password updated.");
    document.getElementById("auth-forgot-box").classList.add("hidden"); document.getElementById("auth-login-box").classList.remove("hidden");
  };

  const savedSession = JSON.parse(localStorage.getItem("ceo_user") || "null");
  if (savedSession && savedSession.email && savedSession.name) { currentUser = savedSession; enterApp(); }

  document.getElementById("confirm-gmail-btn").onclick = async () => {
    const email = document.getElementById("new-gmail-input").value.trim().toLowerCase(), pass = document.getElementById("new-gmail-pass").value, err = document.getElementById("gmail-auth-err");
    err.classList.add("hidden");
    if (!email.includes("@") || pass.length < 4) return alert("Valid Gmail and password (4+ chars) required.");
    const k = gmailKey(email), rec = await fbGet(`users/${k}`);
    if (rec && rec.password && rec.password !== pass) { playSfx("alert"); err.classList.remove("hidden"); return; }
    if (rec && rec.name && rec.roll) { currentUser = { email, name: rec.name, roll: rec.roll }; localStorage.setItem("ceo_user", JSON.stringify(currentUser)); return enterApp(); }
    document.getElementById("new-user-fields").classList.remove("hidden");
    const name = document.getElementById("student-name-input").value.trim(), roll = document.getElementById("student-roll-input").value.trim();
    if (!name || !roll) return alert("New user: enter Full Name and Roll Number.");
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

  document.getElementById("go-live-btn").onclick = () => { playSfx("click"); pendingAction = "LIVE"; document.getElementById("password-modal").classList.remove("hidden"); };
  document.getElementById("confirm-pass-btn").onclick = async () => {
    if (document.getElementById("teacher-pass-input").value !== TEACHER_PASS) { playSfx("alert"); return alert("Wrong password!"); }
    playSfx("success");
    document.getElementById("password-modal").classList.add("hidden"); document.getElementById("teacher-pass-input").value = "";
    if (pendingAction === "UPLOAD") document.getElementById("upload-modal").classList.remove("hidden");
    if (pendingAction === "INTRO") document.getElementById("custom-intro-file-input").click();
    if (pendingAction === "LIVE") {
      switchView("teacher-live-view", null);
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } }, audio: { echoCancellation: true, noiseSuppression: true, latency: 0.01 } });
        document.getElementById("local-live-video").srcObject = s;
      } catch (_) {}
    }
  };
  document.getElementById("cancel-pass-btn").onclick = () => document.getElementById("password-modal").classList.add("hidden");

  document.getElementById("custom-intro-setting-row").onclick = () => { pendingAction = "INTRO"; document.getElementById("password-modal").classList.remove("hidden"); };
  document.getElementById("custom-intro-file-input").onchange = (e) => { const f = e.target.files[0]; if (f) { customIntroUrl = URL.createObjectURL(f); document.getElementById("custom-intro-status").textContent = `Active (10s): ${f.name}`; } };

  const waSaved = localStorage.getItem("ceo_wa_contact") || "";
  if (waSaved) document.getElementById("wa-contact-display").textContent = waSaved;
  document.getElementById("save-wa-btn").onclick = () => { const v = document.getElementById("wa-contact-input").value.trim(); localStorage.setItem("ceo_wa_contact", v); document.getElementById("wa-contact-display").textContent = v || "Not set"; playSfx("success"); };
  document.getElementById("toggle-archive-btn").onclick = () => { document.getElementById("video-archive-list").innerHTML = archiveList.length ? archiveList.map(a => `<div>${a.title} (${a.subject}) - ${a.date}</div>`).join("") : "No archived videos."; };
  document.getElementById("update-pass-btn").onclick = async () => {
    const p1 = document.getElementById("upd-new-pass").value, p2 = document.getElementById("upd-confirm-pass").value;
    if (p1.length < 4 || p1 !== p2) return alert("Enter matching passwords (4+ chars).");
    if (currentUser) { const k = gmailKey(currentUser.email), u = (await fbGet(`users/${k}`)) || { ...currentUser }; u.password = p1; await fbPut(`users/${k}`, u); }
    playSfx("success"); alert("Password updated.");
  };

  document.getElementById("close-upload-btn").onclick = () => document.getElementById("upload-modal").classList.add("hidden");
  document.getElementById("submit-upload-btn").onclick = async () => {
    const title = document.getElementById("upload-title-input").value.trim(), subject = document.getElementById("upload-subject-select").value, desc = document.getElementById("upload-desc-input").value.trim();
    const file = document.getElementById("upload-file-input").files[0], thumbF = document.getElementById("upload-thumb-input").files[0];
    if (!title || !file) return alert("Title and video file required.");
    const thumbUrl = thumbF ? URL.createObjectURL(thumbF) : "logo.svg";
    const tempV = document.createElement("video"); tempV.src = URL.createObjectURL(file);
    tempV.onloadedmetadata = async () => {
      const rec = { title, subject, desc, blob: file, thumb: thumbUrl, duration: tempV.duration || 0, date: new Date().toLocaleDateString() };
      await saveVideoToDB(rec);
      await fbPut(`videos/${Date.now()}`, { title, subject, desc, thumb: thumbUrl, duration: tempV.duration || 0, date: new Date().toLocaleDateString() });
      playSfx("success"); document.getElementById("upload-modal").classList.add("hidden"); renderVideos(currentFilter);
    };
  };

  const cBtn = document.getElementById("yt-center-play-btn"), recVid = document.getElementById("yt-recorded-video"), playerBox = document.getElementById("yt-player-container");
  cBtn.onclick = (e) => { e.stopPropagation(); playSfx("click"); if (recVid.paused) { recVid.play(); cBtn.textContent = "PAUSE"; } else { recVid.pause(); cBtn.textContent = "PLAY"; } showControlsTemp(); };
  playerBox.onclick = () => showControlsTemp();
  document.getElementById("yt-open-settings-btn").onclick = (e) => { e.stopPropagation(); document.getElementById("yt-settings-backdrop").classList.remove("hidden"); };
  document.getElementById("yt-close-sheet-btn").onclick = () => document.getElementById("yt-settings-backdrop").classList.add("hidden");

  let rIdx = 0;
  const rModes = [{ cls: "", lbl: "16:9 FIT" }, { cls: "ratio-fill", lbl: "16:9 FILL" }, { cls: "ratio-1-1", lbl: "1:1 SQUARE" }, { cls: "ratio-1-1 ratio-fill", lbl: "1:1 FILL" }];
  document.getElementById("yt-aspect-btn").onclick = () => { rIdx = (rIdx + 1) % rModes.length; playerBox.classList.remove("ratio-1-1", "ratio-fill"); if (rModes[rIdx].cls) rModes[rIdx].cls.split(" ").forEach(x => playerBox.classList.add(x)); document.getElementById("yt-aspect-btn").textContent = rModes[rIdx].lbl; };
  document.getElementById("yt-fullscreen-btn").onclick = async (e) => { e.stopPropagation(); const en = !playerBox.classList.contains("is-fullscreen"); playerBox.classList.toggle("is-fullscreen", en); try { if (en && playerBox.requestFullscreen) await playerBox.requestFullscreen(); else if (!en && document.fullscreenElement) await document.exitFullscreen(); } catch (_) {} };
  document.getElementById("yt-quality-btn").onclick = () => { const mode = recVid.preload === "none" ? "auto" : "none"; recVid.preload = mode; document.getElementById("yt-quality-btn").textContent = mode === "none" ? "DATA SAVER" : "SOURCE"; };
  document.getElementById("yt-loop-toggle").onclick = () => { recVid.loop = !recVid.loop; document.getElementById("yt-loop-toggle").textContent = recVid.loop ? "ON" : "OFF"; };

  document.getElementById("yt-like-btn").onclick = async () => {
    if (!activeStatsKey) return; playSfx("click"); const was = !!likedKeys[activeStatsKey]; likedKeys[activeStatsKey] = !was; localStorage.setItem("ceo_liked_keys", JSON.stringify(likedKeys));
    const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 1, likes: 0, comments: 0 }; st.likes = Math.max(0, (st.likes || 0) + (was ? -1 : 1)); await fbPut(`stats/${activeStatsKey}`, st); renderStats(st);
  };
  document.getElementById("yt-share-btn").onclick = () => { playSfx("click"); if (navigator.clipboard) navigator.clipboard.writeText(activeVideo ? activeVideo.title : window.location.href).catch(() => {}); alert("Lecture link/title copied."); };
  document.getElementById("comment-send-btn").onclick = async () => {
    const inp = document.getElementById("comment-input"), txt = inp.value.trim(); if (!txt || !activeStatsKey) return;
    playSfx("click"); const p = document.createElement("p"); p.textContent = `${currentUser ? currentUser.name : "Student"}: ${txt}`; document.getElementById("comments-list").appendChild(p); inp.value = "";
    const st = (await fbGet(`stats/${activeStatsKey}`)) || { views: 1, likes: 0, comments: 0 }; st.comments = (st.comments || 0) + 1; await fbPut(`stats/${activeStatsKey}`, st); renderStats(st);
  };

  const cv = document.getElementById("smart-board-canvas"), ctx = cv.getContext("2d"), lVid = document.getElementById("local-live-video");
  let drawing = false, startPt = null;
  const pt = (ev) => { const r = cv.getBoundingClientRect(), t = ev.touches ? ev.touches[0] : ev; return { x: ((t.clientX - r.left) / r.width) * cv.width, y: ((t.clientY - r.top) / r.height) * cv.height }; };
  cv.onpointerdown = (ev) => { drawing = true; startPt = pt(ev); ctx.beginPath(); ctx.moveTo(startPt.x, startPt.y); };
  cv.onpointermove = (ev) => { if (!drawing || document.getElementById("shape-tool-select").value !== "free") return; const p = pt(ev); ctx.lineTo(p.x, p.y); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 3; ctx.stroke(); };
  window.addEventListener("pointerup", (ev) => {
    if (!drawing || !startPt) return; drawing = false;
    const endPt = pt(ev), tool = document.getElementById("shape-tool-select").value;
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 3;
    if (tool === "line" || tool === "arrow") { ctx.beginPath(); ctx.moveTo(startPt.x, startPt.y); ctx.lineTo(endPt.x, endPt.y); ctx.stroke(); }
    else if (tool === "rect") { ctx.strokeRect(startPt.x, startPt.y, endPt.x - startPt.x, endPt.y - startPt.y); }
    else if (tool === "circle" || tool === "ellipse") { ctx.beginPath(); ctx.ellipse((startPt.x + endPt.x) / 2, (startPt.y + endPt.y) / 2, Math.abs(endPt.x - startPt.x) / 2, Math.abs(endPt.y - startPt.y) / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
    else if (tool === "triangle") { ctx.beginPath(); ctx.moveTo((startPt.x + endPt.x) / 2, startPt.y); ctx.lineTo(startPt.x, endPt.y); ctx.lineTo(endPt.x, endPt.y); ctx.closePath(); ctx.stroke(); }
    else if (tool === "polygon" || tool === "star") { const edges = tool === "polygon" ? 8 : 5, cx = (startPt.x + endPt.x) / 2, cy = (startPt.y + endPt.y) / 2, rad = Math.max(12, Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y) / 2); ctx.beginPath(); for (let i = 0; i <= edges; i++) { const a = (i * 2 * Math.PI) / edges; const x = cx + rad * Math.cos(a), y = cy + rad * Math.sin(a); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke(); }
  });

  document.getElementById("preset-50-select").onchange = (e) => { ctx.font = "16px sans-serif"; ctx.fillStyle = "#94a3b8"; ctx.fillText(e.target.value, 18, 28); };
  document.getElementById("import-board-img-btn").onclick = () => document.getElementById("board-img-file").click();
  document.getElementById("board-img-file").onchange = (e) => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.onload = () => ctx.drawImage(img, 40, 30, 260, 160); img.src = URL.createObjectURL(f); };
  document.getElementById("clear-smart-board").onclick = () => ctx.clearRect(0, 0, cv.width, cv.height);
  document.getElementById("mode-cam-only").onclick = () => { lVid.classList.remove("hidden"); document.getElementById("smart-board-wrap").classList.add("hidden"); };
  document.getElementById("mode-board-only").onclick = () => { lVid.classList.add("hidden"); document.getElementById("smart-board-wrap").classList.remove("hidden"); };
  document.getElementById("mode-cam-smart").onclick = () => { lVid.classList.remove("hidden"); document.getElementById("smart-board-wrap").classList.remove("hidden"); };
  document.getElementById("connect-2nd-cam-btn").onclick = () => { const u = document.getElementById("second-cam-url").value.trim(); const sv = document.getElementById("second-phone-video"); if (u) { sv.src = u; sv.classList.remove("hidden"); sv.play().catch(() => {}); } };
  document.getElementById("lock-chat-btn").onclick = async (e) => { const locked = e.target.textContent.includes("OPEN"); e.target.textContent = locked ? "CHAT: LOCKED" : "CHAT: OPEN"; await fbPut("live_controls/chatLocked", locked); };
  document.getElementById("lock-cam-btn").onclick = async (e) => { const locked = e.target.textContent.includes("OPEN"); e.target.textContent = locked ? "STU CAM: LOCKED" : "STU CAM: OPEN"; await fbPut("live_controls/camLocked", locked); };
  document.getElementById("lock-mic-btn").onclick = async (e) => { const locked = e.target.textContent.includes("OPEN"); e.target.textContent = locked ? "STU MIC: LOCKED" : "STU MIC: OPEN"; await fbPut("live_controls/micLocked", locked); };
  document.getElementById("open-poll-btn").onclick = () => document.getElementById("live-poll-box").classList.toggle("hidden");
  document.getElementById("start-poll-btn").onclick = async () => { const q = document.getElementById("poll-question-input").value.trim(), opts = document.getElementById("poll-options-input").value.split(",").map(s => s.trim()).filter(Boolean); if (!q || !opts.length) return; await fbPut("live_poll", { q, opts }); document.getElementById("poll-results-list").textContent = `Active Poll: ${q} (${opts.join(" / ")})`; };

  document.getElementById("yt-back-home-btn").onclick = () => handleBackRequest();
  document.getElementById("yt-back-home-btn-2").onclick = () => handleBackRequest();
  document.getElementById("confirm-back-yes-btn").onclick = () => { document.getElementById("back-confirm-modal").classList.add("hidden"); recVid.pause(); switchView("home-view", 0); };
  document.getElementById("confirm-back-no-btn").onclick = () => document.getElementById("back-confirm-modal").classList.add("hidden");
  document.getElementById("end-live-btn").onclick = () => switchView("home-view", 0);

  window.addEventListener("popstate", () => { handleBackRequest(); });
  document.addEventListener("backbutton", (e) => { if (handleBackRequest()) e.preventDefault(); }, false);
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener("backButton", () => { if (!handleBackRequest()) window.Capacitor.Plugins.App.exitApp(); });
  }
});

(function () {
  let pen = "#ffffff", erase = false, rec = null, chunks = [], szIdx = 0;
  const sizes = ["124px", "168px", "92px"];
  const bg = document.getElementById("board-layer");
  const cv = document.getElementById("smart-board-canvas");
  const ctx = cv && cv.getContext ? cv.getContext("2d") : null;
  const pip = document.getElementById("pip-box");
  const lv = document.getElementById("local-live-video");

  window.initLiveCamSmooth = async function () {
    if (!lv) return;
    const tries = [
      { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 60 } }, audio: { echoCancellation: true, noiseSuppression: true } },
      { video: true, audio: true }
    ];
    for (const c of tries) {
      try {
        const s = await navigator.mediaDevices.getUserMedia(c);
        lv.srcObject = s;
        chunks = [];
        if (typeof MediaRecorder !== "undefined") {
          rec = new MediaRecorder(s);
          rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
          rec.start(2000);
        }
        break;
      } catch (_) {}
    }
  };

  const bgPick = document.getElementById("board-bg-pick");
  if (bgPick && bg) bgPick.onchange = (e) => { bg.className = "board-bg " + e.target.value; };

  document.querySelectorAll(".col-dot").forEach((b) => {
    b.onclick = () => { erase = false; pen = b.dataset.c || "#ffffff"; };
  });

  const penBtn = document.getElementById("pen-mode-btn");
  const erBtn = document.getElementById("eraser-mode-btn");
  if (penBtn) penBtn.onclick = () => { erase = false; };
  if (erBtn) erBtn.onclick = () => { erase = true; };

  const pipTog = document.getElementById("pip-toggle-btn");
  const pipSz = document.getElementById("pip-size-btn");
  if (pipTog && pip) pipTog.onclick = () => pip.classList.toggle("hidden");
  if (pipSz && pip) pipSz.onclick = () => { szIdx = (szIdx + 1) % sizes.length; pip.style.width = sizes[szIdx]; };

  if (cv && ctx) {
    let down = false;
    const pt = (e) => {
      const r = cv.getBoundingClientRect();
      const t = e.touches && e.touches[0] ? e.touches[0] : e;
      return { x: ((t.clientX - r.left) / r.width) * cv.width, y: ((t.clientY - r.top) / r.height) * cv.height };
    };
    cv.onpointerdown = (e) => { down = true; const p = pt(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    cv.onpointermove = (e) => {
      if (!down) return;
      const p = pt(e);
      ctx.lineCap = "round";
      ctx.lineWidth = erase ? 24 : 3;
      ctx.strokeStyle = erase ? (bg ? (getComputedStyle(bg).backgroundColor || "#000") : "#000") : pen;
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    window.addEventListener("pointerup", () => { down = false; });
  }

  const clrBtn = document.getElementById("clear-board-btn");
  if (clrBtn && ctx && cv) clrBtn.onclick = () => ctx.clearRect(0, 0, cv.width, cv.height);

  const cam2Btn = document.getElementById("cam2-btn");
  if (cam2Btn) {
    cam2Btn.onclick = () => {
      const u = (document.getElementById("cam2-url") || {}).value || "";
      const v2 = document.getElementById("cam2-video");
      if (u.trim() && v2) { v2.src = u.trim(); v2.classList.remove("hidden"); v2.play().catch(() => {}); }
    };
  }

  const hrBtn = document.getElementById("hand-raise-btn");
  if (hrBtn) hrBtn.onclick = () => hrBtn.classList.toggle("btn-primary");

  const endBtn = document.getElementById("end-live-btn");
  if (endBtn) {
    endBtn.addEventListener("click", () => {
      try {
        if (rec && rec.state !== "inactive") {
          rec.stop();
          rec.onstop = async () => {
            const blob = new Blob(chunks, { type: "video/webm" });
            if (typeof saveVideoToDB === "function") {
              await saveVideoToDB({ title: "Live Replay " + new Date().toLocaleTimeString(), subject: "Live Replay", blob, thumb: "logo.svg", duration: 0, date: new Date().toLocaleDateString() });
            }
            if (typeof renderVideos === "function") renderVideos(window.currentFilter || "All");
          };
        }
        if (lv && lv.srcObject) { lv.srcObject.getTracks().forEach((t) => t.stop()); lv.srcObject = null; }
      } catch (_) {}
    }, true);
  }
})();
