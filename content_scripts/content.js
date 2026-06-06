/**
 * Content Script - Orchestrates the marginalia reading flow over CHUNKS.
 */

let parser = null;
let sidebar = null;
let currentPageId = null;
let isInitialized = false;
let settings = { granularity: 'medium', focusMode: true };

/** Load user settings from chrome.storage (granularity + focus mode). */
async function loadSettings() {
  try {
    const stored = await chrome.storage.sync.get(['granularity', 'focusMode']);
    if (stored.granularity) settings.granularity = stored.granularity;
    if (typeof stored.focusMode === 'boolean') settings.focusMode = stored.focusMode;
  } catch (e) {
    // keep defaults
  }
}

/** Initialize Marginalia on the current page. */
async function initMarginalia() {
  if (isInitialized) return;

  await loadSettings();
  injectFont();

  if (isPaywalledContent()) {
    showWarningBanner('This page looks restricted. Marginalia may not detect all text.');
  }

  const budget = ParagraphParser.GRANULARITY[settings.granularity] || ParagraphParser.GRANULARITY.medium;
  parser = new ParagraphParser({ wordBudget: budget });

  const chunks = await parser.detectParagraphs();
  if (chunks.length === 0) {
    showWarningBanner('No readable passages detected on this page.');
    return;
  }
  console.log(`Marginalia: ${chunks.length} chunks (${parser.getSubstantiveCount()} need summaries)`);

  sidebar = new Sidebar();
  sidebar.create();
  sidebar.bind(chunks);
  document.body.classList.add('marginalia-active');

  sidebar.onNext(async (newIndex) => { await navigateToChunk(newIndex); });
  sidebar.onSummaryChange(async (index, data) => { await saveSummaryToStorage(index, data); });
  sidebar.onSkip((index) => { console.log('Marginalia: skipped passage', index + 1); });
  sidebar.onClose(() => { teardown(); });

  await savePageData(chunks);
  await restoreExistingData();

  await navigateToChunk(findResumeIndex());
  isInitialized = true;

  // Re-chunk live when the user changes granularity in the popup.
  chrome.storage.onChanged.addListener(handleSettingsChange);
}

/** React to live settings changes (granularity / focus mode). */
async function handleSettingsChange(changes, area) {
  if (area !== 'sync' || !isInitialized) return;
  let needReChunk = false;
  if (changes.granularity) { settings.granularity = changes.granularity.newValue; needReChunk = true; }
  if (changes.focusMode) {
    settings.focusMode = changes.focusMode.newValue;
    parser.applyFocusMask(parser.getParagraph(sidebar.currentIndex)?.index ?? 0, settings.focusMode);
  }
  if (needReChunk) {
    const budget = ParagraphParser.GRANULARITY[settings.granularity] || ParagraphParser.GRANULARITY.medium;
    parser.clearHighlights();
    parser.clearFocusMask();
    parser.setWordBudget(budget);
    await parser.detectParagraphs();
    sidebar.bind(parser.chunks);
    await savePageData(parser.chunks);
    await navigateToChunk(0);
  }
}

/** Inject the bundled handwriting font (CSS files can't resolve extension URLs). */
function injectFont() {
  if (document.getElementById('marginalia-font')) return;
  const url = chrome.runtime.getURL('fonts/Caveat.ttf');
  const style = document.createElement('style');
  style.id = 'marginalia-font';
  style.textContent = `@font-face{font-family:'Marginalia Hand';src:url('${url}') format('truetype');font-weight:400 700;font-display:swap;}`;
  (document.head || document.documentElement).appendChild(style);
}

/** Check if content is paywalled or in an iframe. */
function isPaywalledContent() {
  const paywallSelectors = ['.paywall', '[class*="paywall"]', '[class*="subscription"]', '#gateway-content'];
  for (const selector of paywallSelectors) {
    if (document.querySelector(selector)) return true;
  }
  if (window.self !== window.top) return true;
  return false;
}

function showWarningBanner(message) {
  const banner = document.createElement('div');
  banner.id = 'marginalia-warning';
  banner.style.cssText = `position:fixed;top:0;left:0;right:0;background:#f59e0b;color:#0f0f0f;padding:12px 20px;text-align:center;font-family:-apple-system,system-ui,sans-serif;font-size:14px;font-weight:600;z-index:2147483647;box-shadow:0 2px 4px rgba(0,0,0,0.2);`;
  banner.textContent = message;
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 5000);
}

/** Save page + chunk metadata to storage. */
async function savePageData(chunks) {
  const pageResponse = await chrome.runtime.sendMessage({
    action: 'savePage',
    data: { url: window.location.href, title: document.title }
  });
  if (pageResponse.success) {
    currentPageId = pageResponse.page_id;
    for (const chunk of chunks) {
      await chrome.runtime.sendMessage({
        action: 'saveParagraph',
        data: {
          page_id: currentPageId,
          index: chunk.index,
          content_hash: chunk.content_hash,
          dom_path: chunk.dom_path
        }
      });
    }
  }
}

/** Restore summaries saved on a previous visit. */
async function restoreExistingData() {
  const response = await chrome.runtime.sendMessage({
    action: 'getAllDataForPage',
    url: window.location.href
  });
  if (response.success && response.data) {
    sidebar.loadSummaries(response.data.summaries || {});
  }
}

/** Resume at the first chunk that still needs work. */
function findResumeIndex() {
  const summaries = sidebar.getSummaries();
  for (const chunk of parser.chunks) {
    if (chunk.type !== 'substantive') continue;
    const s = summaries[chunk.index];
    const done = chunk.substantiveIndex <= 1
      ? !!(s && s.local)
      : !!(s && s.local && s.cumulative);
    if (!done) return chunk.index;
  }
  return 0;
}

/** Navigate to a chunk: highlight, focus-mask, render card. */
async function navigateToChunk(index) {
  const total = parser.getCount();
  if (index < 0) return;
  if (index >= total) { showCompletion(); return; }

  const chunk = parser.getParagraph(index);
  parser.highlightParagraph(index);
  parser.applyFocusMask(index, settings.focusMode);
  sidebar.updateForChunk(chunk, total);
}

/** Show a completion state when all chunks are done. */
function showCompletion() {
  parser.clearFocusMask();
  parser.clearHighlights();
  const step = document.getElementById('mg-step');
  if (step) step.textContent = 'Article complete ✨';
  ['mg-next', 'mg-skip', 'mg-prev'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.disabled = true;
  });
  // Open the review so the finished study guide is right there.
  const panel = document.getElementById('mg-review-panel');
  if (panel && panel.classList.contains('hidden') && sidebar) sidebar.toggleReview();
}

/** Persist a summary for a chunk. */
async function saveSummaryToStorage(index, summaryData) {
  if (!currentPageId) return;
  const paragraphsResponse = await chrome.runtime.sendMessage({
    action: 'getParagraphsByPage',
    page_id: currentPageId
  });
  if (!paragraphsResponse.success) return;
  const paragraph = paragraphsResponse.paragraphs.find(p => p.index === index);
  if (!paragraph) return;

  if (summaryData.local) {
    await chrome.runtime.sendMessage({
      action: 'saveSummary',
      data: {
        paragraph_id: paragraph.paragraph_id,
        type: summaryData.type === 'single' ? 'single' : 'local',
        text: summaryData.local
      }
    });
  }
  if (summaryData.cumulative) {
    await chrome.runtime.sendMessage({
      action: 'saveSummary',
      data: { paragraph_id: paragraph.paragraph_id, type: 'cumulative', text: summaryData.cumulative }
    });
  }
}

/** Tear down all UI + page modifications. */
function teardown() {
  if (parser) {
    parser.clearHighlights();
    parser.clearFocusMask();
  }
  if (sidebar) sidebar.destroy(false);
  document.body.classList.remove('marginalia-active');
  chrome.storage.onChanged.removeListener(handleSettingsChange);
  isInitialized = false;
}

// Listen for toggle messages from the popup.
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'toggle') {
    if (sidebar && sidebar.exists()) {
      teardown();
      sendResponse({ active: false });
    } else {
      initMarginalia();
      sendResponse({ active: true });
    }
  }
  return true;
});
