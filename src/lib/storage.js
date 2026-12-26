/**
 * ApplyForge Local Storage Layer (chrome.storage.local only â€” zero external telemetry)
 */

export const STORAGE_KEYS = {
  PROFILE: 'applyforge_profile',
  SETTINGS: 'applyforge_settings',
  JOBS: 'applyforge_jobs',
  THEME: 'applyforge_theme',
  LAST_JD: 'applyforge_last_jd'
};

export const DEFAULT_SETTINGS = {
  aiProvider: 'local', // 'local' | 'gemini'
  local: {
    baseUrl: 'http://localhost:1234/v1',
    model: 'gemma-4-26b-a4b-it-heretic-apex',
    apiKey: ''
  },
  gemini: {
    apiKey: '',
    model: 'gemini-2.5-flash'
  },
  autofill: {
    showFloatingToolbar: true,
    fillEEO: false,
    highlightFilled: true
  },
  temperature: 0.25,
  maxTokens: 700
};

export const JOB_STATUSES = [
  'Saved',
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  'Rejected',
  'Withdrawn'
];

export async function loadTemplateProfile() {
  const url = chrome.runtime.getURL('src/lib/profile-template.json');
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not load built-in profile template.');
  }
  return res.json();
}

export async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

export async function setStorage(obj) {
  return chrome.storage.local.set(obj);
}

export async function getProfile() {
  const data = await getStorage([STORAGE_KEYS.PROFILE]);
  if (data[STORAGE_KEYS.PROFILE]) {
    return data[STORAGE_KEYS.PROFILE];
  }
  const tpl = await loadTemplateProfile();
  await setStorage({ [STORAGE_KEYS.PROFILE]: tpl });
  return tpl;
}

export async function saveProfile(profile) {
  const normalized = normalizeProfile(profile);
  await setStorage({ [STORAGE_KEYS.PROFILE]: normalized });
  return normalized;
}

export function normalizeProfile(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Profile must be a valid JSON object.');
  }
  return {
    schemaVersion: raw.schemaVersion || '1.0.0',
    meta: {
      profileName: raw.meta?.profileName || 'My ApplyForge Profile',
      updatedAt: new Date().toISOString(),
      companionApp: 'applyforge-android-compatible'
    },
    personalInfo: {
      firstName: raw.personalInfo?.firstName || '',
      lastName: raw.personalInfo?.lastName || '',
      preferredName: raw.personalInfo?.preferredName || '',
      email: raw.personalInfo?.email || '',
      phone: raw.personalInfo?.phone || '',
      addressLine1: raw.personalInfo?.addressLine1 || '',
      city: raw.personalInfo?.city || '',
      state: raw.personalInfo?.state || '',
      postalCode: raw.personalInfo?.postalCode || '',
      country: raw.personalInfo?.country || 'United States',
      currentTitle: raw.personalInfo?.currentTitle || '',
      yearsExperience: raw.personalInfo?.yearsExperience || '',
      summary: raw.personalInfo?.summary || ''
    },
    links: {
      linkedin: raw.links?.linkedin || '',
      github: raw.links?.github || '',
      portfolio: raw.links?.portfolio || '',
      website: raw.links?.website || ''
    },
    workAuthorization: {
      authorizedToWorkUS: raw.workAuthorization?.authorizedToWorkUS || 'Yes',
      requiresSponsorship: raw.workAuthorization?.requiresSponsorship || 'No',
      workPreference: raw.workAuthorization?.workPreference || '',
      willingToRelocate: raw.workAuthorization?.willingToRelocate || 'No',
      earliestStartDate: raw.workAuthorization?.earliestStartDate || '',
      desiredSalary: raw.workAuthorization?.desiredSalary || '',
      securityClearanceStatus: raw.workAuthorization?.securityClearanceStatus || ''
    },
    education: Array.isArray(raw.education) ? raw.education : [],
    experience: Array.isArray(raw.experience) ? raw.experience : [],
    skills: Array.isArray(raw.skills)
      ? raw.skills.map((s) => String(s).trim()).filter(Boolean)
      : [],
    eeo: {
      _note: 'Stored STRICTLY locally in chrome.storage.local. Never transmitted unless you explicitly autofill a form field.',
      gender: raw.eeo?.gender || 'Decline to self-identify',
      hispanicOrLatino: raw.eeo?.hispanicOrLatino || 'Decline to self-identify',
      race: raw.eeo?.race || 'Decline to self-identify',
      veteranStatus: raw.eeo?.veteranStatus || 'I am not a protected veteran',
      disabilityStatus: raw.eeo?.disabilityStatus || 'I do not wish to answer'
    },
    customQA: Array.isArray(raw.customQA) ? raw.customQA : [],
    guardrails: Array.isArray(raw.guardrails)
      ? raw.guardrails.map((g) => String(g).trim()).filter(Boolean)
      : [],
    exclusions: Array.isArray(raw.exclusions)
      ? raw.exclusions.map((e) => String(e).trim()).filter(Boolean)
      : []
  };
}

export async function getSettings() {
  const data = await getStorage([STORAGE_KEYS.SETTINGS]);
  const stored = data[STORAGE_KEYS.SETTINGS] || {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    local: { ...DEFAULT_SETTINGS.local, ...(stored.local || {}) },
    gemini: { ...DEFAULT_SETTINGS.gemini, ...(stored.gemini || {}) },
    autofill: { ...DEFAULT_SETTINGS.autofill, ...(stored.autofill || {}) }
  };
}

export async function saveSettings(settings) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...settings,
    local: { ...DEFAULT_SETTINGS.local, ...(settings.local || {}) },
    gemini: { ...DEFAULT_SETTINGS.gemini, ...(settings.gemini || {}) },
    autofill: { ...DEFAULT_SETTINGS.autofill, ...(settings.autofill || {}) }
  };
  await setStorage({ [STORAGE_KEYS.SETTINGS]: merged });
  return merged;
}

export async function getTheme() {
  const data = await getStorage([STORAGE_KEYS.THEME]);
  return data[STORAGE_KEYS.THEME] || 'dark';
}

export async function saveTheme(theme) {
  const val = theme === 'light' ? 'light' : 'dark';
  await setStorage({ [STORAGE_KEYS.THEME]: val });
  return val;
}

export function applyThemeToDocument(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
}

export async function getJobs() {
  const data = await getStorage([STORAGE_KEYS.JOBS]);
  return Array.isArray(data[STORAGE_KEYS.JOBS]) ? data[STORAGE_KEYS.JOBS] : [];
}

export async function saveJobs(jobs) {
  await setStorage({ [STORAGE_KEYS.JOBS]: jobs });
  return jobs;
}

export async function upsertJob(jobInput) {
  const jobs = await getJobs();
  const now = new Date().toISOString();
  const cleanUrl = (jobInput.url || '').trim();
  const idx = jobs.findIndex(
    (j) => (jobInput.id && j.id === jobInput.id) || (cleanUrl && j.url === cleanUrl)
  );

  if (idx >= 0) {
    jobs[idx] = {
      ...jobs[idx],
      ...jobInput,
      updatedAt: now
    };
    await saveJobs(jobs);
    return { job: jobs[idx], created: false };
  }

  const newJob = {
    id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    company: (jobInput.company || 'Unknown Company').trim(),
    title: (jobInput.title || 'Untitled Role').trim(),
    url: cleanUrl,
    date: jobInput.date || now.slice(0, 10),
    status: jobInput.status || 'Saved',
    matchScore: typeof jobInput.matchScore === 'number' ? jobInput.matchScore : null,
    ats: jobInput.ats || 'Generic',
    notes: jobInput.notes || '',
    createdAt: now,
    updatedAt: now
  };
  jobs.unshift(newJob);
  await saveJobs(jobs);
  return { job: newJob, created: true };
}

export async function deleteJob(id) {
  const jobs = await getJobs();
  const next = jobs.filter((j) => j.id !== id);
  await saveJobs(next);
  return next;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports jobs as CSV formatted cleanly for spreadsheets & KY Unemployment Work Search Logs.
 */
export function jobsToCsv(jobs) {
  const headers = [
    'Date Applied / Logged',
    'Company',
    'Job Title',
    'Status',
    'Match Score',
    'ATS / Source',
    'Job URL',
    'Contact Method / Result',
    'Notes'
  ];
  const rows = jobs.map((j) => [
    j.date || '',
    j.company || '',
    j.title || '',
    j.status || 'Saved',
    j.matchScore ?? '',
    j.ats || '',
    j.url || '',
    j.status === 'Saved' ? 'Saved for review' : `Online application (${j.status})`,
    j.notes || ''
  ]);

  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function triggerDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 150);
}
