import {
  getSettings,
  saveSettings,
  getAllNotes,
  saveAllNotes,
  exportNotesAsJson,
  validateImportedNotes,
  mergeImportedNotes
} from "../shared/storage.js";
import { applyTheme } from "../shared/theme.js";

applyTheme();

const $ = (sel) => document.querySelector(sel);
const toast = $("#opt-toast");

let settings = null;

const fieldMap = {
  "default-view": ["defaultView", null],
  theme: ["theme", null, () => applyTheme()],
  "auto-save": ["autoSave", "checkbox"],
  "confirm-delete": ["confirmBeforeDelete", "checkbox"],
  "copy-title-with-content": ["copyTitleWithContent", "checkbox"],
  "show-copied-toast": ["showCopiedToast", "checkbox"],
  "copy-plain-text": ["copyPlainText", "checkbox"],
  "web-clipping-enabled": ["webClipping.enabled", "checkbox"],
  "save-source-url": ["webClipping.saveSourceUrl", "checkbox"],
  "save-source-title": ["webClipping.saveSourceTitle", "checkbox"],
  "floating-quick-save": ["webClipping.floatingQuickSave", "checkbox"]
};

function getPath(obj, path) {
  return path.split(".").reduce((o, k) => (o ? o[k] : undefined), obj);
}
function setPath(obj, path, value) {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]];
  cur[keys[keys.length - 1]] = value;
}

async function init() {
  settings = await getSettings();
  for (const [id, [path, type]] of Object.entries(fieldMap)) {
    const el = document.getElementById(id);
    const val = getPath(settings, path);
    if (type === "checkbox") el.checked = Boolean(val);
    else el.value = val;

    el.addEventListener("change", async () => {
      const [, fieldType, onChange] = fieldMap[id];
      const newVal = fieldType === "checkbox" ? el.checked : el.value;
      setPath(settings, path, newVal);
      await saveSettings(settings);
      showToast("Settings saved");
      if (onChange) onChange();
    });
  }
}

function showToast(msg) {
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => (toast.hidden = true), 1800);
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

$("#export-json").addEventListener("click", async () => {
  const json = await exportNotesAsJson();
  downloadFile(`quicknotes-backup-${dateStamp()}.json`, json, "application/json");
  showToast("Exported JSON backup");
});

$("#export-md").addEventListener("click", async () => {
  const notes = await getAllNotes();
  const md = notes
    .map((n) => {
      const tags = n.tags.length ? `\n\n${n.tags.map((t) => `#${t}`).join(" ")}` : "";
      return `## ${n.title || "Untitled"}\n\n${n.content}${tags}\n`;
    })
    .join("\n---\n\n");
  downloadFile(`quicknotes-export-${dateStamp()}.md`, md, "text/markdown");
  showToast("Exported Markdown");
});

$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const result = validateImportedNotes(text);
  if (!result.valid) {
    showToast(result.error);
    e.target.value = "";
    return;
  }
  const added = await mergeImportedNotes(result.notes);
  showToast(`Imported ${added} note${added === 1 ? "" : "s"}`);
  e.target.value = "";
});

$("#clear-all").addEventListener("click", async () => {
  const ok = confirm("This permanently deletes every note. This cannot be undone. Continue?");
  if (!ok) return;
  await saveAllNotes([]);
  showToast("All notes cleared");
});

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}

init();
