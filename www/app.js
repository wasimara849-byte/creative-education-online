const TEACHER_PASSWORD = "SonyPhuphi";
let currentUser = JSON.parse(localStorage.getItem("ceo_user")) || null;
let savedAccounts = JSON.parse(localStorage.getItem("ceo_google_accounts")) || [];
let isTeacher = false;
let pendingAction = null;
let chatLocked = false;
let currentFilter = "All";

// Smart Board State
let penColor = "#0a0a0a";
let penWidth = 3;

// Live Recording & 2nd Phone Camera State
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let peerInstance = null;
let hostPairCode = null;

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

// Demo Connected Students for Camera Control
let connectedStudents = [
  { name: "Alex Johnson", roll: "CEO-101", camOn: false },
  { name: "Sophia Miller", roll: "CEO-102", camOn: false },
  { name: "Liam Wilson", roll: "CEO-103", camOn: false }
];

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
  renderVideos("All");
});

function bindAllEvents() {
  // 1. Free Fire Style Google Sign-In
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

  // 2nd Phone Camera Mode directly from Login screen
  document.getElementById("open-cam-transmitter-btn").addEventListener("click", () => {
    document.getElementById("host-pair-section").classList.add("hidden");
    openModal("cam-pair-modal");
  });

  // Student Registration Form (Full Name + Roll Number only)
  document.getElementById("student-info-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("student-name").value.trim();
    const roll = document.getElementById("student-roll").value.trim();
    if (!name || !roll) return;

    currentUser.name = name;
    currentUser.roll = roll;
    localStorage.setItem("ceo_user", JSON.stringify(currentUser));

    // Save account to quick-picker list for easy multi-device/repeat login
    const existingIdx = savedAccounts.findIndex(a => a.email === currentUser.email);
    if (existingIdx >= 0) savedAccounts[existingIdx] = currentUser;
    else savedAccounts.push(currentUser);
    localStorage.setItem("ceo_google_accounts", JSON.stringify(savedAccounts));

    enterMainApp();
  });

  // 2. Navigation & Top Bar
  document.getElementById("nav-home").addEventListener("click", () => switchView("home-view", "nav-home"));
  document.getElementById("nav-profile").addEventListener("click", () => switchView("profile-view", "nav-profile"));
  document.getElementById("settings-btn").addEventListener("click", () => switchView("settings-view", null));
  document.getElementById("logout-btn").addEventListener("click", () => {
    localStorage.removeItem("ceo_user");
    location.reload();
  });

  // Subject Filter Tabs
  document.querySelectorAll("#subject-tabs .tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#subject-tabs .tab").forEach(t => t.classList.remove("active"));
      btn.classList.add("active");
      currentFilter = btn.getAttribute("data-filter");
      renderVideos(currentFilter);
    });
  });

  // 3. Password Protection (SonyPhuphi)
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
      if (pendingAction === "GO_LIVE") startLiveClass(true);
      if (pendingAction === "UPLOAD_VIDEO") openModal("upload-modal");
    } else {
      document.getElementById("pass-error").classList.remove("hidden");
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
      alert("Please enter a title and choose a video file.");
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
  document.getElementById("end-live-btn").addEventListener("click", endLiveSession);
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
  document.getElementById("clear-board-btn").addEventListener("click", clearBoard);

  // Teacher Panel Buttons
  document.getElementById("btn-2nd-cam").addEventListener("click", openHostCamPairing);
  document.getElementById("btn-open-poll").addEventListener("click", () => openModal("poll-modal"));
  document.getElementById("btn-student-cams").addEventListener("click", toggleStudentCamsPanel);
  document.getElementById("close-student-cams").addEventListener("click", () => {
    document.getElementById("student-cams-panel").classList.add("hidden");
  });
  document.getElementById("btn-lock-chat").addEventListener("click", () => {
    chatLocked = !chatLocked;
    document.getElementById("btn-lock-chat").textContent = chatLocked ? "Unlock Chat" : "Lock Chat";
    addSystemChat(chatLocked ? "Instructor locked the chat." : "Instructor unlocked the chat.");
  });

  // 2nd Phone Camera Modal Buttons
  document.getElementById("close-pair-modal-btn").addEventListener("click", () => closeModal("cam-pair-modal"));
  document.getElementById("start-remote-cam-btn").addEventListener("click", connectAsSecondPhoneCamera);

  // Poll Modal Buttons
  document.getElementById("cancel-poll-btn").addEventListener("click", () => closeModal("poll-modal"));
  document.getElementById("launch-poll-btn").addEventListener("click", launchPoll);

  // Live Chat Submit
  document.getElementById("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (chatLocked && !isTeacher) {
      alert("Chat is currently locked by the teacher.");
      return;
    }
    const input = document.getElementById("chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    const box = document.getElementById("chat-messages");
    box.innerHTML += `<div class="chat-msg"><strong>${currentUser.name}:</strong> ${msg}</div>`;
    box.scrollTop = box.scrollHeight;
    input.value = "";
  });

  // Settings WhatsApp Redirect (Hidden Number)
  document.getElementById("contact-wa-row").addEventListener("click", () => {
    window.open("https://wa.me/917491918401", "_blank");
  });
}

// Google Account Picker Logic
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

// Live Class & Auto-Record to Public Lectures
async function startLiveClass(asTeacher) {
  isTeacher = asTeacher;
  switchView("live-view", null);
  document.getElementById("live-role-badge").textContent = isTeacher ? "Teacher Mode" : "Student View";
  document.getElementById("teacher-controls").classList.toggle("hidden", !isTeacher);
  document.getElementById("board-tools").classList.toggle("hidden", !isTeacher);

  if (isTeacher && navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("teacher-video").srcObject = liveStream;
      startAutoRecording(liveStream);
    } catch (err) {
      addSystemChat("Camera/Mic permission not granted on this device. You can link a 2nd phone camera.");
    }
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
          title: `Live Class Replay (${dateStr})`,
          subject: "Live Replay",
          blob,
          date: dateStr
        });
        renderVideos(currentFilter);
        alert("Live class ended and published publicly for all students.");
      }
    };
    mediaRecorder.start();
  } catch (e) {
    console.warn("Recorder skipped:", e);
  }
}

function endLiveSession() {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
  if (liveStream) {
    liveStream.getTracks().forEach(t => t.stop());
    liveStream = null;
  }
  if (peerInstance) {
    peerInstance.destroy();
    peerInstance = null;
  }
  switchView("home-view", "nav-home");
}

// 2nd Mobile Camera Pairing via WebRTC (PeerJS)
function openHostCamPairing() {
  document.getElementById("host-pair-section").classList.remove("hidden");
  openModal("cam-pair-modal");

  if (!hostPairCode) {
    hostPairCode = Math.floor(1000 + Math.random() * 9000).toString();
  }
  document.getElementById("host-pair-code").textContent = hostPairCode;

  if (typeof Peer !== "undefined" && !peerInstance) {
    peerInstance = new Peer("ceo-board-" + hostPairCode);
    peerInstance.on("call", (call) => {
      call.answer();
      call.on("stream", (remoteStream) => {
        document.getElementById("teacher-video").srcObject = remoteStream;
        document.getElementById("cam-source-label").textContent = "2nd Phone Cam";
        document.getElementById("host-pair-status").textContent = "2nd Mobile Camera Connected!";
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
    statusEl.textContent = "Please enter the 4-digit code shown on the Smart Board.";
    return;
  }
  if (typeof Peer === "undefined") {
    statusEl.textContent = "Internet connection required to link 2nd phone camera.";
    return;
  }

  try {
    statusEl.textContent = "Starting camera and connecting...";
    const camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: true
    });
    const senderPeer = new Peer();
    senderPeer.on("open", () => {
      senderPeer.call("ceo-board-" + code, camStream);
      statusEl.textContent = "Connected! Streaming live camera to Smart Board.";
    });
  } catch (err) {
    statusEl.textContent = "Camera permission denied on this phone.";
  }
}

// Student Camera Access Control (Teacher Controlled)
function toggleStudentCamsPanel() {
  const panel = document.getElementById("student-cams-panel");
  panel.classList.toggle("hidden");
  renderStudentCamsList();
}

function renderStudentCamsList() {
  const list = document.getElementById("student-cams-list");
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
  connectedStudents[idx].camOn = !connectedStudents[idx].camOn;
  renderStudentCamsList();
  addSystemChat(`${connectedStudents[idx].name}'s camera turned ${connectedStudents[idx].camOn ? "ON" : "OFF"} by instructor.`);
};

// Draggable Floating Camera (Mouse + Touch + Stylus)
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

// Smart Board Drawing (Mouse + Touch + Smart Board Pen)
function setupWhiteboard() {
  const canvas = document.getElementById("whiteboard");
  const ctx = canvas.getContext("2d");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let drawing = false;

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
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!drawing || !isTeacher) return;
    const pos = getPos(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  });

  canvas.addEventListener("pointerup", () => { drawing = false; });
  canvas.addEventListener("pointerleave", () => { drawing = false; });
}

function clearBoard() {
  const canvas = document.getElementById("whiteboard");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

// Custom Poll & Top-X Speed Leaderboard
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
    alert("Please fill in the question and all 4 options.");
    return;
  }

  currentPoll = { q, opts, correct };
  pollAnswers = [];
  pollStartTime = performance.now();
  closeModal("poll-modal");

  document.getElementById("active-poll-box").classList.remove("hidden");
  document.getElementById("leaderboard-box").classList.add("hidden");
  document.getElementById("poll-question-text").textContent = q;

  const optBox = document.getElementById("poll-options");
  optBox.innerHTML = "";
  opts.forEach((text, idx) => {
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
      showLeaderboard();
    }
  }, 1000);
}

function submitPollAnswer(idx) {
  const elapsed = ((performance.now() - pollStartTime) / 1000).toFixed(2);
  if (idx === currentPoll.correct) {
    pollAnswers.push({ name: currentUser.name, time: parseFloat(elapsed) });
  }
  document.getElementById("poll-options").innerHTML = `<p class="hint">Answer submitted in ${elapsed}s.</p>`;
}

function showLeaderboard() {
  document.getElementById("active-poll-box").classList.add("hidden");
  document.getElementById("leaderboard-box").classList.remove("hidden");
  const list = document.getElementById("leaderboard-list");
  pollAnswers.sort((a, b) => a.time - b.time);
  list.innerHTML = pollAnswers.length
    ? pollAnswers.slice(0, 5).map(r => `<li><strong>${r.name}</strong> — ${r.time}s</li>`).join("")
    : "<li>No correct answers recorded.</li>";
}

function addSystemChat(text) {
  const box = document.getElementById("chat-messages");
  box.innerHTML += `<div class="chat-msg" style="color:#6e6e73;"><em>${text}</em></div>`;
  box.scrollTop = box.scrollHeight;
}

// Render Recorded Lectures from IndexedDB
async function renderVideos(filter) {
  const container = document.getElementById("video-list");
  const allVideos = await getAllVideosFromDB();
  const filtered = filter === "All" ? allVideos : allVideos.filter(v => v.subject === filter);

  if (!filtered.length) {
    container.innerHTML = `<p class="hint">No recorded lectures available in this category yet.</p>`;
    return;
  }

  container.innerHTML = "";
  filtered.forEach(v => {
    const videoUrl = URL.createObjectURL(v.blob);
    const card = document.createElement("div");
    card.className = "video-card";
    card.innerHTML = `
      <video controls playsinline src="${videoUrl}"></video>
      <div class="video-meta">
        <h4>${v.title}</h4>
        <span>${v.subject} • Published ${v.date}</span>
      </div>
    `;
    container.appendChild(card);
  });
}
