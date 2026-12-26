import {
  JOB_STATUSES,
  applyThemeToDocument,
  getJobs,
  getSettings,
  getTheme,
  jobsToCsv,
  triggerDownload,
  upsertJob
} from '../lib/storage.js';

let activeJob = null;
let lastMatchScore = null;

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(el.__t);
  el.__t = setTimeout(() => el.classList.remove('show'), 2900);
}

async function sendToActive(payload) {
  return chrome.runtime.sendMessage({ type: 'RELAY_TO_ACTIVE_TAB', payload });
}

async function scanActiveJob() {
  try {
    const res = await sendToActive({ type: 'SCRAPE_JOB' });
    if (res?.ok && res.data) {
      activeJob = res.data;
      document.getElementById('sp-ats').textContent = res.data.ats || 'Generic';
      document.getElementById('sp-ats').className =
        res.data.ats && res.data.ats !== 'Generic' ? 'badge badge-emerald' : 'badge badge-slate';
      document.getElementById('sp-job-title').textContent = res.data.title || 'Active Tab';
      document.getElementById('sp-job-company').textContent = [res.data.company, res.data.location]
        .filter(Boolean)
        .join(' · ');
    }
  } catch {
    document.getElementById('sp-job-title').textContent = 'Open a job tab and click Scan';
  }
}

async function checkPendingQuestion() {
  const data = await chrome.storage.local.get(['applyforge_pending_question']);
  const pending = data.applyforge_pending_question;
  if (pending?.question && Date.now() - (pending.timestamp || 0) < 60000) {
    document.getElementById('qa-question').value = pending.question;
    await chrome.storage.local.remove(['applyforge_pending_question']);
  }
}

async function renderTracker() {
  const query = (document.getElementById('sp-tracker-search').value || '').toLowerCase().trim();
  const jobs = await getJobs();
  const filtered = query
    ? jobs.filter((j) => `${j.company} ${j.title} ${j.status} ${j.notes}`.toLowerCase().includes(query))
    : jobs;

  const container = document.getElementById('sp-tracker-list');
  container.innerHTML = '';

  if (!filtered.length) {
    container.innerHTML = '<div class="card small muted">No matching tracked jobs yet.</div>';
    return;
  }

  for (const job of filtered) {
    const card = document.createElement('div');
    card.className = 'card job-item';

    const header = document.createElement('div');
    header.className = 'flex-between';
    const titleEl = document.createElement('div');
    titleEl.className = 'job-item-title';
    titleEl.textContent = job.company || 'Company';
    const badge = document.createElement('span');
    badge.className = 'badge badge-slate';
    badge.textContent = typeof job.matchScore === 'number' ? `${job.matchScore}/100` : job.date;
    header.append(titleEl, badge);

    const roleEl = document.createElement('div');
    roleEl.className = 'small muted';
    roleEl.textContent = job.title || '';

    const controls = document.createElement('div');
    controls.className = 'flex-between mt-2';

    const select = document.createElement('select');
    select.style.width = '128px';
    select.style.padding = '4px 6px';
    JOB_STATUSES.forEach((st) => {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = st;
      if (st === job.status) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener('change', async () => {
      await upsertJob({ id: job.id, url: job.url, status: select.value });
      toast(`Updated status to ${select.value}`);
    });

    const link = document.createElement('a');
    link.href = job.url || '#';
    link.target = '_blank';
    link.rel = 'noopener';
    link.className = 'small';
    link.textContent = 'Open';

    controls.append(select, link);
    card.append(header, roleEl, controls);
    container.appendChild(card);
  }
}

async function init() {
  applyThemeToDocument(await getTheme());
  const settings = await getSettings();
  document.getElementById('sp-backend-badge').textContent =
    settings.aiProvider === 'gemini' ? 'Gemini' : 'Local LLM';

  // Tab switching
  document.querySelectorAll('.sp-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      document.querySelectorAll('.sp-tab').forEach((t) => t.classList.toggle('active', t === btn));
      document.querySelectorAll('.sp-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
      if (target === 'tracker') renderTracker();
    });
  });

  document.getElementById('sp-options').addEventListener('click', () => chrome.runtime.openOptionsPage());
  document.getElementById('sp-refresh').addEventListener('click', async () => {
    await scanActiveJob();
    toast('Scanned active tab');
  });

  document.getElementById('sp-save-job').addEventListener('click', async () => {
    if (!activeJob) await scanActiveJob();
    if (!activeJob) {
      toast('No job detected on this tab', true);
      return;
    }
    const { created } = await upsertJob({
      company: activeJob.company,
      title: activeJob.title,
      url: activeJob.url,
      ats: activeJob.ats,
      matchScore: lastMatchScore,
      status: 'Saved'
    });
    toast(created ? `Saved ${activeJob.company}` : `Updated ${activeJob.company}`);
    renderTracker();
  });

  document.getElementById('sp-autofill').addEventListener('click', async () => {
    const res = await sendToActive({ type: 'AUTOFILL_PAGE' });
    if (res?.ok) {
      toast(`Autofilled ${res.filledCount} field${res.filledCount === 1 ? '' : 's'}`);
    } else {
      toast(res?.error || 'Autofill failed', true);
    }
  });

  document.getElementById('sp-pull-field').addEventListener('click', async () => {
    const res = await sendToActive({ type: 'GET_ACTIVE_FIELD' });
    if (res?.ok) {
      const text = res.selected || res.fieldHint || '';
      if (text) {
        document.getElementById('qa-question').value = text;
        toast('Pulled question from active tab');
      } else {
        toast('Select text or click a form field first', true);
      }
    }
  });

  document.getElementById('sp-gen-answer').addEventListener('click', async () => {
    const question = document.getElementById('qa-question').value.trim();
    if (!question) {
      toast('Enter a question first', true);
      return;
    }
    const btn = document.getElementById('sp-gen-answer');
    btn.disabled = true;
    btn.textContent = 'Generating…';
    try {
      if (!activeJob) await scanActiveJob();
      const resp = await chrome.runtime.sendMessage({
        type: 'AI_DRAFT_ANSWER',
        question,
        jobData: activeJob
      });
      if (!resp?.ok) throw new Error(resp?.error || 'AI error');
      document.getElementById('qa-output').value = resp.answer;
      toast('Answer ready');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Answer';
    }
  });

  document.getElementById('sp-inject-answer').addEventListener('click', async () => {
    const text = document.getElementById('qa-output').value.trim();
    if (!text) return;
    const res = await sendToActive({ type: 'INJECT_ANSWER', text });
    if (res?.ok) toast('Injected into active field');
    else toast(res?.error || 'Click an input on the job page first', true);
  });

  document.getElementById('sp-copy-answer').addEventListener('click', async () => {
    const text = document.getElementById('qa-output').value;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    toast('Copied answer');
  });

  document.getElementById('sp-run-match').addEventListener('click', async () => {
    const btn = document.getElementById('sp-run-match');
    btn.disabled = true;
    btn.textContent = 'Scoring…';
    try {
      await scanActiveJob();
      if (!activeJob?.description) {
        throw new Error('No job description detected on this tab.');
      }
      const resp = await chrome.runtime.sendMessage({ type: 'AI_MATCH_SCORE', jobData: activeJob });
      if (!resp?.ok) throw new Error(resp?.error || 'Match analysis failed');
      const a = resp.analysis;
      lastMatchScore = a.score;

      const wrap = document.getElementById('match-results');
      wrap.classList.remove('hidden');

      const scoreEl = document.getElementById('match-score-val');
      scoreEl.textContent = String(a.score);
      scoreEl.className = `score-circle ${a.score >= 70 ? '' : a.score >= 45 ? 'mid' : 'low'}`;

      document.getElementById('match-summary').textContent = a.summary || '';

      const rfWrap = document.getElementById('match-redflags-wrap');
      const rfList = document.getElementById('match-redflags');
      rfList.innerHTML = '';
      if (a.redFlags?.length) {
        rfWrap.classList.remove('hidden');
        a.redFlags.forEach((f) => {
          const li = document.createElement('li');
          li.textContent = f;
          rfList.appendChild(li);
        });
      } else {
        rfWrap.classList.add('hidden');
      }

      const matched = document.getElementById('match-matched');
      matched.innerHTML = '';
      (a.matchedSkills || []).forEach((s) => {
        const span = document.createElement('span');
        span.className = 'chip';
        span.textContent = s;
        matched.appendChild(span);
      });

      const missing = document.getElementById('match-missing');
      missing.innerHTML = '';
      (a.missingSkills || []).forEach((s) => {
        const span = document.createElement('span');
        span.className = 'chip';
        span.textContent = s;
        missing.appendChild(span);
      });

      toast(`Match score: ${a.score}/100`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Analyze Fit';
    }
  });

  document.getElementById('sp-gen-draft').addEventListener('click', async () => {
    const btn = document.getElementById('sp-gen-draft');
    btn.disabled = true;
    btn.textContent = 'Drafting…';
    try {
      if (!activeJob) await scanActiveJob();
      const resp = await chrome.runtime.sendMessage({
        type: 'AI_GENERATE_DRAFT',
        kind: document.getElementById('draft-kind').value,
        customNotes: document.getElementById('draft-notes').value.trim(),
        jobData: activeJob
      });
      if (!resp?.ok) throw new Error(resp?.error || 'Draft failed');
      document.getElementById('draft-output').value = resp.draft;
      toast('Draft generated');
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Generate Draft';
    }
  });

  document.getElementById('sp-copy-draft').addEventListener('click', async () => {
    const text = document.getElementById('draft-output').value;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    toast('Copied draft');
  });

  document.getElementById('sp-download-draft').addEventListener('click', () => {
    const text = document.getElementById('draft-output').value.trim();
    if (!text) return;
    const slug = (activeJob?.company || 'role').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const kind = document.getElementById('draft-kind').value;
    triggerDownload(`applyforge-${kind}-${slug}.md`, text, 'text/markdown;charset=utf-8');
    toast('Downloaded draft');
  });

  document.getElementById('sp-tracker-search').addEventListener('input', renderTracker);
  document.getElementById('sp-export-csv').addEventListener('click', async () => {
    const list = await getJobs();
    if (!list.length) return toast('No tracked jobs yet', true);
    triggerDownload(
      `applyforge-work-search-${new Date().toISOString().slice(0, 10)}.csv`,
      jobsToCsv(list),
      'text/csv;charset=utf-8'
    );
    toast('Exported CSV');
  });

  await Promise.all([scanActiveJob(), checkPendingQuestion(), renderTracker()]);
}

init();
