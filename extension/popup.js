const DEFAULTS = {
  backendUrl: 'http://localhost:8000',
  explanationLanguage: 'english',
  autoMode: false,
  defaultRepo: '',
};

let state = {
  jwtToken: null,
  githubUsername: null,
  lastSolveResult: null, // SolveResult from backend, used at upload time
};

const $ = (id) => document.getElementById(id);

function setStatus(text, isError = false) {
  const bar = $('statusBar');
  bar.textContent = text;
  bar.style.color = isError ? '#b00020' : '#555';
}

async function getSettings() {
  const stored = await chrome.storage.local.get([
    'backendUrl', 'explanationLanguage', 'autoMode', 'defaultRepo',
  ]);
  return { ...DEFAULTS, ...stored };
}

async function getAuth() {
  const stored = await chrome.storage.local.get(['jwtToken', 'githubUsername']);
  return stored;
}

async function apiFetch(path, options = {}) {
  const { backendUrl } = await getSettings();
  const auth = await getAuth();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (auth.jwtToken) headers.Authorization = `Bearer ${auth.jwtToken}`;

  const resp = await fetch(`${backendUrl}${path}`, { ...options, headers });
  if (!resp.ok) {
    let detail = resp.statusText;
    try {
      const body = await resp.json();
      detail = body.detail || JSON.stringify(body);
    } catch (_) {
      /* ignore parse errors */
    }
    throw new Error(`${resp.status}: ${detail}`);
  }
  return resp.json();
}

// --- Settings panel -------------------------------------------------------

async function populateDefaultRepoOptions(selectedValue) {
  const select = $('defaultRepoSelect');
  const auth = await getAuth();
  if (!auth.jwtToken) {
    select.innerHTML = '<option value="">Connect GitHub first</option>';
    return;
  }
  try {
    const repos = await apiFetch('/github/repos');
    select.innerHTML = '<option value="">-- choose a repo --</option>';
    repos.forEach((repo) => {
      const opt = document.createElement('option');
      opt.value = repo.full_name;
      opt.textContent = `${repo.full_name}${repo.private ? ' (private)' : ''}`;
      select.appendChild(opt);
    });
    if (selectedValue) select.value = selectedValue;
  } catch (err) {
    select.innerHTML = '<option value="">Failed to load repos</option>';
  }
}

async function initSettingsUI() {
  const settings = await getSettings();
  $('backendUrl').value = settings.backendUrl;
  $('explanationLanguage').value = settings.explanationLanguage;
  $('autoMode').checked = settings.autoMode;
  await populateDefaultRepoOptions(settings.defaultRepo);
}

$('settingsToggle').addEventListener('click', async () => {
  $('settingsPanel').classList.toggle('hidden');
  if (!$('settingsPanel').classList.contains('hidden')) {
    const settings = await getSettings();
    await populateDefaultRepoOptions(settings.defaultRepo);
  }
});

$('saveSettings').addEventListener('click', async () => {
  const autoMode = $('autoMode').checked;
  const defaultRepo = $('defaultRepoSelect').value;

  if (autoMode && !defaultRepo) {
    setStatus('Pick a default repo before enabling auto mode.', true);
    return;
  }

  await chrome.storage.local.set({
    backendUrl: $('backendUrl').value.trim().replace(/\/$/, ''),
    explanationLanguage: $('explanationLanguage').value,
    autoMode,
    defaultRepo,
  });
  setStatus(
    autoMode
      ? `Auto mode ON - new Accepted submissions will be pushed straight to ${defaultRepo}.`
      : 'Settings saved.'
  );
  $('settingsPanel').classList.add('hidden');
});

// --- GitHub OAuth ----------------------------------------------------------

async function refreshAuthUI() {
  const auth = await getAuth();
  if (auth.jwtToken && auth.githubUsername) {
    $('authStatus').textContent = `Connected as ${auth.githubUsername}`;
    $('connectGithub').textContent = 'Reconnect GitHub';
  } else {
    $('authStatus').textContent = 'Not connected to GitHub';
    $('connectGithub').textContent = 'Connect GitHub';
  }
}

$('connectGithub').addEventListener('click', async () => {
  try {
    setStatus('Starting GitHub connection...');
    const { client_id, scope } = await apiFetch('/auth/github/client-id');

    const redirectUri = chrome.identity.getRedirectURL(); // https://<ext-id>.chromiumapp.org/
    const authUrl =
      `https://github.com/login/oauth/authorize` +
      `?client_id=${encodeURIComponent(client_id)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=${encodeURIComponent(scope)}`;

    const resultUrl = await chrome.identity.launchWebAuthFlow({
      url: authUrl,
      interactive: true,
    });

    const code = new URL(resultUrl).searchParams.get('code');
    if (!code) throw new Error('No authorization code returned by GitHub.');

    const tokenData = await apiFetch('/auth/github/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });

    await chrome.storage.local.set({
      jwtToken: tokenData.access_token,
      githubUsername: tokenData.github_username,
    });

    await refreshAuthUI();
    await populateDefaultRepoOptions();
    setStatus('Connected to GitHub.');
  } catch (err) {
    setStatus(`GitHub connection failed: ${err.message}`, true);
  }
});

// --- Capture problem from the active tab -----------------------------------

let captured = null;

function fillCaptureFields(data) {
  captured = data;
  $('fieldTitle').value = data.title || '';
  $('fieldSlug').value = data.slug || '';
  $('fieldLanguage').value = data.user_code_language || '';
  $('fieldCode').value = data.user_code || '';
  $('captureResult').classList.remove('hidden');
  $('solveBtn').classList.remove('hidden');
}

async function checkPendingAutoCapture() {
  const { pendingCapture } = await chrome.storage.local.get(['pendingCapture']);
  if (!pendingCapture) return;

  fillCaptureFields(pendingCapture);
  setStatus('Accepted submission auto-captured! Review fields below, then generate.');

  // Consumed - clear it so reopening the popup later doesn't re-show stale data.
  await chrome.storage.local.remove(['pendingCapture']);
  chrome.runtime.sendMessage({ type: 'CLEAR_BADGE_ALL_TABS' }).catch(() => {});
}

$('captureBtn').addEventListener('click', async () => {
  try {
    setStatus('Capturing problem from current tab...');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.includes('leetcode.com/problems/')) {
      throw new Error('Open a LeetCode problem page first.');
    }

    const response = await chrome.tabs.sendMessage(tab.id, { type: 'SCRAPE_PROBLEM' });
    if (!response?.ok) {
      throw new Error(response?.error || 'Could not read the page. Try reloading the LeetCode tab.');
    }

    captured = response.data;
    fillCaptureFields(captured);

    if (!captured.user_code) {
      setStatus('Captured problem, but no code found in the editor — paste it manually below.', true);
    } else {
      setStatus('Captured. Review the fields below, then generate.');
    }
  } catch (err) {
    setStatus(`Capture failed: ${err.message}`, true);
  }
});

// --- Solve (calls the agent crew on the backend) ----------------------------

$('solveBtn').addEventListener('click', async () => {
  try {
    if (!captured) throw new Error('Capture a problem first.');
    const language = $('fieldLanguage').value.trim();
    const code = $('fieldCode').value.trim();
    if (!language) throw new Error("Fill in your code's language (e.g. python, java, cpp).");
    if (!code) throw new Error('Your code is empty — paste it in manually if scraping missed it.');

    const settings = await getSettings();
    setStatus('Generating optimized solution + interview guide... this can take 10-30s.');

    const payload = {
      slug: $('fieldSlug').value.trim() || 'unknown-problem',
      title: $('fieldTitle').value.trim() || 'Unknown Title',
      difficulty: captured.difficulty,
      tags: captured.tags || [],
      description: captured.description || '',
      user_code: code,
      user_code_language: language,
      explanation_language: settings.explanationLanguage,
    };

    const solveResp = await apiFetch('/solve', { method: 'POST', body: JSON.stringify(payload) });
    state.lastSolveResult = solveResp.result;

    $('resultAnalysis').textContent = solveResp.result.analysis_summary;
    $('resultCode').textContent = solveResp.result.optimized_code;
    $('resultGuide').textContent = solveResp.result.interview_guide_markdown;
    $('folderPath').value = payload.slug;

    $('resultSection').classList.remove('hidden');
    setStatus('Done. Pick a repo below to upload, or connect GitHub if you haven\'t.');

    const auth = await getAuth();
    if (auth.jwtToken) await loadRepos();
  } catch (err) {
    setStatus(`Solve failed: ${err.message}`, true);
  }
});

// --- Repo listing + upload ---------------------------------------------------

async function loadRepos() {
  try {
    const repos = await apiFetch('/github/repos');
    const select = $('repoSelect');
    select.innerHTML = '';
    repos.forEach((repo) => {
      const opt = document.createElement('option');
      opt.value = repo.full_name;
      opt.textContent = `${repo.full_name}${repo.private ? ' (private)' : ''}`;
      select.appendChild(opt);
    });
    if (repos.length === 0) setStatus('No writable repos found on your GitHub account.', true);
  } catch (err) {
    setStatus(`Could not load repos: ${err.message}`, true);
  }
}

$('uploadBtn').addEventListener('click', async () => {
  try {
    if (!state.lastSolveResult) throw new Error('Generate a solution first.');
    const repoFullName = $('repoSelect').value;
    if (!repoFullName) throw new Error('Connect GitHub and select a repo first.');

    setStatus('Uploading to GitHub...');
    const payload = {
      repo_full_name: repoFullName,
      problem_slug: $('fieldSlug').value.trim(),
      problem_title: $('fieldTitle').value.trim(),
      folder_path: $('folderPath').value.trim() || undefined,
      user_code: $('fieldCode').value,
      user_code_language: $('fieldLanguage').value.trim(),
      result: state.lastSolveResult,
    };

    const result = await apiFetch('/github/upload', { method: 'POST', body: JSON.stringify(payload) });
    const links = result.files.map((f) => f.html_url).join('\n');
    setStatus(`Uploaded! Files:\n${links}`);
  } catch (err) {
    setStatus(`Upload failed: ${err.message}`, true);
  }
});

// --- Init --------------------------------------------------------------------

(async function init() {
  await initSettingsUI();
  await refreshAuthUI();
  await checkPendingAutoCapture();
})();
