import {
  getAllNotes,
  upsertNote,
  deleteNote,
  getSettings,
  createEmptyNote
} from "../shared/storage.js";
import {
  debounce,
  escapeHtml,
  timeAgo,
  wordCount,
  parseTags,
  matchesQuery,
  copyToClipboard,
  buildCopyText,
  sortNotes,
  allTagsFrom
} from "../shared/utils.js";
import { applyTheme } from "../shared/theme.js";

applyTheme();

// ---------------- State ----------------
let notes = [];
let settings = null;
let activeFilter = "all"; // all | pinned | favorites | recent | archived | quickcopy | tag:<name>
let searchQuery = "";
let sortMode = "updated";
let editingNoteId = null;
let editorDirty = false;
let lastDeleted = null;
let undoTimer = null;

// ---------------- DOM refs ----------------
const $ = (sel) => document.querySelector(sel);
const searchInput = $("#search-input");
const noteList = $("#note-list");
const emptyState = $("#empty-state");
const emptyTitle = $("#empty-title");
const emptyCopy = $("#empty-copy");
const viewTitle = $("#view-title");
const sortSelect = $("#sort-select");
const tagListEl = $("#tag-list");

const editorPanel = $("#editor-panel");
const editorScrim = $("#editor-scrim");
const editorTitle = $("#editor-title");
const editorContent = $("#editor-content");
const editorTags = $("#editor-tags");
const editorCounts = $("#editor-counts");
const editorAutosaveStatus = $("#editor-autosave-status");
const editorSourceRow = $("#editor-source");
const editorSourceLink = $("#editor-source-link");
const copyMenu = $("#editor-copy-menu");

const toastEl = $("#toast");
const undoToastEl = $("#undo-toast");

const FILTER_LABELS = {
  all: "All Notes",
  pinned: "Pinned",
  favorites: "Favorites",
  recent: "Recent",
  archived: "Archive",
  quickcopy: "Quick Copy"
};

// ---------------- Init ----------------
async function init() {
  [notes, settings] = await Promise.all([getAllNotes(), getSettings()]);
  sortSelect.value = sortMode;

  const queryView = new URLSearchParams(location.search).get("view");
  if (queryView && FILTER_LABELS[queryView]) {
    activeFilter = queryView;
  } else if (settings.defaultView && FILTER_LABELS[settings.defaultView]) {
    activeFilter = settings.defaultView;
  }

  render();

  // If opened via context menu "Save selection", background sets a pending note.
  chrome.storage.local.get("qn_pending_note", (res) => {
    if (res.qn_pending_note) {
      openEditor(res.qn_pending_note);
      chrome.storage.local.remove("qn_pending_note");
    }
  });
}

// ---------------- Rendering ----------------
function computeCounts() {
  const active = notes.filter((n) => !n.archived);
  return {
    all: active.length,
    pinned: active.filter((n) => n.pinned).length,
    favorites: active.filter((n) => n.favorite).length,
    archived: notes.filter((n) => n.archived).length
  };
}

function getFilteredNotes() {
  let list = notes;

  if (activeFilter === "archived") {
    list = list.filter((n) => n.archived);
  } else {
    list = list.filter((n) => !n.archived);
    if (activeFilter === "pinned") list = list.filter((n) => n.pinned);
    else if (activeFilter === "favorites") list = list.filter((n) => n.favorite);
    else if (activeFilter === "recent") {
      list = [...list]
        .filter((n) => n.lastCopiedAt)
        .sort((a, b) => b.lastCopiedAt - a.lastCopiedAt)
        .slice(0, 20);
    } else if (activeFilter.startsWith("tag:")) {
      const tag = activeFilter.slice(4);
      list = list.filter((n) => n.tags.includes(tag));
    }
  }

  if (searchQuery) list = list.filter((n) => matchesQuery(n, searchQuery));

  if (activeFilter !== "recent") {
    if (sortMode === "created") {
      list = [...list].sort((a, b) => b.createdAt - a.createdAt);
    } else if (sortMode === "title") {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title));
    } else {
      list = sortNotes(list);
    }
  }
  return list;
}

function render() {
  renderSidebarCounts();
  renderTagList();

  viewTitle.textContent = activeFilter.startsWith("tag:")
    ? `#${activeFilter.slice(4)}`
    : FILTER_LABELS[activeFilter] || "Notes";

  document.querySelectorAll(".nav-item[data-filter]").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.filter === activeFilter);
  });

  if (activeFilter === "quickcopy") {
    renderQuickCopy();
    return;
  }

  const list = getFilteredNotes();
  noteList.hidden = list.length === 0;
  emptyState.hidden = list.length !== 0;

  if (list.length === 0) {
    if (searchQuery) {
      emptyTitle.textContent = "No notes match your search.";
      emptyCopy.textContent = "Try a different keyword or clear the search.";
      $("#empty-cta").hidden = true;
    } else if (activeFilter === "archived") {
      emptyTitle.textContent = "Archive is empty";
      emptyCopy.textContent = "Notes you archive instead of delete will show up here.";
      $("#empty-cta").hidden = true;
    } else {
      emptyTitle.textContent = "No notes yet";
      emptyCopy.textContent = "Create your first note and keep your frequently used text one click away.";
      $("#empty-cta").hidden = false;
    }
    return;
  }

  noteList.innerHTML = list.map(renderCard).join("");
  attachCardListeners();
}

function renderCard(note) {
  const preview = escapeHtml(note.content.slice(0, 160));
  const tagsHtml = note.tags
    .slice(0, 4)
    .map((t) => `<span class="note-tag">#${escapeHtml(t)}</span>`)
    .join("");
  return `
    <div class="note-card" role="listitem" data-id="${note.id}">
      <div class="note-card-top">
        <h3 class="note-title">${escapeHtml(note.title)}</h3>
        <div class="note-badges">
          ${note.pinned ? '<span class="note-badge" title="Pinned">📌</span>' : ""}
          ${note.favorite ? '<span class="note-badge" title="Favorite">⭐</span>' : ""}
        </div>
      </div>
      <p class="note-preview">${preview}</p>
      ${tagsHtml ? `<div class="note-tags">${tagsHtml}</div>` : ""}
      <div class="note-card-bottom">
        <span class="note-updated">Updated ${timeAgo(note.updatedAt)}</span>
        <div class="note-actions">
          <button class="icon-btn ${note.pinned ? "is-on" : ""}" data-action="pin" title="Pin" aria-label="Pin note">📌</button>
          <button class="icon-btn ${note.favorite ? "is-on" : ""}" data-action="favorite" title="Favorite" aria-label="Favorite note">⭐</button>
          <button class="icon-btn" data-action="edit" title="Edit" aria-label="Edit note">✏️</button>
          <button class="copy-chip" data-action="copy" data-id="${note.id}">Copy</button>
        </div>
      </div>
    </div>
  `;
}

function renderQuickCopy() {
  const list = (searchQuery
    ? notes.filter((n) => !n.archived && matchesQuery(n, searchQuery))
    : notes.filter((n) => !n.archived)
  );
  const sorted = sortNotes(list);
  noteList.hidden = sorted.length === 0;
  emptyState.hidden = sorted.length !== 0;
  if (sorted.length === 0) {
    emptyTitle.textContent = searchQuery ? "No notes match your search." : "No notes yet";
    emptyCopy.textContent = searchQuery
      ? "Try a different keyword or clear the search."
      : "Save a note to see it here for instant one-click copying.";
    $("#empty-cta").hidden = Boolean(searchQuery);
    return;
  }
  noteList.innerHTML = sorted
    .map(
      (n) => `
      <div class="qc-row" data-id="${n.id}">
        <span class="qc-row-title">${escapeHtml(n.title) || "<em>Untitled</em>"}</span>
        ${n.tags[0] ? `<span class="qc-row-tags">#${escapeHtml(n.tags[0])}</span>` : ""}
        <button class="copy-chip" data-action="copy" data-id="${n.id}">Copy</button>
      </div>`
    )
    .join("");
  attachCardListeners();
}

function renderSidebarCounts() {
  const c = computeCounts();
  $("#count-all").textContent = c.all;
  $("#count-pinned").textContent = c.pinned;
  $("#count-favorites").textContent = c.favorites;
  $("#count-archived").textContent = c.archived;
}

function renderTagList() {
  const tags = allTagsFrom(notes);
  if (tags.length === 0) {
    tagListEl.innerHTML = `<div class="tag-empty">No tags yet</div>`;
    return;
  }
  tagListEl.innerHTML = tags
    .slice(0, 10)
    .map(
      ([tag, count]) => `
      <button class="tag-pill ${activeFilter === "tag:" + tag ? "is-active" : ""}" data-tag="${escapeHtml(tag)}">
        <span>#${escapeHtml(tag)}</span>
        <span class="tag-pill-count">${count}</span>
      </button>`
    )
    .join("");
}

// ---------------- Card interactions ----------------
function attachCardListeners() {
  noteList.querySelectorAll(".note-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-action]")) return;
      openEditor(notes.find((n) => n.id === card.dataset.id));
    });
  });

  noteList.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const card = btn.closest("[data-id]");
      const id = card.dataset.id;
      const note = notes.find((n) => n.id === id);
      if (!note) return;
      const action = btn.dataset.action;

      if (action === "pin") {
        note.pinned = !note.pinned;
        note.updatedAt = Date.now();
        await upsertNote(note);
        render();
      } else if (action === "favorite") {
        note.favorite = !note.favorite;
        note.updatedAt = Date.now();
        await upsertNote(note);
        render();
      } else if (action === "edit") {
        openEditor(note);
      } else if (action === "copy") {
        await doCopy(note, { includeTitle: settings.copyTitleWithContent }, btn);
      }
    });
  });
}

async function doCopy(note, { includeTitle }, triggerEl) {
  const text = buildCopyText(note, { includeTitle });
  const ok = await copyToClipboard(text);
  if (ok) {
    note.lastCopiedAt = Date.now();
    await upsertNote(note);
    if (triggerEl) flashCopied(triggerEl);
    if (settings.showCopiedToast) showToast("Copied!");
  } else {
    showToast("Couldn't copy — check clipboard permission.");
  }
}

function flashCopied(el) {
  const original = el.textContent;
  el.textContent = "Copied ✓";
  el.classList.add("is-copied");
  setTimeout(() => {
    el.textContent = original;
    el.classList.remove("is-copied");
  }, 1200);
}

// ---------------- Editor ----------------
function openEditor(note) {
  editingNoteId = note.id;
  editorDirty = false;
  editorTitle.value = note.title;
  editorContent.value = note.content;
  editorTags.value = note.tags.map((t) => `#${t}`).join(" ");
  updateEditorCounts();

  if (note.sourceUrl) {
    editorSourceRow.hidden = false;
    editorSourceLink.href = note.sourceUrl;
    editorSourceLink.textContent = note.sourceTitle || note.sourceUrl;
  } else {
    editorSourceRow.hidden = true;
  }

  editorPanel.classList.add("is-open");
  editorPanel.setAttribute("aria-hidden", "false");
  editorScrim.hidden = false;
  requestAnimationFrame(() => editorScrim.classList.add("is-visible"));
  editorTitle.focus();
}

function closeEditor({ skipSave } = {}) {
  if (!skipSave && editorDirty) saveEditorNote();
  editorPanel.classList.remove("is-open");
  editorPanel.setAttribute("aria-hidden", "true");
  editorScrim.classList.remove("is-visible");
  setTimeout(() => (editorScrim.hidden = true), 200);
  editingNoteId = null;
  copyMenu.hidden = true;
}

function getEditingNote() {
  return notes.find((n) => n.id === editingNoteId);
}

function updateEditorCounts() {
  const content = editorContent.value;
  editorCounts.textContent = `${wordCount(content)} words · ${content.length.toLocaleString()} characters`;
}

const autosave = debounce(async () => {
  if (!editingNoteId) return;
  await saveEditorNote();
  editorAutosaveStatus.textContent = "Saved";
  setTimeout(() => (editorAutosaveStatus.textContent = ""), 1400);
}, 600);

async function saveEditorNote() {
  let note = getEditingNote();
  const isNew = !note;
  if (!note) {
    // The draft was opened but never persisted (e.g. "New note" before any
    // autosave fired) — create it now, keeping the id the editor already has
    // so editingNoteId stays valid.
    note = createEmptyNote({ id: editingNoteId });
    notes.unshift(note);
  }
  note.title = editorTitle.value.trim();
  note.content = editorContent.value;
  note.tags = parseTags(editorTags.value);
  note.updatedAt = Date.now();
  await upsertNote(note);
  editingNoteId = note.id;
  editorDirty = false;
  render();
  return note;
}

$("#editor-close").addEventListener("click", () => closeEditor());
editorScrim.addEventListener("click", () => closeEditor());

[editorTitle, editorContent, editorTags].forEach((el) => {
  el.addEventListener("input", () => {
    editorDirty = true;
    if (el === editorContent) updateEditorCounts();
    if (settings?.autoSave) autosave();
  });
});

$("#editor-save").addEventListener("click", async () => {
  await saveEditorNote();
  showToast("Note saved");
});

$("#editor-delete").addEventListener("click", async () => {
  const note = getEditingNote();
  if (!note) return closeEditor({ skipSave: true });
  const proceed = settings.confirmBeforeDelete
    ? confirm("Delete this note? This can be undone for a few seconds.")
    : true;
  if (!proceed) return;
  lastDeleted = await deleteNote(note.id);
  notes = notes.filter((n) => n.id !== note.id);
  closeEditor({ skipSave: true });
  render();
  showUndoToast();
});

$("#editor-duplicate").addEventListener("click", async () => {
  const note = getEditingNote();
  if (!note) return;
  const copy = createEmptyNote({
    title: note.title ? `${note.title} (copy)` : "",
    content: note.content,
    tags: [...note.tags]
  });
  notes.unshift(copy);
  await upsertNote(copy);
  openEditor(copy);
  render();
  showToast("Note duplicated");
});

$("#editor-clear-format").addEventListener("click", () => {
  editorContent.value = editorContent.value
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  editorDirty = true;
  updateEditorCounts();
  if (settings?.autoSave) autosave();
});

$("#editor-copy").addEventListener("click", async () => {
  const note = getEditingNote() || { title: editorTitle.value, content: editorContent.value };
  await doCopy(note, { includeTitle: settings.copyTitleWithContent }, $("#editor-copy"));
});

$("#editor-copy-caret").addEventListener("click", (e) => {
  e.stopPropagation();
  copyMenu.hidden = !copyMenu.hidden;
});
document.addEventListener("click", () => (copyMenu.hidden = true));
copyMenu.querySelectorAll("button").forEach((btn) => {
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const mode = btn.dataset.copy;
    const note = getEditingNote() || { title: editorTitle.value, content: editorContent.value };
    const text =
      mode === "title" ? note.title : mode === "content" ? note.content : buildCopyText(note, { includeTitle: true });
    const ok = await copyToClipboard(text);
    copyMenu.hidden = true;
    showToast(ok ? "Copied!" : "Couldn't copy");
  });
});

// ---------------- Undo delete ----------------
function showUndoToast() {
  clearTimeout(undoTimer);
  undoToastEl.hidden = false;
  requestAnimationFrame(() => undoToastEl.classList.add("is-visible"));
  undoTimer = setTimeout(() => {
    undoToastEl.classList.remove("is-visible");
    setTimeout(() => (undoToastEl.hidden = true), 200);
    lastDeleted = null;
  }, 6000);
}

$("#undo-btn").addEventListener("click", async () => {
  if (!lastDeleted) return;
  notes.unshift(lastDeleted);
  await upsertNote(lastDeleted);
  lastDeleted = null;
  clearTimeout(undoTimer);
  undoToastEl.classList.remove("is-visible");
  setTimeout(() => (undoToastEl.hidden = true), 200);
  render();
  showToast("Note restored");
});

// ---------------- Toast ----------------
let toastTimer;
function showToast(msg) {
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add("is-visible"));
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("is-visible");
    setTimeout(() => (toastEl.hidden = true), 200);
  }, 1600);
}

// ---------------- Sidebar / search / sort ----------------
document.querySelectorAll(".nav-item[data-filter]").forEach((el) => {
  el.addEventListener("click", () => {
    activeFilter = el.dataset.filter;
    render();
  });
});

tagListEl.addEventListener("click", (e) => {
  const pill = e.target.closest(".tag-pill");
  if (!pill) return;
  const tag = pill.dataset.tag;
  activeFilter = activeFilter === `tag:${tag}` ? "all" : `tag:${tag}`;
  render();
});

searchInput.addEventListener(
  "input",
  debounce((e) => {
    searchQuery = e.target.value.trim();
    render();
  }, 120)
);

sortSelect.addEventListener("change", (e) => {
  sortMode = e.target.value;
  render();
});

$("#new-note-btn").addEventListener("click", () => openEditor(createEmptyNote()));
$("#empty-cta").addEventListener("click", () => openEditor(createEmptyNote()));
$("#settings-btn").addEventListener("click", () => chrome.runtime.openOptionsPage());

// ---------------- Keyboard shortcuts ----------------
document.addEventListener("keydown", (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "k") {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  } else if (mod && e.key.toLowerCase() === "n") {
    e.preventDefault();
    openEditor(createEmptyNote());
  } else if (mod && e.shiftKey && e.key.toLowerCase() === "c") {
    e.preventDefault();
    const note = getEditingNote();
    if (note) doCopy(note, { includeTitle: settings.copyTitleWithContent }, $("#editor-copy"));
  } else if (e.key === "Escape" && editingNoteId) {
    closeEditor();
  }
});

init();
