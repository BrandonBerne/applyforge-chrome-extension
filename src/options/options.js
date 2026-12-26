import {
  JOB_STATUSES,
  applyThemeToDocument,
  deleteJob,
  getJobs,
  getProfile,
  getSettings,
  getTheme,
  jobsToCsv,
  loadTemplateProfile,
  normalizeProfile,
  saveProfile,
  saveSettings,
  saveTheme,
  triggerDownload,
  upsertJob
} from '../lib/storage.js';

let currentProfile = null;
let currentSettings = null;

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(el.__t);
  el.__t = setTimeout(() => el.classList.remove('show'), 2800);
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val ?? '';
}

function getVal(id) {
  return (document.getElementById(id)?.value || '').trim();
}

function populateProfileForm(profile) {
  const p = profile.personalInfo || {};
  setVal('p-firstName', p.firstName);
  setVal('p-lastName', p.lastName);
  setVal('p-preferredName', p.preferredName);
  setVal('p-email', p.email);
  setVal('p-phone', p.phone);
  setVal('p-currentTitle', p.currentTitle);
  setVal('p-addressLine1', p.addressLine1);
  setVal('p-city', p.city);
  setVal('p-state', p.state);
  setVal('p-postalCode', p.postalCode);
  setVal('p-country', p.country);
  setVal('p-yearsExperience', p.yearsExperience);
  setVal('p-summary', p.summary);

  const l = profile.links || {};
  setVal('l-linkedin', l.linkedin);
  setVal('l-github', l.github);
  setVal('l-portfolio', l.portfolio);
  setVal('l-website', l.website);

  const wa = profile.workAuthorization || {};
  setVal('wa-auth', wa.authorizedToWorkUS || 'Yes');
  setVal('wa-sponsor', wa.requiresSponsorship || 'No');
  setVal('wa-relocate', wa.willingToRelocate || 'No');
  setVal('wa-start', wa.earliestStartDate);
  setVal('wa-salary', wa.desiredSalary);
  setVal('wa-clearance', wa.securityClearanceStatus);

  setVal('p-skills', (profile.skills || []).join(', '));

  const eeo = profile.eeo || {};
  setVal('eeo-gender', eeo.gender);
  setVal('eeo-hispanic', eeo.hispanicOrLatino);
  setVal('eeo-race', eeo.race);
  setVal('eeo-veteran', eeo.veteranStatus);
  setVal('eeo-disability', eeo.disabilityStatus);

  setVal('json-education', JSON.stringify(profile.education || [], null, 2));
  setVal('json-experience', JSON.stringify(profile.experience || [], null, 2));
  setVal('json-customQA', JSON.stringify(profile.customQA || [], null, 2));

  setVal('g-rules', (profile.guardrails || []).join('\n'));
  setVal('g-exclusions', (profile.exclusions || []).join('\n'));
}

function collectProfileFromForm() {
  let education, experience, customQA;
  try {
    education = JSON.parse(getVal('json-education') || '[]');
    experience = JSON.parse(getVal('json-experience') || '[]');
    customQA = JSON.parse(getVal('json-customQA') || '[]');
  } catch (err) {
    throw new Error(`Invalid JSON in Education/Experience/Q&A editor: ${err.message}`);
  }

  return normalizeProfile({
    ...currentProfile,
    personalInfo: {
      firstName: getVal('p-firstName'),
      lastName: getVal('p-lastName'),
      preferredName: getVal('p-preferredName'),
      email: getVal('p-email'),
      phone: getVal('p-phone'),
      currentTitle: getVal('p-currentTitle'),
      addressLine1: getVal('p-addressLine1'),
      city: getVal('p-city'),
      state: getVal('p-state'),
      postalCode: getVal('p-postalCode'),
      country: getVal('p-country') || 'United States',
      yearsExperience: getVal('p-yearsExperience'),
      summary: getVal('p-summary')
    },
    links: {
      linkedin: getVal('l-linkedin'),
      github: getVal('l-github'),
      portfolio: getVal('l-portfolio'),
      website: getVal('l-website')
    },
    workAuthorization: {
      authorizedToWorkUS: getVal('wa-auth'),
      requiresSponsorship: getVal('wa-sponsor'),
      willingToRelocate: getVal('wa-relocate'),
      earliestStartDate: getVal('wa-start'),
      desiredSalary: getVal('wa-salary'),
      securityClearanceStatus: getVal('wa-clearance')
    },
    skills: getVal('p-skills')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    eeo: {
      gender: getVal('eeo-gender'),
      hispanicOrLatino: getVal('eeo-hispanic'),
      race: getVal('eeo-race'),
      veteranStatus: getVal('eeo-veteran'),
      disabilityStatus: getVal('eeo-disability')
    },
    education,
    experience,
    customQA,
    guardrails: getVal('g-rules')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
    exclusions: getVal('g-exclusions')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  });
}

function populateSettingsForm(settings) {
  const provider = settings.aiProvider === 'gemini' ? 'gemini' : 'local';
  const radio = document.querySelector(`input[name="aiProvider"][value="${provider}"]`);
  if (radio) radio.checked = true;

  setVal('ai-local-url', settings.local?.baseUrl);
  setVal('ai-local-model', settings.local?.model);
  setVal('ai-local-key', settings.local?.apiKey);
  setVal('ai-gemini-key', settings.gemini?.apiKey);
  setVal('ai-gemini-model', settings.gemini?.model || 'gemini-2.5-flash');
  setVal('ai-temp', settings.temperature ?? 0.25);

  document.getElementById('af-show-toolbar').checked = settings.autofill?.showFloatingToolbar !== false;
  document.getElementById('af-fill-eeo').checked = Boolean(settings.autofill?.fillEEO);
  document.getElementById('af-highlight').checked = settings.autofill?.highlightFilled !== false;
}

function collectSettingsFromForm() {
  const selectedRadio = document.querySelector('input[name="aiProvider"]:checked');
  return {
    aiProvider: selectedRadio?.value === 'gemini' ? 'gemini' : 'local',
    local: {
      baseUrl: getVal('ai-local-url') || 'http://localhost:1234/v1',
      model: getVal('ai-local-model') || 'gemma-4-26b-a4b-it-heretic-apex',
      apiKey: getVal('ai-local-key')
    },
    gemini: {
      apiKey: getVal('ai-gemini-key'),
      model: getVal('ai-gemini-model') || 'gemini-2.5-flash'
    },
    autofill: {
      showFloatingToolbar: document.getElementById('af-show-toolbar').checked,
      fillEEO: document.getElementById('af-fill-eeo').checked,
      highlightFilled: document.getElementById('af-highlight').checked
    },
    temperature: Math.max(0, Math.min(1, parseFloat(getVal('ai-temp')) || 0.25)),
    maxTokens: 700
  };
}

async function renderTrackerTable() {
  const q = getVal('tracker-search').toLowerCase();
  const jobs = await getJobs();
  const filtered = q
    ? jobs.filter((j) => `${j.company} ${j.title} ${j.status} ${j.notes} ${j.ats}`.toLowerCase().includes(q))
    : jobs;

  document.getElementById('tracker-count').textContent = `${filtered.length} application${filtered.length === 1 ? '' : 's'}`;
  const tbody = document.getElementById('tracker-tbody');
  tbody.innerHTML = '';

  if (!filtered.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.className = 'muted small';
    td.textContent = 'No job applications logged yet. Save one from any job page or click "+ Add Entry".';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const job of filtered) {
    const tr = document.createElement('tr');

    const tdDate = document.createElement('td');
    tdDate.textContent = job.date || '';

    const tdComp = document.createElement('td');
    const compStrong = document.createElement('strong');
    compStrong.textContent = job.company || '';
    tdComp.appendChild(compStrong);

    const tdTitle = document.createElement('td');
    if (job.url) {
      const a = document.createElement('a');
      a.href = job.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = job.title || job.url;
      tdTitle.appendChild(a);
    } else {
      tdTitle.textContent = job.title || '';
    }

    const tdStatus = document.createElement('td');
    const sel = document.createElement('select');
    JOB_STATUSES.forEach((st) => {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = st;
      if (st === job.status) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', async () => {
      await upsertJob({ id: job.id, url: job.url, status: sel.value });
      toast(`Status updated: ${sel.value}`);
    });
    tdStatus.appendChild(sel);

    const tdScore = document.createElement('td');
    tdScore.textContent = typeof job.matchScore === 'number' ? `${job.matchScore}/100` : 'â€”';

    const tdNotes = document.createElement('td');
    tdNotes.textContent = job.notes || '';
    tdNotes.style.maxWidth = '220px';

    const tdAct = document.createElement('td');
    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      await deleteJob(job.id);
      renderTrackerTable();
      toast('Entry deleted');
    });
    tdAct.appendChild(delBtn);

    tr.append(tdDate, tdComp, tdTitle, tdStatus, tdScore, tdNotes, tdAct);
    tbody.appendChild(tr);
  }
}

async function init() {
  applyThemeToDocument(await getTheme());

  currentProfile = await getProfile();
  currentSettings = await getSettings();
  populateProfileForm(currentProfile);
  populateSettingsForm(currentSettings);

  // Modal status options
  const mStatus = document.getElementById('m-status');
  JOB_STATUSES.forEach((st) => {
    const opt = document.createElement('option');
    opt.value = st;
    opt.textContent = st;
    mStatus.appendChild(opt);
  });

  // Sidebar navigation
  document.querySelectorAll('.opt-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-section');
      document.querySelectorAll('.opt-nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.opt-section').forEach((s) => s.classList.toggle('active', s.id === `sec-${target}`));
      if (target === 'tracker') renderTrackerTable();
    });
  });

  document.getElementById('opt-theme-toggle').addEventListener('click', async () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    await saveTheme(next);
    applyThemeToDocument(next);
  });

  document.getElementById('btn-save-profile').addEventListener('click', async () => {
    try {
      currentProfile = await saveProfile(collectProfileFromForm());
      toast('Profile Vault saved locally');
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('btn-save-guardrails').addEventListener('click', async () => {
    try {
      currentProfile = await saveProfile(collectProfileFromForm());
      toast('Guardrails & Exclusions saved');
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('btn-load-template').addEventListener('click', async () => {
    const tpl = await loadTemplateProfile();
    currentProfile = tpl;
    populateProfileForm(tpl);
    toast('Loaded sample template (click Save to persist)');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    try {
      const profile = collectProfileFromForm();
      triggerDownload(
        'applyforge-profile.json',
        JSON.stringify(profile, null, 2),
        'application/json;charset=utf-8'
      );
      toast('Exported applyforge-profile.json');
    } catch (err) {
      toast(err.message, true);
    }
  });

  document.getElementById('btn-import-json').addEventListener('click', () => {
    document.getElementById('file-import-json').click();
  });

  document.getElementById('file-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      currentProfile = await saveProfile(parsed);
      populateProfileForm(currentProfile);
      toast(`Imported ${file.name}`);
    } catch (err) {
      toast(`Import failed: ${err.message}`, true);
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    currentSettings = await saveSettings(collectSettingsFromForm());
    toast('AI Backend & Autofill settings saved');
  });

  document.getElementById('btn-test-ai').addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-ai');
    const out = document.getElementById('test-result');
    btn.disabled = true;
    btn.textContent = 'Testingâ€¦';
    out.textContent = 'Probing endpointâ€¦';
    try {
      const draftSettings = collectSettingsFromForm();
      const resp = await chrome.runtime.sendMessage({
        type: 'AI_TEST_CONNECTION',
        settings: draftSettings
      });
      if (!resp?.ok) throw new Error(resp?.error || 'Connection failed');
      const d = resp.data;
      const modelsHint = d.availableModels?.length ? ` Â· Models: ${d.availableModels.slice(0, 3).join(', ')}` : '';
      out.textContent = `Connected to ${d.provider} (${d.latencyMs}ms)${modelsHint}`;
      out.style.color = 'var(--emerald-text)';
      toast('AI connection succeeded');
    } catch (err) {
      out.textContent = err.message;
      out.style.color = 'var(--rose-text)';
      toast('AI connection failed', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Test Connection';
    }
  });

  // Job tracker events
  document.getElementById('tracker-search').addEventListener('input', renderTrackerTable);
  document.getElementById('btn-export-csv').addEventListener('click', async () => {
    const list = await getJobs();
    if (!list.length) return toast('No jobs to export', true);
    triggerDownload(
      `applyforge-work-search-${new Date().toISOString().slice(0, 10)}.csv`,
      jobsToCsv(list),
      'text/csv;charset=utf-8'
    );
    toast('Exported CSV for spreadsheet / KY log');
  });

  const modal = document.getElementById('job-modal');
  document.getElementById('btn-add-job').addEventListener('click', () => {
    setVal('m-date', new Date().toISOString().slice(0, 10));
    setVal('m-status', 'Applied');
    modal.classList.remove('hidden');
  });
  document.getElementById('m-cancel').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('m-save').addEventListener('click', async () => {
    const company = getVal('m-company');
    const title = getVal('m-title');
    if (!company || !title) return toast('Company and Title are required', true);
    const scoreRaw = getVal('m-score');
    await upsertJob({
      company,
      title,
      date: getVal('m-date') || new Date().toISOString().slice(0, 10),
      status: getVal('m-status') || 'Applied',
      matchScore: scoreRaw === '' ? null : Number(scoreRaw),
      ats: getVal('m-ats') || 'Manual',
      url: getVal('m-url'),
      notes: getVal('m-notes')
    });
    modal.classList.add('hidden');
    ['m-company', 'm-title', 'm-url', 'm-notes', 'm-score', 'm-ats'].forEach((id) => setVal(id, ''));
    renderTrackerTable();
    toast(`Added ${company}`);
  });

  await renderTrackerTable();
}

init();
