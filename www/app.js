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

// Picker Values (Replaces all <select> tags)
let uploadSubjectVal = "Mathematics";
let pollCorrectVal = 0;
let baseSpeed = 1.0;
let currentQualityVal = "720p";

// Smart Board Pro State
let penColor = "#0a0a0a";
let toolMode = "pen";
let boardBg = "white";
let boardPages = [[]];
let redoPages = [[]];
let currentPageIdx = 0;

// Live Stream, Recording & WebRTC Calls
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let recStartTime = 0;
let mainPeer = null;
let catalogPeer = null;
let studentDataConnections = [];
let activeStudentMediaCalls = [];
let hostPairCode = null;
let connectedStudents = [];
let raisedHands = [];

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

// IndexedDB
let db = null;
function initDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open("CEO_VideosDB_v5", 1);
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
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  updateGestureUI(false);

  if (currentUser && currentUser.name && currentUser.roll) {
    enterMainApp();
  }

  bindAllEvents();
  setupDraggableElement(document.getElementById("floating-teacher-cam"), document.getElementById("cam-drag-handle"), ["hide-cam-btn", "toggle-cam-power-btn"]);
  setupDraggableElement(document.getElementById("student-floating-cam"), document.getElementById("student-cam-drag-handle"), ["student-hide-cam-btn"]);
  setupSmartBoard();
  setupCustomYouTubePlayer();
  renderVideos("All");
  renderStudentCamsList();
});

// =========================================================================
// PASSWORD-STYLE CUSTOM OPTION PICKER (NO NATIVE ANDROID DROPDOWNS)
// =========================================================================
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
  document.getElementById("close-custom-picker-btn").addEventListener("click", () => closeModal("custom-picker-modal"));

  // 1. Google Sign-In
  document.getElementById("google-signin-btn").addEventListener("click", openGooglePicker);
  document.getElementById("close-picker-btn").addEventListener("click", () => closeModal("google-picker-modal"));
  document.getElementById("confirm-gmail-btn").addEventListener("click", () => {
    const email = document.getElementById("new-gmail-input").value.trim();
    if (!email || !email.includes("@")) {
      alert("Please enter a valid Google Gmail address.");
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
  document.getElementById("nav-profile").addEventListener("click", () => switchView("profile-view", "nav-profile"));
  document.getElementById("settings-btn").addEventListener("click", () => switchView("settings-view", null));
  document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("ceo_user");
    location.reload();
  });

  // Gesture Video Player Toggle
  document.getElementById("gesture-toggle-row").addEventListener("click", () => {
    gestureEnabled = !gestureEnabled;
    localStorage.setItem("ceo_gesture_enabled", String(gestureEnabled));
    updateGestureUI(true);
  });

  // Change Teacher Password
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

  // Subject Tabs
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
      if (pendingAction === "DELETE_VIDEO" && pendingDeleteId !== null) {
        await deleteVideoFromDB(pendingDeleteId);
        pendingDeleteId = null;
        renderVideos(currentFilter);
      }
    } else {
      document.getElementById("pass-error").classList.remove("hidden");
    }
  });

  // Thumbnail Previews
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

  // Go Live Start Modal
  document.getElementById("cancel-live-title-btn").addEventListener("click", () => closeModal("live-title-modal"));
  document.getElementById("confirm-go-live-btn").addEventListener("click", async () => {
    const titleVal = document.getElementById("custom-live-title-input").value.trim();
    const thumbFile = document.getElementById("live-thumb-input").files[0];
    currentLiveTitle = titleVal || "Sony Mam Live";
    currentLiveThumb = await fileToDataURL(thumbFile);
    closeModal("live-title-modal");
    startTeacherLiveBroadcast(currentLiveTitle, currentLiveThumb);
  });

  // Custom Picker for Upload Subject
  document.getElementById("btn-pick-upload-subject").addEventListener("click", () => {
    openCustomPicker(
      "Select Lecture Subject",
      "Choose category for this video:",
      [
        { value: "Mathematics", label: "Mathematics" },
        { value: "Science", label: "Science" },
        { value: "Live Replay", label: "Live Replay" }
      ],
      uploadSubjectVal,
      (val, label) => {
        uploadSubjectVal = val;
        document.getElementById("upload-subject-label").textContent = label;
      }
    );
  });

  // Upload Video Modal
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
  });

  // End Stream (Yes / No Confirmation)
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

  // Smart Board Swatches & Custom Password-Style Pickers
  document.querySelectorAll(".swatch").forEach(sw => {
    sw.addEventListener("click", () => {
      document.querySelectorAll(".swatch").forEach(s => s.classList.remove("active"));
      sw.classList.add("active");
      penColor = sw.getAttribute("data-color");
      if (toolMode === "eraser") {
        toolMode = "pen";
        document.getElementById("btn-pick-tool").textContent = "Tool: Pen ▾";
      }
    });
  });

  document.getElementById("btn-pick-tool").addEventListener("click", () => {
    openCustomPicker(
      "Select Smart Board Tool",
      "Choose a pen, laser pointer, shape, or eraser:",
      [
        { value: "pen", label: "Pen (Freehand)" },
        { value: "highlighter", label: "Highlighter Marker" },
        { value: "laser", label: "Laser Pointer" },
        { value: "line", label: "Shape: Straight Line" },
        { value: "arrow", label: "Shape: Arrow" },
        { value: "rect", label: "Shape: Rectangle" },
        { value: "circle", label: "Shape: Circle" },
        { value: "triangle", label: "Shape: Triangle" },
        { value: "eraser", label: "Eraser" }
      ],
      toolMode,
      (val, label) => {
        toolMode = val;
        document.getElementById("btn-pick-tool").textContent = `${label.split(" ")[0]} ▾`;
      }
    );
  });

  document.getElementById("btn-pick-bg").addEventListener("click", () => {
    openCustomPicker(
      "Select Board Color",
      "Choose the background color and grid style:",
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
      "Insert Diagram Preset",
      "Add a ready-made math or science diagram:",
      [
        { value: "axis", label: "X-Y Coordinate Axis" },
        { value: "venn", label: "Venn Diagram" },
        { value: "table", label: "2-Column Comparison Table" },
        { value: "geo", label: "Geometry Triangle + Circle" }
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
    updatePageIndicator();
    redrawSmartBoard();
    syncBoardStateToStudents();
  });

  document.getElementById("btn-export-board").addEventListener("click", () => {
    const canvas = document.getElementById("whiteboard");
    const link = document.createElement("a");
    link.download = `SmartBoard_Page_${currentPageIdx + 1}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  });

  document.getElementById("clear-board-btn").addEventListener("click", () => {
    boardPages[currentPageIdx] = [];
    redoPages[currentPageIdx] = [];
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

  // Poll Correct Answer Picker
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
  let liked = false;
  document.getElementById("yt-like-btn").addEventListener("click", () => {
    liked = !liked;
    document.getElementById("yt-like-count").textContent = liked ? "Liked" : "Like";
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

  // 2nd Phone Cam Modal
  document.getElementById("close-pair-modal-btn").addEventListener("click", () => closeModal("cam-pair-modal"));
  document.getElementById("start-remote-cam-btn").addEventListener("click", connectAsSecondPhoneCamera);

  // Poll Modal
  document.getElementById("cancel-poll-btn").addEventListener("click", () => closeModal("poll-modal"));
  document.getElementById("launch-poll-btn").addEventListener("click", launchPoll);

  // Live Chat Forms
  document.getElementById("t-chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = document.getElementById("t-chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    appendChatMessage(currentUser.name, msg, false);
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

  // WhatsApp Support (Hidden Number)
  document.getElementById("contact-wa-row").addEventListener("click", () => {
    window.open("https://wa.me/917491918401", "_blank");
  });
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
}

function switchView(viewId, navId) {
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

// Hardware 16:9 Landscape Rotation Helper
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
// MULTI-SLOT LIVE ROOMS + CROSS-PHONE RECORDED LECTURES SYNC
// =========================================================================
function claimFreeLiveSlot() {
  return new Promise((resolve) => {
    let idx = 0;
    function tryNext() {
      if (idx >= LIVE_SLOTS.length) {
        // Fallback unique slot if all 5 busy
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

// Share local recorded videos with other phones automatically
function startCatalogHostNode() {
  if (typeof Peer === "undefined" || catalogPeer) return;
  catalogPeer = new Peer("ceo-catalog-host", PEER_CONFIG);
  catalogPeer.on("connection", (conn) => {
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
  catalogPeer.on("error", () => {
    // Another device already holds catalog host; students will read from it
    catalogPeer = null;
  });
}

function discoverAllLiveRoomsAndCatalog() {
  if (typeof Peer === "undefined") return;
  discoveredLives = {};
  renderLiveBannersStack();

  const probe = new Peer(PEER_CONFIG);
  probe.on("open", () => {
    // 1. Probe all 5 Live Slots for Multiple Live Streams
    LIVE_SLOTS.forEach(slotId => {
      if (slotId === activeRoomId) return;
      const conn = probe.connect(slotId);
      conn.on("open", () => conn.send({ type: "PING_LIVE" }));
      conn.on("data", (data) => {
        if (data.type === "LIVE_STATUS" && data.live) {
          discoveredLives[slotId] = {
            roomId: slotId,
            title: data.title,
            teacher: data.teacher,
            thumb: data.thumb || null
          };
          renderLiveBannersStack();
        }
      });
    });

    // 2. Fetch Recorded Lectures Catalog from Host Phone
    const catConn = probe.connect("ceo-catalog-host");
    catConn.on("open", () => catConn.send({ type: "GET_CATALOG" }));
    catConn.on("data", (data) => {
      if (data.type === "CATALOG_LIST") {
        remoteVideoCatalog = data.items || [];
        renderVideos(currentFilter);
      }
    });
  });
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

// TEACHER LIVE BROADCAST (CLEAR VOICE + BALANCED VIDEO)
async function startTeacherLiveBroadcast(liveTitle, thumbUrl) {
  isTeacher = true;
  connectedStudents = [];
  raisedHands = [];
  activeStudentMediaCalls = [];
  studentDataConnections = [];
  boardPages = [[]];
  redoPages = [[]];
  currentPageIdx = 0;
  updatePageIndicator();
  redrawSmartBoard();
  renderStudentCamsList();
  renderRaiseHandList();

  enterDistractionFreeView("teacher-live-view");
  document.getElementById("teacher-live-heading").textContent = liveTitle;

  if (navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20, max: 24 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, sampleRate: 48000, channelCount: 1 }
      });
      const tVid = document.getElementById("teacher-video");
      tVid.srcObject = liveStream;
      tVid.muted = true;
      tVid.volume = 0;
      startAutoRecording(liveStream);
    } catch (err) {
      appendChatMessage("System", "Camera/Mic permission required. You can also link a 2nd Phone Cam.", true);
    }
  }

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
            appendChatMessage("System", `${data.name} (${data.roll}) joined the stream.`, true);
          }
          conn.send({ type: "LIVE_STATUS", live: true, title: currentLiveTitle, teacher: currentUser.name, thumb: currentLiveThumb });
          conn.send({ type: "FULL_BOARD_SYNC", bg: boardBg, items: boardPages[currentPageIdx] });
          if (liveStream) {
            const mediaCall = mainPeer.call(data.peerId, liveStream);
            if (mediaCall) activeStudentMediaCalls.push(mediaCall);
          }
        } else if (data.type === "CHAT") {
          appendChatMessage(data.sender, data.text, false);
          broadcastToStudents(data);
        } else if (data.type === "RAISE_HAND") {
          if (!raisedHands.some(h => h.roll === data.roll)) {
            raisedHands.push({ name: data.name, roll: data.roll });
            renderRaiseHandList();
            appendChatMessage("System", `${data.name} raised their hand.`, true);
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

function broadcastToStudents(payload) {
  studentDataConnections.forEach(c => {
    if (c.open) c.send(payload);
  });
}

function syncBoardStateToStudents() {
  broadcastToStudents({
    type: "FULL_BOARD_SYNC",
    bg: boardBg,
    items: boardPages[currentPageIdx]
  });
}

// STUDENT YOUTUBE WATCH PAGE (LIVE MODE)
function joinLiveAsStudent(targetRoomId) {
  isTeacher = false;
  watchingLiveMode = true;
  enterDistractionFreeView("yt-watch-view");

  document.getElementById("yt-live-stage").classList.remove("hidden");
  document.getElementById("yt-recorded-video").classList.add("hidden");
  document.getElementById("yt-center-play-btn").classList.add("hidden");
  document.getElementById("yt-mini-play-btn").classList.add("hidden");
  document.getElementById("yt-time-display").classList.add("hidden");
  document.getElementById("yt-live-badge").classList.remove("hidden");
  document.getElementById("yt-cam-pill-btn").classList.remove("hidden");
  document.getElementById("yt-hand-pill-btn").classList.remove("hidden");
  document.getElementById("yt-bookmark-pill-btn").classList.add("hidden");
  document.getElementById("yt-bookmarks-bar").classList.add("hidden");
  document.getElementById("yt-up-next-section").classList.add("hidden");
  document.getElementById("yt-chat-heading").textContent = "Live chat";

  document.getElementById("yt-timeline-fill").style.width = "100%";
  document.getElementById("yt-timeline-thumb").style.left = "100%";

  document.getElementById("student-floating-cam").classList.remove("hidden");
  document.getElementById("student-show-cam-pill").classList.add("hidden");

  document.getElementById("yt-watch-title").textContent = currentLiveTitle;
  document.getElementById("yt-watch-meta").textContent = "Creative Education Online • Live Stream";

  renderBoardItemsOnCanvas(document.getElementById("student-board-canvas"), "white", []);

  if (typeof Peer === "undefined") {
    appendChatMessage("System", "Internet connection required for live stream.", true);
    return;
  }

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
      if (data.type === "FULL_BOARD_SYNC") {
        renderBoardItemsOnCanvas(document.getElementById("student-board-canvas"), data.bg, data.items);
      }
      if (data.type === "LASER_PING") {
        flashLaserDot(document.getElementById("student-board-canvas"), data.x, data.y);
      }
      if (data.type === "POLL_START") renderStudentPoll(data.poll);
      if (data.type === "POLL_END") renderLeaderboardFromHost(data.results);
      if (data.type === "TOGGLE_MY_CAM") handleStudentCamPermission(data.camOn, targetRoomId);
      if (data.type === "STREAM_ENDED") {
        alert("The teacher has ended this live stream.");
        watchingLiveMode = false;
        setNativeLandscape(false);
        document.getElementById("student-floating-cam").classList.add("hidden");
        delete discoveredLives[targetRoomId];
        renderLiveBannersStack();
        exitDistractionFreeView();
      }
    });
  });

  mainPeer.on("call", (call) => {
    call.answer();
    call.on("stream", (teacherStream) => {
      const faceVid = document.getElementById("student-face-video");
      faceVid.srcObject = teacherStream;
      faceVid.muted = false;
      faceVid.volume = 1.0;
      faceVid.play().catch(() => {});
    });
  });
}

// STUDENT YOUTUBE WATCH PAGE (RECORDED VIDEO MODE - LOCAL OR REMOTE)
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

  // Fix WebM Infinity duration so timeline scrubbing always works
  recVid.addEventListener("loadedmetadata", () => {
    if (recVid.duration === Infinity || isNaN(recVid.duration)) {
      recVid.currentTime = 1e101;
      recVid.ontimeupdate = function() {
        this.ontimeupdate = null;
        recVid.currentTime = 0;
        recVid.play().catch(() => {});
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
    mediaRecorder = new MediaRecorder(stream);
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
    mediaRecorder.start(1000);
  } catch (e) {
    console.warn("Recording skipped:", e);
  }
}

function finalizeEndStreamForTeacher() {
  broadcastToStudents({ type: "STREAM_ENDED" });
  if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  if (liveStream) {
    liveStream.getTracks().forEach(t => t.stop());
    liveStream = null;
  }
  if (activeRoomId) {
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
  activeStudentMediaCalls = [];
  renderStudentCamsList();
  isTeacher = false;
  exitDistractionFreeView();
}

// 2nd Phone Camera Pairing (Fixed with Google STUN + Live Track Replacement)
function openHostCamPairing() {
  document.getElementById("host-pair-section").classList.remove("hidden");
  openModal("cam-pair-modal");
  if (!hostPairCode) hostPairCode = Math.floor(1000 + Math.random() * 9000).toString();
  document.getElementById("host-pair-code").textContent = hostPairCode;

  if (typeof Peer !== "undefined" && !window.camPairPeer) {
    window.camPairPeer = new Peer("ceo-board-" + hostPairCode, PEER_CONFIG);
    window.camPairPeer.on("call", (call) => {
      call.answer();
      call.on("stream", (remoteStream) => {
        liveStream = remoteStream;
        const tVid = document.getElementById("teacher-video");
        tVid.srcObject = remoteStream;
        tVid.muted = true;
        tVid.volume = 0;

        // Replace video & audio tracks for all connected students immediately
        const newVideoTrack = remoteStream.getVideoTracks()[0];
        const newAudioTrack = remoteStream.getAudioTracks()[0];
        activeStudentMediaCalls.forEach(studentCall => {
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

        document.getElementById("cam-source-label").textContent = "2nd Phone Cam";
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
      video: { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20, max: 24 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, sampleRate: 48000, channelCount: 1 }
    });
    const senderPeer = new Peer(PEER_CONFIG);
    senderPeer.on("open", () => {
      const call = senderPeer.call("ceo-board-" + code, camStream);
      if (call) {
        statusEl.textContent = "Connected! Streaming live camera & mic to Smart Board.";
      } else {
        statusEl.textContent = "Could not find Smart Board code. Check code and try again.";
      }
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

// Draggable Floating Camera Helper
function setupDraggableElement(box, handle, ignoreIds) {
  if (!box || !handle) return;
  let offsetX = 0, offsetY = 0, dragging = false;

  handle.addEventListener("pointerdown", (e) => {
    if (ignoreIds && ignoreIds.includes(e.target.id)) return;
    dragging = true;
    offsetX = e.clientX - box.offsetLeft;
    offsetY = e.clientY - box.offsetTop;
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    box.style.left = (e.clientX - offsetX) + "px";
    box.style.top = (e.clientY - offsetY) + "px";
    box.style.right = "auto";
  });

  handle.addEventListener("pointerup", () => { dragging = false; });
}

// =========================================================================
// SMART BOARD ENGINE
// =========================================================================
function updatePageIndicator() {
  document.getElementById("page-indicator").textContent = `${currentPageIdx + 1}/${boardPages.length}`;
}

function setupSmartBoard() {
  const canvas = document.getElementById("whiteboard");
  let drawing = false;
  let currentItem = null;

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

    if (toolMode === "laser") {
      flashLaserDot(canvas, pos.x, pos.y);
      broadcastToStudents({ type: "LASER_PING", x: pos.x, y: pos.y });
      return;
    }

    drawing = true;
    redoPages[currentPageIdx] = [];

    if (toolMode === "pen" || toolMode === "highlighter" || toolMode === "eraser") {
      currentItem = {
        kind: "stroke",
        mode: toolMode,
        color: toolMode === "eraser" ? (boardBg === "black" ? "#111111" : "#ffffff") : penColor,
        points: [pos]
      };
    } else {
      currentItem = {
        kind: "shape",
        shape: toolMode,
        color: penColor,
        start: pos,
        end: pos
      };
    }
    boardPages[currentPageIdx].push(currentItem);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!drawing || !isTeacher || !currentItem) return;
    const pos = getPos(e);
    if (currentItem.kind === "stroke") {
      currentItem.points.push(pos);
    } else {
      currentItem.end = pos;
    }
    redrawSmartBoard();
  });

  function finishDraw() {
    if (!drawing) return;
    drawing = false;
    currentItem = null;
    syncBoardStateToStudents();
  }

  canvas.addEventListener("pointerup", finishDraw);
  canvas.addEventListener("pointerleave", finishDraw);
}

function insertBoardPreset(presetType) {
  const color = boardBg === "black" ? "#ffffff" : "#0a0a0a";
  const items = boardPages[currentPageIdx];
  if (presetType === "axis") {
    items.push({ kind: "shape", shape: "arrow", color, start: { x: 400, y: 410 }, end: { x: 400, y: 40 } });
    items.push({ kind: "shape", shape: "arrow", color, start: { x: 100, y: 225 }, end: { x: 700, y: 225 } });
  } else if (presetType === "venn") {
    items.push({ kind: "shape", shape: "circle", color: "#0055ff", start: { x: 330, y: 225 }, end: { x: 460, y: 225 } });
    items.push({ kind: "shape", shape: "circle", color: "#e60023", start: { x: 470, y: 225 }, end: { x: 600, y: 225 } });
  } else if (presetType === "table") {
    items.push({ kind: "shape", shape: "rect", color, start: { x: 120, y: 60 }, end: { x: 680, y: 390 } });
    items.push({ kind: "shape", shape: "line", color, start: { x: 400, y: 60 }, end: { x: 400, y: 390 } });
    items.push({ kind: "shape", shape: "line", color, start: { x: 120, y: 130 }, end: { x: 680, y: 130 } });
  } else if (presetType === "geo") {
    items.push({ kind: "shape", shape: "triangle", color: "#00a843", start: { x: 150, y: 80 }, end: { x: 370, y: 360 } });
    items.push({ kind: "shape", shape: "circle", color: "#0055ff", start: { x: 540, y: 220 }, end: { x: 670, y: 220 } });
  }
  redrawSmartBoard();
  syncBoardStateToStudents();
}

function redrawSmartBoard() {
  renderBoardItemsOnCanvas(document.getElementById("whiteboard"), boardBg, boardPages[currentPageIdx]);
}

function renderBoardItemsOnCanvas(canvas, bgType, items) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;

  ctx.globalAlpha = 1.0;
  ctx.fillStyle = bgType === "black" ? "#111111" : "#ffffff";
  ctx.fillRect(0, 0, w, h);

  if (bgType === "grid") {
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  } else if (bgType === "ruled") {
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    for (let y = 40; y <= h; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  } else if (bgType === "dots") {
    ctx.fillStyle = "#94a3b8";
    for (let x = 24; x < w; x += 28) {
      for (let y = 24; y < h; y += 28) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  (items || []).forEach(item => {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (item.kind === "stroke" && item.points.length > 0) {
      ctx.save();
      if (item.mode === "highlighter") {
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 18;
      } else if (item.mode === "eraser") {
        ctx.globalAlpha = 1.0;
        ctx.lineWidth = 22;
      } else {
        ctx.globalAlpha = 1.0;
        ctx.lineWidth = 3.5;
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
      ctx.save();
      ctx.globalAlpha = 1.0;
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 3.5;
      const sx = item.start.x, sy = item.start.y;
      const ex = item.end.x, ey = item.end.y;

      ctx.beginPath();
      if (item.shape === "line") {
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
      } else if (item.shape === "arrow") {
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        const angle = Math.atan2(ey - sy, ex - sx);
        const head = 15;
        ctx.lineTo(ex - head * Math.cos(angle - Math.PI / 6), ey - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - head * Math.cos(angle + Math.PI / 6), ey - head * Math.sin(angle + Math.PI / 6));
      } else if (item.shape === "rect") {
        ctx.strokeRect(sx, sy, ex - sx, ey - sy);
      } else if (item.shape === "circle") {
        const r = Math.hypot(ex - sx, ey - sy);
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      } else if (item.shape === "triangle") {
        ctx.moveTo((sx + ex) / 2, sy);
        ctx.lineTo(ex, ey);
        ctx.lineTo(sx, ey);
        ctx.closePath();
      }
      ctx.stroke();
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
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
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
// CUSTOM YOUTUBE PLAYER + SMOOTH TIMELINE SCRUBBING + TRUE 16:9 LANDSCAPE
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
  const sheet = document.getElementById("yt-settings-sheet");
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

  // Smooth Touch/Drag Timeline Scrubbing (Forward & Backward)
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

  // Playback Settings Sheet (Password-Style Pickers)
  gearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sheet.classList.toggle("hidden");
  });
  closeSheetBtn.addEventListener("click", () => sheet.classList.add("hidden"));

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

  // Gestures (Double-Tap 10s Seek, Long-Press 2x, Left Brightness, Right Volume)
  function getActiveMedia() {
    return watchingLiveMode ? document.getElementById("student-board-canvas") : recVid;
  }

  container.addEventListener("pointerdown", (e) => {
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

  // True 16:9 Landscape Fullscreen Toggle
  fsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const enteringFull = !container.classList.contains("is-fullscreen");
    container.classList.toggle("is-fullscreen", enteringFull);
    setNativeLandscape(enteringFull);
  });
}

function createVideoCardElement(v, allVideos) {
  const card = document.createElement("div");
  card.className = "video-card";
  const thumbHtml = v.thumb
    ? `<img src="${v.thumb}" alt="${v.title}" />`
    : (v.blob ? `<video preload="metadata" src="${URL.createObjectURL(v.blob)}"></video>` : `<div style="width:100%;height:100%;background:#18181b;"></div>`);

  card.innerHTML = `
    <div class="thumb-box">
      ${thumbHtml}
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
  const localVideos = await getAllVideosFromDB();

  // Merge local videos with remote catalog items not already saved locally
  const merged = [...localVideos];
  remoteVideoCatalog.forEach(rem => {
    if (!merged.some(loc => loc.title === rem.title)) {
      merged.push(rem);
    }
  });

  const filtered = filter === "All" ? merged : merged.filter(v => v.subject === filter);

  if (!filtered.length) {
    container.innerHTML = `<p class="hint">No recorded lectures available yet.</p>`;
    return;
  }

  container.innerHTML = "";
  filtered.forEach(v => {
    container.appendChild(createVideoCardElement(v, merged));
  });
}
