
// Native Android Hardware Back Button Handler (Stops accidental app exit)
function initBackButtonHandler() {
  const handleBack = () => {
    const ytContainer = document.getElementById("yt-player-container");
    const watchView = document.getElementById("yt-watch-view");
    const liveView = document.getElementById("teacher-live-view");
    const settingsView = document.getElementById("settings-view");
    const profileView = document.getElementById("profile-view");

    if (ytContainer && ytContainer.classList.contains("is-fullscreen")) {
      ytContainer.classList.remove("is-fullscreen");
      if (typeof setNativeLandscape === "function") setNativeLandscape(false);
      return true;
    }
    if (watchView && watchView.classList.contains("active")) {
      const b = document.getElementById("yt-back-home-btn");
      if (b) b.click();
      return true;
    }
    if ((settingsView && settingsView.classList.contains("active")) || (profileView && profileView.classList.contains("active"))) {
      switchView("home-view", "nav-home");
      if (typeof slideNavIndicator === "function") slideNavIndicator(0);
      return true;
    }
    if (liveView && liveView.classList.contains("active")) {
      openModal("end-stream-modal");
      return true;
    }
    return false;
  };

  document.addEventListener("backbutton", (e) => {
    if (handleBack()) e.preventDefault();
  }, false);

  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener("backButton", () => {
      if (!handleBack()) {
        window.Capacitor.Plugins.App.exitApp();
      }
    });
  }
}


const ALL_SUBJECTS = [
  "Mathematics", "Science", "Physics", "Chemistry", "Biology",
  "History", "Geography", "Civics", "Economics",
  "English", "Hindi", "Sanskrit", "Computer",
  "General Knowledge", "Live Replay"
];

function slideNavIndicator(idx) {
  const slider = document.getElementById("nav-pill-slider");
  if (slider) slider.style.transform = `translateX(${idx * 100}%)`;
}

// Save & Load Custom 10s Intro persistently in IndexedDB (survives app restart!)
function saveIntroBlobToDB(blob) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    const tx = db.transaction("videos", "readwrite");
    tx.objectStore("videos").put({ id: 999999, isIntro: true, blob });
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

function loadIntroBlobFromDB() {
  return new Promise((resolve) => {
    if (!db) return resolve(null);
    const tx = db.transaction("videos", "readonly");
    const req = tx.objectStore("videos").get(999999);
    req.onsuccess = () => resolve(req.result && req.result.blob ? req.result.blob : null);
    req.onerror = () => resolve(null);
  });
}

// Hardware Back Button Support (Prevents closing the whole app!)
window.addEventListener("popstate", () => {
  const watchView = document.getElementById("yt-watch-view");
  const liveView = document.getElementById("teacher-live-view");
  const settingsView = document.getElementById("settings-view");
  const profileView = document.getElementById("profile-view");
  const ytContainer = document.getElementById("yt-player-container");

  if (ytContainer && ytContainer.classList.contains("is-fullscreen")) {
    ytContainer.classList.remove("is-fullscreen");
    if (typeof setNativeLandscape === "function") setNativeLandscape(false);
    history.pushState({ page: "watch" }, "");
    return;
  }
  if (watchView && watchView.classList.contains("active")) {
    const backBtn = document.getElementById("yt-back-home-btn");
    if (backBtn) backBtn.click();
    return;
  }
  if ((settingsView && settingsView.classList.contains("active")) || (profileView && profileView.classList.contains("active"))) {
    switchView("home-view", "nav-home");
    slideNavIndicator(0);
    return;
  }
  if (liveView && liveView.classList.contains("active")) {
    openModal("end-stream-modal");
    history.pushState({ page: "live" }, "");
    return;
  }
});


let currentSearchQuery = "";
function gmailKey(email) {
  return String(email || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "_");
}


let activeStatsKey = null;
let controlsHideTimer = null;
let likedVideoKeys = JSON.parse(localStorage.getItem("ceo_liked_keys") || "{}");

function makeStatsKey(title) {
  return String(title || "video").toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60);
}

function play5SecIntroThen(callback) {
  const intro = document.getElementById("ceo-3d-intro");
  const customVid = document.getElementById("ceo-custom-intro-vid");
  const defaultStage = intro ? intro.querySelector(".ceo-intro-stage") : null;
  if (!intro) { if (callback) callback(); return; }
  intro.classList.remove("hidden");

  const savedIntroUrl = window._customIntroBlobUrl || localStorage.getItem("ceo_custom_intro_url");
  if (customVid && savedIntroUrl) {
    if (defaultStage) defaultStage.classList.add("hidden");
    customVid.src = savedIntroUrl;
    customVid.classList.remove("hidden");
    customVid.currentTime = 0;
    customVid.play().catch(() => {});
  } else {
    if (customVid) customVid.classList.add("hidden");
    if (defaultStage) defaultStage.classList.remove("hidden");
  }

  clearTimeout(window._ceoIntroTimer);
  window._ceoIntroTimer = setTimeout(() => {
    if (customVid) { customVid.pause(); customVid.classList.add("hidden"); }
    intro.classList.add("hidden");
    if (callback) callback();
  }, 10000);
}

function showPlayerControlsTemp() {
  const chrome = document.getElementById("yt-player-chrome");
  const cBtn = document.getElementById("yt-center-play-btn");
  if (chrome) chrome.classList.remove("controls-hidden");
  if (cBtn && !watchingLiveMode) cBtn.classList.remove("controls-hidden");
  clearTimeout(controlsHideTimer);
  controlsHideTimer = setTimeout(() => {
    const recVid = document.getElementById("yt-recorded-video");
    const isPaused = !watchingLiveMode && recVid && recVid.paused;
    if (!isPaused) {
      if (chrome) chrome.classList.add("controls-hidden");
      if (cBtn) cBtn.classList.add("controls-hidden");
    }
  }, 3000);
}

async function loadAndIncrementStats(title) {
  activeStatsKey = makeStatsKey(title);
  const existing = (typeof fbGet === "function" ? await fbGet("stats/" + activeStatsKey) : null) || { views: 0, likes: 0, comments: 0 };
  existing.views = (existing.views || 0) + 1;
  if (typeof fbPut === "function") fbPut("stats/" + activeStatsKey, existing);
  renderStatsUI(existing);
}

function renderStatsUI(stats) {
  const v = document.getElementById("stat-views");
  const l = document.getElementById("stat-likes");
  const c = document.getElementById("stat-comments");
  if (v) v.textContent = String(stats.views || 0);
  if (l) l.textContent = String(stats.likes || 0);
  if (c) c.textContent = String(stats.comments || 0);
  const likeBtn = document.getElementById("yt-like-btn");
  const likeLbl = document.getElementById("yt-like-count");
  const isLiked = !!likedVideoKeys[activeStatsKey];
  if (likeBtn) likeBtn.classList.toggle("liked-active", isLiked);
  if (likeLbl) likeLbl.textContent = isLiked ? "Liked" : "Like";
}


const FIREBASE_DB_URL = "https://creative-education-online-default-rtdb.firebaseio.com";

async function fbPut(path, data) {
  try {
    await fetch(`${FIREBASE_DB_URL}/${path}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  } catch (_) {}
}

async function fbDelete(path) {
  try {
    await fetch(`${FIREBASE_DB_URL}/${path}.json`, { method: "DELETE" });
  } catch (_) {}
}

async function fbGet(path) {
  try {
    const res = await fetch(`${FIREBASE_DB_URL}/${path}.json`);
    return await res.json();
  } catch (_) { return null; }
}

const LIVE_SLOTS = [
  "ceo-live-slot-1",
  "ceo-live-slot-2",
  "ceo-live-slot-3",
  "ceo-live-slot-4",
  "ceo-live-slot-5"
];

const PEER_CONFIG = {
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun2.l.google.com:19302" }
    ]
  }
};

let teacherPassword = localStorage.getItem("ceo_teacher_pass") || "SonyPhuphi";
let currentUser = JSON.parse(localStorage.getItem("ceo_user")) || null;
let savedAccounts = JSON.parse(localStorage.getItem("ceo_google_accounts")) || [];
let gestureEnabled = localStorage.getItem("ceo_gesture_enabled") !== "false";

let isTeacher = false;
let pendingAction = null;
let pendingDeleteId = null;
let chatLocked = false;
let currentFilter = "All";
let currentLiveTitle = "Sony Mam Live";
let currentLiveThumb = null;
let activeRoomId = null;
let watchingLiveMode = false;
let discoveredLives = {};
let remoteVideoCatalog = [];
let studentViewMode = "both"; // "both" | "board" | "cam"

// Picker Values
let uploadSubjectVal = "Mathematics";
let pollCorrectVal = 0;
let baseSpeed = 1.0;
let currentQualityVal = "720p";
let currentAspectVal = "16:9";

// Smart Board Pro State
let penColor = "#0a0a0a";
let toolMode = "pen";
let boardBg = "white";
let boardPages = [[]];
let redoPages = [[]];
let currentPageIdx = 0;
let selectedItemIdx = -1;
const loadedBoardImageCache = {};

// Live Stream, 24h Recording & Single Reliable WebRTC Stream
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let recStartTime = 0;
let uptimeTimer = null;
let mainPeer = null;
let catalogPeer = null;
let studentDataConnections = [];
let activeStudentCamCalls = [];
let hostPairCode = null;
let connectedStudents = [];
let raisedHands = [];
let boardHeartbeatTimer = null;

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

// IndexedDB
let db = null;
function initDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open("CEO_VideosDB_v8", 1);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains("videos")) {
        database.createObjectStore("videos", { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };
    req.onerror = () => resolve(null);
  });
}

function saveVideoToDB(videoObj) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    const tx = db.transaction("videos", "readwrite");
    tx.objectStore("videos").add(videoObj);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

function deleteVideoFromDB(id) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    const tx = db.transaction("videos", "readwrite");
    tx.objectStore("videos").delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
  });
}

function getAllVideosFromDB() {
  return new Promise((resolve) => {
    if (!db) return resolve([]);
    const tx = db.transaction("videos", "readonly");
    const req = tx.objectStore("videos").getAll();
    req.onsuccess = () => resolve((req.result || []).reverse());
    req.onerror = () => resolve([]);
  });
}

function fileToDataURL(file) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        const maxW = 640;
        const scale = Math.min(1, maxW / (img.width || maxW));
        c.width = Math.round((img.width || 640) * scale);
        c.height = Math.round((img.height || 360) * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  const savedIntroBlob = await loadIntroBlobFromDB();
  if (savedIntroBlob) {
    window._customIntroBlobUrl = URL.createObjectURL(savedIntroBlob);
    const st = document.getElementById("custom-intro-status");
    if (st) st.textContent = "Custom 10s intro active";
  }
  updateGestureUI(false);

  if (currentUser && currentUser.name && currentUser.roll) {
    enterMainApp();
  }

  bindAllEvents();
  initBackButtonHandler();

  // Teacher & Student Floating Cams: Draggable + Corner Resizable
  setupFloatingCamBox(
    document.getElementById("floating-teacher-cam"),
    document.getElementById("cam-drag-handle"),
    document.getElementById("teacher-cam-resize-handle"),
    ["hide-cam-btn", "toggle-cam-power-btn"],
    true
  );
  setupFloatingCamBox(
    document.getElementById("student-floating-cam"),
    document.getElementById("student-cam-drag-handle"),
    document.getElementById("student-cam-resize-handle"),
    ["student-hide-cam-btn"],
    false
  );

  setupSmartBoard();
  setupCustomYouTubePlayer();
  renderVideos("All");
  renderStudentCamsList();
});

function openCustomPicker(title, hint, options, currentVal, onSelect) {
  document.getElementById("picker-modal-title").textContent = title;
  document.getElementById("picker-modal-hint").textContent = hint;
  const list = document.getElementById("picker-options-list");
  list.innerHTML = "";

  options.forEach(opt => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "picker-option-item" + (String(opt.value) === String(currentVal) ? " selected" : "");
    btn.innerHTML = `<span>${opt.label}</span><span>${String(opt.value) === String(currentVal) ? "✓" : ""}</span>`;
    btn.addEventListener("click", () => {
      closeModal("custom-picker-modal");
      onSelect(opt.value, opt.label);
    });
    list.appendChild(btn);
  });

  openModal("custom-picker-modal");
}

function updateGestureUI(showToast) {
  const btn = document.getElementById("gesture-toggle-btn");
  const desc = document.getElementById("gesture-sub-desc");
  const playerTag = document.getElementById("yt-player-gesture-tag");
  const banner = document.getElementById("gesture-feedback-banner");

  if (btn) {
    btn.textContent = gestureEnabled ? "Active" : "Deactivated";
    btn.className = gestureEnabled ? "status-badge-green" : "status-badge-red";
  }
  if (desc) {
    desc.textContent = gestureEnabled
      ? "ON: Hold for 2x Speed, Double-Tap Seek, Brightness & Volume"
      : "OFF: Tap Active button to enable video touch gestures";
  }
  if (playerTag) {
    playerTag.textContent = gestureEnabled ? "Gesture: ON" : "Gesture: OFF";
    playerTag.className = gestureEnabled ? "mini-gesture-green" : "mini-gesture-red";
  }
  if (showToast && banner) {
    banner.textContent = gestureEnabled
      ? "Gesture Video Player Activated"
      : "Gesture Video Player Deactivated";
    banner.style.background = gestureEnabled ? "#16a34a" : "#dc2626";
    banner.classList.remove("hidden");
    clearTimeout(window._gestureToastTimer);
    window._gestureToastTimer = setTimeout(() => banner.classList.add("hidden"), 2500);
  }
}

function bindAllEvents() {
  
  // Home Video Search (app uploaded videos only)
  const searchInput = document.getElementById("home-video-search");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      currentSearchQuery = e.target.value.trim().toLowerCase();
      renderVideos(currentFilter);
    });
  }

  // Custom 5s Intro Video Setting (requires Teacher Password)
  const introRow = document.getElementById("custom-intro-setting-row");
  const introFileInput = document.getElementById("custom-intro-file-input");
  if (introRow && introFileInput) {
    introRow.addEventListener("click", () => {
      pendingAction = "SET_CUSTOM_INTRO";
      openModal("password-modal");
    });
    introFileInput.addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      saveIntroBlobToDB(f).then(() => {
        window._customIntroBlobUrl = URL.createObjectURL(f);
        const status = document.getElementById("custom-intro-status");
        if (status) status.textContent = "Custom 10s intro saved: " + f.name;
        alert("Custom 10s intro animation saved permanently!");
      });
    });
  }

  document.getElementById("close-custom-picker-btn").addEventListener("click", () => closeModal("custom-picker-modal"));

  // 1. Google Sign-In
  document.getElementById("google-signin-btn").addEventListener("click", openGooglePicker);
  document.getElementById("close-picker-btn").addEventListener("click", () => closeModal("google-picker-modal"));
  document.getElementById("confirm-gmail-btn").addEventListener("click", async () => {
    const email = document.getElementById("new-gmail-input").value.trim().toLowerCase();
    const pass = document.getElementById("new-gmail-pass").value;
    const errEl = document.getElementById("gmail-auth-err");
    if (errEl) errEl.classList.add("hidden");
    if (!email || !email.includes("@")) {
      alert("Please enter a valid Google Gmail address.");
      return;
    }
    if (!pass || pass.length < 4) {
      alert("Please enter your account password.");
      return;
    }
    const key = gmailKey(email);
    const saved = typeof fbGet === "function" ? await fbGet("users/" + key) : null;
    if (saved && saved.password && saved.password !== pass) {
      if (errEl) errEl.classList.remove("hidden");
      else alert("Invalid password for this Gmail account.");
      return;
    }
    if (!saved && typeof fbPut === "function") {
      await fbPut("users/" + key, { email, password: pass, createdAt: Date.now() });
    }
    window._verifiedGmailPass = pass;
    if (saved && saved.name && saved.roll) {
      currentUser = { email, name: saved.name, roll: saved.roll };
      localStorage.setItem("ceo_user", JSON.stringify(currentUser));
      closeModal("google-picker-modal");
      enterMainApp();
      return;
    }
    selectGoogleAccount(email);
  });

  document.getElementById("open-cam-transmitter-btn").addEventListener("click", () => {
    document.getElementById("host-pair-section").classList.add("hidden");
    openModal("cam-pair-modal");
  });

  document.getElementById("student-info-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("student-name").value.trim();
    const roll = document.getElementById("student-roll").value.trim();
    if (!name || !roll) return;

    currentUser.name = name;
    currentUser.roll = roll;
    localStorage.setItem("ceo_user", JSON.stringify(currentUser));
    if (typeof fbPut === "function" && currentUser.email) {
      const uKey = gmailKey(currentUser.email);
      fbGet("users/" + uKey).then(existing => {
        const merged = { ...(existing || {}), email: currentUser.email, name: currentUser.name, roll: currentUser.roll };
        if (window._verifiedGmailPass) merged.password = window._verifiedGmailPass;
        fbPut("users/" + uKey, merged);
      });
    }

    const existingIdx = savedAccounts.findIndex(a => a.email === currentUser.email);
    if (existingIdx >= 0) savedAccounts[existingIdx] = currentUser;
    else savedAccounts.push(currentUser);
    localStorage.setItem("ceo_google_accounts", JSON.stringify(savedAccounts));

    enterMainApp();
  });

  // 2. Navigation
  document.getElementById("nav-home").addEventListener("click", () => {
    switchView("home-view", "nav-home");
    discoverAllLiveRoomsAndCatalog();
  });
  
  const navSearchBtn = document.getElementById("nav-search-btn");
  if (navSearchBtn) {
    navSearchBtn.addEventListener("click", () => {
      switchView("home-view", "nav-home");
      slideNavIndicator(1);
      const sBox = document.getElementById("home-video-search");
      if (sBox) { sBox.scrollIntoView({ behavior: "smooth", block: "center" }); sBox.focus(); }
    });
  }
  document.getElementById("nav-home").addEventListener("click", () => slideNavIndicator(0));
  document.getElementById("nav-profile").addEventListener("click", () => slideNavIndicator(3));

  document.getElementById("nav-profile").addEventListener("click", () => switchView("profile-view", "nav-profile"));
  const sBtn = document.getElementById("settings-btn");
  if (sBtn) sBtn.addEventListener("click", () => switchView("settings-view", null));
  const pSBtn = document.getElementById("profile-open-settings-btn");
  if (pSBtn) pSBtn.addEventListener("click", () => switchView("settings-view", null));
  document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("ceo_user");
    location.reload();
  });

  document.getElementById("gesture-toggle-row").addEventListener("click", () => {
    gestureEnabled = !gestureEnabled;
    localStorage.setItem("ceo_gesture_enabled", String(gestureEnabled));
    updateGestureUI(true);
  });

  document.getElementById("change-pass-row").addEventListener("click", () => openModal("change-pass-modal"));
  document.getElementById("cancel-chg-pass-btn").addEventListener("click", () => closeModal("change-pass-modal"));
  document.getElementById("save-chg-pass-btn").addEventListener("click", () => {
    const oldP = document.getElementById("old-pass-input").value;
    const newP = document.getElementById("new-pass-input").value.trim();
    if (oldP !== teacherPassword) return alert("Current password is incorrect.");
    if (newP.length < 4) return alert("New password must be at least 4 characters.");
    teacherPassword = newP;
    localStorage.setItem("ceo_teacher_pass", teacherPassword);
    closeModal("change-pass-modal");
    alert("Teacher password updated.");
  });

  document.querySelectorAll("#subject-tabs .tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#subject-tabs .tab").forEach(t => t.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.getAttribute("data-filter");
      renderVideos(currentFilter);
    });
  });

  // 3. Password Verification
  document.getElementById("go-live-btn").addEventListener("click", () => {
    pendingAction = "GO_LIVE";
    openModal("password-modal");
  });

  document.getElementById("upload-video-btn").addEventListener("click", () => {
    pendingAction = "UPLOAD_VIDEO";
    openModal("password-modal");
  });

  document.getElementById("cancel-pass-btn").addEventListener("click", () => closeModal("password-modal"));
  document.getElementById("verify-pass-btn").addEventListener("click", async () => {
    const pass = document.getElementById("teacher-pass-input").value;
    if (pass === teacherPassword) {
      closeModal("password-modal");
      if (pendingAction === "GO_LIVE") openModal("live-title-modal");
      if (pendingAction === "UPLOAD_VIDEO") openModal("upload-modal");
      if (pendingAction === "SET_CUSTOM_INTRO") document.getElementById("custom-intro-file-input").click();
      if (pendingAction === "DELETE_VIDEO" && pendingDeleteId !== null) {
        const targetLocal = (await getAllVideosFromDB()).find(x => x.id === pendingDeleteId);
        await deleteVideoFromDB(pendingDeleteId);
        if (targetLocal && typeof fbGet === "function") {
          const allFb = await fbGet("videos");
          if (allFb && typeof allFb === "object") {
            for (const k of Object.keys(allFb)) {
              if (allFb[k] && allFb[k].title === targetLocal.title) await fbDelete("videos/" + k);
            }
          }
        }
        remoteVideoCatalog = remoteVideoCatalog.filter(r => !targetLocal || r.title !== targetLocal.title);
        pendingDeleteId = null;
        renderVideos(currentFilter);
      }
    } else {
      document.getElementById("pass-error").classList.remove("hidden");
    }
  });

  document.getElementById("live-thumb-input").addEventListener("change", async (e) => {
    const url = await fileToDataURL(e.target.files[0]);
    const prev = document.getElementById("live-thumb-preview");
    if (url) { prev.src = url; prev.classList.remove("hidden"); }
    else { prev.classList.add("hidden"); }
  });

  document.getElementById("vid-thumb").addEventListener("change", async (e) => {
    const url = await fileToDataURL(e.target.files[0]);
    const prev = document.getElementById("vid-thumb-preview");
    if (url) { prev.src = url; prev.classList.remove("hidden"); }
    else { prev.classList.add("hidden"); }
  });

  document.getElementById("cancel-live-title-btn").addEventListener("click", () => closeModal("live-title-modal"));
  document.getElementById("confirm-go-live-btn").addEventListener("click", async () => {
    const titleVal = document.getElementById("custom-live-title-input").value.trim();
    const thumbFile = document.getElementById("live-thumb-input").files[0];
    currentLiveTitle = titleVal || "Sony Mam Live";
    currentLiveThumb = await fileToDataURL(thumbFile);
    closeModal("live-title-modal");
    startTeacherLiveBroadcast(currentLiveTitle, currentLiveThumb);
  });

  document.getElementById("btn-pick-upload-subject").addEventListener("click", () => {
    openCustomPicker(
      "Select Lecture Subject",
      "Choose category for this video:",
      ALL_SUBJECTS.map(s => ({ value: s, label: s })),
      uploadSubjectVal,
      (val, label) => {
        uploadSubjectVal = val;
        document.getElementById("upload-subject-label").textContent = label;
      }
    );
  });

  document.getElementById("cancel-upload-btn").addEventListener("click", () => closeModal("upload-modal"));
  document.getElementById("confirm-upload-btn").addEventListener("click", async () => {
    const title = document.getElementById("vid-title").value.trim();
    const thumbFile = document.getElementById("vid-thumb").files[0];
    const fileInput = document.getElementById("vid-file");
    const file = fileInput.files[0];

    if (!title || !file) {
      alert("Please enter a title and select a video file.");
      return;
    }

    const thumbUrl = await fileToDataURL(thumbFile);
    await saveVideoToDB({
      title,
      subject: uploadSubjectVal,
      thumb: thumbUrl,
      blob: file,
      duration: 0,
      date: new Date().toLocaleDateString("en-US")
    });

    document.getElementById("vid-title").value = "";
    document.getElementById("vid-thumb").value = "";
    document.getElementById("vid-thumb-preview").classList.add("hidden");
    fileInput.value = "";
    closeModal("upload-modal");
    switchView("home-view", "nav-home");
    renderVideos(currentFilter);
    fbPut("videos/" + Date.now(), { title, subject: uploadSubjectVal, thumb: thumbUrl || null, date: new Date().toLocaleDateString("en-US"), isRemote: true });
    broadcastCatalogUpdate();
  });

  // End Stream
  document.getElementById("end-stream-btn").addEventListener("click", () => openModal("end-stream-modal"));
  document.getElementById("cancel-end-no-btn").addEventListener("click", () => closeModal("end-stream-modal"));
  document.getElementById("confirm-end-yes-btn").addEventListener("click", () => {
    closeModal("end-stream-modal");
    finalizeEndStreamForTeacher();
  });

  // YouTube Back to Home
  document.getElementById("yt-back-home-btn").addEventListener("click", () => {
    const recVid = document.getElementById("yt-recorded-video");
    recVid.pause();
    recVid.src = "";
    if (watchingLiveMode && mainPeer) {
      mainPeer.destroy();
      mainPeer = null;
    }
    watchingLiveMode = false;
    setNativeLandscape(false);
    document.getElementById("yt-player-container").classList.remove("is-fullscreen");
    document.getElementById("student-floating-cam").classList.add("hidden");
    document.getElementById("student-show-cam-pill").classList.add("hidden");
    exitDistractionFreeView();
    discoverAllLiveRoomsAndCatalog();
  });

  // Teacher View Mode Switcher (Board + Cam / Only Board / Only Cam)
  document.querySelectorAll(".vm-btn[data-vmode]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".vm-btn[data-vmode]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      studentViewMode = btn.getAttribute("data-vmode");
      broadcastToStudents({ type: "VIEW_MODE", mode: studentViewMode });
    });
  });

  // Snap Teacher Cam neatly to Side Corner & sync to students
  document.getElementById("btn-snap-cam-corner").addEventListener("click", () => {
    const tCam = document.getElementById("floating-teacher-cam");
    tCam.classList.remove("hidden");
    document.getElementById("show-cam-btn").classList.add("hidden");
    tCam.style.left = "auto";
    tCam.style.right = "14px";
    tCam.style.top = "64px";
    tCam.style.width = "112px";
    tCam.style.height = "110px";
    syncTeacherCamLayoutToStudents();
  });

  // Teacher Floating Cam On/Off & Hide/Show
  document.getElementById("toggle-cam-power-btn").addEventListener("click", () => {
    if (!liveStream) return;
    const videoTracks = liveStream.getVideoTracks();
    if (videoTracks.length > 0) {
      const nextState = !videoTracks[0].enabled;
      videoTracks[0].enabled = nextState;
      document.getElementById("toggle-cam-power-btn").textContent = nextState ? "Off" : "On";
    }
  });

  document.getElementById("hide-cam-btn").addEventListener("click", () => {
    document.getElementById("floating-teacher-cam").classList.add("hidden");
    document.getElementById("show-cam-btn").classList.remove("hidden");
  });
  document.getElementById("show-cam-btn").addEventListener("click", () => {
    document.getElementById("floating-teacher-cam").classList.remove("hidden");
    document.getElementById("show-cam-btn").classList.add("hidden");
  });

  // Student Floating Cam Hide/Show
  document.getElementById("student-hide-cam-btn").addEventListener("click", () => {
    document.getElementById("student-floating-cam").classList.add("hidden");
    document.getElementById("student-show-cam-pill").classList.remove("hidden");
  });
  document.getElementById("student-show-cam-pill").addEventListener("click", () => {
    document.getElementById("student-floating-cam").classList.remove("hidden");
    document.getElementById("student-show-cam-pill").classList.add("hidden");
  });
  document.getElementById("yt-cam-pill-btn").addEventListener("click", () => {
    if (!watchingLiveMode) return;
    const cam = document.getElementById("student-floating-cam");
    const pill = document.getElementById("student-show-cam-pill");
    const isHidden = cam.classList.contains("hidden");
    cam.classList.toggle("hidden", !isHidden);
    pill.classList.toggle("hidden", isHidden);
  });

  // Smart Board Swatches, Adjust/Resize Mode, Image Import, All 30 Shapes & 18 Presets
  document.querySelectorAll(".swatch").forEach(sw => {
    sw.addEventListener("click", () => {
      document.querySelectorAll(".swatch").forEach(s => s.classList.remove("active"));
      sw.classList.add("active");
      penColor = sw.getAttribute("data-color");
      if (selectedItemIdx >= 0 && boardPages[currentPageIdx][selectedItemIdx]) {
        const sel = boardPages[currentPageIdx][selectedItemIdx];
        if (sel.color) sel.color = penColor;
        redrawSmartBoard();
        syncBoardStateToStudents();
      } else if (toolMode === "eraser") {
        setBoardTool("pen", "Tool: Pen ▾");
      }
    });
  });

  document.getElementById("btn-select-resize").addEventListener("click", () => {
    setBoardTool("select", "Tool: Adjust ▾");
  });

  document.getElementById("btn-import-board-img").addEventListener("click", () => {
    document.getElementById("board-image-input").click();
  });
  document.getElementById("board-image-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const dataUrl = await fileToDataURL(file);
    if (!dataUrl) return;

    const img = new Image();
    img.onload = () => {
      loadedBoardImageCache[dataUrl] = img;
      const ratio = img.width / (img.height || 1);
      const boxH = 340;
      const boxW = Math.min(760, Math.max(180, boxH * ratio));
      const x1 = (1280 - boxW) / 2;
      const y1 = (720 - boxH) / 2;

      const items = boardPages[currentPageIdx];
      items.push({
        kind: "image",
        src: dataUrl,
        x1, y1,
        x2: x1 + boxW,
        y2: y1 + boxH
      });
      selectedItemIdx = items.length - 1;
      setBoardTool("select", "Tool: Adjust ▾");
      updateDeleteBtnVisibility();
      redrawSmartBoard();
      syncBoardStateToStudents();
    };
    img.src = dataUrl;
    e.target.value = "";
  });

  document.getElementById("btn-delete-selected").addEventListener("click", () => {
    if (selectedItemIdx >= 0) {
      boardPages[currentPageIdx].splice(selectedItemIdx, 1);
      selectedItemIdx = -1;
      updateDeleteBtnVisibility();
      redrawSmartBoard();
      syncBoardStateToStudents();
    }
  });

  document.getElementById("btn-pick-tool").addEventListener("click", () => {
    openCustomPicker(
      "Select Smart Board Tool",
      "Choose drawing tool or photo-editor corner adjust mode:",
      [
        { value: "pen", label: "Pen (Freehand)" },
        { value: "highlighter", label: "Highlighter Marker" },
        { value: "laser", label: "Laser Pointer" },
        { value: "select", label: "Adjust / Corner & Point Resize" },
        { value: "eraser", label: "Eraser" }
      ],
      toolMode,
      (val, label) => {
        setBoardTool(val, `${label.split(" ")[0]} ▾`);
      }
    );
  });

  document.getElementById("btn-pick-shapes").addEventListener("click", () => {
    openCustomPicker(
      "All Shapes (30 Shapes)",
      "Draw any shape, then drag any corner, edge, or endpoint to adjust:",
      [
        { value: "line", label: "1. Straight Line (2-Point Adjustable)" },
        { value: "dashed", label: "2. Dashed Line (2-Point Adjustable)" },
        { value: "arrow", label: "3. Single Arrow (2-Point Adjustable)" },
        { value: "double_arrow", label: "4. Double-Headed Arrow" },
        { value: "curved_arrow", label: "5. Curved Arc Arrow" },
        { value: "rect", label: "6. Rectangle" },
        { value: "round_rect", label: "7. Rounded Rectangle" },
        { value: "square", label: "8. Square" },
        { value: "circle", label: "9. Circle" },
        { value: "oval", label: "10. Oval / Ellipse" },
        { value: "semicircle", label: "11. Semi-Circle" },
        { value: "triangle", label: "12. Equilateral Triangle" },
        { value: "right_triangle", label: "13. Right-Angle Triangle" },
        { value: "diamond", label: "14. Diamond / Rhombus" },
        { value: "parallelogram", label: "15. Parallelogram" },
        { value: "trapezium", label: "16. Trapezium" },
        { value: "pentagon", label: "17. Pentagon (5 Sides)" },
        { value: "hexagon", label: "18. Hexagon (6 Sides)" },
        { value: "heptagon", label: "19. Heptagon (7 Sides)" },
        { value: "octagon", label: "20. Octagon (8 Sides)" },
        { value: "star", label: "21. 5-Point Star" },
        { value: "heart", label: "22. Heart" },
        { value: "cross", label: "23. Plus / Cross" },
        { value: "cube", label: "24. 3D Cube" },
        { value: "cylinder", label: "25. 3D Cylinder" },
        { value: "cone", label: "26. 3D Cone" },
        { value: "sphere", label: "27. 3D Sphere" },
        { value: "pyramid", label: "28. 3D Pyramid" },
        { value: "parabola", label: "29. Parabola Curve" },
        { value: "wave", label: "30. Sine Wave" }
      ],
      toolMode,
      (val, label) => {
        setBoardTool(val, "Tool: Shape ▾");
        const cleanName = label.replace(/^\d+\.\s*/, "").split(" ")[0];
        document.getElementById("btn-pick-shapes").textContent = `${cleanName} ▾`;
      }
    );
  });

  document.getElementById("btn-pick-bg").addEventListener("click", () => {
    openCustomPicker(
      "Select Board Color",
      "Choose background color and grid style:",
      [
        { value: "white", label: "Board Color: White" },
        { value: "black", label: "Board Color: Black" },
        { value: "grid", label: "Board Color: Graph Grid" },
        { value: "ruled", label: "Board Color: Ruled Lines" },
        { value: "dots", label: "Board Color: Dotted" }
      ],
      boardBg,
      (val, label) => {
        boardBg = val;
        document.getElementById("btn-pick-bg").textContent = `${label} ▾`;
        redrawSmartBoard();
        syncBoardStateToStudents();
      }
    );
  });

  document.getElementById("btn-pick-preset").addEventListener("click", () => {
    openCustomPicker(
      "Insert Diagram Preset (18 Presets)",
      "Add a preset, then drag any of its 8 handles to stretch, shrink, or move:",
      [
        { value: "axis", label: "1. X-Y Coordinate Graph (4 Quadrants)" },
        { value: "axis_pos", label: "2. +X / +Y First Quadrant Graph" },
        { value: "number_line", label: "3. Number Line (-5 to +5)" },
        { value: "venn2", label: "4. 2-Circle Venn Diagram" },
        { value: "venn3", label: "5. 3-Circle Venn Diagram" },
        { value: "table2", label: "6. 2-Column Comparison Table" },
        { value: "table3", label: "7. 3-Column Structured Table" },
        { value: "geo_all", label: "8. Geometry Pack (Triangle + Circle + Cube)" },
        { value: "pythagoras", label: "9. Pythagoras Right-Triangle Theorem" },
        { value: "circle_parts", label: "10. Circle Radius, Diameter & Chord" },
        { value: "ray_concave", label: "11. Optics Ray Diagram (Concave Mirror)" },
        { value: "circuit", label: "12. Physics Electric Circuit" },
        { value: "pulley", label: "13. Physics Pulley & Mass System" },
        { value: "atom", label: "14. Bohr Atomic Orbits Model" },
        { value: "dna", label: "15. Biology Double-Helix Wave" },
        { value: "benzene", label: "16. Chemistry Benzene Ring" },
        { value: "flowchart", label: "17. 3-Step Vertical Flowchart" },
        { value: "mindmap", label: "18. Central Hub Mind-Map" }
      ],
      "",
      (val) => {
        insertBoardPreset(val);
      }
    );
  });

  document.getElementById("btn-undo-board").addEventListener("click", () => {
    const list = boardPages[currentPageIdx];
    if (list.length > 0) {
      redoPages[currentPageIdx].push(list.pop());
      selectedItemIdx = -1;
      updateDeleteBtnVisibility();
      redrawSmartBoard();
      syncBoardStateToStudents();
    }
  });

  document.getElementById("btn-redo-board").addEventListener("click", () => {
    const rList = redoPages[currentPageIdx];
    if (rList.length > 0) {
      boardPages[currentPageIdx].push(rList.pop());
      redrawSmartBoard();
      syncBoardStateToStudents();
    }
  });

  document.getElementById("btn-prev-page").addEventListener("click", () => {
    if (currentPageIdx > 0) {
      currentPageIdx--;
      selectedItemIdx = -1;
      updateDeleteBtnVisibility();
      updatePageIndicator();
      redrawSmartBoard();
      syncBoardStateToStudents();
    }
  });

  document.getElementById("btn-next-page").addEventListener("click", () => {
    currentPageIdx++;
    if (!boardPages[currentPageIdx]) {
      boardPages[currentPageIdx] = [];
      redoPages[currentPageIdx] = [];
    }
    selectedItemIdx = -1;
    updateDeleteBtnVisibility();
    updatePageIndicator();
    redrawSmartBoard();
    syncBoardStateToStudents();
  });

  document.getElementById("btn-export-board").addEventListener("click", () => {
    const prevSel = selectedItemIdx;
    selectedItemIdx = -1;
    redrawSmartBoard();
    const canvas = document.getElementById("whiteboard");
    const link = document.createElement("a");
    link.download = `SmartBoard_Page_${currentPageIdx + 1}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    selectedItemIdx = prevSel;
    redrawSmartBoard();
  });

  document.getElementById("clear-board-btn").addEventListener("click", () => {
    boardPages[currentPageIdx] = [];
    redoPages[currentPageIdx] = [];
    selectedItemIdx = -1;
    updateDeleteBtnVisibility();
    redrawSmartBoard();
    syncBoardStateToStudents();
  });

  // Teacher Controls
  document.getElementById("btn-2nd-cam").addEventListener("click", openHostCamPairing);
  document.getElementById("btn-open-poll").addEventListener("click", () => openModal("poll-modal"));
  document.getElementById("btn-quick-quiz").addEventListener("click", () => {
    currentPoll = { q: "Quick Buzzer: Select Option A, B, C, or D", opts: ["Option A", "Option B", "Option C", "Option D"], correct: 0, sec: 12 };
    pollAnswers = [];
    broadcastToStudents({ type: "POLL_START", poll: currentPoll });
    renderStudentPoll(currentPoll);
  });

  document.getElementById("btn-student-cams").addEventListener("click", () => {
    document.getElementById("student-cams-panel").classList.toggle("hidden");
    renderStudentCamsList();
  });
  document.getElementById("close-student-cams").addEventListener("click", () => {
    document.getElementById("student-cams-panel").classList.add("hidden");
  });

  document.getElementById("btn-raise-hand-list").addEventListener("click", () => {
    document.getElementById("raise-hand-panel").classList.toggle("hidden");
    renderRaiseHandList();
  });
  document.getElementById("close-raise-hands").addEventListener("click", () => {
    document.getElementById("raise-hand-panel").classList.add("hidden");
  });

  document.getElementById("btn-lock-chat").addEventListener("click", () => {
    chatLocked = !chatLocked;
    document.getElementById("btn-lock-chat").textContent = chatLocked ? "Unlock Chat" : "Lock Chat";
    const notice = chatLocked ? "Teacher locked the chat." : "Teacher unlocked the chat.";
    appendChatMessage("System", notice, true);
    broadcastToStudents({ type: "CHAT_LOCK", locked: chatLocked });
  });

  document.getElementById("btn-pick-poll-correct").addEventListener("click", () => {
    openCustomPicker(
      "Select Correct Answer",
      "Choose which option is correct:",
      [
        { value: 0, label: "Correct Answer: Option A" },
        { value: 1, label: "Correct Answer: Option B" },
        { value: 2, label: "Correct Answer: Option C" },
        { value: 3, label: "Correct Answer: Option D" }
      ],
      pollCorrectVal,
      (val, label) => {
        pollCorrectVal = parseInt(val, 10);
        document.getElementById("poll-correct-label").textContent = label;
      }
    );
  });

  // Student Action Pills
  document.getElementById("yt-like-btn").addEventListener("click", async () => {
    if (!activeStatsKey) activeStatsKey = makeStatsKey(document.getElementById("yt-watch-title").textContent);
    const wasLiked = !!likedVideoKeys[activeStatsKey];
    likedVideoKeys[activeStatsKey] = !wasLiked;
    localStorage.setItem("ceo_liked_keys", JSON.stringify(likedVideoKeys));
    const stats = (typeof fbGet === "function" ? await fbGet("stats/" + activeStatsKey) : null) || { views: 1, likes: 0, comments: 0 };
    stats.likes = Math.max(0, (stats.likes || 0) + (wasLiked ? -1 : 1));
    if (typeof fbPut === "function") fbPut("stats/" + activeStatsKey, stats);
    renderStatsUI(stats);
  });

  document.getElementById("yt-hand-pill-btn").addEventListener("click", () => {
    if (!watchingLiveMode) return;
    if (window.teacherConn && window.teacherConn.open) {
      window.teacherConn.send({ type: "RAISE_HAND", name: currentUser.name, roll: currentUser.roll });
      appendChatMessage("System", "You raised your hand.", true);
    }
  });

  document.getElementById("yt-bookmark-pill-btn").addEventListener("click", () => {
    const recVid = document.getElementById("yt-recorded-video");
    if (!recVid || watchingLiveMode) return;
    const t = recVid.currentTime;
    const bar = document.getElementById("yt-bookmarks-bar");
    bar.classList.remove("hidden");
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "btn-ghost-sm";
    chip.textContent = `Bookmark ${formatTime(t)}`;
    chip.addEventListener("click", () => { recVid.currentTime = t; });
    bar.appendChild(chip);
  });

  document.getElementById("yt-chat-pill-btn").addEventListener("click", () => {
    document.getElementById("s-chat-input").focus();
  });

  document.getElementById("close-pair-modal-btn").addEventListener("click", () => closeModal("cam-pair-modal"));
  document.getElementById("start-remote-cam-btn").addEventListener("click", connectAsSecondPhoneCamera);
  document.getElementById("cancel-poll-btn").addEventListener("click", () => closeModal("poll-modal"));
  document.getElementById("launch-poll-btn").addEventListener("click", launchPoll);

  document.getElementById("t-chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("t-chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    appendChatMessage(currentUser.name, msg, false);
    if (activeStatsKey && typeof fbGet === "function") {
      fbGet("stats/" + activeStatsKey).then(st => {
        const s = st || { views: 1, likes: 0, comments: 0 };
        s.comments = (s.comments || 0) + 1;
        fbPut("stats/" + activeStatsKey, s);
        renderStatsUI(s);
      });
    }
    broadcastToStudents({ type: "CHAT", sender: currentUser.name, text: msg });
    input.value = "";
  });

  document.getElementById("s-chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (chatLocked && watchingLiveMode) {
      alert("Chat is locked by the teacher.");
      return;
    }
    const input = document.getElementById("s-chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    appendChatMessage(currentUser.name, msg, false);
    if (watchingLiveMode && window.teacherConn && window.teacherConn.open) {
      window.teacherConn.send({ type: "CHAT", sender: currentUser.name, text: msg });
    }
    input.value = "";
  });

  document.getElementById("contact-wa-row").addEventListener("click", () => {
    window.open("https://wa.me/917491918401", "_blank");
  });
}

function setBoardTool(mode, btnLabel) {
  toolMode = mode;
  document.getElementById("btn-pick-tool").textContent = btnLabel;
  document.getElementById("btn-select-resize").classList.toggle("active-tool", mode === "select");
  if (mode !== "select") {
    selectedItemIdx = -1;
    updateDeleteBtnVisibility();
    redrawSmartBoard();
  }
}

function updateDeleteBtnVisibility() {
  document.getElementById("btn-delete-selected").classList.toggle("hidden", selectedItemIdx < 0);
}

function openGooglePicker() {
  const list = document.getElementById("saved-accounts-list");
  list.innerHTML = savedAccounts.map(acc => `
    <div class="account-chip" onclick="selectGoogleAccount('${acc.email}')">
      <div class="acc-circle">${acc.name ? acc.name[0].toUpperCase() : "G"}</div>
      <div>
        <strong>${acc.name || "Google Account"}</strong>
        <div class="muted-sm">${acc.email}</div>
      </div>
    </div>
  `).join("");
  openModal("google-picker-modal");
}

window.selectGoogleAccount = function(email) {
  closeModal("google-picker-modal");
  const existing = savedAccounts.find(a => a.email === email);
  if (existing && existing.name && existing.roll) {
    currentUser = existing;
    localStorage.setItem("ceo_user", JSON.stringify(currentUser));
    enterMainApp();
  } else {
    currentUser = { email };
    document.getElementById("google-login-step").classList.add("hidden");
    document.getElementById("student-info-form").classList.remove("hidden");
  }
};

function enterMainApp() {
  document.getElementById("auth-screen").classList.add("hidden");
  document.getElementById("main-app").classList.remove("hidden");
  document.getElementById("profile-name").textContent = currentUser.name;
  document.getElementById("profile-email").textContent = currentUser.email;
  document.getElementById("profile-roll").textContent = currentUser.roll;
  document.getElementById("profile-avatar").textContent = currentUser.name[0].toUpperCase();
  startCatalogHostNode();
  discoverAllLiveRoomsAndCatalog();
  setInterval(() => {
    if (document.getElementById("home-view").classList.contains("active")) {
      discoverAllLiveRoomsAndCatalog();
    }
  }, 8000);
}

function switchView(viewId, navId) {
  if (viewId !== "home-view") { try { history.pushState({ view: viewId }, ""); } catch (_) {} }
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
  if (navId) document.getElementById(navId).classList.add("active");
}

function enterDistractionFreeView(viewId) {
  document.getElementById("main-top-bar").classList.add("hidden");
  document.getElementById("main-bottom-nav").classList.add("hidden");
  switchView(viewId, null);
}

function exitDistractionFreeView() {
  document.getElementById("main-top-bar").classList.remove("hidden");
  document.getElementById("main-bottom-nav").classList.remove("hidden");
  switchView("home-view", "nav-home");
}

function openModal(id) {
  if (id === "password-modal") {
    document.getElementById("teacher-pass-input").value = "";
    document.getElementById("pass-error").classList.add("hidden");
  }
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

function setNativeLandscape(enable) {
  if (window.NativeScreen && typeof window.NativeScreen.setLandscape === "function") {
    window.NativeScreen.setLandscape(Boolean(enable));
  }
  if (screen.orientation && screen.orientation.lock && enable) {
    screen.orientation.lock("landscape").catch(() => {});
  } else if (screen.orientation && screen.orientation.unlock && !enable) {
    try { screen.orientation.unlock(); } catch (_) {}
  }
}

// =========================================================================
// MULTI-SLOT LIVE ROOMS + CROSS-PHONE CATALOG
// =========================================================================
function claimFreeLiveSlot() {
  return new Promise((resolve) => {
    let idx = 0;
    function tryNext() {
      if (idx >= LIVE_SLOTS.length) {
        resolve(new Peer("ceo-live-custom-" + Math.floor(100 + Math.random() * 900), PEER_CONFIG));
        return;
      }
      const slotId = LIVE_SLOTS[idx++];
      const p = new Peer(slotId, PEER_CONFIG);
      p.on("open", () => resolve(p));
      p.on("error", () => {
        try { p.destroy(); } catch (_) {}
        tryNext();
      });
    }
    tryNext();
  });
}


let activeCatalogConns = [];
function broadcastCatalogUpdate() {
  getAllVideosFromDB().then(localVids => {
    const metaList = localVids.map(v => ({
      id: v.id,
      title: v.title,
      subject: v.subject,
      thumb: v.thumb || null,
      duration: v.duration || 0,
      date: v.date,
      isRemote: true
    }));
    activeCatalogConns.forEach(c => {
      if (c && c.open) {
        c.send({ type: "CATALOG_LIST", items: metaList });
      }
    });
    if (typeof broadcastToStudents === "function") {
      broadcastToStudents({ type: "CATALOG_LIST", items: metaList });
    }
  });
}

function startCatalogHostNode() {
  if (typeof Peer === "undefined" || catalogPeer) return;
  catalogPeer = new Peer("ceo-catalog-host", PEER_CONFIG);
  catalogPeer.on("connection", (conn) => {
    activeCatalogConns.push(conn);
    conn.on("data", async (data) => {
      if (data.type === "GET_CATALOG") {
        const localVids = await getAllVideosFromDB();
        const metaList = localVids.map(v => ({
          id: v.id,
          title: v.title,
          subject: v.subject,
          thumb: v.thumb || null,
          duration: v.duration || 0,
          date: v.date,
          isRemote: true
        }));
        conn.send({ type: "CATALOG_LIST", items: metaList });
      } else if (data.type === "FETCH_VIDEO_BLOB") {
        const localVids = await getAllVideosFromDB();
        const found = localVids.find(v => v.id === data.videoId);
        if (found && found.blob) {
          const buf = await found.blob.arrayBuffer();
          conn.send({
            type: "VIDEO_BLOB_DATA",
            videoId: found.id,
            title: found.title,
            subject: found.subject,
            thumb: found.thumb,
            duration: found.duration || 0,
            date: found.date,
            buffer: buf,
            mime: found.blob.type || "video/webm"
          });
        }
      }
    });
  });
  catalogPeer.on("error", () => { catalogPeer = null; });
}

async function discoverAllLiveRoomsAndCatalog() {
  const livesData = await fbGet("lives");
  if (livesData && typeof livesData === "object") {
    discoveredLives = { ...livesData };
    renderLiveBannersStack();
  } else {
    discoveredLives = {};
    renderLiveBannersStack();
  }

  const vidsData = await fbGet("videos");
  if (vidsData && typeof vidsData === "object") {
    remoteVideoCatalog = Object.keys(vidsData).map(k => ({ id: k, ...vidsData[k] })).reverse();
    renderVideos(currentFilter);
  }
}

function renderLiveBannersStack() {
  const container = document.getElementById("active-lives-container");
  if (!container) return;
  const rooms = Object.values(discoveredLives);
  if (!rooms.length) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = rooms.map(room => `
    <div class="prime-hero">
      ${room.thumb ? `<img src="${room.thumb}" class="prime-thumb-bg" alt="Live Thumbnail" />` : ""}
      <div class="prime-hero-overlay">
        <div class="prime-badges">
          <span class="prime-live-tag"><span class="pulse-dot"></span> LIVE NOW</span>
          <span class="prime-sub-tag">Creative Education Prime Live</span>
        </div>
        <h2 class="prime-title">${room.title}</h2>
        <p class="prime-desc">Educator: ${room.teacher} • Tap below to enter live class</p>
        <div class="prime-actions">
          <button type="button" class="btn-prime-watch" onclick="joinSpecificLiveRoom('${room.roomId}')">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            Watch Live Now
          </button>
        </div>
      </div>
    </div>
  `).join("");
}

window.joinSpecificLiveRoom = function(roomId) {
  if (isTeacher && roomId === activeRoomId) {
    enterDistractionFreeView("teacher-live-view");
    return;
  }
  const room = discoveredLives[roomId];
  if (room) {
    currentLiveTitle = room.title;
    currentLiveThumb = room.thumb;
  }
  joinLiveAsStudent(roomId);
};

// =========================================================================
// TEACHER LIVE BROADCAST (SINGLE RELIABLE STREAM + REAL-TIME BOARD SYNC)
// =========================================================================
function startUptimeCounter() {
  clearInterval(uptimeTimer);
  const start = Date.now();
  const badge = document.getElementById("live-uptime-badge");
  uptimeTimer = setInterval(() => {
    const elapsedSec = Math.floor((Date.now() - start) / 1000);
    const hrs = String(Math.floor(elapsedSec / 3600)).padStart(2, "0");
    const mins = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, "0");
    const secs = String(elapsedSec % 60).padStart(2, "0");
    if (badge) badge.textContent = `${hrs}:${mins}:${secs}`;
  }, 1000);
}

let compositeCanvas = null;
let compositeRaf = null;

function startCompositeStream() {
  if (!compositeCanvas) {
    compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = 1280;
    compositeCanvas.height = 720;
  }
  const ctx = compositeCanvas.getContext("2d");
  const boardEl = document.getElementById("whiteboard");
  const camVid = document.getElementById("teacher-video");

  function drawFrame() {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 1280, 720);

    if (studentViewMode === "cam") {
      if (camVid && camVid.readyState >= 2) {
        ctx.drawImage(camVid, 0, 0, 1280, 720);
      }
    } else if (studentViewMode === "board") {
      if (boardEl) ctx.drawImage(boardEl, 0, 0, 1280, 720);
    } else {
      // Board + Cam (Techno Gamerz Style Picture-in-Picture inside Stream)
      if (boardEl) ctx.drawImage(boardEl, 0, 0, 1280, 720);
      if (camVid && camVid.readyState >= 2) {
        const pipW = 300, pipH = 220;
        const pipX = 1280 - pipW - 24, pipY = 24;
        ctx.save();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 6;
        ctx.strokeRect(pipX, pipY, pipW, pipH);
        ctx.drawImage(camVid, pipX, pipY, pipW, pipH);
        ctx.restore();
      }
    }
    compositeRaf = requestAnimationFrame(drawFrame);
  }
  cancelAnimationFrame(compositeRaf);
  drawFrame();

  const videoStream = compositeCanvas.captureStream(24);
  if (liveStream && liveStream.getAudioTracks().length > 0) {
    videoStream.addTrack(liveStream.getAudioTracks()[0]);
  }
  return videoStream;
}

async function startTeacherLiveBroadcast(liveTitle, thumbUrl) {
  isTeacher = true;
  studentViewMode = "both";
  connectedStudents = [];
  raisedHands = [];
  activeStudentCamCalls = [];
  studentDataConnections = [];
  boardPages = [[]];
  redoPages = [[]];
  currentPageIdx = 0;
  selectedItemIdx = -1;
  updateDeleteBtnVisibility();
  updatePageIndicator();
  redrawSmartBoard();
  renderStudentCamsList();
  renderRaiseHandList();

  enterDistractionFreeView("teacher-live-view");
  document.getElementById("teacher-live-heading").textContent = liveTitle;
  startUptimeCounter();

  if (navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 360 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const tVid = document.getElementById("teacher-video");
      tVid.srcObject = liveStream;
      tVid.muted = true;
      await tVid.play().catch(() => {});
    } catch (err) {
      appendChatMessage("System", "Camera/Mic permission required.", true);
    }
  }

  const mixedBroadcastStream = startCompositeStream();
  startAutoRecording(mixedBroadcastStream);

  if (typeof Peer !== "undefined") {
    if (mainPeer) mainPeer.destroy();
    mainPeer = await claimFreeLiveSlot();
    activeRoomId = mainPeer.id;

    discoveredLives[activeRoomId] = {
      roomId: activeRoomId,
      title: liveTitle,
      teacher: currentUser.name,
      thumb: thumbUrl
    };
    renderLiveBannersStack();

    mainPeer.on("connection", (conn) => {
      studentDataConnections.push(conn);
      conn.on("data", (data) => {
        if (data.type === "PING_LIVE") {
          conn.send({ type: "LIVE_STATUS", live: true, title: currentLiveTitle, teacher: currentUser.name, thumb: currentLiveThumb });
        } else if (data.type === "JOIN_STUDENT") {
          if (!connectedStudents.some(s => s.peerId === data.peerId)) {
            connectedStudents.push({ name: data.name, roll: data.roll, peerId: data.peerId, camOn: false });
            renderStudentCamsList();
            appendChatMessage("System", `${data.name} (${data.roll}) joined.`, true);
          }
          conn.send({ type: "LIVE_STATUS", live: true, title: currentLiveTitle, teacher: currentUser.name, thumb: currentLiveThumb });
          const camCall = mainPeer.call(data.peerId, mixedBroadcastStream);
          if (camCall) activeStudentCamCalls.push(camCall);
        } else if (data.type === "CHAT") {
          appendChatMessage(data.sender, data.text, false);
          broadcastToStudents(data);
        } else if (data.type === "RAISE_HAND") {
          if (!raisedHands.some(h => h.roll === data.roll)) {
            raisedHands.push({ name: data.name, roll: data.roll });
            renderRaiseHandList();
          }
        } else if (data.type === "POLL_ANSWER") {
          if (currentPoll && data.idx === currentPoll.correct) {
            pollAnswers.push({ name: data.name, time: data.time });
          }
        }
      });
    });
  }
}

function getCleanBoardItems() { return JSON.parse(JSON.stringify(boardPages[currentPageIdx] || [])); }
function broadcastToStudents(payload) { studentDataConnections.forEach(c => { if (c.open) c.send(payload); }); }
function syncBoardStateToStudents() {}
function syncTeacherCamLayoutToStudents() {}
function applyStudentViewMode(mode) { studentViewMode = mode; }

function joinLiveAsStudent(targetRoomId) {
  isTeacher = false;
  watchingLiveMode = true;
  enterDistractionFreeView("yt-watch-view");

  document.getElementById("yt-live-stage").classList.add("hidden");
  document.getElementById("yt-cam-only-stage").classList.remove("hidden");
  document.getElementById("yt-recorded-video").classList.add("hidden");
  document.getElementById("yt-center-play-btn").classList.add("hidden");
  document.getElementById("yt-mini-play-btn").classList.add("hidden");
  document.getElementById("yt-time-display").classList.add("hidden");
  document.getElementById("yt-live-badge").classList.remove("hidden");
  document.getElementById("yt-cam-pill-btn").classList.add("hidden");
  document.getElementById("yt-hand-pill-btn").classList.remove("hidden");
  document.getElementById("yt-bookmark-pill-btn").classList.add("hidden");
  document.getElementById("yt-bookmarks-bar").classList.add("hidden");
  document.getElementById("yt-up-next-section").classList.add("hidden");
  document.getElementById("student-floating-cam").classList.add("hidden");
  document.getElementById("student-show-cam-pill").classList.add("hidden");
  document.getElementById("yt-chat-heading").textContent = "Live chat";

  document.getElementById("yt-timeline-fill").style.width = "100%";
  document.getElementById("yt-timeline-thumb").style.left = "100%";
  document.getElementById("yt-watch-title").textContent = currentLiveTitle;
  document.getElementById("yt-watch-meta").textContent = "Creative Education Online • Live Stream";

  if (mainPeer) mainPeer.destroy();
  mainPeer = new Peer(PEER_CONFIG);
  mainPeer.on("open", (myId) => {
    const conn = mainPeer.connect(targetRoomId);
    window.teacherConn = conn;
    conn.on("open", () => {
      conn.send({ type: "JOIN_STUDENT", name: currentUser.name, roll: currentUser.roll, peerId: myId });
    });
    conn.on("data", (data) => {
      if (data.type === "CHAT") appendChatMessage(data.sender, data.text, false);
      if (data.type === "CHAT_LOCK") chatLocked = data.locked;
      if (data.type === "CATALOG_LIST") { remoteVideoCatalog = data.items || []; renderVideos(currentFilter); }
      if (data.type === "POLL_START") renderStudentPoll(data.poll);
      if (data.type === "POLL_END") renderLeaderboardFromHost(data.results);
      if (data.type === "TOGGLE_MY_CAM") handleStudentCamPermission(data.camOn, targetRoomId);
      if (data.type === "STREAM_ENDED") {
        alert("The teacher has ended this live stream.");
        watchingLiveMode = false;
        setNativeLandscape(false);
        delete discoveredLives[targetRoomId];
        renderLiveBannersStack();
        exitDistractionFreeView();
      }
    });
  });

  mainPeer.on("call", (call) => {
    call.answer();
    call.on("stream", (incomingStream) => {
      document.getElementById("yt-cam-waiting-msg").classList.add("hidden");
      const fullVid = document.getElementById("yt-teacher-full-video");
      fullVid.srcObject = incomingStream;
      fullVid.muted = false;
      fullVid.volume = 1.0;
      fullVid.play().catch(() => {});
    });
  });
}

// STUDENT YOUTUBE WATCH PAGE (RECORDED VIDEO MODE)
async function openRecordedVideoInYouTubeView(videoObj, allVideos) {
  if (videoObj.isRemote && !videoObj.blob) {
    alert("Downloading lecture from teacher device... Please wait a moment.");
    const p = new Peer(PEER_CONFIG);
    p.on("open", () => {
      const conn = p.connect("ceo-catalog-host");
      conn.on("open", () => conn.send({ type: "FETCH_VIDEO_BLOB", videoId: videoObj.id }));
      conn.on("data", async (data) => {
        if (data.type === "VIDEO_BLOB_DATA") {
          const blob = new Blob([data.buffer], { type: data.mime });
          const savedObj = {
            title: data.title,
            subject: data.subject,
            thumb: data.thumb,
            blob,
            duration: data.duration || 0,
            date: data.date
          };
          await saveVideoToDB(savedObj);
          p.destroy();
          renderVideos(currentFilter);
          openRecordedVideoInYouTubeView(savedObj, allVideos);
        }
      });
    });
    return;
  }

  isTeacher = false;
  watchingLiveMode = false;
  window.activeRecordedObj = videoObj;
  enterDistractionFreeView("yt-watch-view");

  document.getElementById("yt-live-stage").classList.add("hidden");
  document.getElementById("yt-cam-only-stage").classList.add("hidden");
  document.getElementById("yt-live-badge").classList.add("hidden");
  document.getElementById("yt-cam-pill-btn").classList.add("hidden");
  document.getElementById("yt-hand-pill-btn").classList.add("hidden");
  document.getElementById("yt-bookmark-pill-btn").classList.remove("hidden");
  document.getElementById("yt-bookmarks-bar").innerHTML = "";
  document.getElementById("yt-bookmarks-bar").classList.add("hidden");
  document.getElementById("student-floating-cam").classList.add("hidden");
  document.getElementById("student-show-cam-pill").classList.add("hidden");
  document.getElementById("student-poll-box").classList.add("hidden");
  document.getElementById("student-leaderboard-box").classList.add("hidden");

  document.getElementById("yt-center-play-btn").classList.remove("hidden");
  document.getElementById("yt-mini-play-btn").classList.remove("hidden");
  document.getElementById("yt-time-display").classList.remove("hidden");

  const recVid = document.getElementById("yt-recorded-video");
  recVid.classList.remove("hidden");
  recVid.src = URL.createObjectURL(videoObj.blob);
  if (videoObj.thumb) recVid.poster = videoObj.thumb;

  recVid.addEventListener("loadedmetadata", () => {
    const h = recVid.videoHeight || 0;
    const realQ = h >= 1000 ? "1080p" : (h >= 700 ? "720p" : (h >= 460 ? "480p" : (h > 0 ? "360p" : "Auto")));
    currentQualityVal = realQ;
    const qBtn = document.getElementById("yt-quality-btn");
    if (qBtn) qBtn.textContent = realQ + " (Source) ▾";
    if (recVid.duration === Infinity || isNaN(recVid.duration)) {
      recVid.currentTime = 1e101;
      recVid.ontimeupdate = function() {
        this.ontimeupdate = null;
        recVid.currentTime = 0;
        loadAndIncrementStats(videoObj.title);
      showPlayerControlsTemp();
      play5SecIntroThen(() => { recVid.play().catch(() => {}); });
      };
    } else {
      recVid.play().catch(() => {});
    }
  }, { once: true });

  document.getElementById("yt-watch-title").textContent = videoObj.title;
  document.getElementById("yt-watch-meta").textContent = `${videoObj.subject} • Published ${videoObj.date}`;
  document.getElementById("yt-chat-heading").textContent = "Class Comments";
  document.getElementById("s-chat-messages").innerHTML = `<div class="chat-msg" style="color:var(--muted);"><em>Welcome to ${videoObj.title}</em></div>`;

  const upNextSec = document.getElementById("yt-up-next-section");
  const upNextList = document.getElementById("yt-up-next-list");
  const others = allVideos.filter(item => item.title !== videoObj.title);
  if (others.length > 0) {
    upNextSec.classList.remove("hidden");
    upNextList.innerHTML = "";
    others.forEach(item => {
      upNextList.appendChild(createVideoCardElement(item, allVideos));
    });
  } else {
    upNextSec.classList.add("hidden");
  }
}

async function handleStudentCamPermission(turnOn, targetRoomId) {
  if (turnOn && navigator.mediaDevices) {
    try {
      const stStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false });
      window.studentLocalCam = stStream;
      mainPeer.call(targetRoomId, stStream);
      appendChatMessage("System", "Teacher turned your camera ON.", true);
    } catch (e) {
      appendChatMessage("System", "Teacher requested camera, but device permission was denied.", true);
    }
  } else if (window.studentLocalCam) {
    window.studentLocalCam.getTracks().forEach(t => t.stop());
    window.studentLocalCam = null;
    appendChatMessage("System", "Teacher turned your camera OFF.", true);
  }
}

function startAutoRecording(stream) {
  try {
    recordedChunks = [];
    recStartTime = Date.now();
    mediaRecorder = new MediaRecorder(stream, { videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 });
    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = async () => {
      if (recordedChunks.length > 0) {
        const durationSec = Math.max(1, (Date.now() - recStartTime) / 1000);
        const blob = new Blob(recordedChunks, { type: "video/webm" });
        const dateStr = new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
        await saveVideoToDB({
          title: `${currentLiveTitle} (${dateStr})`,
          subject: "Live Replay",
          thumb: currentLiveThumb,
          blob,
          duration: durationSec,
          date: dateStr
        });

        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `${currentLiveTitle.replace(/\s+/g, "_")}_Recording.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();

        renderVideos(currentFilter);
      }
    };
    mediaRecorder.start(2000);
  } catch (e) {
    console.warn("Recording skipped:", e);
  }
}

function finalizeEndStreamForTeacher() {
  clearInterval(boardHeartbeatTimer);
  clearInterval(uptimeTimer);
  broadcastToStudents({ type: "STREAM_ENDED" });
  if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  if (liveStream) {
    liveStream.getTracks().forEach(t => t.stop());
    liveStream = null;
  }
  if (activeRoomId) {
    fbDelete("lives/" + activeRoomId);
    delete discoveredLives[activeRoomId];
    activeRoomId = null;
  }
  if (mainPeer) {
    mainPeer.destroy();
    mainPeer = null;
  }
  renderLiveBannersStack();
  connectedStudents = [];
  raisedHands = [];
  activeStudentCamCalls = [];
  renderStudentCamsList();
  isTeacher = false;
  exitDistractionFreeView();
}

// 2nd Phone Camera Pairing
function openHostCamPairing() {
  document.getElementById("host-pair-section").classList.remove("hidden");
  openModal("cam-pair-modal");
  if (!hostPairCode) hostPairCode = Math.floor(1000 + Math.random() * 9000).toString();
  document.getElementById("host-pair-code").textContent = hostPairCode;

  if (typeof Peer !== "undefined" && !window.camPairPeer) {
    window.camPairCodeActive = hostPairCode;
    window.camPairPeer = new Peer("ceo-board-" + hostPairCode, PEER_CONFIG);
    window.camPairPeer.on("call", (call) => {
      call.answer();
      call.on("stream", (remoteStream) => {
        liveStream = remoteStream;
        const tVid = document.getElementById("teacher-video");
        tVid.srcObject = remoteStream;
        tVid.muted = true;
        tVid.volume = 0;
        tVid.play().catch(() => {});

        const newVideoTrack = remoteStream.getVideoTracks()[0];
        const newAudioTrack = remoteStream.getAudioTracks()[0];
        activeStudentCamCalls.forEach(studentCall => {
          if (studentCall && studentCall.peerConnection) {
            studentCall.peerConnection.getSenders().forEach(sender => {
              if (sender.track && sender.track.kind === "video" && newVideoTrack) {
                sender.replaceTrack(newVideoTrack).catch(() => {});
              }
              if (sender.track && sender.track.kind === "audio" && newAudioTrack) {
                sender.replaceTrack(newAudioTrack).catch(() => {});
              }
            });
          }
        });

        document.getElementById("cam-source-label").textContent = "2nd Cam";
        document.getElementById("host-pair-status").textContent = "2nd Phone Camera & Mic Connected!";
        closeModal("cam-pair-modal");
        if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
        startAutoRecording(remoteStream);
      });
    });
  }
}

async function connectAsSecondPhoneCamera() {
  const code = document.getElementById("remote-pair-input").value.trim();
  const statusEl = document.getElementById("remote-cam-status");
  if (code.length !== 4) {
    statusEl.textContent = "Enter the 4-digit code shown on the Smart Board.";
    return;
  }
  try {
    statusEl.textContent = "Connecting camera & clear mic...";
    const camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, sampleRate: 48000, channelCount: 1 }
    });
    const senderPeer = new Peer(PEER_CONFIG);
    senderPeer.on("open", () => {
      const call = senderPeer.call("ceo-board-" + code, camStream);
      if (call) statusEl.textContent = "Connected! Streaming live camera & mic to Smart Board.";
      else statusEl.textContent = "Could not find Smart Board code. Check code and try again.";
    });
    senderPeer.on("error", () => {
      statusEl.textContent = "Connection error. Ensure both phones have internet.";
    });
  } catch (err) {
    statusEl.textContent = "Camera/Mic permission denied on this phone.";
  }
}

function renderStudentCamsList() {
  const list = document.getElementById("student-cams-list");
  if (!connectedStudents.length) {
    list.innerHTML = `<div class="empty-cam-state">None</div>`;
    return;
  }
  list.innerHTML = connectedStudents.map((st, idx) => `
    <div class="student-cam-row">
      <span><strong>${st.name}</strong> (${st.roll})</span>
      <button type="button" class="btn-ghost-sm" onclick="toggleSingleStudentCam(${idx})">
        ${st.camOn ? "Turn Cam OFF" : "Turn Cam ON"}
      </button>
    </div>
  `).join("");
}

function renderRaiseHandList() {
  document.getElementById("hand-count").textContent = String(raisedHands.length);
  const list = document.getElementById("raise-hand-list");
  if (!raisedHands.length) {
    list.innerHTML = `<div class="empty-cam-state">None</div>`;
    return;
  }
  list.innerHTML = raisedHands.map((h, idx) => `
    <div class="student-cam-row">
      <span><strong>${h.name}</strong> (${h.roll})</span>
      <button type="button" class="btn-ghost-sm" onclick="dismissRaisedHand(${idx})">Done</button>
    </div>
  `).join("");
}

window.dismissRaisedHand = function(idx) {
  raisedHands.splice(idx, 1);
  renderRaiseHandList();
};

window.toggleSingleStudentCam = function(idx) {
  const st = connectedStudents[idx];
  if (!st) return;
  st.camOn = !st.camOn;
  renderStudentCamsList();
  const conn = studentDataConnections.find(c => c.open);
  if (conn) conn.send({ type: "TOGGLE_MY_CAM", camOn: st.camOn });
  appendChatMessage("System", `${st.name}'s camera set to ${st.camOn ? "ON" : "OFF"}.`, true);
};

// Draggable & Resizable Floating Camera Box
function setupFloatingCamBox(box, dragHandle, resizeHandle, ignoreIds, isTeacherBox) {
  if (!box || !dragHandle) return;
  let offsetX = 0, offsetY = 0, dragging = false;
  let resizing = false, startW = 0, startH = 0, startX = 0, startY = 0;

  dragHandle.addEventListener("pointerdown", (e) => {
    if (ignoreIds && ignoreIds.includes(e.target.id)) return;
    dragging = true;
    offsetX = e.clientX - box.offsetLeft;
    offsetY = e.clientY - box.offsetTop;
    dragHandle.setPointerCapture(e.pointerId);
  });

  dragHandle.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    box.style.left = (e.clientX - offsetX) + "px";
    box.style.top = (e.clientY - offsetY) + "px";
    box.style.right = "auto";
  });

  dragHandle.addEventListener("pointerup", () => {
    if (dragging) {
      dragging = false;
      if (isTeacherBox) syncTeacherCamLayoutToStudents();
    }
  });

  if (resizeHandle) {
    resizeHandle.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      resizing = true;
      startW = box.offsetWidth;
      startH = box.offsetHeight;
      startX = e.clientX;
      startY = e.clientY;
      resizeHandle.setPointerCapture(e.pointerId);
    });

    resizeHandle.addEventListener("pointermove", (e) => {
      if (!resizing) return;
      const newW = Math.min(280, Math.max(86, startW + (e.clientX - startX)));
      const newH = Math.min(280, Math.max(86, startH + (e.clientY - startY)));
      box.style.width = newW + "px";
      box.style.height = newH + "px";
    });

    resizeHandle.addEventListener("pointerup", () => {
      if (resizing) {
        resizing = false;
        if (isTeacherBox) syncTeacherCamLayoutToStudents();
      }
    });
  }
}

// =========================================================================
// SMART BOARD ENGINE
// =========================================================================
function updatePageIndicator() {
  document.getElementById("page-indicator").textContent = `${currentPageIdx + 1}/${boardPages.length}`;
}

const LINE_LIKE_SHAPES = ["line", "dashed", "arrow", "double_arrow", "curved_arrow"];

function getItemBounds(item) {
  if (!item) return null;
  if (item.kind === "shape" || item.kind === "group" || item.kind === "image") {
    return {
      minX: Math.min(item.x1, item.x2),
      minY: Math.min(item.y1, item.y2),
      maxX: Math.max(item.x1, item.x2),
      maxY: Math.max(item.y1, item.y2)
    };
  }
  return null;
}

function getHandlesForItem(item) {
  if (!item) return [];
  if (item.kind === "shape" && LINE_LIKE_SHAPES.includes(item.shape)) {
    return [
      { id: "p1", x: item.x1, y: item.y1 },
      { id: "p2", x: item.x2, y: item.y2 }
    ];
  }
  const b = getItemBounds(item);
  if (!b) return [];
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return [
    { id: "tl", x: b.minX, y: b.minY },
    { id: "tm", x: cx, y: b.minY },
    { id: "tr", x: b.maxX, y: b.minY },
    { id: "mr", x: b.maxX, y: cy },
    { id: "br", x: b.maxX, y: b.maxY },
    { id: "bm", x: cx, y: b.maxY },
    { id: "bl", x: b.minX, y: b.maxY },
    { id: "ml", x: b.minX, y: cy }
  ];
}

function setupSmartBoard() {
  const canvas = document.getElementById("whiteboard");
  let drawing = false;
  let currentItem = null;
  let activeHandle = null;
  let dragStartPos = null;
  let origBox = null;

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!isTeacher) return;
    const pos = getPos(e);
    const items = boardPages[currentPageIdx];

    if (toolMode === "laser") {
      flashLaserDot(canvas, pos.x, pos.y);
      broadcastToStudents({ type: "LASER_PING", x: pos.x, y: pos.y });
      return;
    }

    if (selectedItemIdx >= 0 && items[selectedItemIdx]) {
      const selItem = items[selectedItemIdx];
      const handles = getHandlesForItem(selItem);
      const hit = handles.find(h => Math.hypot(pos.x - h.x, pos.y - h.y) <= 28);
      if (hit) {
        activeHandle = hit.id;
        dragStartPos = pos;
        origBox = { x1: selItem.x1, y1: selItem.y1, x2: selItem.x2, y2: selItem.y2 };
        drawing = true;
        return;
      }
      const b = getItemBounds(selItem);
      if (b && pos.x >= b.minX - 10 && pos.x <= b.maxX + 10 && pos.y >= b.minY - 10 && pos.y <= b.maxY + 10) {
        activeHandle = "move";
        dragStartPos = pos;
        origBox = { x1: selItem.x1, y1: selItem.y1, x2: selItem.x2, y2: selItem.y2 };
        drawing = true;
        return;
      }
    }

    if (toolMode === "select") {
      let foundIdx = -1;
      for (let i = items.length - 1; i >= 0; i--) {
        const b = getItemBounds(items[i]);
        if (b && pos.x >= b.minX - 16 && pos.x <= b.maxX + 16 && pos.y >= b.minY - 16 && pos.y <= b.maxY + 16) {
          foundIdx = i;
          break;
        }
      }
      selectedItemIdx = foundIdx;
      updateDeleteBtnVisibility();
      redrawSmartBoard();
      if (foundIdx >= 0) {
        const selItem = items[foundIdx];
        activeHandle = "move";
        dragStartPos = pos;
        origBox = { x1: selItem.x1, y1: selItem.y1, x2: selItem.x2, y2: selItem.y2 };
        drawing = true;
      }
      return;
    }

    selectedItemIdx = -1;
    updateDeleteBtnVisibility();
    drawing = true;
    activeHandle = null;
    redoPages[currentPageIdx] = [];

    if (toolMode === "pen" || toolMode === "highlighter" || toolMode === "eraser") {
      currentItem = {
        kind: "stroke",
        mode: toolMode,
        color: toolMode === "eraser" ? (boardBg === "black" ? "#111111" : "#ffffff") : penColor,
        points: [pos]
      };
      items.push(currentItem);
    } else {
      currentItem = {
        kind: "shape",
        shape: toolMode,
        color: penColor,
        x1: pos.x,
        y1: pos.y,
        x2: pos.x,
        y2: pos.y
      };
      items.push(currentItem);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!drawing || !isTeacher) return;
    const pos = getPos(e);
    const items = boardPages[currentPageIdx];

    if (activeHandle && selectedItemIdx >= 0 && items[selectedItemIdx]) {
      const target = items[selectedItemIdx];
      const dx = pos.x - dragStartPos.x;
      const dy = pos.y - dragStartPos.y;

      if (activeHandle === "p1") {
        target.x1 = origBox.x1 + dx;
        target.y1 = origBox.y1 + dy;
      } else if (activeHandle === "p2") {
        target.x2 = origBox.x2 + dx;
        target.y2 = origBox.y2 + dy;
      } else if (activeHandle === "move") {
        target.x1 = origBox.x1 + dx;
        target.y1 = origBox.y1 + dy;
        target.x2 = origBox.x2 + dx;
        target.y2 = origBox.y2 + dy;
      } else {
        let minX = Math.min(origBox.x1, origBox.x2);
        let maxX = Math.max(origBox.x1, origBox.x2);
        let minY = Math.min(origBox.y1, origBox.y2);
        let maxY = Math.max(origBox.y1, origBox.y2);

        if (activeHandle.includes("l")) minX += dx;
        if (activeHandle.includes("r")) maxX += dx;
        if (activeHandle.includes("t")) minY += dy;
        if (activeHandle.includes("b")) maxY += dy;

        target.x1 = minX;
        target.y1 = minY;
        target.x2 = maxX;
        target.y2 = maxY;
      }
      redrawSmartBoard();
      return;
    }

    if (!currentItem) return;
    if (currentItem.kind === "stroke") {
      currentItem.points.push(pos);
    } else {
      currentItem.x2 = pos.x;
      currentItem.y2 = pos.y;
    }
    redrawSmartBoard();
  });

  function finishDraw() {
    if (!drawing) return;
    drawing = false;

    if (currentItem && currentItem.kind === "shape") {
      selectedItemIdx = boardPages[currentPageIdx].length - 1;
      updateDeleteBtnVisibility();
      redrawSmartBoard();
    }

    currentItem = null;
    activeHandle = null;
    syncBoardStateToStudents();
  }

  canvas.addEventListener("pointerup", finishDraw);
  canvas.addEventListener("pointerleave", finishDraw);
}

function insertBoardPreset(presetType) {
  const c = boardBg === "black" ? "#ffffff" : "#0a0a0a";
  const items = boardPages[currentPageIdx];
  let group = null;

  if (presetType === "axis") {
    group = {
      kind: "group", x1: 240, y1: 80, x2: 1040, y2: 640,
      children: [
        { shape: "arrow", color: c, rx1: 0.5, ry1: 1, rx2: 0.5, ry2: 0 },
        { shape: "arrow", color: c, rx1: 0, ry1: 0.5, rx2: 1, ry2: 0.5 },
        { shape: "line", color: c, rx1: 0.25, ry1: 0.47, rx2: 0.25, ry2: 0.53 },
        { shape: "line", color: c, rx1: 0.75, ry1: 0.47, rx2: 0.75, ry2: 0.53 },
        { shape: "line", color: c, rx1: 0.47, ry1: 0.25, rx2: 0.53, ry2: 0.25 },
        { shape: "line", color: c, rx1: 0.47, ry1: 0.75, rx2: 0.53, ry2: 0.75 }
      ]
    };
  } else if (presetType === "axis_pos") {
    group = {
      kind: "group", x1: 260, y1: 90, x2: 1020, y2: 630,
      children: [
        { shape: "arrow", color: c, rx1: 0.08, ry1: 0.92, rx2: 0.08, ry2: 0.04 },
        { shape: "arrow", color: c, rx1: 0.08, ry1: 0.92, rx2: 0.96, ry2: 0.92 },
        { shape: "dashed", color: "#0055ff", rx1: 0.08, ry1: 0.92, rx2: 0.85, ry2: 0.2 }
      ]
    };
  } else if (presetType === "number_line") {
    group = {
      kind: "group", x1: 180, y1: 300, x2: 1100, y2: 420,
      children: [
        { shape: "double_arrow", color: c, rx1: 0, ry1: 0.5, rx2: 1, ry2: 0.5 },
        { shape: "line", color: c, rx1: 0.15, ry1: 0.25, rx2: 0.15, ry2: 0.75 },
        { shape: "line", color: c, rx1: 0.325, ry1: 0.25, rx2: 0.325, ry2: 0.75 },
        { shape: "line", color: "#e60023", rx1: 0.5, ry1: 0.15, rx2: 0.5, ry2: 0.85 },
        { shape: "line", color: c, rx1: 0.675, ry1: 0.25, rx2: 0.675, ry2: 0.75 },
        { shape: "line", color: c, rx1: 0.85, ry1: 0.25, rx2: 0.85, ry2: 0.75 }
      ]
    };
  } else if (presetType === "venn2") {
    group = {
      kind: "group", x1: 300, y1: 140, x2: 980, y2: 580,
      children: [
        { shape: "circle", color: "#0055ff", rx1: 0.0, ry1: 0.05, rx2: 0.62, ry2: 0.95 },
        { shape: "circle", color: "#e60023", rx1: 0.38, ry1: 0.05, rx2: 1.0, ry2: 0.95 }
      ]
    };
  } else if (presetType === "venn3") {
    group = {
      kind: "group", x1: 340, y1: 90, x2: 940, y2: 630,
      children: [
        { shape: "circle", color: "#0055ff", rx1: 0.22, ry1: 0.0, rx2: 0.78, ry2: 0.58 },
        { shape: "circle", color: "#e60023", rx1: 0.04, ry1: 0.36, rx2: 0.60, ry2: 0.94 },
        { shape: "circle", color: "#00a843", rx1: 0.40, ry1: 0.36, rx2: 0.96, ry2: 0.94 }
      ]
    };
  } else if (presetType === "table2") {
    group = {
      kind: "group", x1: 220, y1: 100, x2: 1060, y2: 620,
      children: [
        { shape: "rect", color: c, rx1: 0, ry1: 0, rx2: 1, ry2: 1 },
        { shape: "line", color: c, rx1: 0.5, ry1: 0, rx2: 0.5, ry2: 1 },
        { shape: "line", color: c, rx1: 0, ry1: 0.22, rx2: 1, ry2: 0.22 },
        { shape: "line", color: c, rx1: 0, ry1: 0.48, rx2: 1, ry2: 0.48 },
        { shape: "line", color: c, rx1: 0, ry1: 0.74, rx2: 1, ry2: 0.74 }
      ]
    };
  } else if (presetType === "table3") {
    group = {
      kind: "group", x1: 180, y1: 100, x2: 1100, y2: 620,
      children: [
        { shape: "rect", color: c, rx1: 0, ry1: 0, rx2: 1, ry2: 1 },
        { shape: "line", color: c, rx1: 0.33, ry1: 0, rx2: 0.33, ry2: 1 },
        { shape: "line", color: c, rx1: 0.66, ry1: 0, rx2: 0.66, ry2: 1 },
        { shape: "line", color: c, rx1: 0, ry1: 0.24, rx2: 1, ry2: 0.24 },
        { shape: "line", color: c, rx1: 0, ry1: 0.62, rx2: 1, ry2: 0.62 }
      ]
    };
  } else if (presetType === "geo_all") {
    group = {
      kind: "group", x1: 180, y1: 150, x2: 1100, y2: 570,
      children: [
        { shape: "triangle", color: "#00a843", rx1: 0, ry1: 0.1, rx2: 0.3, ry2: 0.9 },
        { shape: "circle", color: "#0055ff", rx1: 0.35, ry1: 0.1, rx2: 0.65, ry2: 0.9 },
        { shape: "cube", color: "#e60023", rx1: 0.7, ry1: 0.1, rx2: 1.0, ry2: 0.9 }
      ]
    };
  } else if (presetType === "pythagoras") {
    group = {
      kind: "group", x1: 360, y1: 120, x2: 920, y2: 600,
      children: [
        { shape: "right_triangle", color: c, rx1: 0.1, ry1: 0.1, rx2: 0.9, ry2: 0.9 }
      ]
    };
  } else if (presetType === "circle_parts") {
    group = {
      kind: "group", x1: 400, y1: 120, x2: 880, y2: 600,
      children: [
        { shape: "circle", color: "#0055ff", rx1: 0, ry1: 0, rx2: 1, ry2: 1 },
        { shape: "line", color: "#e60023", rx1: 0, ry1: 0.5, rx2: 1, ry2: 0.5 },
        { shape: "dashed", color: "#00a843", rx1: 0.5, ry1: 0.5, rx2: 0.85, ry2: 0.15 }
      ]
    };
  } else if (presetType === "ray_concave") {
    group = {
      kind: "group", x1: 200, y1: 120, x2: 1080, y2: 600,
      children: [
        { shape: "line", color: c, rx1: 0, ry1: 0.5, rx2: 0.9, ry2: 0.5 },
        { shape: "parabola", color: "#0055ff", rx1: 0.82, ry1: 0.05, rx2: 0.95, ry2: 0.95 },
        { shape: "arrow", color: "#e60023", rx1: 0.1, ry1: 0.25, rx2: 0.88, ry2: 0.25 },
        { shape: "arrow", color: "#e60023", rx1: 0.88, ry1: 0.25, rx2: 0.45, ry2: 0.5 }
      ]
    };
  } else if (presetType === "circuit") {
    group = {
      kind: "group", x1: 260, y1: 130, x2: 1020, y2: 590,
      children: [
        { shape: "rect", color: c, rx1: 0.1, ry1: 0.15, rx2: 0.9, ry2: 0.85 },
        { shape: "circle", color: "#eab308", rx1: 0.42, ry1: 0.03, rx2: 0.58, ry2: 0.27 },
        { shape: "line", color: "#e60023", rx1: 0.45, ry1: 0.75, rx2: 0.45, ry2: 0.95 },
        { shape: "line", color: "#0055ff", rx1: 0.55, ry1: 0.8, rx2: 0.55, ry2: 0.9 }
      ]
    };
  } else if (presetType === "pulley") {
    group = {
      kind: "group", x1: 420, y1: 90, x2: 860, y2: 630,
      children: [
        { shape: "line", color: c, rx1: 0.2, ry1: 0.05, rx2: 0.8, ry2: 0.05 },
        { shape: "line", color: c, rx1: 0.5, ry1: 0.05, rx2: 0.5, ry2: 0.24 },
        { shape: "circle", color: "#0055ff", rx1: 0.35, ry1: 0.16, rx2: 0.65, ry2: 0.42 },
        { shape: "line", color: c, rx1: 0.36, ry1: 0.29, rx2: 0.36, ry2: 0.72 },
        { shape: "line", color: c, rx1: 0.64, ry1: 0.29, rx2: 0.64, ry2: 0.82 },
        { shape: "square", color: "#e60023", rx1: 0.24, ry1: 0.72, rx2: 0.48, ry2: 0.88 },
        { shape: "square", color: "#00a843", rx1: 0.52, ry1: 0.82, rx2: 0.76, ry2: 0.98 }
      ]
    };
  } else if (presetType === "atom") {
    group = {
      kind: "group", x1: 380, y1: 100, x2: 900, y2: 620,
      children: [
        { shape: "circle", color: "#e60023", rx1: 0.44, ry1: 0.44, rx2: 0.56, ry2: 0.56 },
        { shape: "oval", color: "#0055ff", rx1: 0.05, ry1: 0.32, rx2: 0.95, ry2: 0.68 },
        { shape: "oval", color: "#00a843", rx1: 0.32, ry1: 0.05, rx2: 0.68, ry2: 0.95 }
      ]
    };
  } else if (presetType === "dna") {
    group = {
      kind: "group", x1: 220, y1: 200, x2: 1060, y2: 520,
      children: [
        { shape: "wave", color: "#0055ff", rx1: 0, ry1: 0.1, rx2: 1, ry2: 0.8 },
        { shape: "wave", color: "#e60023", rx1: 0, ry1: 0.25, rx2: 1, ry2: 0.95 }
      ]
    };
  } else if (presetType === "benzene") {
    group = {
      kind: "group", x1: 420, y1: 140, x2: 860, y2: 580,
      children: [
        { shape: "hexagon", color: c, rx1: 0.05, ry1: 0.05, rx2: 0.95, ry2: 0.95 },
        { shape: "circle", color: "#0055ff", rx1: 0.24, ry1: 0.24, rx2: 0.76, ry2: 0.76 }
      ]
    };
  } else if (presetType === "flowchart") {
    group = {
      kind: "group", x1: 420, y1: 70, x2: 860, y2: 650,
      children: [
        { shape: "round_rect", color: "#0055ff", rx1: 0.1, ry1: 0.0, rx2: 0.9, ry2: 0.22 },
        { shape: "arrow", color: c, rx1: 0.5, ry1: 0.22, rx2: 0.5, ry2: 0.38 },
        { shape: "diamond", color: "#e60023", rx1: 0.15, ry1: 0.38, rx2: 0.85, ry2: 0.64 },
        { shape: "arrow", color: c, rx1: 0.5, ry1: 0.64, rx2: 0.5, ry2: 0.78 },
        { shape: "rect", color: "#00a843", rx1: 0.1, ry1: 0.78, rx2: 0.9, ry2: 1.0 }
      ]
    };
  } else if (presetType === "mindmap") {
    group = {
      kind: "group", x1: 240, y1: 100, x2: 1040, y2: 620,
      children: [
        { shape: "circle", color: c, rx1: 0.38, ry1: 0.34, rx2: 0.62, ry2: 0.66 },
        { shape: "arrow", color: "#0055ff", rx1: 0.38, ry1: 0.42, rx2: 0.18, ry2: 0.2 },
        { shape: "arrow", color: "#e60023", rx1: 0.62, ry1: 0.42, rx2: 0.82, ry2: 0.2 },
        { shape: "arrow", color: "#00a843", rx1: 0.38, ry1: 0.58, rx2: 0.18, ry2: 0.8 },
        { shape: "arrow", color: "#eab308", rx1: 0.62, ry1: 0.58, rx2: 0.82, ry2: 0.8 },
        { shape: "round_rect", color: "#0055ff", rx1: 0.0, ry1: 0.05, rx2: 0.24, ry2: 0.24 },
        { shape: "round_rect", color: "#e60023", rx1: 0.76, ry1: 0.05, rx2: 1.0, ry2: 0.24 },
        { shape: "round_rect", color: "#00a843", rx1: 0.0, ry1: 0.76, rx2: 0.24, ry2: 0.95 },
        { shape: "round_rect", color: "#eab308", rx1: 0.76, ry1: 0.76, rx2: 1.0, ry2: 0.95 }
      ]
    };
  }

  if (group) {
    items.push(group);
    selectedItemIdx = items.length - 1;
    updateDeleteBtnVisibility();
    redrawSmartBoard();
    syncBoardStateToStudents();
  }
}

function redrawSmartBoard() {
  renderBoardItemsOnCanvas(document.getElementById("whiteboard"), boardBg, boardPages[currentPageIdx], selectedItemIdx);
}

function renderSingleShapePrimitive(ctx, shape, color, x1, y1, x2, y2) {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const w = Math.max(4, maxX - minX);
  const h = Math.max(4, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  ctx.save();
  ctx.globalAlpha = 1.0;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([]);

  ctx.beginPath();
  if (shape === "line") {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  } else if (shape === "dashed") {
    ctx.setLineDash([12, 10]);
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  } else if (shape === "arrow" || shape === "double_arrow") {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = 18;
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
    if (shape === "double_arrow") {
      const rev = angle + Math.PI;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - head * Math.cos(rev - Math.PI / 6), y1 - head * Math.sin(rev - Math.PI / 6));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - head * Math.cos(rev + Math.PI / 6), y1 - head * Math.sin(rev + Math.PI / 6));
    }
  } else if (shape === "curved_arrow") {
    const ctrlX = cx;
    const ctrlY = Math.min(y1, y2) - Math.max(40, h * 0.4);
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(ctrlX, ctrlY, x2, y2);
    const angle = Math.atan2(y2 - ctrlY, x2 - ctrlX);
    const head = 18;
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
  } else if (shape === "rect") {
    ctx.strokeRect(minX, minY, w, h);
  } else if (shape === "round_rect") {
    const r = Math.min(22, w * 0.2, h * 0.2);
    ctx.moveTo(minX + r, minY);
    ctx.arcTo(maxX, minY, maxX, maxY, r);
    ctx.arcTo(maxX, maxY, minX, maxY, r);
    ctx.arcTo(minX, maxY, minX, minY, r);
    ctx.arcTo(minX, minY, maxX, minY, r);
    ctx.closePath();
  } else if (shape === "square") {
    const s = Math.max(w, h);
    ctx.strokeRect(minX, minY, s, s);
  } else if (shape === "circle") {
    const r = Math.min(w, h) / 2;
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  } else if (shape === "oval") {
    ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === "semicircle") {
    ctx.arc(cx, maxY, w / 2, Math.PI, 0);
    ctx.closePath();
  } else if (shape === "triangle") {
    ctx.moveTo(cx, minY);
    ctx.lineTo(maxX, maxY);
    ctx.lineTo(minX, maxY);
    ctx.closePath();
  } else if (shape === "right_triangle") {
    ctx.moveTo(minX, minY);
    ctx.lineTo(minX, maxY);
    ctx.lineTo(maxX, maxY);
    ctx.closePath();
    const sq = Math.min(22, w * 0.2, h * 0.2);
    ctx.moveTo(minX, maxY - sq);
    ctx.lineTo(minX + sq, maxY - sq);
    ctx.lineTo(minX + sq, maxY);
  } else if (shape === "diamond") {
    ctx.moveTo(cx, minY);
    ctx.lineTo(maxX, cy);
    ctx.lineTo(cx, maxY);
    ctx.lineTo(minX, cy);
    ctx.closePath();
  } else if (shape === "parallelogram") {
    const off = w * 0.22;
    ctx.moveTo(minX + off, minY);
    ctx.lineTo(maxX, minY);
    ctx.lineTo(maxX - off, maxY);
    ctx.lineTo(minX, maxY);
    ctx.closePath();
  } else if (shape === "trapezium") {
    const off = w * 0.2;
    ctx.moveTo(minX + off, minY);
    ctx.lineTo(maxX - off, minY);
    ctx.lineTo(maxX, maxY);
    ctx.lineTo(minX, maxY);
    ctx.closePath();
  } else if (["pentagon", "hexagon", "heptagon", "octagon"].includes(shape)) {
    const sides = shape === "pentagon" ? 5 : (shape === "hexagon" ? 6 : (shape === "heptagon" ? 7 : 8));
    for (let i = 0; i < sides; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
      const px = cx + (w / 2) * Math.cos(ang);
      const py = cy + (h / 2) * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === "star") {
    for (let i = 0; i < 10; i++) {
      const rScale = i % 2 === 0 ? 1 : 0.42;
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = cx + (w / 2) * rScale * Math.cos(ang);
      const py = cy + (h / 2) * rScale * Math.sin(ang);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === "heart") {
    const topCurveH = h * 0.3;
    ctx.moveTo(cx, minY + topCurveH);
    ctx.bezierCurveTo(cx, minY, minX, minY, minX, minY + topCurveH);
    ctx.bezierCurveTo(minX, minY + (h + topCurveH) / 2, cx, minY + (h + topCurveH) / 1.4, cx, maxY);
    ctx.bezierCurveTo(cx, minY + (h + topCurveH) / 1.4, maxX, minY + (h + topCurveH) / 2, maxX, minY + topCurveH);
    ctx.bezierCurveTo(maxX, minY, cx, minY, cx, minY + topCurveH);
  } else if (shape === "cross") {
    const t = Math.min(w, h) * 0.3;
    ctx.moveTo(cx - t / 2, minY); ctx.lineTo(cx + t / 2, minY);
    ctx.lineTo(cx + t / 2, cy - t / 2); ctx.lineTo(maxX, cy - t / 2);
    ctx.lineTo(maxX, cy + t / 2); ctx.lineTo(cx + t / 2, cy + t / 2);
    ctx.lineTo(cx + t / 2, maxY); ctx.lineTo(cx - t / 2, maxY);
    ctx.lineTo(cx - t / 2, cy + t / 2); ctx.lineTo(minX, cy + t / 2);
    ctx.lineTo(minX, cy - t / 2); ctx.lineTo(cx - t / 2, cy - t / 2);
    ctx.closePath();
  } else if (shape === "cube") {
    const dx = w * 0.25, dy = h * 0.25;
    ctx.strokeRect(minX, minY + dy, w - dx, h - dy);
    ctx.strokeRect(minX + dx, minY, w - dx, h - dy);
    ctx.moveTo(minX, minY + dy); ctx.lineTo(minX + dx, minY);
    ctx.moveTo(maxX - dx, minY + dy); ctx.lineTo(maxX, minY);
    ctx.moveTo(minX, maxY); ctx.lineTo(minX + dx, maxY - dy);
    ctx.moveTo(maxX - dx, maxY); ctx.lineTo(maxX, maxY - dy);
  } else if (shape === "cylinder") {
    const ry = Math.min(28, h * 0.16);
    ctx.ellipse(cx, minY + ry, w / 2, ry, 0, 0, Math.PI * 2);
    ctx.moveTo(minX, minY + ry); ctx.lineTo(minX, maxY - ry);
    ctx.moveTo(maxX, minY + ry); ctx.lineTo(maxX, maxY - ry);
    ctx.moveTo(maxX, maxY - ry);
    ctx.ellipse(cx, maxY - ry, w / 2, ry, 0, 0, Math.PI);
  } else if (shape === "cone") {
    const ry = Math.min(28, h * 0.16);
    ctx.moveTo(cx, minY); ctx.lineTo(minX, maxY - ry);
    ctx.moveTo(cx, minY); ctx.lineTo(maxX, maxY - ry);
    ctx.ellipse(cx, maxY - ry, w / 2, ry, 0, 0, Math.PI * 2);
  } else if (shape === "sphere") {
    const r = Math.min(w, h) / 2;
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.moveTo(cx + r, cy);
    ctx.ellipse(cx, cy, r, r * 0.3, 0, 0, Math.PI * 2);
  } else if (shape === "pyramid") {
    ctx.moveTo(cx, minY); ctx.lineTo(minX, maxY - h * 0.15);
    ctx.lineTo(cx, maxY); ctx.lineTo(maxX, maxY - h * 0.15);
    ctx.closePath();
    ctx.moveTo(cx, minY); ctx.lineTo(cx, maxY);
  } else if (shape === "parabola") {
    ctx.moveTo(minX, minY);
    ctx.quadraticCurveTo(cx, maxY * 2 - minY, maxX, minY);
  } else if (shape === "wave") {
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = minX + t * w;
      const py = cy - Math.sin(t * Math.PI * 4) * (h / 2);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function renderBoardItemsOnCanvas(canvas, bgType, items, activeSelectIdx) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;

  ctx.globalAlpha = 1.0;
  ctx.fillStyle = bgType === "black" ? "#111111" : "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (bgType === "grid") {
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  } else if (bgType === "ruled") {
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1.5;
    for (let y = 60; y <= h; y += 52) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  } else if (bgType === "dots") {
    ctx.fillStyle = "#94a3b8";
    for (let x = 36; x < w; x += 42) {
      for (let y = 36; y < h; y += 42) {
        ctx.fillRect(x, y, 3, 3);
      }
    }
  }

  (items || []).forEach((item, idx) => {
    if (item.kind === "image" && item.src) {
      let imgObj = loadedBoardImageCache[item.src];
      if (!imgObj) {
        imgObj = new Image();
        imgObj.onload = () => {
          loadedBoardImageCache[item.src] = imgObj;
          if (isTeacher) redrawSmartBoard();
          else renderBoardItemsOnCanvas(canvas, bgType, items, -1);
        };
        imgObj.src = item.src;
      } else if (imgObj.complete) {
        const b = getItemBounds(item);
        ctx.drawImage(imgObj, b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
      }
    } else if (item.kind === "stroke" && item.points.length > 0) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (item.mode === "highlighter") {
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 26;
      } else if (item.mode === "eraser") {
        ctx.globalAlpha = 1.0;
        ctx.lineWidth = 32;
      } else {
        ctx.globalAlpha = 1.0;
        ctx.lineWidth = 5;
      }
      ctx.strokeStyle = item.color;
      ctx.beginPath();
      ctx.moveTo(item.points[0].x, item.points[0].y);
      for (let i = 1; i < item.points.length; i++) {
        ctx.lineTo(item.points[i].x, item.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    } else if (item.kind === "shape") {
      renderSingleShapePrimitive(ctx, item.shape, item.color, item.x1, item.y1, item.x2, item.y2);
    } else if (item.kind === "group") {
      const gx1 = item.x1, gy1 = item.y1;
      const gw = item.x2 - item.x1, gh = item.y2 - item.y1;
      (item.children || []).forEach(ch => {
        renderSingleShapePrimitive(
          ctx,
          ch.shape,
          ch.color,
          gx1 + ch.rx1 * gw,
          gy1 + ch.ry1 * gh,
          gx1 + ch.rx2 * gw,
          gy1 + ch.ry2 * gh
        );
      });
    }

    if (idx === activeSelectIdx && (item.kind === "shape" || item.kind === "group" || item.kind === "image")) {
      ctx.save();
      if (!LINE_LIKE_SHAPES.includes(item.shape)) {
        const b = getItemBounds(item);
        if (b) {
          ctx.strokeStyle = "#0066ff";
          ctx.lineWidth = 2.5;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
          ctx.setLineDash([]);
        }
      }
      const handles = getHandlesForItem(item);
      handles.forEach(h => {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#0066ff";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(h.x, h.y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  });
}

function flashLaserDot(canvas, x, y) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.fillStyle = "#ff1e1e";
  ctx.shadowColor = "#ff1e1e";
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(x, y, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  setTimeout(() => {
    if (isTeacher) redrawSmartBoard();
  }, 550);
}

// Polls & Top-X Speed Leaderboard
function launchPoll() {
  const q = document.getElementById("poll-q").value.trim();
  const opts = [
    document.getElementById("poll-a").value.trim(),
    document.getElementById("poll-b").value.trim(),
    document.getElementById("poll-c").value.trim(),
    document.getElementById("poll-d").value.trim()
  ];
  let sec = parseInt(document.getElementById("poll-sec").value, 10) || 15;

  if (!q || opts.some(o => !o)) {
    alert("Please enter the question and all 4 options.");
    return;
  }

  currentPoll = { q, opts, correct: pollCorrectVal, sec };
  pollAnswers = [];
  closeModal("poll-modal");

  broadcastToStudents({ type: "POLL_START", poll: currentPoll });
  renderStudentPoll(currentPoll);
}

function renderStudentPoll(poll) {
  currentPoll = poll;
  pollStartTime = performance.now();
  let sec = poll.sec || 15;

  const boxId = isTeacher ? "teacher-poll-box" : "student-poll-box";
  const lbId = isTeacher ? "teacher-leaderboard-box" : "student-leaderboard-box";
  const qId = isTeacher ? "t-poll-question" : "s-poll-question";
  const tId = isTeacher ? "t-poll-timer" : "s-poll-timer";
  const optId = isTeacher ? "t-poll-options" : "s-poll-options";

  document.getElementById(boxId).classList.remove("hidden");
  document.getElementById(lbId).classList.add("hidden");
  document.getElementById(qId).textContent = poll.q;

  const optBox = document.getElementById(optId);
  optBox.innerHTML = "";
  poll.opts.forEach((text, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = text;
    btn.addEventListener("click", () => submitPollAnswer(idx, optId));
    optBox.appendChild(btn);
  });

  const timerEl = document.getElementById(tId);
  timerEl.textContent = `${sec}s`;
  const timer = setInterval(() => {
    sec--;
    timerEl.textContent = `${sec}s`;
    if (sec <= 0) {
      clearInterval(timer);
      if (isTeacher) {
        pollAnswers.sort((a, b) => a.time - b.time);
        const topResults = pollAnswers.slice(0, 5);
        broadcastToStudents({ type: "POLL_END", results: topResults });
        renderLeaderboardFromHost(topResults);
      }
    }
  }, 1000);
}

function submitPollAnswer(idx, optId) {
  const elapsed = parseFloat(((performance.now() - pollStartTime) / 1000).toFixed(2));
  if (isTeacher) {
    if (idx === currentPoll.correct) pollAnswers.push({ name: currentUser.name, time: elapsed });
  } else if (window.teacherConn) {
    window.teacherConn.send({ type: "POLL_ANSWER", name: currentUser.name, idx, time: elapsed });
  }
  document.getElementById(optId).innerHTML = `<p class="hint">Submitted in ${elapsed}s.</p>`;
}

function renderLeaderboardFromHost(results) {
  const boxId = isTeacher ? "teacher-poll-box" : "student-poll-box";
  const lbId = isTeacher ? "teacher-leaderboard-box" : "student-leaderboard-box";
  const listId = isTeacher ? "t-leaderboard-list" : "s-leaderboard-list";

  document.getElementById(boxId).classList.add("hidden");
  document.getElementById(lbId).classList.remove("hidden");
  const list = document.getElementById(listId);
  list.innerHTML = results && results.length
    ? results.map(r => `<li><strong>${r.name}</strong> — ${r.time}s</li>`).join("")
    : "<li>No correct answers recorded.</li>";
}

function appendChatMessage(sender, text, isSystem) {
  const targetId = isTeacher ? "t-chat-messages" : "s-chat-messages";
  const box = document.getElementById(targetId);
  if (!box) return;
  if (isSystem) {
    box.innerHTML += `<div class="chat-msg" style="color:var(--muted);"><em>${text}</em></div>`;
  } else {
    box.innerHTML += `<div class="chat-msg"><strong>${sender}:</strong> ${text}</div>`;
  }
  box.scrollTop = box.scrollHeight;
}

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

// =========================================================================
// CUSTOM YOUTUBE PLAYER
// =========================================================================
function setupCustomYouTubePlayer() {
  const container = document.getElementById("yt-player-container");
  const recVid = document.getElementById("yt-recorded-video");
  const centerPlayBtn = document.getElementById("yt-center-play-btn");
  const miniPlayBtn = document.getElementById("yt-mini-play-btn");
  const timelineWrap = document.getElementById("yt-timeline-wrap");
  const timelineFill = document.getElementById("yt-timeline-fill");
  const timelineThumb = document.getElementById("yt-timeline-thumb");
  const timeDisplay = document.getElementById("yt-time-display");

  const hud = document.getElementById("yt-gesture-hud");
  const speedPill = document.getElementById("yt-speed-pill");
  const fsBtn = document.getElementById("yt-fs-btn");
  const gearBtn = document.getElementById("yt-playback-gear-btn");
  const sheet = document.getElementById("yt-settings-backdrop") || document.getElementById("yt-settings-sheet");
  const closeSheetBtn = document.getElementById("yt-close-sheet-btn");

  let brightness = 1.0;
  let volumeLevel = 1.0;
  let startY = 0;
  let startX = 0;
  let isSwiping = false;
  let holdTimer = null;
  let is2xActive = false;
  let hudTimeout = null;
  let lastTapTime = 0;
  let boostOn = false;
  let audioCtx = null;
  let gainNode = null;
  let isScrubbingTimeline = false;

  function getSafeDuration() {
    if (isFinite(recVid.duration) && recVid.duration > 0) return recVid.duration;
    if (window.activeRecordedObj && window.activeRecordedObj.duration > 0) return window.activeRecordedObj.duration;
    return 0;
  }

  function showHud(text) {
    hud.textContent = text;
    hud.classList.remove("hidden");
    clearTimeout(hudTimeout);
    hudTimeout = setTimeout(() => hud.classList.add("hidden"), 950);
  }

  function syncPlayIcons() {
    const paused = recVid.paused;
    const svgMarkup = paused
      ? `<polygon points="6 4 20 12 6 20 6 4"/>`
      : `<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>`;
    document.getElementById("yt-center-play-icon").innerHTML = svgMarkup;
    document.getElementById("yt-mini-play-icon").innerHTML = svgMarkup;
  }

  function toggleRecordedPlay() {
    if (watchingLiveMode) return;
    if (recVid.paused) recVid.play().catch(() => {});
    else recVid.pause();
    syncPlayIcons();
  }

  centerPlayBtn.addEventListener("click", toggleRecordedPlay);
  miniPlayBtn.addEventListener("click", toggleRecordedPlay);
  recVid.addEventListener("play", syncPlayIcons);
  recVid.addEventListener("pause", syncPlayIcons);

  recVid.addEventListener("timeupdate", () => {
    if (watchingLiveMode || isScrubbingTimeline) return;
    const dur = getSafeDuration();
    if (!dur) return;
    const pct = Math.min(100, Math.max(0, (recVid.currentTime / dur) * 100));
    timelineFill.style.width = `${pct}%`;
    timelineThumb.style.left = `${pct}%`;
    timeDisplay.textContent = `${formatTime(recVid.currentTime)} / ${formatTime(dur)}`;
  });

  function scrubToClientX(clientX) {
    if (watchingLiveMode) return;
    const dur = getSafeDuration();
    if (!dur) return;
    const rect = timelineWrap.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const targetTime = ratio * dur;
    recVid.currentTime = targetTime;
    const pct = ratio * 100;
    timelineFill.style.width = `${pct}%`;
    timelineThumb.style.left = `${pct}%`;
    timeDisplay.textContent = `${formatTime(targetTime)} / ${formatTime(dur)}`;
  }

  timelineWrap.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (watchingLiveMode) return;
    isScrubbingTimeline = true;
    timelineWrap.setPointerCapture(e.pointerId);
    scrubToClientX(e.clientX);
  });

  timelineWrap.addEventListener("pointermove", (e) => {
    if (!isScrubbingTimeline) return;
    e.stopPropagation();
    scrubToClientX(e.clientX);
  });

  timelineWrap.addEventListener("pointerup", (e) => {
    if (!isScrubbingTimeline) return;
    e.stopPropagation();
    isScrubbingTimeline = false;
  });

  gearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sheet.classList.toggle("hidden");
  });
  closeSheetBtn.addEventListener("click", () => sheet.classList.add("hidden"));

  document.getElementById("yt-aspect-btn").addEventListener("click", () => {
    sheet.classList.add("hidden");
    openCustomPicker(
      "Select Video Aspect Ratio",
      "Works in 16:9, 9:16, or any rotation angle:",
      [
        { value: "16:9", label: "16:9 Wide Landscape" },
        { value: "9:16", label: "9:16 Vertical Mobile" },
        { value: "auto", label: "Auto Fit Any Angle" }
      ],
      currentAspectVal,
      (val, label) => {
        currentAspectVal = val;
        container.classList.remove("ratio-9-16", "ratio-auto");
        if (val === "9:16") container.classList.add("ratio-9-16");
        if (val === "auto") container.classList.add("ratio-auto");
        document.getElementById("yt-aspect-btn").textContent = `${val} ▾`;
        showHud(`Ratio: ${label}`);
      }
    );
  });

  document.getElementById("yt-speed-btn").addEventListener("click", () => {
    sheet.classList.add("hidden");
    openCustomPicker(
      "Playback Speed",
      "Choose playback speed:",
      [
        { value: 0.25, label: "0.25x" },
        { value: 0.5, label: "0.5x" },
        { value: 0.75, label: "0.75x" },
        { value: 1, label: "1x Normal" },
        { value: 1.25, label: "1.25x" },
        { value: 1.5, label: "1.5x" },
        { value: 1.75, label: "1.75x" },
        { value: 2, label: "2x" }
      ],
      baseSpeed,
      (val, label) => {
        baseSpeed = parseFloat(val);
        recVid.playbackRate = baseSpeed;
        document.getElementById("yt-speed-btn").textContent = `${label} ▾`;
        showHud(`Speed: ${label}`);
      }
    );
  });

  document.getElementById("yt-quality-btn").addEventListener("click", () => {
    const recVidEl = document.getElementById("yt-recorded-video");
    const realH = recVidEl ? recVidEl.videoHeight || 0 : 0;
    const realLabel = realH >= 1000 ? "1080p" : (realH >= 700 ? "720p" : (realH >= 460 ? "480p" : (realH > 0 ? realH + "p" : "Auto")));
    openCustomPicker(
      "Video Quality (Source)",
      "Note: Multi-quality transcoding requires a cloud server. Showing actual uploaded video resolution:",
      [
        { value: realLabel, label: realLabel + " (Original Source)" },
        { value: "saver", label: "Data Saver (Reduced Preload)" }
      ],
      currentQualityVal,
      (val, label) => {
        currentQualityVal = val;
        if (recVidEl) recVidEl.preload = val === "saver" ? "none" : "metadata";
        document.getElementById("yt-quality-btn").textContent = label + " ▾";
        showHud("Quality: " + label);
      }
    );
    return;
    sheet.classList.add("hidden");
    openCustomPicker(
      "Video Quality",
      "Select streaming resolution:",
      [
        { value: "Auto", label: "Auto" },
        { value: "1080p", label: "1080p HD" },
        { value: "720p", label: "720p" },
        { value: "480p", label: "480p" },
        { value: "360p", label: "360p" }
      ],
      currentQualityVal,
      (val, label) => {
        currentQualityVal = val;
        document.getElementById("yt-quality-btn").textContent = `${label} ▾`;
        showHud(`Quality: ${label}`);
      }
    );
  });

  const loopBtn = document.getElementById("yt-loop-toggle");
  loopBtn.addEventListener("click", () => {
    recVid.loop = !recVid.loop;
    loopBtn.textContent = recVid.loop ? "On" : "Off";
  });

  const boostBtn = document.getElementById("yt-boost-toggle");
  boostBtn.addEventListener("click", () => {
    boostOn = !boostOn;
    boostBtn.textContent = boostOn ? "On" : "Off";
    try {
      if (!audioCtx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaElementSource(recVid);
        gainNode = audioCtx.createGain();
        src.connect(gainNode);
        gainNode.connect(audioCtx.destination);
      }
      gainNode.gain.value = boostOn ? 1.65 : 1.0;
    } catch (_) {}
  });

  document.getElementById("yt-lock-screen-btn").addEventListener("click", () => {
    sheet.classList.add("hidden");
    document.getElementById("yt-lock-overlay").classList.remove("hidden");
  });
  document.getElementById("yt-unlock-btn").addEventListener("click", () => {
    document.getElementById("yt-lock-overlay").classList.add("hidden");
  });

  function getActiveMedia() {
    if (!watchingLiveMode) return recVid;
    return studentViewMode === "cam"
      ? document.getElementById("yt-teacher-full-video")
      : document.getElementById("student-board-canvas");
  }

  container.addEventListener("pointerdown", (e) => {
    showPlayerControlsTemp();
    if (e.target.closest(".yt-player-chrome") || e.target.closest(".yt-settings-sheet") || e.target.closest(".yt-center-play") || e.target.closest(".yt-lock-overlay")) return;
    if (!gestureEnabled) return;

    const now = Date.now();
    const rect = container.getBoundingClientRect();
    const isLeftSide = (e.clientX - rect.left) < (rect.width / 2);

    if (!watchingLiveMode && now - lastTapTime < 280) {
      const dur = getSafeDuration();
      if (isLeftSide) {
        recVid.currentTime = Math.max(0, recVid.currentTime - 10);
        showHud("-10s Rewind");
      } else {
        recVid.currentTime = dur ? Math.min(dur, recVid.currentTime + 10) : recVid.currentTime + 10;
        showHud("+10s Forward");
      }
      lastTapTime = 0;
      return;
    }
    lastTapTime = now;

    startX = e.clientX;
    startY = e.clientY;
    isSwiping = false;

    holdTimer = setTimeout(() => {
      if (!isSwiping && gestureEnabled) {
        is2xActive = true;
        if (!watchingLiveMode) { try { recVid.playbackRate = 2.0; } catch (_) {} }
        speedPill.classList.remove("hidden");
      }
    }, 350);
  });

  container.addEventListener("pointermove", (e) => {
    if (!gestureEnabled || startY === 0 || isScrubbingTimeline) return;
    const dy = startY - e.clientY;
    const dx = Math.abs(startX - e.clientX);
    if (Math.abs(dy) > 12 && Math.abs(dy) > dx) {
      isSwiping = true;
      clearTimeout(holdTimer);

      const rect = container.getBoundingClientRect();
      const isLeftSide = (startX - rect.left) < (rect.width / 2);
      const delta = dy / 220;
      const mediaEl = getActiveMedia();

      if (isLeftSide) {
        brightness = Math.min(1.6, Math.max(0.3, brightness + delta));
        if (mediaEl) mediaEl.style.filter = `brightness(${brightness.toFixed(2)})`;
        showHud(`Brightness: ${Math.round(brightness * 100)}%`);
      } else {
        volumeLevel = Math.min(1, Math.max(0, volumeLevel + delta));
        const audioVid = watchingLiveMode ? document.getElementById("student-face-video") : recVid;
        if (audioVid) {
          audioVid.volume = volumeLevel;
          audioVid.muted = volumeLevel === 0;
        }
        showHud(`Volume: ${Math.round(volumeLevel * 100)}%`);
      }
      startY = e.clientY;
    }
  });

  function endTouch() {
    startY = 0;
    clearTimeout(holdTimer);
    if (is2xActive) {
      is2xActive = false;
      if (!watchingLiveMode) { try { recVid.playbackRate = baseSpeed; } catch (_) {} }
      speedPill.classList.add("hidden");
    }
  }

  container.addEventListener("pointerup", endTouch);
  container.addEventListener("pointercancel", endTouch);

  fsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const enteringFull = !container.classList.contains("is-fullscreen");
    container.classList.toggle("is-fullscreen", enteringFull);
    setNativeLandscape(enteringFull && currentAspectVal !== "9:16");
  });
}

function createVideoCardElement(v, allVideos) {
  const card = document.createElement("div");
  card.className = "video-card";
  const thumbHtml = v.thumb
    ? `<img src="${v.thumb}" alt="${v.title}" />`
    : (v.blob ? `<video preload="metadata" src="${URL.createObjectURL(v.blob)}"></video>` : `<img src="logo.svg" style="width:100%;height:100%;object-fit:contain;padding:24px;background:#0a0a0a;" alt="Lecture" />`);

  card.innerHTML = `
    <div class="thumb-box">
      ${thumbHtml}
      ${v.duration ? `<span class="vid-duration-badge">${formatTime(v.duration)}</span>` : ""}
      <div class="play-badge-overlay">
        <div class="play-circle-svg">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
        </div>
      </div>
    </div>
    <div class="video-meta">
      <div class="video-meta-text">
        <h4>${v.title}</h4>
        <span>${v.subject} • Published ${v.date}</span>
      </div>
      ${v.isRemote ? "" : `
        <button type="button" class="btn-delete-vid" title="Delete Lecture" aria-label="Delete Lecture">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        </button>
      `}
    </div>
  `;

  card.querySelector(".thumb-box").addEventListener("click", () => openRecordedVideoInYouTubeView(v, allVideos));
  card.querySelector(".video-meta-text").addEventListener("click", () => openRecordedVideoInYouTubeView(v, allVideos));

  const delBtn = card.querySelector(".btn-delete-vid");
  if (delBtn) {
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      pendingAction = "DELETE_VIDEO";
      pendingDeleteId = v.id;
      openModal("password-modal");
    });
  }

  return card;
}

async function renderVideos(filter) {
  const container = document.getElementById("video-list");
  const localVideos = (await getAllVideosFromDB()).filter(v => !v.isIntro && v.id !== 999999);

  const merged = [...localVideos];
  remoteVideoCatalog.forEach(rem => {
    if (!merged.some(loc => loc.title === rem.title)) {
      merged.push(rem);
    }
  });

  let filtered = filter === "All" ? merged : merged.filter(v => v.subject === filter);
  if (currentSearchQuery) {
    filtered = filtered.filter(v => String(v.title || "").toLowerCase().includes(currentSearchQuery) || String(v.subject || "").toLowerCase().includes(currentSearchQuery));
  }

  if (!filtered.length) {
    container.innerHTML = `<p class="hint">No recorded lectures available yet.</p>`;
    return;
  }

  container.innerHTML = "";
  filtered.forEach(v => {
    container.appendChild(createVideoCardElement(v, merged));
  });
}

(function() {
  const c = document.getElementById("yt-player-container");
  const v = document.getElementById("yt-recorded-video");
  const aBtn = document.getElementById("yt-aspect-btn");
  const fBtn = document.getElementById("yt-fullscreen-btn") || document.querySelector("[id*='fullscreen']");
  const qBtn = document.getElementById("yt-quality-btn");
  const bBtn = document.getElementById("yt-back-home-btn");
  if (aBtn && c) aBtn.onclick = (e) => { e.stopPropagation(); c.classList.toggle("aspect-fill-16-9"); aBtn.textContent = c.classList.contains("aspect-fill-16-9") ? "16:9 Fill ▾" : "16:9 Fit ▾"; };
  if (fBtn && c) fBtn.onclick = async (e) => { e.stopPropagation(); const en = !c.classList.contains("is-fullscreen"); c.classList.toggle("is-fullscreen", en); try { if (en && c.requestFullscreen) await c.requestFullscreen(); else if (!en && document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen(); } catch (_) {} if (typeof setNativeLandscape === "function") setNativeLandscape(en); };
  if (qBtn && v) qBtn.onclick = (e) => { e.stopPropagation(); const h = v.videoHeight || 720; const bl = h >= 1080 ? "1080p" : h >= 720 ? "720p" : h >= 480 ? "480p" : "360p"; if (typeof openCustomPicker === "function") openCustomPicker("Video Quality", "Select mode:", [{ value: "auto", label: "Auto (" + bl + ")" }, { value: "high", label: "High (" + bl + ")" }, { value: "low", label: "Low / Data Saver" }], "auto", (val, lbl) => { qBtn.textContent = lbl + " ▾"; v.preload = val === "low" ? "none" : "auto"; }); };
  window.addEventListener("popstate", () => { if (c && c.classList.contains("is-fullscreen")) { c.classList.remove("is-fullscreen"); if (typeof setNativeLandscape === "function") setNativeLandscape(false); history.pushState(null, "", location.href); return; } const wv = document.getElementById("yt-watch-view"); if (wv && wv.classList.contains("active") && bBtn) { bBtn.click(); history.pushState(null, "", location.href); } });
})();
(function masterInit() {
  const c = document.getElementById("yt-player-container");
  const v = document.getElementById("yt-recorded-video");
  const aBtn = document.getElementById("yt-aspect-btn");
  const fBtn = document.getElementById("yt-fullscreen-btn") || document.querySelector("[id*='fullscreen']");
  const qBtn = document.getElementById("yt-quality-btn");
  const bBtn = document.getElementById("yt-back-home-btn");
  const modes = [
    { cls: "", fill: false, label: "16:9 Fit ▾" },
    { cls: "", fill: true, label: "16:9 Fill ▾" },
    { cls: "ratio-1-1", fill: false, label: "1:1 Square ▾" },
    { cls: "ratio-1-1", fill: true, label: "1:1 Fill ▾" }
  ];
  let idx = 0;
  if (aBtn && c) aBtn.onclick = (e) => { e.stopPropagation(); idx = (idx + 1) % modes.length; const m = modes[idx]; c.classList.remove("ratio-1-1", "ratio-fill"); if (m.cls) c.classList.add(m.cls); if (m.fill) c.classList.add("ratio-fill"); aBtn.textContent = m.label; };
  if (fBtn && c) fBtn.onclick = async (e) => { e.stopPropagation(); const en = !c.classList.contains("is-fullscreen"); c.classList.toggle("is-fullscreen", en); try { if (en && c.requestFullscreen) await c.requestFullscreen(); else if (!en && document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen(); } catch (_) {} if (typeof setNativeLandscape === "function") setNativeLandscape(en); };
  if (qBtn && v) qBtn.onclick = (e) => { e.stopPropagation(); const h = v.videoHeight || 720; const res = h >= 1080 ? "1080p" : h >= 720 ? "720p" : h >= 480 ? "480p" : "360p"; if (typeof openCustomPicker === "function") openCustomPicker("Video Quality", "Select mode:", [{ value: "auto", label: "Auto (" + res + ")" }, { value: "high", label: "High (" + res + ")" }, { value: "480p", label: "Medium (480p)" }, { value: "saver", label: "Data Saver" }], "auto", (val, lbl) => { qBtn.textContent = lbl + " ▾"; v.preload = val === "saver" ? "none" : "auto"; }); };
  const handleBack = () => {
    if (c && c.classList.contains("is-fullscreen")) { c.classList.remove("is-fullscreen"); if (typeof setNativeLandscape === "function") setNativeLandscape(false); return true; }
    const wv = document.getElementById("yt-watch-view");
    if (wv && wv.classList.contains("active") && bBtn) { bBtn.click(); return true; }
    const sv = document.getElementById("settings-view"), pv = document.getElementById("profile-view");
    if ((sv && sv.classList.contains("active")) || (pv && pv.classList.contains("active"))) { if (typeof switchView === "function") switchView("home-view", "nav-home"); if (typeof slideNavIndicator === "function") slideNavIndicator(0); return true; }
    return false;
  };
  document.addEventListener("backbutton", (e) => { if (handleBack()) e.preventDefault(); }, false);
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) { window.Capacitor.Plugins.App.removeAllListeners().catch(() => {}); window.Capacitor.Plugins.App.addListener("backButton", () => { if (!handleBack()) window.Capacitor.Plugins.App.exitApp(); }); }
})();
