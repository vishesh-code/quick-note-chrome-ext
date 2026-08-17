// content.js — shows a small floating "Save Note" button near a text
// selection when the user has opted into that in Settings → Web Clipping.
// The right-click "Save to QuickNotes" menu item works independently of
// this script (it's handled entirely in the background service worker).

(() => {
  let btn = null;
  let currentSelection = "";

  function removeButton() {
    if (btn) {
      btn.remove();
      btn = null;
    }
  }

  function showButton(rect, text) {
    removeButton();
    currentSelection = text;

    btn = document.createElement("button");
    btn.textContent = "Save Note";
    btn.setAttribute("data-quicknotes-floating", "true");
    Object.assign(btn.style, {
      position: "fixed",
      top: `${Math.max(8, rect.top - 38)}px`,
      left: `${Math.min(window.innerWidth - 110, Math.max(8, rect.left))}px`,
      zIndex: 2147483647
    });
    btn.className = "qn-floating-save-btn";

    btn.addEventListener("mousedown", (e) => e.preventDefault()); // don't clear selection
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.textContent = "Saving…";
      chrome.runtime.sendMessage(
        { type: "QN_SAVE_SELECTION", text: currentSelection },
        () => {
          btn.textContent = "Saved ✓";
          setTimeout(removeButton, 900);
        }
      );
    });

    document.documentElement.appendChild(btn);
  }

  async function handleSelectionChange() {
    const settings = await chrome.runtime.sendMessage({ type: "QN_GET_SETTINGS" }).catch(() => null);
    if (!settings?.webClipping?.enabled || !settings?.webClipping?.floatingQuickSave) {
      removeButton();
      return;
    }

    const selection = window.getSelection();
    const text = selection ? selection.toString().trim() : "";

    if (!text || text.length < 2) {
      removeButton();
      return;
    }

    try {
      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      showButton(rect, text);
    } catch {
      removeButton();
    }
  }

  let debounceTimer;
  document.addEventListener("mouseup", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(handleSelectionChange, 80);
  });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("[data-quicknotes-floating]")) removeButton();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") removeButton();
  });
})();
