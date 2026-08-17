// background.js — MV3 service worker.
// Responsible for: the right-click "Save to QuickNotes" context menu,
// receiving captured selections from the content script, and stashing
// them so the popup can open straight into a pre-filled editor.

import { getSettings, createEmptyNote, upsertNote } from "./shared/storage.js";

const MENU_ID = "qn-save-selection";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Save to QuickNotes: "%s"',
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  await stagePendingNote({
    content: info.selectionText,
    sourceUrl: tab?.url,
    sourceTitle: tab?.title
  });
  // Open the popup so the user lands straight in the editor.
  try {
    await chrome.action.openPopup();
  } catch {
    // openPopup requires a user gesture in some Chrome versions; the
    // context-menu click itself counts, but guard just in case.
  }
});

// Messages from the content script's floating "Save Note" button.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "QN_SAVE_SELECTION") {
    stagePendingNote({
      content: message.text,
      sourceUrl: sender.tab?.url,
      sourceTitle: sender.tab?.title
    }).then(() => {
      chrome.action.openPopup().catch(() => {});
      sendResponse({ ok: true });
    });
    return true; // keep the message channel open for the async response
  }
  if (message?.type === "QN_GET_SETTINGS") {
    getSettings().then(sendResponse);
    return true;
  }
});

async function stagePendingNote({ content, sourceUrl, sourceTitle }) {
  const settings = await getSettings();
  const note = createEmptyNote({
    content: content.trim(),
    sourceUrl: settings.webClipping.saveSourceUrl ? sourceUrl : null,
    sourceTitle: settings.webClipping.saveSourceTitle ? sourceTitle : null
  });
  // Persist immediately so nothing is lost even if the popup never opens,
  // and separately stash it as "pending" so the popup knows to jump
  // straight into editing it instead of just showing the list.
  await upsertNote(note);
  await chrome.storage.local.set({ qn_pending_note: note });
}
