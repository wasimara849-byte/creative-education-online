const TEACHER_PASSWORD = "SonyPhuphi";
const LIVE_ROOM_ID = "ceo-live-room-main";

let currentUser = JSON.parse(localStorage.getItem("ceo_user")) || null;
let savedAccounts = JSON.parse(localStorage.getItem("ceo_google_accounts")) || [];
let gestureEnabled = localStorage.getItem("ceo_gesture_enabled") !== "false";

let isTeacher = false;
let pendingAction = null;
let chatLocked = false;
let currentFilter = "All";
let currentLiveTitle = "Sony Mam Live";
let currentLiveThumb = null;
let watchingLiveMode = false;

// Smart Board State
let penColor = "#0a0a0a";
let penWidth = 3;
let boardHistory = [];

// Live Stream & PeerJS State
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let mainPeer = null;
let studentDataConnections = [];
let hostPairCode = null;
let connectedStudents = [];

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

// IndexedDB for Videos + Thumbnails
let db = null;
function initDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open("CEO_VideosDB_v3", 1);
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
  setupWhiteboard();
  attachYouTubeGestureControls();
  renderVideos("All");
  renderStudentCamsList();
});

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
      ? "ON: Hold for 2x Speed, Left Swipe Brightness & Right Swipe Volume"
      : "OFF: Tap Active button to enable video touch gestures";
  }
  if (playerTag) {
    playerTag.textContent = gestureEnabled ? "Gesture: ON" : "Gesture: OFF";
    playerTag.className = gestureEnabled ? "mini-gesture-green" : "mini-gesture-red";
  }
  if (showToast && banner) {
    banner.textContent = gestureEnabled
      ? "Gesture Video Player Activated (Green)"
      : "Gesture Video Player Deactivated (Red)";
    banner.style.background = gestureEnabled ? "#16a34a" : "#dc2626";
    banner.classList.remove("hidden");
    clearTimeout(window._gestureToastTimer);
    window._gestureToastTimer = setTimeout(() => banner.classList.add("hidden"), 2500);
  }
}

function bindAllEvents() {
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
  document.getElementById("nav-home").addEventListener("click", () => switchView("home-view", "nav-home"));
  document.getElementById("nav-profile").addEventListener("click", () => switchView("profile-view", "nav-profile"));
  document.getElementById("settings-btn").addEventListener("click", () => switchView("settings-view", null));
  document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("ceo_user");
    location.reload();
  });

  // Gesture Video Player Toggle (Both Row & Button)
  document.getElementById("gesture-toggle-row").addEventListener("click", () => {
    gestureEnabled = !gestureEnabled;
    localStorage.setItem("ceo_gesture_enabled", String(gestureEnabled));
    updateGestureUI(true);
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

  // 3. Password Verification (SonyPhuphi)
  document.getElementById("go-live-btn").addEventListener("click", () => {
    pendingAction = "GO_LIVE";
    openModal("password-modal");
  });

  document.getElementById("upload-video-btn").addEventListener("click", () => {
    pendingAction = "UPLOAD_VIDEO";
    openModal("password-modal");
  });

  document.getElementById("cancel-pass-btn").addEventListener("click", () => closeModal("password-modal"));
  document.getElementById("verify-pass-btn").addEventListener("click", () => {
    const pass = document.getElementById("teacher-pass-input").value;
    if (pass === TEACHER_PASSWORD) {
      closeModal("password-modal");
      if (pendingAction === "GO_LIVE") openModal("live-title-modal");
      if (pendingAction === "UPLOAD_VIDEO") openModal("upload-modal");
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

  // Join Live from Prime Video Banner
  document.getElementById("join-prime-live-btn").addEventListener("click", () => {
    if (isTeacher) {
      enterDistractionFreeView("teacher-live-view");
    } else {
      joinLiveAsStudent();
    }
  });

  // 4. Upload Video Modal
  document.getElementById("cancel-upload-btn").addEventListener("click", () => closeModal("upload-modal"));
  document.getElementById("confirm-upload-btn").addEventListener("click", async () => {
    const title = document.getElementById("vid-title").value.trim();
    const subject = document.getElementById("vid-subject").value;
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
      subject,
      thumb: thumbUrl,
      blob: file,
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

  // 5. End Stream (Yes / No Confirmation) & YouTube Watch Back
  document.getElementById("end-stream-btn").addEventListener("click", () => openModal("end-stream-modal"));
  document.getElementById("cancel-end-no-btn").addEventListener("click", () => closeModal("end-stream-modal"));
  document.getElementById("confirm-end-yes-btn").addEventListener("click", () => {
    closeModal("end-stream-modal");
    finalizeEndStreamForTeacher();
  });

  document.getElementById("yt-back-home-btn").addEventListener("click", () => {
    const recVid = document.getElementById("yt-recorded-video");
    recVid.pause();
    recVid.src = "";
    if (watchingLiveMode && mainPeer) {
      mainPeer.destroy();
      mainPeer = null;
    }
    watchingLiveMode = false;
    document.getElementById("student-floating-cam").classList.add("hidden");
    document.getElementById("student-show-cam-pill").classList.add("hidden");
    exitDistractionFreeView();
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

  // Smart Board Tools
  document.querySelectorAll(".swatch").forEach(sw => {
    sw.addEventListener("click", () => {
      document.querySelectorAll(".swatch").forEach(s => s.classList.remove("active"));
      sw.classList.add("active");
      penColor = sw.getAttribute("data-color");
      penWidth = 3;
    });
  });
  document.getElementById("eraser-btn").addEventListener("click", () => {
    penColor = "#ffffff";
    penWidth = 18;
  });
  document.getElementById("clear-board-btn").addEventListener("click", () => {
    clearBoard();
    boardHistory = [];
    broadcastToStudents({ type: "CLEAR_BOARD" });
  });

  // Teacher Panel Buttons
  document.getElementById("btn-2nd-cam").addEventListener("click", openHostCamPairing);
  document.getElementById("btn-open-poll").addEventListener("click", () => openModal("poll-modal"));
  document.getElementById("btn-student-cams").addEventListener("click", () => {
    document.getElementById("student-cams-panel").classList.toggle("hidden");
    renderStudentCamsList();
  });
  document.getElementById("close-student-cams").addEventListener("click", () => {
    document.getElementById("student-cams-panel").classList.add("hidden");
  });
  document.getElementById("btn-lock-chat").addEventListener("click", () => {
    chatLocked = !chatLocked;
    document.getElementById("btn-lock-chat").textContent = chatLocked ? "Unlock Chat" : "Lock Chat";
    const notice = chatLocked ? "Teacher locked the chat." : "Teacher unlocked the chat.";
    appendChatMessage("System", notice, true);
    broadcastToStudents({ type: "CHAT_LOCK", locked: chatLocked });
  });

  // Student YouTube Action Pills
  let liked = false;
  document.getElementById("yt-like-btn").addEventListener("click", () => {
    liked = !liked;
    document.getElementById("yt-like-count").textContent = liked ? "Liked" : "Like";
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

  // Teacher & Student Live Chat Forms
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
  discoverLiveClassForStudents();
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

function showPrimeLiveBanner(title, desc, thumbUrl) {
  const banner = document.getElementById("prime-live-banner");
  const thumbImg = document.getElementById("prime-banner-thumb");
  document.getElementById("prime-live-title").textContent = title;
  if (desc) document.getElementById("prime-live-subtitle").textContent = desc;
  if (thumbUrl) {
    thumbImg.src = thumbUrl;
    thumbImg.classList.remove("hidden");
  } else {
    thumbImg.classList.add("hidden");
  }
  banner.classList.remove("hidden");
}

function hidePrimeLiveBanner() {
  document.getElementById("prime-live-banner").classList.add("hidden");
}

// TEACHER: Start Live Broadcast (Clear Mic Audio + Local Mobile Camera/Mic Recording)
async function startTeacherLiveBroadcast(liveTitle, thumbUrl) {
  isTeacher = true;
  connectedStudents = [];
  boardHistory = [];
  clearBoard();
  renderStudentCamsList();

  showPrimeLiveBanner(liveTitle, `Hosted by ${currentUser.name} • Live Stream Active`, thumbUrl);
  enterDistractionFreeView("teacher-live-view");
  document.getElementById("teacher-live-heading").textContent = liveTitle;

  if (navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      document.getElementById("teacher-video").srcObject = liveStream;
      startAutoRecording(liveStream);
    } catch (err) {
      appendChatMessage("System", "Camera/Mic permission required. You can also connect a 2nd Phone Cam.", true);
    }
  }

  if (typeof Peer !== "undefined") {
    if (mainPeer) mainPeer.destroy();
    mainPeer = new Peer(LIVE_ROOM_ID);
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
          if (boardHistory.length > 0) {
            conn.send({ type: "BOARD_SYNC", history: boardHistory });
          }
          if (liveStream) {
            mainPeer.call(data.peerId, liveStream);
          }
        } else if (data.type === "CHAT") {
          appendChatMessage(data.sender, data.text, false);
          broadcastToStudents(data);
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

// STUDENT: Discover Live Class
function discoverLiveClassForStudents() {
  if (isTeacher || typeof Peer === "undefined") return;
  const probePeer = new Peer();
  probePeer.on("open", () => {
    const conn = probePeer.connect(LIVE_ROOM_ID);
    conn.on("open", () => conn.send({ type: "PING_LIVE" }));
    conn.on("data", (data) => {
      if (data.type === "LIVE_STATUS" && data.live) {
        currentLiveTitle = data.title;
        currentLiveThumb = data.thumb || null;
        showPrimeLiveBanner(data.title, `Educator: ${data.teacher} • Tap to watch live`, currentLiveThumb);
      }
    });
  });
}

// STUDENT: Open YouTube Watch Page for Live Stream
function joinLiveAsStudent() {
  isTeacher = false;
  watchingLiveMode = true;
  enterDistractionFreeView("yt-watch-view");

  document.getElementById("yt-live-stage").classList.remove("hidden");
  document.getElementById("yt-recorded-video").classList.add("hidden");
  document.getElementById("yt-live-badge").classList.remove("hidden");
  document.getElementById("yt-cam-pill-btn").classList.remove("hidden");
  document.getElementById("yt-up-next-section").classList.add("hidden");
  document.getElementById("yt-chat-heading").textContent = "Live chat";

  // Show Floating Draggable Teacher Camera
  document.getElementById("student-floating-cam").classList.remove("hidden");
  document.getElementById("student-show-cam-pill").classList.add("hidden");

  document.getElementById("yt-watch-title").textContent = currentLiveTitle;
  document.getElementById("yt-watch-meta").textContent = "Creative Education Online • Live Stream";

  if (typeof Peer === "undefined") {
    appendChatMessage("System", "Internet connection required for live stream.", true);
    return;
  }

  if (mainPeer) mainPeer.destroy();
  mainPeer = new Peer();
  mainPeer.on("open", (myId) => {
    const conn = mainPeer.connect(LIVE_ROOM_ID);
    window.teacherConn = conn;
    conn.on("open", () => {
      conn.send({
        type: "JOIN_STUDENT",
        name: currentUser.name,
        roll: currentUser.roll,
        peerId: myId
      });
    });
    conn.on("data", (data) => {
      if (data.type === "CHAT") appendChatMessage(data.sender, data.text, false);
      if (data.type === "CHAT_LOCK") chatLocked = data.locked;
      if (data.type === "DRAW") drawStrokeOnCanvas(document.getElementById("student-board-canvas"), data);
      if (data.type === "BOARD_SYNC") {
        const sCanvas = document.getElementById("student-board-canvas");
        sCanvas.getContext("2d").clearRect(0, 0, sCanvas.width, sCanvas.height);
        data.history.forEach(step => drawStrokeOnCanvas(sCanvas, step));
      }
      if (data.type === "CLEAR_BOARD") {
        const sCanvas = document.getElementById("student-board-canvas");
        sCanvas.getContext("2d").clearRect(0, 0, sCanvas.width, sCanvas.height);
      }
      if (data.type === "POLL_START") renderStudentPoll(data.poll);
      if (data.type === "POLL_END") renderLeaderboardFromHost(data.results);
      if (data.type === "TOGGLE_MY_CAM") handleStudentCamPermission(data.camOn);
      if (data.type === "STREAM_ENDED") {
        alert("The teacher has ended this live stream.");
        watchingLiveMode = false;
        document.getElementById("student-floating-cam").classList.add("hidden");
        hidePrimeLiveBanner();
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
    });
  });
}

// STUDENT: Open YouTube Watch Page for Recorded Videos
async function openRecordedVideoInYouTubeView(videoObj, allVideos) {
  isTeacher = false;
  watchingLiveMode = false;
  enterDistractionFreeView("yt-watch-view");

  document.getElementById("yt-live-stage").classList.add("hidden");
  document.getElementById("yt-live-badge").classList.add("hidden");
  document.getElementById("yt-cam-pill-btn").classList.add("hidden");
  document.getElementById("student-floating-cam").classList.add("hidden");
  document.getElementById("student-show-cam-pill").classList.add("hidden");
  document.getElementById("student-poll-box").classList.add("hidden");
  document.getElementById("student-leaderboard-box").classList.add("hidden");

  const recVid = document.getElementById("yt-recorded-video");
  recVid.classList.remove("hidden");
  recVid.src = URL.createObjectURL(videoObj.blob);
  if (videoObj.thumb) recVid.poster = videoObj.thumb;
  recVid.play().catch(() => {});

  document.getElementById("yt-watch-title").textContent = videoObj.title;
  document.getElementById("yt-watch-meta").textContent = `${videoObj.subject} • Published ${videoObj.date}`;
  document.getElementById("yt-chat-heading").textContent = "Class Comments";
  document.getElementById("s-chat-messages").innerHTML = `<div class="chat-msg" style="color:var(--muted);"><em>Welcome to ${videoObj.title}</em></div>`;

  // Populate Up Next list
  const upNextSec = document.getElementById("yt-up-next-section");
  const upNextList = document.getElementById("yt-up-next-list");
  const others = allVideos.filter(item => item.id !== videoObj.id);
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

async function handleStudentCamPermission(turnOn) {
  if (turnOn && navigator.mediaDevices) {
    try {
      const stStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      window.studentLocalCam = stStream;
      mainPeer.call(LIVE_ROOM_ID, stStream);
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
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = async () => {
      if (recordedChunks.length > 0) {
        const blob = new Blob(recordedChunks, { type: "video/webm" });
        const dateStr = new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

        // 1. Save to App Public Lectures
        await saveVideoToDB({
          title: `${currentLiveTitle} (${dateStr})`,
          subject: "Live Replay",
          thumb: currentLiveThumb,
          blob,
          date: dateStr
        });

        // 2. Also download recording file directly to Teacher's mobile storage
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
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
  if (liveStream) {
    liveStream.getTracks().forEach(t => t.stop());
    liveStream = null;
  }
  if (mainPeer) {
    mainPeer.destroy();
    mainPeer = null;
  }
  hidePrimeLiveBanner();
  connectedStudents = [];
  renderStudentCamsList();
  isTeacher = false;
  exitDistractionFreeView();
}

// 2nd Mobile Camera Pairing (With Clear Mic Audio)
function openHostCamPairing() {
  document.getElementById("host-pair-section").classList.remove("hidden");
  openModal("cam-pair-modal");
  if (!hostPairCode) hostPairCode = Math.floor(1000 + Math.random() * 9000).toString();
  document.getElementById("host-pair-code").textContent = hostPairCode;

  if (typeof Peer !== "undefined" && !window.camPairPeer) {
    window.camPairPeer = new Peer("ceo-board-" + hostPairCode);
    window.camPairPeer.on("call", (call) => {
      call.answer();
      call.on("stream", (remoteStream) => {
        liveStream = remoteStream;
        document.getElementById("teacher-video").srcObject = remoteStream;
        document.getElementById("cam-source-label").textContent = "2nd Phone Cam";
        document.getElementById("host-pair-status").textContent = "2nd Phone Camera & Mic Connected!";
        closeModal("cam-pair-modal");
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
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    const senderPeer = new Peer();
    senderPeer.on("open", () => {
      senderPeer.call("ceo-board-" + code, camStream);
      statusEl.textContent = "Connected! Streaming live camera & mic to Smart Board.";
    });
  } catch (err) {
    statusEl.textContent = "Camera/Mic permission denied.";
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

window.toggleSingleStudentCam = function(idx) {
  const st = connectedStudents[idx];
  if (!st) return;
  st.camOn = !st.camOn;
  renderStudentCamsList();
  const conn = studentDataConnections.find(c => c.open);
  if (conn) conn.send({ type: "TOGGLE_MY_CAM", camOn: st.camOn });
  appendChatMessage("System", `${st.name}'s camera set to ${st.camOn ? "ON" : "OFF"}.`, true);
};

// Draggable Floating Camera Helper (Works for Teacher & Student)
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

// Smart Board Drawing + Sync to Students
function setupWhiteboard() {
  const canvas = document.getElementById("whiteboard");
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let drawing = false;
  let lastPos = null;

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvas.width / rect.width),
      y: (e.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!isTeacher) return;
    drawing = true;
    lastPos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(lastPos.x, lastPos.y);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!drawing || !isTeacher) return;
    const pos = getPos(e);
    const strokeData = { type: "DRAW", from: lastPos, to: pos, color: penColor, width: penWidth };
    drawStrokeOnCanvas(canvas, strokeData);
    boardHistory.push(strokeData);
    broadcastToStudents(strokeData);
    lastPos = pos;
  });

  canvas.addEventListener("pointerup", () => { drawing = false; });
  canvas.addEventListener("pointerleave", () => { drawing = false; });
}

function drawStrokeOnCanvas(canvas, data) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round";
  ctx.strokeStyle = data.color;
  ctx.lineWidth = data.width;
  ctx.beginPath();
  ctx.moveTo(data.from.x, data.from.y);
  ctx.lineTo(data.to.x, data.to.y);
  ctx.stroke();
}

function clearBoard() {
  const canvas = document.getElementById("whiteboard");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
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
  const correct = parseInt(document.getElementById("poll-correct").value, 10);
  let sec = parseInt(document.getElementById("poll-sec").value, 10) || 15;

  if (!q || opts.some(o => !o)) {
    alert("Please enter the question and all 4 options.");
    return;
  }

  currentPoll = { q, opts, correct, sec };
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

// YOUTUBE PLAYER GESTURES (Long Press 2x, Left Brightness, Right Volume, Quality, Full/Half Screen)
function attachYouTubeGestureControls() {
  const container = document.getElementById("yt-player-container");
  if (!container) return;

  const hud = container.querySelector(".gesture-hud");
  const speedPill = container.querySelector(".speed-pill");
  const fsBtn = document.getElementById("yt-fs-btn");
  const qualitySel = document.getElementById("yt-quality-select");

  let brightness = 1.0;
  let volumeLevel = 1.0;
  let startY = 0;
  let startX = 0;
  let isSwiping = false;
  let holdTimer = null;
  let is2xActive = false;
  let hudTimeout = null;

  function showHud(text) {
    hud.textContent = text;
    hud.classList.remove("hidden");
    clearTimeout(hudTimeout);
    hudTimeout = setTimeout(() => hud.classList.add("hidden"), 900);
  }

  function getActiveMedia() {
    return watchingLiveMode
      ? document.getElementById("student-board-canvas")
      : document.getElementById("yt-recorded-video");
  }

  container.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".yt-controls-bar")) return;
    if (!gestureEnabled) return;

    startX = e.clientX;
    startY = e.clientY;
    isSwiping = false;

    holdTimer = setTimeout(() => {
      if (!isSwiping && gestureEnabled) {
        is2xActive = true;
        const recVid = document.getElementById("yt-recorded-video");
        if (!watchingLiveMode && recVid) {
          try { recVid.playbackRate = 2.0; } catch (_) {}
        }
        speedPill.classList.remove("hidden");
      }
    }, 350);
  });

  container.addEventListener("pointermove", (e) => {
    if (!gestureEnabled || startY === 0) return;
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
        showHud(`☀️ Brightness: ${Math.round(brightness * 100)}%`);
      } else {
        volumeLevel = Math.min(1, Math.max(0, volumeLevel + delta));
        const audioVid = watchingLiveMode
          ? document.getElementById("student-face-video")
          : document.getElementById("yt-recorded-video");
        if (audioVid) {
          audioVid.volume = volumeLevel;
          audioVid.muted = volumeLevel === 0;
        }
        showHud(`🔊 Volume: ${Math.round(volumeLevel * 100)}%`);
      }
      startY = e.clientY;
    }
  });

  function endTouch() {
    startY = 0;
    clearTimeout(holdTimer);
    if (is2xActive) {
      is2xActive = false;
      const recVid = document.getElementById("yt-recorded-video");
      if (recVid) { try { recVid.playbackRate = 1.0; } catch (_) {} }
      speedPill.classList.add("hidden");
    }
  }

  container.addEventListener("pointerup", endTouch);
  container.addEventListener("pointercancel", endTouch);

  qualitySel.addEventListener("change", () => showHud(`Quality: ${qualitySel.value}`));

  fsBtn.addEventListener("click", () => {
    const full = container.classList.toggle("is-fullscreen");
    fsBtn.textContent = full ? "Half Screen" : "Full Screen";
    if (full && container.requestFullscreen) {
      container.requestFullscreen().catch(() => {});
    } else if (!full && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  });
}

function createVideoCardElement(v, allVideos) {
  const card = document.createElement("div");
  card.className = "video-card";
  const thumbHtml = v.thumb
    ? `<img src="${v.thumb}" alt="${v.title}" />`
    : `<video preload="metadata" src="${URL.createObjectURL(v.blob)}"></video>`;

  card.innerHTML = `
    <div class="thumb-box">
      ${thumbHtml}
      <div class="play-badge-overlay">▶</div>
    </div>
    <div class="video-meta">
      <h4>${v.title}</h4>
      <span>${v.subject} • Published ${v.date}</span>
    </div>
  `;
  card.addEventListener("click", () => openRecordedVideoInYouTubeView(v, allVideos));
  return card;
}

async function renderVideos(filter) {
  const container = document.getElementById("video-list");
  const allVideos = await getAllVideosFromDB();
  const filtered = filter === "All" ? allVideos : allVideos.filter(v => v.subject === filter);

  if (!filtered.length) {
    container.innerHTML = `<p class="hint">No recorded lectures available yet.</p>`;
    return;
  }

  container.innerHTML = "";
  filtered.forEach(v => {
    container.appendChild(createVideoCardElement(v, allVideos));
  });
}
