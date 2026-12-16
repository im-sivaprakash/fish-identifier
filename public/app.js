// Fish Identifier - browser code
// Gets a photo (camera or upload), sends it with the chosen languages to our
// server, shows the results, reads them aloud, and keeps a local history.
// (The Claude API key stays on the server; this file never sees it.)

const DEFAULT_LANGUAGES = ["English", "Tamil", "Hindi"];
const FIELD_LABELS = [
  ["origin", "Origin"],
  ["habitat", "Habitat"],
  ["size", "Size"],
  ["diet", "Diet"],
  ["edible", "Edible?"],
  ["conservation_status", "Conservation"],
  ["fun_fact", "Fun fact"],
];
// Speech codes for the "Listen" button.
const SPEECH_LANG = {
  English: "en-IN", Tamil: "ta-IN", Hindi: "hi-IN", Malayalam: "ml-IN", Telugu: "te-IN",
  Kannada: "kn-IN", Bengali: "bn-IN", Marathi: "mr-IN", Spanish: "es-ES", French: "fr-FR",
  Arabic: "ar-SA", Chinese: "zh-CN", Japanese: "ja-JP",
};
const MAX_SIDE = 1568;          // larger images don't help the AI; shrink before upload
const HISTORY_KEY = "fishHistory";
const HISTORY_LIMIT = 20;

const $ = (id) => document.getElementById(id);
const form = $("form"), drop = $("drop"), preview = $("preview");
const submitBtn = $("submit"), statusEl = $("status"), resultEl = $("result");
let maxLanguages = 5;
let currentPhoto = null;
let requestId = 0;           // lets "Start over" ignore an answer still on its way        // { blob, dataUrl } of the resized photo ready to send

// ---------- Language chips ----------
async function loadLanguages() {
  const { languages, max } = await fetch("/api/languages").then((r) => r.json());
  maxLanguages = max;
  $("lang-hint").textContent = `(pick up to ${max})`;
  $("languages").innerHTML = languages
    .map((lang) => `<label><input type="checkbox" value="${lang}" ${DEFAULT_LANGUAGES.includes(lang) ? "checked" : ""} />${lang}</label>`)
    .join("");
}
$("languages").addEventListener("change", (e) => {
  const checked = $("languages").querySelectorAll("input:checked");
  if (checked.length > maxLanguages) e.target.checked = false;
  if (checked.length === 0) e.target.checked = true; // keep at least one
});
const selectedLanguages = () => [...$("languages").querySelectorAll("input:checked")].map((i) => i.value);

// ---------- Photo handling ----------
// Any image source (upload, drag-drop, camera) ends up here.
async function usePhoto(source) {
  try {
    showStatus("Preparing photo…");
    currentPhoto = await resizeImage(source);
    preview.src = currentPhoto.dataUrl;
    preview.hidden = false;
    $("drop-text").hidden = true;
    submitBtn.disabled = false;
    $("reset").hidden = false;
    showStatus("");
  } catch {
    showStatus("Couldn't read that image. Try a JPEG or PNG photo.", true);
  }
}

// Shrinks a File/Blob or a canvas to at most MAX_SIDE px and returns a JPEG.
async function resizeImage(source) {
  const img = source instanceof HTMLCanvasElement ? source : await createImageBitmap(source);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.88));
  return { blob, dataUrl: canvas.toDataURL("image/jpeg", 0.88) };
}

// Upload button (gallery / files)
$("file").addEventListener("change", (e) => { if (e.target.files[0]) usePhoto(e.target.files[0]); e.target.value = ""; });
$("camera-file").addEventListener("change", (e) => { if (e.target.files[0]) usePhoto(e.target.files[0]); e.target.value = ""; });

// Drag and drop
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith("image/")) usePhoto(file);
});

// ---------- Live camera ----------
const dialog = $("camera-dialog"), video = $("video");
let stream = null, facingMode = "environment";

async function openCamera() {
  // Live camera needs HTTPS (or localhost). Otherwise use the phone's camera app.
  if (!navigator.mediaDevices?.getUserMedia) return $("camera-file").click();
  try {
    await startStream();
    dialog.showModal();
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    $("cam-switch").hidden = cams.length < 2;
  } catch (err) {
    if (err.name === "NotAllowedError") {
      showStatus("Camera permission was blocked. Allow it in your browser settings, or use Upload photo.", true);
    } else {
      $("camera-file").click(); // no camera found etc.: fall back
    }
  }
}
async function startStream() {
  stopCamera();
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  video.srcObject = stream;
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
function closeCamera() {
  stopCamera();
  if (dialog.open) dialog.close();
}

$("camera-btn").addEventListener("click", openCamera);
$("cam-cancel").addEventListener("click", closeCamera);
dialog.addEventListener("cancel", stopCamera); // Esc key
$("cam-switch").addEventListener("click", async () => {
  facingMode = facingMode === "environment" ? "user" : "environment";
  await startStream();
});
$("cam-shoot").addEventListener("click", () => {
  if (!video.videoWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  closeCamera();
  usePhoto(canvas);
});

// ---------- Submit ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentPhoto) return;
  const body = new FormData();
  body.append("image", currentPhoto.blob, "fish.jpg");
  body.append("languages", selectedLanguages().join(","));

  submitBtn.disabled = true;
  resultEl.hidden = true;
  stopSpeaking();
  showStatus("Identifying… this can take 10–30 seconds.");
  const myId = ++requestId;
  try {
    const res = await fetch("/api/identify", { method: "POST", body });
    const data = await res.json();
    if (myId !== requestId) return; // user pressed "Start over" meanwhile
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    renderResult(data);
    if (data.is_fish) await saveToHistory(data, currentPhoto.dataUrl);
    showStatus("");
  } catch (err) {
    if (myId === requestId) showStatus(err.message, true);
  } finally {
    if (myId === requestId) submitBtn.disabled = !currentPhoto;
  }
});

// ---------- Rendering ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function renderResult(data) {
  resultEl.hidden = false;
  if (!data.is_fish) {
    $("summary").innerHTML = `<h2 style="font-style:normal">No fish found</h2><p>${esc(data.note)}</p>`;
    $("tabs").innerHTML = "";
    $("card").hidden = true;
    return;
  }
  const lookAlikes = data.similar_species?.length ? `<p>Similar species: ${esc(data.similar_species.join(", "))}</p>` : "";
  $("summary").innerHTML = `
    <h2>${esc(data.scientific_name)}</h2>
    <span class="badge ${esc(data.confidence)}">${esc(data.confidence)} confidence</span>
    <span class="badge family">Family: ${esc(data.family)}</span>
    <p>${esc(data.note)}</p>${lookAlikes}`;

  $("card").hidden = false;
  $("tabs").innerHTML = data.results
    .map((r, i) => `<button type="button" role="tab" data-i="${i}" aria-selected="${i === 0}">${esc(r.language)}</button>`)
    .join("");
  $("tabs").onclick = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    stopSpeaking();
    $("tabs").querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b === btn));
    renderCard(data.results[btn.dataset.i]);
  };
  renderCard(data.results[0]);
}

function renderCard(r) {
  const aka = r.other_local_names?.length ? `<p class="aka">${esc(r.other_local_names.join(" · "))}</p>` : "";
  const canSpeak = "speechSynthesis" in window;
  $("card").innerHTML = `
    <div class="card-head">
      <h3>${esc(r.common_name)}</h3>
      ${canSpeak ? `<button type="button" id="listen" class="secondary small">🔊 Listen</button>` : ""}
    </div>${aka}
    <dl>${FIELD_LABELS.map(([k, label]) => `<dt>${label}</dt><dd>${esc(r[k])}</dd>`).join("")}</dl>`;
  if (canSpeak) $("listen").onclick = () => toggleSpeak(r);
}

// ---------- Listen (text to speech) ----------
function toggleSpeak(r) {
  const btn = $("listen");
  if (speechSynthesis.speaking) { stopSpeaking(); return; }

  const lang = SPEECH_LANG[r.language] || "en-IN";
  const base = lang.split("-")[0];
  const voices = speechSynthesis.getVoices();
  const voice = voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith(base));
  if (voices.length && !voice) {
    showStatus(`Your device has no ${r.language} voice installed. Add one in your phone/computer language settings.`, true);
    return;
  }
  const text = [r.common_name, ...FIELD_LABELS.map(([k]) => r[k])].join(". ");
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang;
  if (voice) utter.voice = voice;
  utter.rate = 0.95;
  utter.onend = utter.onerror = () => { if ($("listen")) $("listen").textContent = "🔊 Listen"; };
  speechSynthesis.speak(utter);
  btn.textContent = "⏹ Stop";
  showStatus("");
}
function stopSpeaking() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if ($("listen")) $("listen").textContent = "🔊 Listen";
}
// Some browsers load voices asynchronously.
if ("speechSynthesis" in window) speechSynthesis.getVoices();

// ---------- History (saved in this browser only) ----------
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
}
async function saveToHistory(data, photoDataUrl) {
  const thumb = await makeThumbnail(photoDataUrl);
  const entry = { id: Date.now(), date: new Date().toISOString(), thumb, data };
  let items = [entry, ...loadHistory()].slice(0, HISTORY_LIMIT);
  // If storage is full, drop the oldest entries until it fits.
  while (items.length) {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items)); break; }
    catch { items = items.slice(0, -1); }
  }
  renderHistory();
}
async function makeThumbnail(dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const size = 120;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const s = Math.min(img.width, img.height); // square crop from the centre
  canvas.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.7);
}
function renderHistory() {
  const items = loadHistory();
  $("history-section").hidden = items.length === 0;
  $("history").innerHTML = items.map((it) => {
    const name = it.data.results?.[0]?.common_name || it.data.scientific_name;
    const when = new Date(it.date).toLocaleString();
    return `<li>
      <button type="button" class="history-item" data-id="${it.id}">
        <img src="${it.thumb}" alt="" />
        <span><strong>${esc(name)}</strong><em>${esc(it.data.scientific_name)}</em><small>${esc(when)}</small></span>
      </button>
      <button type="button" class="link delete" data-del="${it.id}" aria-label="Delete ${esc(name)}">✕</button>
    </li>`;
  }).join("");
}
$("history").addEventListener("click", (e) => {
  const open = e.target.closest("[data-id]");
  const del = e.target.closest("[data-del]");
  if (del) {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(loadHistory().filter((it) => String(it.id) !== del.dataset.del)));
    renderHistory();
  } else if (open) {
    const item = loadHistory().find((it) => String(it.id) === open.dataset.id);
    if (!item) return;
    stopSpeaking();
    renderResult(item.data);
    resultEl.scrollIntoView({ behavior: "smooth" });
  }
});
$("clear-history").addEventListener("click", () => {
  if (confirm("Delete all saved identifications?")) {
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
  }
});

// ---------- Start over ----------
function resetAll() {
  requestId++;
  stopSpeaking();
  closeCamera();
  currentPhoto = null;
  preview.removeAttribute("src");
  preview.hidden = true;
  $("drop-text").hidden = false;
  submitBtn.disabled = true;
  $("reset").hidden = true;
  resultEl.hidden = true;
  $("summary").innerHTML = $("tabs").innerHTML = $("card").innerHTML = "";
  showStatus("");
  window.scrollTo({ top: 0, behavior: "smooth" });
}
$("reset").addEventListener("click", resetAll);

function showStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
}

loadLanguages();
renderHistory();
