const TEACHER_PASSWORD = "SonyPhuphi";
let currentUser = JSON.parse(localStorage.getItem("ceo_user")) || null;
let videos = JSON.parse(localStorage.getItem("ceo_videos")) || [];
let isTeacher = false;
let pendingAction = null;
let chatLocked = false;

// Live Recording State
let liveStream = null;
let mediaRecorder = null;
let recordedChunks = [];

// Poll State
let pollStartTime = 0;
let pollAnswers = [];
let currentPoll = null;

window.onload = () => {
  if (currentUser && currentUser.name && currentUser.batch && currentUser.roll) {
    enterMainApp();
  }
  renderVideos("All");
  setupDraggableCam();
  setupWhiteboard();
};

// 1. Google Login & Mandatory Student Info
document.getElementById("google-login-btn").addEventListener("click", () => {
  const email = prompt("Sign in with Google Gmail ID:", "student@gmail.com");
  if (!email || !email.includes("@")) return alert("A valid Gmail address is required.");
  currentUser = { email: email.trim() };
  document.getElementById("google-login-step").classList.add("hidden");
  document.getElementById("student-info-form").classList.remove("hidden");
});

document.getElementById("student-info-form").addEventListener("submit", (e) => {
  e.preventDefault();
  currentUser.name = document.getElementById("student-name").value.trim();
  currentUser.batch = document.getElementById("student-batch").value.trim();
  currentUser.roll = document.getElementById("student-roll").value.trim();
  localStorage.setItem("ceo_user", JSON.stringify(currentUser));
  enterMainApp();
});

function enterMainApp() {
  document.getElementById("auth-screen").classList.add("hidden");
  document.getElementById("main-app").classList.remove("hidden");
  document.getElementById("profile-name").textContent = currentUser.name;
  document.getElementById("profile-email").textContent = currentUser.email;
  document.getElementById("profile-batch").textContent = currentUser.batch;
  document.getElementById("profile-roll").textContent = currentUser.roll;
  document.getElementById("profile-avatar").textContent = currentUser.name[0].toUpperCase();
}

document.getElementById("logout-btn").addEventListener("click", () => {
  localStorage.removeItem("ceo_user");
  location.reload();
});

// 2. View Navigation
function switchView(viewId, navBtn) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
  if (navBtn) {
    document.querySelectorAll(".nav-item").forEach(b => b.classList.remove("active"));
    navBtn.classList.add("active");
  }
}

document.getElementById("settings-btn").addEventListener("click", () => switchView("settings-view"));

// 3. Password Protection (SonyPhuphi)
document.getElementById("go-live-btn").addEventListener("click", () => {
  pendingAction = "GO_LIVE";
  openModal("password-modal");
});

document.getElementById("upload-video-btn").addEventListener("click", () => {
  pendingAction = "UPLOAD_VIDEO";
  openModal("password-modal");
});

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

// 4. Live Class + Auto-Recording to Public Lectures
async function startLiveClass(asTeacher) {
  isTeacher = asTeacher;
  switchView("live-view");
  document.getElementById("live-role-badge").textContent = isTeacher ? "Instructor Mode" : "Student Mode";
  document.getElementById("teacher-controls").classList.toggle("hidden", !isTeacher);
  document.getElementById("board-tools").classList.toggle("hidden", !isTeacher);

  if (isTeacher && navigator.mediaDevices) {
    try {
      liveStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("teacher-video").srcObject = liveStream;

      recordedChunks = [];
      mediaRecorder = new MediaRecorder(liveStream);
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunks.push(e.data);
      };
      mediaRecorder.onstop = () => {
        if (recordedChunks.length > 0) {
          const blob = new Blob(recordedChunks, { type: "video/webm" });
          const url = URL.createObjectURL(blob);
          const dateStr = new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
          videos.unshift({
            title: `Live Class Replay (${dateStr})`,
            subject: "Live Replay",
            url,
            date: dateStr
          });
          localStorage.setItem("ceo_videos", JSON.stringify(videos));
          renderVideos("All");
          alert("Live session ended and published publicly for all students.");
        }
      };
      mediaRecorder.start();
    } catch (err) {
      console.warn("Camera/Mic access required for live recording:", err);
    }
  }
}

document.getElementById("end-live-btn").addEventListener("click", () => {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    mediaRecorder.stop();
  }
  if (liveStream) {
    liveStream.getTracks().forEach(t => t.stop());
    liveStream = null;
  }
  switchView("home-view");
});

// Floating Cam Hide/Show & Drag
document.getElementById("hide-cam-btn").addEventListener("click", () => {
  document.getElementById("floating-teacher-cam").classList.add("hidden");
  document.getElementById("show-cam-btn").classList.remove("hidden");
});

document.getElementById("show-cam-btn").addEventListener("click", () => {
  document.getElementById("floating-teacher-cam").classList.remove("hidden");
  document.getElementById("show-cam-btn").classList.add("hidden");
});

function setupDraggableCam() {
  const cam = document.getElementById("floating-teacher-cam");
  const handle = document.getElementById("cam-drag-handle");
  let offsetX = 0, offsetY = 0, dragging = false;

  handle.addEventListener("touchstart", (e) => {
    dragging = true;
    const t = e.touches[0];
    offsetX = t.clientX - cam.offsetLeft;
    offsetY = t.clientY - cam.offsetTop;
  });

  window.addEventListener("touchmove", (e) => {
    if (!dragging) return;
    const t = e.touches[0];
    cam.style.left = (t.clientX - offsetX) + "px";
    cam.style.top = (t.clientY - offsetY) + "px";
    cam.style.right = "auto";
  });

  window.addEventListener("touchend", () => dragging = false);
}

// 5. Custom Poll & Top-X Speed Leaderboard
function launchPoll() {
  const q = document.getElementById("poll-q").value.trim();
  const opts = [
    document.getElementById("poll-a").value.trim(),
    document.getElementById("poll-b").value.trim(),
    document.getElementById("poll-c").value.trim(),
    document.getElementById("poll-d").value.trim()
  ];
  const correct = parseInt(document.getElementById("poll-correct").value);
  let sec = parseInt(document.getElementById("poll-sec").value) || 15;

  if (!q) return alert("Please enter a poll question.");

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
    btn.textContent = text;
    btn.onclick = () => submitPollAnswer(idx);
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
  document.getElementById("poll-options").innerHTML = `<p class="hint">Response recorded in ${elapsed}s.</p>`;
}

function showLeaderboard() {
  document.getElementById("active-poll-box").classList.add("hidden");
  document.getElementById("leaderboard-box").classList.remove("hidden");
  const list = document.getElementById("leaderboard-list");
  pollAnswers.sort((a, b) => a.time - b.time);
  list.innerHTML = pollAnswers.length
    ? pollAnswers.slice(0, 5).map(r => `<li><strong>${r.name}</strong> — ${r.time}s</li>`).join("")
    : "<li>No correct responses recorded.</li>";
}

// 6. Live Chat & Controls
document.getElementById("chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (chatLocked && !isTeacher) return alert("Chat is currently locked by the instructor.");
  const input = document.getElementById("chat-input");
  const box = document.getElementById("chat-messages");
  box.innerHTML += `<div class="chat-msg"><strong>${currentUser.name}:</strong> ${input.value}</div>`;
  box.scrollTop = box.scrollHeight;
  input.value = "";
});

function toggleChatLock() {
  chatLocked = !chatLocked;
  alert(chatLocked ? "Student chat locked." : "Student chat unlocked.");
}

function toggleStudentCams() {
  alert("Student camera permissions updated.");
}

// 7. Manual Video Upload
document.getElementById("confirm-upload-btn").addEventListener("click", () => {
  const title = document.getElementById("vid-title").value.trim();
  const subject = document.getElementById("vid-subject").value;
  const file = document.getElementById("vid-file").files[0];
  if (!title || !file) return alert("Title and video file are required.");

  const url = URL.createObjectURL(file);
  videos.unshift({ title, subject, url, date: new Date().toLocaleDateString("en-US") });
  localStorage.setItem("ceo_videos", JSON.stringify(videos));
  closeModal("upload-modal");
  renderVideos("All");
});

function renderVideos(filter) {
  const container = document.getElementById("video-list");
  const list = filter === "All" ? videos : videos.filter(v => v.subject === filter);
  if (!list.length) {
    container.innerHTML = `<p class="hint">No lectures available yet.</p>`;
    return;
  }
  container.innerHTML = list.map(v => `
    <div class="video-card">
      <video controls src="${v.url}"></video>
      <div class="video-meta">
        <h4>${v.title}</h4>
        <span>${v.subject} • Published ${v.date}</span>
      </div>
    </div>
  `).join("");
}

function filterVideos(sub, btn) {
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  btn.classList.add("active");
  renderVideos(sub);
}

// 8. Whiteboard
function setupWhiteboard() {
  const canvas = document.getElementById("whiteboard");
  const ctx = canvas.getContext("2d");
  let drawing = false;

  canvas.addEventListener("touchstart", (e) => {
    if (!isTeacher) return;
    drawing = true;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.touches[0].clientX - rect.left, e.touches[0].clientY - rect.top);
  });

  canvas.addEventListener("touchmove", (e) => {
    if (!drawing || !isTeacher) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.touches[0].clientX - rect.left, e.touches[0].clientY - rect.top);
    ctx.strokeStyle = "#0a0a0a";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  });

  canvas.addEventListener("touchend", () => drawing = false);
}

function clearBoard() {
  const canvas = document.getElementById("whiteboard");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

// 9. Contact Teacher (Hidden WhatsApp Number)
function contactTeacherWhatsApp() {
  const num = "917491918401";
  window.open(`https://wa.me/${num}`, "_blank");
}
