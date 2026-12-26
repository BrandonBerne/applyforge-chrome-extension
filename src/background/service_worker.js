/**
 * ApplyForge Background Service Worker (Manifest V3)
 */

import {
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  getProfile,
  getSettings,
  loadTemplateProfile,
  saveSettings,
  upsertJob
} from '../lib/storage.js';
import {
  analyzeJobMatch,
  generateDraft,
  generateTailoredAnswer,
  testAiConnection
} from '../lib/ai.js';

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get([
    STORAGE_KEYS.PROFILE,
    STORAGE_KEYS.SETTINGS,
    STORAGE_KEYS.THEME
  ]);

  if (!existing[STORAGE_KEYS.PROFILE]) {
    const tpl = await loadTemplateProfile();
    await chrome.storage.local.set({ [STORAGE_KEYS.PROFILE]: tpl });
  }
  if (!existing[STORAGE_KEYS.SETTINGS]) {
    await saveSettings(DEFAULT_SETTINGS);
  }
  if (!existing[STORAGE_KEYS.THEME]) {
    await chrome.storage.local.set({ [STORAGE_KEYS.THEME]: 'dark' });
  }

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'applyforge-draft-answer',
      title: 'ApplyForge: Draft AI Answer for Selection / Field',
      contexts: ['selection', 'editable']
    });
    chrome.contextMenus.create({
      id: 'applyforge-save-job',
      title: 'ApplyForge: Save Job to Tracker',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'applyforge-open-panel',
      title: 'ApplyForge: Open Side Panel',
      contexts: ['page']
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;

  if (info.menuItemId === 'applyforge-open-panel' || info.menuItemId === 'applyforge-draft-answer') {
    try {
      await chrome.sidePanel.open({ tabId: tab.id });
    } catch {
      // ignore if browser restricts
    }
    if (info.menuItemId === 'applyforge-draft-answer' && info.selectionText) {
      await chrome.storage.local.set({
        applyforge_pending_question: {
          question: info.selectionText.trim(),
          timestamp: Date.now()
        }
      });
    }
  } else if (info.menuItemId === 'applyforge-save-job') {
    try {
      const scraped = await ensureContentScriptAndSend(tab.id, { type: 'SCRAPE_JOB' });
      if (scraped?.ok) {
        await upsertJob({
          company: scraped.data.company,
          title: scraped.data.title,
          url: scraped.data.url || tab.url,
          ats: scraped.data.ats,
          status: 'Saved'
        });
      }
    } catch {
      await upsertJob({
        company: new URL(tab.url || 'https://example.com').hostname.replace(/^www\./, ''),
        title: tab.title || 'Saved Job',
        url: tab.url || '',
        status: 'Saved'
      });
    }
  }
});

async function ensureContentScriptAndSend(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/content/content.js']
    });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case 'OPEN_SIDEPANEL': {
          const tabId = msg.tabId || sender.tab?.id;
          if (tabId) {
            await chrome.sidePanel.open({ tabId });
          }
          sendResponse({ ok: true });
          break;
        }

        case 'OPEN_SIDEPANEL_DRAFT': {
          const tabId = msg.tabId || sender.tab?.id;
          if (msg.question || msg.fieldContext) {
            await chrome.storage.local.set({
              applyforge_pending_question: {
                question: msg.question || '',
                fieldContext: msg.fieldContext || '',
                timestamp: Date.now()
              }
            });
          }
          if (tabId) {
            await chrome.sidePanel.open({ tabId });
          }
          sendResponse({ ok: true });
          break;
        }

        case 'SAVE_JOB_FROM_CONTENT': {
          const result = await upsertJob(msg.job || {});
          sendResponse({ ok: true, ...result });
          break;
        }

        case 'AI_TEST_CONNECTION': {
          const settings = msg.settings || (await getSettings());
          const res = await testAiConnection(settings);
          sendResponse({ ok: true, data: res });
          break;
        }

        case 'AI_DRAFT_ANSWER': {
          const [settings, profile] = await Promise.all([getSettings(), getProfile()]);
          const answer = await generateTailoredAnswer({
            settings,
            profile,
            question: msg.question,
            fieldContext: msg.fieldContext,
            jobData: msg.jobData
          });
          sendResponse({ ok: true, answer });
          break;
        }

        case 'AI_MATCH_SCORE': {
          const [settings, profile] = await Promise.all([getSettings(), getProfile()]);
          const analysis = await analyzeJobMatch({
            settings,
            profile,
            jobData: msg.jobData
          });
          sendResponse({ ok: true, analysis });
          break;
        }

        case 'AI_GENERATE_DRAFT': {
          const [settings, profile] = await Promise.all([getSettings(), getProfile()]);
          const draft = await generateDraft({
            settings,
            profile,
            jobData: msg.jobData,
            kind: msg.kind,
            customNotes: msg.customNotes
          });
          sendResponse({ ok: true, draft });
          break;
        }

        case 'RELAY_TO_ACTIVE_TAB': {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!activeTab?.id) {
            sendResponse({ ok: false, error: 'No active tab found.' });
            break;
          }
          const resp = await ensureContentScriptAndSend(activeTab.id, msg.payload);
          sendResponse(resp || { ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${msg?.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
});
