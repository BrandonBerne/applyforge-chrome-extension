import {
  applyThemeToDocument,
  getJobs,
  getProfile,
  getSettings,
  getTheme,
  jobsToCsv,
  saveTheme,
  triggerDownload,
  upsertJob
} from '../lib/storage.js';

let currentJob = null;

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(el.__t);
  el.__t = setTimeout(() => el.classList.remove('show'), 2600);
}

async function sendToActive(payload) {
  return chrome.runtime.sendMessage({ type: 'RELAY_TO_ACTIVE_TAB', payload });
}

async function init() {
  const theme = await getTheme();
  applyThemeToDocument(theme);

  const [settings, profile, jobs] = await Promise.all([getSettings(), getProfile(), getJobs()]);

  document.getElementById('stat-jobs').textContent = String(jobs.length);
  const scored = jobs.filter((j) => typeof j.matchScore === 'number');
  if (scored.length) {
    const avg = Math.round(scored.reduce((acc, j) => acc + j.matchScore, 0) / scored.length);
    document.getElementById('stat-avg').textContent = `${avg}`;
  }
  document.getElementById('stat-ai').textContent = settings.aiProvider === 'gemini' ? 'Gemini' : 'Local';

  const fullName = [profile?.personalInfo?.firstName, profile?.personalInfo?.lastName].filter(Boolean).join(' ');
  document.getElementById('profile-status').textContent = fullName
    ? `Vault: ${fullName}`
    : 'Template loaded — edit Vault';

  try {
    const res = await sendToActive({ type: 'SCRAPE_JOB' });
    if (res?.ok && res.data) {
      currentJob = res.data;
      document.getElementById('ats-badge').textContent = res.data.ats || 'Generic';
      document.getElementById('ats-badge').className =
        res.data.ats && res.data.ats !== 'Generic' ? 'badge badge-emerald' : 'badge badge-slate';
      document.getElementById('page-title').textContent = res.data.title || 'Active Tab';
      document.getElementById('page-company').textContent = res.data.company || '';
    } else {
      document.getElementById('page-title').textContent = 'Ready on standard web pages';
      document.getElementById('ats-badge').textContent = 'Restricted';
    }
  } catch {
    document.getElementById('page-title').textContent = 'Open a job page to autofill';
    document.getElementById('ats-badge').textContent = 'Idle';
  }

  document.getElementById('theme-toggle').addEventListener('click', async () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    await saveTheme(next);
    applyThemeToDocument(next);
  });

  document.getElementById('open-options').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  document.getElementById('btn-autofill').addEventListener('click', async () => {
    try {
      const res = await sendToActive({ type: 'AUTOFILL_PAGE' });
      if (res?.ok) {
        toast(`Filled ${res.filledCount} field${res.filledCount === 1 ? '' : 's'} (${res.ats})`);
      } else {
        toast(res?.error || 'Could not autofill page', true);
      }
    } catch (err) {
      toast(err.message || 'Autofill failed', true);
    }
  });

  document.getElementById('btn-save-job').addEventListener('click', async () => {
    try {
      const job = currentJob || (await sendToActive({ type: 'SCRAPE_JOB' }))?.data;
      if (!job) {
        toast('Could not read job details from this tab', true);
        return;
      }
      const { created } = await upsertJob({
        company: job.company,
        title: job.title,
        url: job.url,
        ats: job.ats,
        status: 'Saved'
      });
      const updated = await getJobs();
      document.getElementById('stat-jobs').textContent = String(updated.length);
      toast(created ? `Saved ${job.company}` : `Updated ${job.company}`);
    } catch (err) {
      toast(err.message || 'Save failed', true);
    }
  });

  document.getElementById('btn-sidepanel').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      await chrome.sidePanel.open({ tabId: tab.id });
      window.close();
    }
  });

  document.getElementById('btn-toolbar').addEventListener('click', async () => {
    try {
      await sendToActive({ type: 'TOGGLE_TOOLBAR' });
      toast('Toggled on-page toolbar');
    } catch {
      toast('Cannot inject toolbar on this page', true);
    }
  });

  document.getElementById('export-csv-link').addEventListener('click', async (e) => {
    e.preventDefault();
    const list = await getJobs();
    if (!list.length) {
      toast('No tracked jobs yet', true);
      return;
    }
    triggerDownload(
      `applyforge-work-search-${new Date().toISOString().slice(0, 10)}.csv`,
      jobsToCsv(list),
      'text/csv;charset=utf-8'
    );
    toast('Exported CSV');
  });
}

init();
