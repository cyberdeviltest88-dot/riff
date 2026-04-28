// Riff popup logic.
// Profile read → generate → render → reply tracking → stats.
// Auth is a paste-token model: user copies token from riff.app/dashboard.

const $ = (sel) => document.querySelector(sel);
const STORAGE_KEYS = {
  token: 'riff_token',
  backend: 'riff_backend_url',
  events: 'riff_events',
};

// ---------- helpers ----------

function getStorage(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}
function setStorage(obj) {
  return new Promise(resolve => chrome.storage.local.set(obj, resolve));
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isLinkedInProfile(url) {
  if (!url) return false;
  return /^https:\/\/www\.linkedin\.com\/(in|sales\/lead|talent\/profile)\//.test(url);
}

function surfaceLabel(surface) {
  switch (surface) {
    case 'sales_navigator': return 'Sales Navigator';
    case 'linkedin_recruiter': return 'LinkedIn Recruiter';
    case 'linkedin_profile': return 'LinkedIn profile';
    default: return 'Profile';
  }
}

// ---------- auth ----------

async function refreshAuthUI() {
  const { riff_token } = await getStorage(['riff_token']);
  if (riff_token) {
    $('#auth-section').classList.add('hidden');
    $('#auth-status').classList.remove('hidden');
    $('#auth-email').textContent = 'Signed in';
  } else {
    $('#auth-section').classList.remove('hidden');
    $('#auth-status').classList.add('hidden');
  }
}

$('#auth-submit').addEventListener('click', async () => {
  const token = $('#token-input').value.trim();
  if (!token || token.length < 20) { alert('That doesn\'t look like a valid token.'); return; }
  await setStorage({ riff_token: token });
  $('#token-input').value = '';
  await refreshAuthUI();
});

$('#signout-link').addEventListener('click', async (e) => {
  e.preventDefault();
  await setStorage({ riff_token: null });
  await refreshAuthUI();
});

$('#signup-link').addEventListener('click', async (e) => {
  e.preventDefault();
  const { riff_backend_url } = await getStorage(['riff_backend_url']);
  const base = riff_backend_url || 'https://riff.app';
  chrome.tabs.create({ url: `${base}/signup` });
});

// ---------- profile load ----------

let currentProfile = null;

async function loadProfile() {
  const tab = await getActiveTab();
  const card = $('#profile-card');
  const stateBox = $('#profile-state');
  const generateBtn = $('#generate');

  if (!tab || !isLinkedInProfile(tab.url)) {
    stateBox.querySelector('.hint').textContent =
      'Open a LinkedIn profile (linkedin.com/in/...) and reopen Riff.';
    card.classList.add('hidden');
    generateBtn.disabled = true;
    return null;
  }

  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id, { type: 'RIFF_EXTRACT_PROFILE' }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok) {
        stateBox.querySelector('.hint').textContent =
          'Could not read this profile. Refresh the page and reopen Riff.';
        card.classList.add('hidden');
        generateBtn.disabled = true;
        return resolve(null);
      }
      const p = resp.profile;
      $('#p-name').textContent = p.name || '(name not detected)';
      $('#p-headline').textContent = p.headline || '';
      $('#p-role').textContent = [p.currentRole, p.currentCompany].filter(Boolean).join(' · ');
      $('#surface-label').textContent = surfaceLabel(p.surface);
      stateBox.classList.add('hidden');
      card.classList.remove('hidden');
      generateBtn.disabled = false;
      currentProfile = p;
      resolve(p);
    });
  });
}

// ---------- generate ----------

function generate(profile) {
  const generateBtn = $('#generate');
  generateBtn.disabled = true;
  generateBtn.textContent = 'Generating…';

  const tone = $('#tone').value;
  const length = $('#length').value;

  const payload = {
    profile,
    tone,
    length,
    pitch: $('#pitch').value.trim(),
    recentPost: $('#post').value.trim() || null,
  };

  chrome.runtime.sendMessage({ type: 'RIFF_GENERATE', payload }, async (resp) => {
    generateBtn.disabled = false;
    generateBtn.textContent = 'Generate';
    if (!resp || !resp.ok) {
      if (resp && resp.needsAuth) {
        $('#auth-section').classList.remove('hidden');
      }
      alert('Generation failed. ' + (resp && resp.error ? resp.error : ''));
      return;
    }
    if (typeof resp.remainingThisWeek === 'number') {
      $('#quota').textContent = `${resp.remainingThisWeek} / 5 free this week`;
    }
    renderVariants(resp.variants, { tone, length });
  });
}

function renderVariants(variants, ctx) {
  const results = $('#results');
  results.innerHTML = '';
  results.classList.remove('hidden');

  variants.forEach((v, idx) => {
    const eventId = `${Date.now()}-${idx}`;
    const card = document.createElement('div');
    card.className = 'variant';

    const head = document.createElement('div');
    head.className = 'variant-header';
    const label = document.createElement('div');
    label.className = 'variant-label';
    label.textContent = v.type.replace(/_/g, ' ');
    head.appendChild(label);
    card.appendChild(head);

    const text = document.createElement('div');
    text.className = 'variant-text';
    text.textContent = v.text;
    card.appendChild(text);

    const actions = document.createElement('div');
    actions.className = 'variant-actions';

    const copyBtn = document.createElement('button');
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(v.text);
        copyBtn.textContent = 'Copied';
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
      } catch (e) { copyBtn.textContent = 'Copy failed'; }
    });
    actions.appendChild(copyBtn);

    const sentBtn = document.createElement('button');
    sentBtn.textContent = 'Mark sent';
    sentBtn.addEventListener('click', async () => {
      await recordEvent({ id: eventId, kind: 'sent', tone: ctx.tone, length: ctx.length, type: v.type, t: Date.now() });
      sentBtn.classList.add('sent');
      sentBtn.textContent = 'Sent ✓';
    });
    actions.appendChild(sentBtn);

    const replyBtn = document.createElement('button');
    replyBtn.textContent = 'Mark replied';
    replyBtn.addEventListener('click', async () => {
      await recordEvent({ id: eventId, kind: 'replied', tone: ctx.tone, length: ctx.length, type: v.type, t: Date.now() });
      replyBtn.classList.add('replied');
      replyBtn.textContent = 'Replied ✓';
      await renderStats();
    });
    actions.appendChild(replyBtn);

    card.appendChild(actions);
    results.appendChild(card);
  });
}

// ---------- reply tracking (local only) ----------

async function recordEvent(ev) {
  const { riff_events } = await getStorage(['riff_events']);
  const events = Array.isArray(riff_events) ? riff_events : [];
  events.push(ev);
  // Cap at 1000 to avoid runaway storage.
  await setStorage({ riff_events: events.slice(-1000) });
}

async function renderStats() {
  const { riff_events } = await getStorage(['riff_events']);
  const events = Array.isArray(riff_events) ? riff_events : [];
  if (events.length === 0) {
    $('#stats').classList.add('hidden');
    return;
  }

  // Aggregate sent vs replied by tone
  const byTone = {};
  for (const e of events) {
    const k = e.tone || 'unknown';
    if (!byTone[k]) byTone[k] = { sent: 0, replied: 0 };
    if (e.kind === 'sent') byTone[k].sent++;
    else if (e.kind === 'replied') byTone[k].replied++;
  }

  const body = $('#stats-body');
  body.innerHTML = '';
  for (const tone of Object.keys(byTone)) {
    const { sent, replied } = byTone[tone];
    const rate = sent > 0 ? Math.round((replied / sent) * 100) : 0;
    const cell = document.createElement('div');
    cell.className = 'stats-cell';
    cell.innerHTML = `<span class="label">${tone}</span><span class="value">${replied}/${sent} (${rate}%)</span>`;
    body.appendChild(cell);
  }
  $('#stats').classList.remove('hidden');
}

$('#stats-clear').addEventListener('click', async (e) => {
  e.preventDefault();
  if (confirm('Clear local reply tracking stats?')) {
    await setStorage({ riff_events: [] });
    await renderStats();
  }
});

// ---------- init ----------

document.addEventListener('DOMContentLoaded', async () => {
  await refreshAuthUI();
  await renderStats();
  const profile = await loadProfile();

  $('#generate').addEventListener('click', () => {
    if (!profile) return;
    if (!$('#pitch').value.trim()) {
      alert('Add your pitch (1-2 sentences) so the message has something to say.');
      return;
    }
    generate(profile);
  });
});
