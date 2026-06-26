// Service worker. Two jobs:
//   1. Manual mode: badge the icon when content.js auto-captures an Accepted
//      submission, so the user knows to open the popup.
//   2. Auto mode (if enabled in settings): run the FULL pipeline itself -
//      call /solve, then /github/upload to the configured default repo -
//      with no popup interaction needed at all, and notify the user of the
//      result via chrome.notifications.

const DEFAULTS = {
  backendUrl: 'http://localhost:8000',
  explanationLanguage: 'english',
  autoMode: false,
  defaultRepo: '',
};

async function getSettings() {
  const stored = await chrome.storage.local.get([
    'backendUrl', 'explanationLanguage', 'autoMode', 'defaultRepo', 'jwtToken', 'githubUsername',
  ]);
  return { ...DEFAULTS, ...stored };
}

async function apiFetch(path, options, settings) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (settings.jwtToken) headers.Authorization = `Bearer ${settings.jwtToken}`;

  const resp = await fetch(`${settings.backendUrl}${path}`, { ...options, headers });
  if (!resp.ok) {
    let detail = resp.statusText;
    try {
      const body = await resp.json();
      detail = body.detail || JSON.stringify(body);
    } catch (_) {
      /* ignore */
    }
    throw new Error(`${resp.status}: ${detail}`);
  }
  return resp.json();
}

function setBadge(tabId, text, color) {
  if (!tabId) return;
  chrome.action.setBadgeText({ text, tabId });
  if (color) chrome.action.setBadgeBackgroundColor({ color, tabId });
}

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
  });
}

async function runAutoPipeline(data, tabId) {
  const settings = await getSettings();

  if (!settings.jwtToken) {
    notify('LeetCode Interview Agent', 'GitHub not connected. Open the extension and click "Connect GitHub", then resubmit.');
    setBadge(tabId, '!', '#dc2626');
    return; // pendingCapture stays in storage so the popup can still pick it up manually
  }
  if (!settings.defaultRepo) {
    notify('LeetCode Interview Agent', 'No default repo set for auto-upload. Open extension settings and pick one.');
    setBadge(tabId, '!', '#dc2626');
    return;
  }
  if (!data.user_code || !data.user_code_language) {
    notify('LeetCode Interview Agent', `Captured "${data.title || 'problem'}" but couldn't read code/language automatically - open the extension to finish manually.`);
    setBadge(tabId, '1', '#16a34a');
    return;
  }

  try {
    setBadge(tabId, '\u2026', '#2563eb'); // ellipsis, "working"

    const solveResp = await apiFetch(
      '/solve',
      {
        method: 'POST',
        body: JSON.stringify({
          slug: data.slug || 'unknown-problem',
          title: data.title || 'Unknown Title',
          difficulty: data.difficulty,
          tags: data.tags || [],
          description: data.description || '',
          user_code: data.user_code,
          user_code_language: data.user_code_language,
          explanation_language: settings.explanationLanguage,
        }),
      },
      settings
    );

    const uploadResp = await apiFetch(
      '/github/upload',
      {
        method: 'POST',
        body: JSON.stringify({
          repo_full_name: settings.defaultRepo,
          problem_slug: data.slug || 'unknown-problem',
          problem_title: data.title || 'Unknown Title',
          user_code: data.user_code,
          user_code_language: data.user_code_language,
          result: solveResp.result,
        }),
      },
      settings
    );

    await chrome.storage.local.remove(['pendingCapture']);
    setBadge(tabId, '\u2713', '#16a34a'); // checkmark
    notify(
      'Pushed to GitHub',
      `${data.title || data.slug} -> ${settings.defaultRepo} (${uploadResp.files.length} files)`
    );
  } catch (err) {
    setBadge(tabId, '!', '#dc2626');
    notify('LeetCode Interview Agent failed', String(err.message || err));
    // pendingCapture is left in storage so the user can retry from the popup.
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === 'SUBMISSION_ACCEPTED') {
    const tabId = sender.tab?.id;
    getSettings().then((settings) => {
      if (settings.autoMode) {
        runAutoPipeline(message.data, tabId);
      } else {
        setBadge(tabId, '1', '#16a34a'); // manual mode: just flag it for the user
      }
    });
  }

  if (message?.type === 'CLEAR_BADGE_ALL_TABS') {
    chrome.tabs.query({ url: 'https://leetcode.com/problems/*' }, (tabs) => {
      tabs.forEach((tab) => chrome.action.setBadgeText({ text: '', tabId: tab.id }));
    });
  }
});
