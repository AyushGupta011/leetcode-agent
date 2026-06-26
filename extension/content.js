// Runs on https://leetcode.com/problems/*
// LeetCode's DOM uses obfuscated/hashed CSS class names that change between
// deploys, so every selector below has multiple fallbacks. If LeetCode ships
// a redesign and scraping breaks, the popup still lets the user manually
// fix the title/language before sending - see popup.js.

function getSlugFromUrl() {
  const match = window.location.pathname.match(/\/problems\/([^/]+)/);
  return match ? match[1] : null;
}

function getTitle() {
  const selectors = [
    '[data-cy="question-title"]',
    'div[class*="text-title-large"]',
    'a[href*="/problems/"][class*="title"]',
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.textContent.trim()) return el.textContent.trim();
  }
  // Fallback: document.title is usually "<n>. <Title> - LeetCode"
  const fromTitle = document.title.split(' - ')[0];
  return fromTitle.replace(/^\d+\.\s*/, '').trim() || 'Unknown Title';
}

function getDifficulty() {
  const candidates = Array.from(document.querySelectorAll('div, span'))
    .filter((el) => el.children.length === 0)
    .map((el) => el.textContent.trim());
  for (const text of candidates) {
    if (text === 'Easy' || text === 'Medium' || text === 'Hard') return text;
  }
  return null;
}

function getTags() {
  // "Topics" pills are usually buttons/links near the bottom of the description tab.
  const tagEls = document.querySelectorAll(
    'a[href*="/tag/"], div[class*="topic"] a, button[class*="topic"]'
  );
  const tags = new Set();
  tagEls.forEach((el) => {
    const t = el.textContent.trim();
    if (t && t.length < 40) tags.add(t);
  });
  return Array.from(tags);
}

function getDescription() {
  const selectors = [
    '[data-track-load="description_content"]',
    'div[class*="question-content"]',
    'div[class*="content__"]',
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.innerText.trim().length > 30) return el.innerText.trim();
  }
  // Last resort: grab the first tab panel's full text.
  const panel = document.querySelector('[role="tabpanel"]');
  return panel ? panel.innerText.trim() : '';
}

// Monaco virtualizes rendered lines as absolutely-positioned .view-line
// elements, so we sort by their CSS "top" offset to reconstruct real order.
function getEditorCode() {
  const editor = document.querySelector('.monaco-editor');
  if (!editor) return null;
  const lines = Array.from(editor.querySelectorAll('.view-lines .view-line'));
  if (lines.length === 0) return null;

  const withTop = lines.map((el) => {
    const style = el.getAttribute('style') || '';
    const match = style.match(/top:\s*(-?\d+(?:\.\d+)?)px/);
    return { top: match ? parseFloat(match[1]) : 0, text: el.textContent };
  });
  withTop.sort((a, b) => a.top - b.top);
  return withTop.map((l) => l.text).join('\n');
}

const KNOWN_LANGUAGES = [
  'python3', 'python', 'java', 'c++', 'cpp', 'c', 'c#', 'javascript',
  'typescript', 'php', 'swift', 'kotlin', 'dart', 'go', 'golang',
  'ruby', 'scala', 'rust', 'racket', 'erlang', 'elixir',
];

function getSelectedLanguage() {
  const buttons = Array.from(document.querySelectorAll('button, span, div'))
    .filter((el) => el.children.length === 0)
    .map((el) => el.textContent.trim());
  for (const text of buttons) {
    if (KNOWN_LANGUAGES.includes(text.toLowerCase())) return text;
  }
  return null; // user can fill this in manually in the popup
}

function scrapeProblem() {
  return {
    slug: getSlugFromUrl(),
    title: getTitle(),
    difficulty: getDifficulty(),
    tags: getTags(),
    description: getDescription(),
    user_code: getEditorCode(),
    user_code_language: getSelectedLanguage(),
    url: window.location.href,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'SCRAPE_PROBLEM') {
    try {
      sendResponse({ ok: true, data: scrapeProblem() });
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  }
  // Returning nothing (undefined) tells Chrome this listener answered synchronously.
});

// ---------------------------------------------------------------------------
// Auto-detect a successful ("Accepted") submission and capture automatically,
// instead of requiring the user to click "Capture" by hand every time.
// ---------------------------------------------------------------------------

let lastAutoCapturedSlug = null;
let lastAutoCapturedAt = 0;

function findAcceptedResultText() {
  // LeetCode renders the verdict inside an element tagged with this locator
  // after a submission finishes judging. Fallback: scan for an exact-match
  // "Accepted" text node near the top of the page (submission result panel).
  const located = document.querySelector('[data-e2e-locator="submission-result"]');
  if (located) return located.textContent.trim();

  const candidates = Array.from(document.querySelectorAll('span, div'))
    .filter((el) => el.children.length === 0)
    .map((el) => el.textContent.trim());
  return candidates.find((t) => t === 'Accepted' || t === 'Wrong Answer' || t === 'Runtime Error') || null;
}

function tryAutoCapture() {
  const verdict = findAcceptedResultText();
  if (verdict !== 'Accepted') return;

  const slug = getSlugFromUrl();
  const now = Date.now();
  // Debounce: don't re-fire for the same problem within 5s of the last capture
  // (MutationObserver can fire many times for the same DOM update).
  if (slug === lastAutoCapturedSlug && now - lastAutoCapturedAt < 5000) return;

  lastAutoCapturedSlug = slug;
  lastAutoCapturedAt = now;

  const data = scrapeProblem();
  if (!data.user_code) return; // don't save an empty/garbage capture

  chrome.storage.local.set({
    pendingCapture: { ...data, capturedAt: now },
  });
  chrome.runtime.sendMessage({ type: 'SUBMISSION_ACCEPTED', data }).catch(() => {
    // background may not be ready yet; harmless if this message is dropped.
  });
}

const submissionObserver = new MutationObserver(() => tryAutoCapture());
submissionObserver.observe(document.body, { childList: true, subtree: true });
