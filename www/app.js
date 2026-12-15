const TEACHER_PASSWORD = "SonyPhuphi";
const LIVE_ROOM_ID = "ceo-live-room-main";

let currentUser = JSON.parse(localStorage.getItem("ceo_user")) || null;
let savedAccounts = JSON.parse(localStorage.getItem("ceo_google_accounts")) || [];
let isTeacher = false;
let pendingAction = null;
let chatLocked = false;
let currentFilter = "All";
let currentLiveTitle = "Sony Mam Live";

// Smart Board State
let penColor = "#0a0a0a";
let penWidth = 3;

// Live Stream, Recording & Cross-Device Room State
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let mainPeer = null;
let studentDataConnections = [];
let hostPairCode = null;

// Real Online Students List (Empty by default -> displays "None")
let connectedStudents = [];

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

// IndexedDB for Reliable Video Storage
let db = null;
function initDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open("CEO_VideosDB", 1);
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

document.addEventListener("DOMContentLoaded", async () => {
  await initDB();

  if (currentUser && currentUser.name && currentUser.roll) {
    enterMainApp();
  }

  bindAllEvents();
  setupDraggableCam();
  setupWhiteboard();
  attachGestureControls(document.getElementById("student-live-stream-box"));
  renderVideos("All");
  renderStudentCamsList();
});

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

  // 2nd Phone Camera Transmitter Mode
  document.getElementById("open-cam-transmitter-btn").addEventListener("click", () => {
    document.getElementById("host-pair-section").classList.add("hidden");
    openModal("cam-pair-modal");
  });

  // Student Profile Form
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

  // Prime Video Live Title Setup Modal
  document.getElementById("cancel-live-title-btn").addEventListener("click", () => closeModal("live-title-modal"));
  document.getElementById("confirm-go-live-btn").addEventListener("click", () => {
    const titleVal = document.getElementById("custom-live-title-input").value.trim();
    currentLiveTitle = titleVal || "Sony Mam Live";
    closeModal("live-title-modal");
    startTeacherLiveBroadcast(currentLiveTitle);
  });

  // Join Live from Prime Video Home Banner
  document.getElementById("join-prime-live-btn").addEventListener("click", () => {
    if (isTeacher) {
      switchView("live-view", null);
    } else {
      joinLiveAsStudent();
    }
  });

  // 4. Upload Video Modal
  document.getElementById("cancel-upload-btn").addEventListener("click", () => closeModal("upload-modal"));
  document.getElementById("confirm-upload-btn").addEventListener("click", async () => {
    const title = document.getElementById("vid-title").value.trim();
    const subject = document.getElementById("vid-subject").value;
    const fileInput = document.getElementById("vid-file");
    const file = fileInput.files[0];

    if (!title || !file) {
      alert("Please enter a title and select a video file.");
      return;
    }

    await saveVideoToDB({
      title,
      subject,
      blob: file,
      date: new Date().toLocaleDateString("en-US")
    });

    document.getElementById("vid-title").value = "";
    fileInput.value = "";
    closeModal("upload-modal");
    switchView("home-view", "nav-home");
    renderVideos(currentFilter);
  });

  // 5. Live Classroom Controls
  document.getElementById("end-live-btn").addEventListener("click", endOrLeaveLive);
  document.getElementById("hide-cam-btn").addEventListener("click", () => {
    document.getElementById("floating-teacher-cam").classList.add("hidden");
    document.getElementById("show-cam-btn").classList.remove("hidden");
  });
  document.getElementById("show-cam-btn").addEventListener("click", () => {
    document.getElementById("floating-teacher-cam").classList.remove("hidden");
    document.getElementById("show-cam-btn").classList.add("hidden");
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
    addSystemChat(notice);
    broadcastToStudents({ type: "CHAT_LOCK", locked: chatLocked });
  });

  // 2nd Phone Cam Modal
  document.getElementById("close-pair-modal-btn").addEventListener("click", () => closeModal("cam-pair-modal"));
  document.getElementById("start-remote-cam-btn").addEventListener("click", connectAsSecondPhoneCamera);

  // Poll Modal
  document.getElementById("cancel-poll-btn").addEventListener("click", () => closeModal("poll-modal"));
  document.getElementById("launch-poll-btn").addEventListener("click", launchPoll);

  // Live Chat Submit
  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (chatLocked && !isTeacher) {
      alert("Chat is locked by the teacher.");
      return;
    }
    const input = document.getElementById("chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    appendChatMessage(currentUser.name, msg);
    if (isTeacher) {
      broadcastToStudents({ type: "CHAT", sender: currentUser.name, text: msg });
    } else if (mainPeer && window.teacherConn) {
      window.teacherConn.send({ type: "CHAT", sender: currentUser.name, text: msg });
    }
    input.value = "";
  });

  // WhatsApp Redirect (Hidden Number)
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

// Show Prime Video Style Hero Banner on Home Page
function showPrimeLiveBanner(title, desc) {
  const banner = document.getElementById("prime-live-banner");
  document.getElementById("prime-live-title").textContent = title;
  if (desc) document.getElementById("prime-live-subtitle").textContent = desc;
  banner.classList.remove("hidden");
}

function hidePrimeLiveBanner() {
  document.getElementById("prime-live-banner").classList.add("hidden");
}

// TEACHER: Start Live Broadcast + Prime Home Banner + Student Room Host
async function startTeacherLiveBroadcast(liveTitle) {
  isTeacher = true;
  connectedStudents = [];
  renderStudentCamsList();

  // Show Prime Video Banner on Home Screen immediately
  showPrimeLiveBanner(liveTitle, `Hosted by ${currentUser.name} • Live Classroom Active`);

  switchView("live-view", null);
  document.getElementById("live-session-heading").textContent = `${liveTitle} (Teacher)`;
  document.getElementById("teacher-controls").classList.remove("hidden");
  document.getElementById("board-tools").classList.remove("hidden");
  document.getElementById("student-live-stream-box").classList.add("hidden");

  if (navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("teacher-video").srcObject = liveStream;
      startAutoRecording(liveStream);
    } catch (err) {
      addSystemChat("Camera/Mic not available on this device. Use 2nd Phone Cam if needed.");
    }
  }

  // Host PeerJS Live Room so Students can discover and join
  if (typeof Peer !== "undefined") {
    if (mainPeer) mainPeer.destroy();
    mainPeer = new Peer(LIVE_ROOM_ID);
    mainPeer.on("connection", (conn) => {
      studentDataConnections.push(conn);
      conn.on("data", (data) => {
        if (data.type === "PING_LIVE") {
          conn.send({ type: "LIVE_STATUS", live: true, title: currentLiveTitle, teacher: currentUser.name });
        } else if (data.type === "JOIN_STUDENT") {
          if (!connectedStudents.some(s => s.peerId === data.peerId)) {
            connectedStudents.push({ name: data.name, roll: data.roll, peerId: data.peerId, camOn: false });
            renderStudentCamsList();
            addSystemChat(`${data.name} (${data.roll}) joined the live class.`);
          }
          conn.send({ type: "LIVE_STATUS", live: true, title: currentLiveTitle, teacher: currentUser.name });
          if (liveStream) {
            mainPeer.call(data.peerId, liveStream);
          }
        } else if (data.type === "CHAT") {
          appendChatMessage(data.sender, data.text);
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

// STUDENT: Discover if Teacher is Live and Show Prime Banner
function discoverLiveClassForStudents() {
  if (isTeacher || typeof Peer === "undefined") return;
  const probePeer = new Peer();
  probePeer.on("open", () => {
    const conn = probePeer.connect(LIVE_ROOM_ID);
    conn.on("open", () => {
      conn.send({ type: "PING_LIVE" });
    });
    conn.on("data", (data) => {
      if (data.type === "LIVE_STATUS" && data.live) {
        currentLiveTitle = data.title;
        showPrimeLiveBanner(data.title, `Instructor: ${data.teacher} • Tap to join live class`);
      }
    });
  });
}

// STUDENT: Join Live Classroom
function joinLiveAsStudent() {
  isTeacher = false;
  switchView("live-view", null);
  document.getElementById("live-session-heading").textContent = currentLiveTitle;
  document.getElementById("teacher-controls").classList.add("hidden");
  document.getElementById("board-tools").classList.add("hidden");
  document.getElementById("student-live-stream-box").classList.remove("hidden");

  if (typeof Peer === "undefined") {
    addSystemChat("Internet connection required for live class.");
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
      if (data.type === "CHAT") appendChatMessage(data.sender, data.text);
      if (data.type === "CHAT_LOCK") chatLocked = data.locked;
      if (data.type === "DRAW") drawRemoteStroke(data);
      if (data.type === "CLEAR_BOARD") clearBoard();
      if (data.type === "POLL_START") renderStudentPoll(data.poll);
      if (data.type === "POLL_END") renderLeaderboardFromHost(data.results);
      if (data.type === "TOGGLE_MY_CAM") handleStudentCamPermission(data.camOn);
    });
  });

  mainPeer.on("call", (call) => {
    call.answer();
    call.on("stream", (teacherStream) => {
      document.getElementById("remote-live-video").srcObject = teacherStream;
      document.getElementById("teacher-video").srcObject = teacherStream;
    });
  });
}

async function handleStudentCamPermission(turnOn) {
  if (turnOn && navigator.mediaDevices) {
    try {
      const stStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      window.studentLocalCam = stStream;
      mainPeer.call(LIVE_ROOM_ID, stStream);
      addSystemChat("Teacher turned your camera ON.");
    } catch (e) {
      addSystemChat("Teacher requested your camera, but browser permission was blocked.");
    }
  } else if (window.studentLocalCam) {
    window.studentLocalCam.getTracks().forEach(t => t.stop());
    window.studentLocalCam = null;
    addSystemChat("Teacher turned your camera OFF.");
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
        await saveVideoToDB({
          title: `${currentLiveTitle} (${dateStr})`,
          subject: "Live Replay",
          blob,
          date: dateStr
        });
        renderVideos(currentFilter);
        alert("Live class ended and published publicly on Home Screen.");
      }
    };
    mediaRecorder.start();
  } catch (e) {
    console.warn("Auto recording skipped:", e);
  }
}

function endOrLeaveLive() {
  if (isTeacher) {
    if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
    if (liveStream) {
      liveStream.getTracks().forEach(t => t.stop());
      liveStream = null;
    }
    hidePrimeLiveBanner();
    connectedStudents = [];
    renderStudentCamsList();
  }
  if (mainPeer) {
    mainPeer.destroy();
    mainPeer = null;
  }
  switchView("home-view", "nav-home");
}

// 2nd Mobile Camera Pairing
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
        document.getElementById("teacher-video").srcObject = remoteStream;
        document.getElementById("cam-source-label").textContent = "2nd Phone Cam";
        document.getElementById("host-pair-status").textContent = "2nd Phone Camera Connected!";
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
    statusEl.textContent = "Connecting camera...";
    const camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: true });
    const senderPeer = new Peer();
    senderPeer.on("open", () => {
      senderPeer.call("ceo-board-" + code, camStream);
      statusEl.textContent = "Connected! Streaming live camera to Smart Board.";
    });
  } catch (err) {
    statusEl.textContent = "Camera permission denied.";
  }
}

// Student Camera Control List ("None" when empty)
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
  addSystemChat(`${st.name}'s camera set to ${st.camOn ? "ON" : "OFF"}.`);
};

// Draggable Floating Teacher Cam
function setupDraggableCam() {
  const cam = document.getElementById("floating-teacher-cam");
  const handle = document.getElementById("cam-drag-handle");
  let offsetX = 0, offsetY = 0, dragging = false;

  handle.addEventListener("pointerdown", (e) => {
    if (e.target.id === "hide-cam-btn") return;
    dragging = true;
    offsetX = e.clientX - cam.offsetLeft;
    offsetY = e.clientY - cam.offsetTop;
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    cam.style.left = (e.clientX - offsetX) + "px";
    cam.style.top = (e.clientY - offsetY) + "px";
    cam.style.right = "auto";
  });

  handle.addEventListener("pointerup", () => { dragging = false; });
}

// Smart Board Drawing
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
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    broadcastToStudents({ type: "DRAW", from: lastPos, to: pos, color: penColor, width: penWidth });
    lastPos = pos;
  });

  canvas.addEventListener("pointerup", () => { drawing = false; });
  canvas.addEventListener("pointerleave", () => { drawing = false; });
}

function drawRemoteStroke(data) {
  const canvas = document.getElementById("whiteboard");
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

  document.getElementById("active-poll-box").classList.remove("hidden");
  document.getElementById("leaderboard-box").classList.add("hidden");
  document.getElementById("poll-question-text").textContent = poll.q;

  const optBox = document.getElementById("poll-options");
  optBox.innerHTML = "";
  poll.opts.forEach((text, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = text;
    btn.addEventListener("click", () => submitPollAnswer(idx));
    optBox.appendChild(btn);
  });

  const timerEl = document.getElementById("poll-timer");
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

function submitPollAnswer(idx) {
  const elapsed = parseFloat(((performance.now() - pollStartTime) / 1000).toFixed(2));
  if (isTeacher) {
    if (idx === currentPoll.correct) pollAnswers.push({ name: currentUser.name, time: elapsed });
  } else if (window.teacherConn) {
    window.teacherConn.send({ type: "POLL_ANSWER", name: currentUser.name, idx, time: elapsed });
  }
  document.getElementById("poll-options").innerHTML = `<p class="hint">Submitted in ${elapsed}s.</p>`;
}

function renderLeaderboardFromHost(results) {
  document.getElementById("active-poll-box").classList.add("hidden");
  document.getElementById("leaderboard-box").classList.remove("hidden");
  const list = document.getElementById("leaderboard-list");
  list.innerHTML = results && results.length
    ? results.map(r => `<li><strong>${r.name}</strong> — ${r.time}s</li>`).join("")
    : "<li>No correct answers recorded.</li>";
}

function appendChatMessage(sender, text) {
  const box = document.getElementById("chat-messages");
  box.innerHTML += `<div class="chat-msg"><strong>${sender}:</strong> ${text}</div>`;
  box.scrollTop = box.scrollHeight;
}

function addSystemChat(text) {
  const box = document.getElementById("chat-messages");
  box.innerHTML += `<div class="chat-msg" style="color:#6e6e73;"><em>${text}</em></div>`;
  box.scrollTop = box.scrollHeight;
}

// GESTURE VIDEO CONTROLS (Long Press 2x, Left Brightness, Right Volume, Quality, Full/Half Screen)
function attachGestureControls(container) {
  if (!container) return;
  const video = container.querySelector("video");
  const hud = container.querySelector(".gesture-hud");
  const speedPill = container.querySelector(".speed-pill");
  const fsBtn = container.querySelector(".fs-toggle-btn");
  const qualitySel = container.querySelector(".quality-select");

  let brightness = 1.0;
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

  video.addEventListener("pointerdown", (e) => {
    startX = e.clientX;
    startY = e.clientY;
    isSwiping = false;

    // Long press (>350ms) for 2x Speed
    holdTimer = setTimeout(() => {
      if (!isSwiping) {
        is2xActive = true;
        try { video.playbackRate = 2.0; } catch (_) {}
        speedPill.classList.remove("hidden");
      }
    }, 350);
  });

  video.addEventListener("pointermove", (e) => {
    const dy = startY - e.clientY;
    const dx = Math.abs(startX - e.clientX);
    if (Math.abs(dy) > 12 && Math.abs(dy) > dx) {
      isSwiping = true;
      clearTimeout(holdTimer);

      const rect = video.getBoundingClientRect();
      const isLeftSide = (startX - rect.left) < (rect.width / 2);
      const delta = dy / 220;

      if (isLeftSide) {
        // Left Side Scroll -> Brightness Up/Down
        brightness = Math.min(1.6, Math.max(0.3, brightness + delta));
        video.style.filter = `brightness(${brightness.toFixed(2)})`;
        showHud(`☀️ Brightness: ${Math.round(brightness * 100)}%`);
      } else {
        // Right Side Scroll -> Volume Up/Down
        const newVol = Math.min(1, Math.max(0, video.volume + delta));
        video.volume = newVol;
        video.muted = newVol === 0;
        showHud(`🔊 Volume: ${Math.round(newVol * 100)}%`);
      }
      startY = e.clientY;
    }
  });

  function endTouch() {
    clearTimeout(holdTimer);
    if (is2xActive) {
      is2xActive = false;
      try { video.playbackRate = 1.0; } catch (_) {}
      speedPill.classList.add("hidden");
    }
  }

  video.addEventListener("pointerup", endTouch);
  video.addEventListener("pointercancel", endTouch);
  video.addEventListener("pointerleave", endTouch);

  // Quality Change Handler
  if (qualitySel) {
    qualitySel.addEventListener("change", () => {
      showHud(`Quality: ${qualitySel.value}`);
    });
  }

  // Full Screen / Half Screen Toggle
  if (fsBtn) {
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
}

// Render Recorded Lectures with Gesture Controls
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
    const videoUrl = URL.createObjectURL(v.blob);
    const card = document.createElement("div");
    card.className = "video-card";
    card.innerHTML = `
      <div class="gesture-player">
        <video controls playsinline src="${videoUrl}"></video>
        <div class="gesture-hud hidden"></div>
        <div class="speed-pill hidden">⚡ 2x Speed</div>
        <div class="player-bar">
          <span class="player-hint">Hold: 2x • L: Bright • R: Vol</span>
          <div class="player-btns">
            <select class="quality-select" aria-label="Video Quality">
              <option value="Auto">Auto</option>
              <option value="1080p">1080p</option>
              <option value="720p" selected>720p</option>
              <option value="480p">480p</option>
              <option value="360p">360p</option>
            </select>
            <button type="button" class="fs-toggle-btn">Full Screen</button>
          </div>
        </div>
      </div>
      <div class="video-meta">
        <h4>${v.title}</h4>
        <span>${v.subject} • Published ${v.date}</span>
      </div>
    `;
    container.appendChild(card);
    attachGestureControls(card.querySelector(".gesture-player"));
  });
}
