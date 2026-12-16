// Fish Identifier - browser code
// Picks the photo and languages, sends them to our server, shows the results.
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

const $ = (id) => document.getElementById(id);
const form = $("form"), fileInput = $("file"), drop = $("drop"), preview = $("preview");
const submitBtn = $("submit"), statusEl = $("status"), resultEl = $("result");
let maxLanguages = 5;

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

// ---------- Photo picking / drag and drop ----------
function setFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return showStatus("That image is larger than 5 MB.", true);
  const dt = new DataTransfer();
  dt.items.add(file);
  fileInput.files = dt.files;
  preview.src = URL.createObjectURL(file);
  preview.hidden = false;
  $("drop-text").hidden = true;
  submitBtn.disabled = false;
  showStatus("");
}
fileInput.addEventListener("change", () => setFile(fileInput.files[0]));
["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => { e.preventDefault(); setFile(e.dataTransfer.files[0]); });

// ---------- Submit ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!fileInput.files[0]) return;
  const body = new FormData();
  body.append("image", fileInput.files[0]);
  body.append("languages", selectedLanguages().join(","));

  submitBtn.disabled = true;
  resultEl.hidden = true;
  showStatus("Identifying… this can take 10–30 seconds.");
  try {
    const res = await fetch("/api/identify", { method: "POST", body });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    renderResult(data);
    showStatus("");
  } catch (err) {
    showStatus(err.message, true);
  } finally {
    submitBtn.disabled = false;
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
    <span class="badge" style="background:var(--accent-soft)">Family: ${esc(data.family)}</span>
    <p>${esc(data.note)}</p>${lookAlikes}`;

  $("card").hidden = false;
  $("tabs").innerHTML = data.results
    .map((r, i) => `<button type="button" role="tab" data-i="${i}" aria-selected="${i === 0}">${esc(r.language)}</button>`)
    .join("");
  $("tabs").onclick = (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    $("tabs").querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b === btn));
    renderCard(data.results[btn.dataset.i]);
  };
  renderCard(data.results[0]);
}

function renderCard(r) {
  const aka = r.other_local_names?.length ? `<p class="aka">${esc(r.other_local_names.join(" · "))}</p>` : "";
  $("card").innerHTML = `
    <h3>${esc(r.common_name)}</h3>${aka}
    <dl>${FIELD_LABELS.map(([k, label]) => `<dt>${label}</dt><dd>${esc(r[k])}</dd>`).join("")}</dl>`;
}

function showStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
}

loadLanguages();
