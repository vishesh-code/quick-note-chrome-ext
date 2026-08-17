// storage.js — thin wrapper around chrome.storage.local
// Everything QuickNotes persists lives under two keys:
//   qn_notes    -> array of Note objects
//   qn_settings -> Settings object
// Keeping it to two keys makes reads/writes cheap and atomic enough
// for a single-user local extension.

const NOTES_KEY = "qn_notes";
const SETTINGS_KEY = "qn_settings";

export const DEFAULT_SETTINGS = {
  theme: "system", // "light" | "dark" | "system"
  defaultView: "all", // "all" | "pinned" | "favorites" | "recent"
  autoSave: true,
  confirmBeforeDelete: true,
  copyTitleWithContent: false,
  showCopiedToast: true,
  copyPlainText: true,
  webClipping: {
    enabled: true,
    saveSourceUrl: true,
    saveSourceTitle: true,
    floatingQuickSave: false
  }
};

function uid() {
  return (
    Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
  );
}

export function createEmptyNote(overrides = {}) {
  const now = Date.now();
  return {
    id: uid(),
    title: "",
    content: "",
    tags: [],
    pinned: false,
    favorite: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
    lastCopiedAt: null,
    sourceUrl: null,
    sourceTitle: null,
    ...overrides
  };
}

async function safeGet(keys) {
  try {
    return await chrome.storage.local.get(keys);
  } catch (err) {
    console.error("QuickNotes storage read failed", err);
    return {};
  }
}

async function safeSet(obj) {
  try {
    await chrome.storage.local.set(obj);
    return true;
  } catch (err) {
    console.error("QuickNotes storage write failed", err);
    return false;
  }
}

export async function getAllNotes() {
  const res = await safeGet(NOTES_KEY);
  const notes = res[NOTES_KEY];
  return Array.isArray(notes) ? notes : [];
}

export async function saveAllNotes(notes) {
  return safeSet({ [NOTES_KEY]: notes });
}

export async function upsertNote(note) {
  const notes = await getAllNotes();
  const idx = notes.findIndex((n) => n.id === note.id);
  if (idx === -1) {
    notes.unshift(note);
  } else {
    notes[idx] = note;
  }
  await saveAllNotes(notes);
  return note;
}

export async function deleteNote(id) {
  const notes = await getAllNotes();
  const target = notes.find((n) => n.id === id);
  const remaining = notes.filter((n) => n.id !== id);
  await saveAllNotes(remaining);
  return target || null;
}

export async function getSettings() {
  const res = await safeGet(SETTINGS_KEY);
  const stored = res[SETTINGS_KEY] || {};
  // Merge shallowly + one level deep for webClipping so new defaults
  // introduced in later versions are backfilled automatically.
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    webClipping: {
      ...DEFAULT_SETTINGS.webClipping,
      ...(stored.webClipping || {})
    }
  };
}

export async function saveSettings(settings) {
  return safeSet({ [SETTINGS_KEY]: settings });
}

export function onNotesChanged(callback) {
  const listener = (changes, area) => {
    if (area === "local" && changes[NOTES_KEY]) {
      callback(changes[NOTES_KEY].newValue || []);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export async function exportNotesAsJson() {
  const notes = await getAllNotes();
  return JSON.stringify({ version: 1, exportedAt: Date.now(), notes }, null, 2);
}

export function validateImportedNotes(data) {
  let parsed;
  try {
    parsed = typeof data === "string" ? JSON.parse(data) : data;
  } catch {
    return { valid: false, error: "That file isn't valid JSON." };
  }
  const list = Array.isArray(parsed) ? parsed : parsed?.notes;
  if (!Array.isArray(list)) {
    return { valid: false, error: "No notes array found in this file." };
  }
  const cleaned = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    if (typeof item.title !== "string" && typeof item.content !== "string") continue;
    cleaned.push(
      createEmptyNote({
        title: String(item.title || "").slice(0, 500),
        content: String(item.content || "").slice(0, 50000),
        tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === "string").slice(0, 20) : [],
        pinned: Boolean(item.pinned),
        favorite: Boolean(item.favorite),
        archived: Boolean(item.archived),
        sourceUrl: typeof item.sourceUrl === "string" ? item.sourceUrl : null,
        sourceTitle: typeof item.sourceTitle === "string" ? item.sourceTitle : null,
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now()
      })
    );
  }
  if (cleaned.length === 0) {
    return { valid: false, error: "No usable notes were found in this file." };
  }
  return { valid: true, notes: cleaned };
}

export async function mergeImportedNotes(importedNotes) {
  const existing = await getAllNotes();
  const existingSignatures = new Set(
    existing.map((n) => `${n.title.trim()}::${n.content.trim()}`)
  );
  let addedCount = 0;
  for (const note of importedNotes) {
    const sig = `${note.title.trim()}::${note.content.trim()}`;
    if (existingSignatures.has(sig)) continue; // skip duplicate imports
    existing.unshift(note);
    existingSignatures.add(sig);
    addedCount++;
  }
  await saveAllNotes(existing);
  return addedCount;
}
