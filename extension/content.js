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

function getEditorCode() {
  const editors = Array.from(document.querySelectorAll('.monaco-editor'));
  if (editors.length === 0) return null;
  
  let bestCode = null;
  let maxLines = -1;
  
  // Find the editor with the most lines (the main code editor is usually the largest,
  // whereas testcase editors are much smaller).
  for (const editor of editors) {
    const lines = Array.from(editor.querySelectorAll('.view-lines .view-line'));
    if (lines.length > maxLines) {
      maxLines = lines.length;
      const withTop = lines.map((el) => {
        const style = el.getAttribute('style') || '';
        const match = style.match(/top:\s*(-?\d+(?:\.\d+)?)px/);
        return { top: match ? parseFloat(match[1]) : 0, text: el.textContent };
      });
      withTop.sort((a, b) => a.top - b.top);
      bestCode = withTop.map((l) => l.text).join('\n');
    }
  }
  return bestCode;
}

const KNOWN_LANGUAGES = [
  'python3', 'python', 'java', 'c++', 'cpp', 'c', 'c#', 'javascript',
  'typescript', 'php', 'swift', 'kotlin', 'dart', 'go', 'golang',
  'ruby', 'scala', 'rust', 'racket', 'erlang', 'elixir',
];

function getSelectedLanguage(code) {
  // Scrape UI: Find the first element that exactly matches a known language name.
  // The selected language button usually appears in the DOM before the dropdown options.
  const candidates = Array.from(document.querySelectorAll('button, div[role="button"], a, span[class*="text"], div[class*="text"]'))
    .map(el => el.textContent.trim().toLowerCase());
  
  const knownSet = new Set(KNOWN_LANGUAGES);
  for (const c of candidates) {
    if (knownSet.has(c)) return c;
  }
  
  // Fallback: guess from the code itself if UI scraping fails
  if (!code) return null;
  // Monaco editor often uses non-breaking spaces (\xA0) for spacing/indentation.
  const text = code.replace(/\u00A0/g, ' ');
  
  if (text.includes('class Solution:') || text.includes('def ')) return 'python3';
  if (text.includes('#include ') || (text.includes('class Solution') && text.includes('public:'))) return 'cpp';
  if (text.includes('public class ') || (text.includes('class Solution') && text.includes('public'))) return 'java';
  if (text.includes('impl Solution') || text.includes('pub fn ')) return 'rust';
  if (text.includes('func ')) return 'golang';
  if (text.includes('/**\n * @param {') || text.includes('var ') || text.includes('let ') || text.includes('const ')) return 'javascript';
  
  return null; // user can fill this in manually in the popup
}

function scrapeProblem() {
  const code = getEditorCode();
  return {
    slug: getSlugFromUrl(),
    title: getTitle(),
    difficulty: getDifficulty(),
    tags: getTags(),
    description: getDescription(),
    user_code: code,
    user_code_language: getSelectedLanguage(code),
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

// auto detect Accepted submissions and send them to background.js for processing

let lastAutoCapturedSlug = null;
let lastAutoCapturedAt = 0;
let isWaitingForSubmission = false;

// Listen for clicks on the Submit button to avoid false positives 
// from old "Accepted" text on the screen.
// We use true (capture phase) because React might stop propagation!
document.addEventListener('click', (e) => {
  let el = e.target;
  let isSubmit = false;
  
  while (el && el !== document) {
    const text = (el.textContent || '').toLowerCase();
    const locator = el.getAttribute ? el.getAttribute('data-e2e-locator') : '';
    
    // Check if it's the submit button. We use includes() to be safe.
    if ((el.tagName === 'BUTTON' && text.includes('submit')) || locator === 'console-submit-button') {
      isSubmit = true;
      break;
    }
    el = el.parentNode;
  }

  if (isSubmit) {
    isWaitingForSubmission = true;
    setTimeout(() => { isWaitingForSubmission = false; }, 60000);
  }
}, true);

// Also catch the Ctrl+Enter / Cmd+Enter keyboard shortcut for Submit!
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    isWaitingForSubmission = true;
    setTimeout(() => { isWaitingForSubmission = false; }, 60000);
  }
}, true);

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
  if (!isWaitingForSubmission) return;

  const verdict = findAcceptedResultText();
  if (verdict !== 'Accepted') return;

  const slug = getSlugFromUrl();
  const now = Date.now();
  // Debounce: don't re-fire for the same problem within 5s of the last capture
  if (slug === lastAutoCapturedSlug && now - lastAutoCapturedAt < 5000) return;

  lastAutoCapturedSlug = slug;
  lastAutoCapturedAt = now;
  isWaitingForSubmission = false; // consumed the successful submission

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
