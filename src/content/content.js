/**
 * ApplyForge Content Script
 * - Smart Form Autofill Engine (React/Vue/Workday/Greenhouse/Lever/Ashby/iCIMS/SmartRecruiters/Generic)
 * - Job Description & Metadata Scraper
 * - Draggable, Minimizable Floating Mini-Toolbar (Isolated Shadow DOM)
 */

(() => {
  if (window.__APPLYFORGE_LOADED__) {
    return;
  }
  window.__APPLYFORGE_LOADED__ = true;

  const STORAGE_KEYS = {
    PROFILE: 'applyforge_profile',
    SETTINGS: 'applyforge_settings'
  };

  let lastFocusedField = null;
  let toolbarHost = null;
  let toolbarMinimized = false;

  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        if (!el.closest('#applyforge-toolbar-host')) {
          lastFocusedField = el;
        }
      }
    },
    true
  );

  /* ----------------------------- ATS Detection ----------------------------- */

  function detectATS() {
    const host = location.hostname.toLowerCase();
    const url = location.href.toLowerCase();
    if (host.includes('myworkdayjobs.com') || host.includes('workday.com')) return 'Workday';
    if (host.includes('greenhouse.io')) return 'Greenhouse';
    if (host.includes('lever.co')) return 'Lever';
    if (host.includes('ashbyhq.com')) return 'Ashby';
    if (host.includes('icims.com')) return 'iCIMS';
    if (host.includes('smartrecruiters.com')) return 'SmartRecruiters';
    if (host.includes('workable.com')) return 'Workable';
    if (host.includes('jobvite.com')) return 'Jobvite';
    if (host.includes('bamboohr.com')) return 'BambooHR';
    if (host.includes('taleo.net')) return 'Taleo';
    if (host.includes('linkedin.com')) return 'LinkedIn';
    if (host.includes('indeed.com')) return 'Indeed';
    if (url.includes('greenhouse') || document.querySelector('#grnhse_app, form#application_form')) return 'Greenhouse';
    if (document.querySelector('[data-automation-id="applyManually"], [data-automation-id="jobPostingHeader"]')) return 'Workday';
    return 'Generic';
  }

  /* ----------------------- React/Vue Safe Value Setter --------------------- */

  function setNativeValue(el, value) {
    if (value === undefined || value === null || value === '') return false;

    const tag = el.tagName.toLowerCase();
    const strVal = String(value);

    if (tag === 'input' || tag === 'textarea') {
      const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, strVal);
      } else {
        el.value = strVal;
      }
      el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    }

    if (tag === 'select') {
      const options = Array.from(el.options || []);
      const target = strVal.toLowerCase().trim();
      let match = options.find((o) => o.value.toLowerCase().trim() === target || o.text.toLowerCase().trim() === target);
      if (!match) {
        match = options.find(
          (o) =>
            o.value.toLowerCase().includes(target) ||
            o.text.toLowerCase().includes(target) ||
            target.includes(o.text.toLowerCase().trim())
        );
      }
      if (!match) return false;

      const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, match.value);
      } else {
        el.value = match.value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    }

    return false;
  }

  function clickRadioOrCheckbox(el, desiredValue) {
    if (!desiredValue) return false;
    const labelText = getFieldHint(el).toLowerCase();
    const target = String(desiredValue).toLowerCase().trim();

    if (el.type === 'checkbox') {
      const shouldCheck = ['yes', 'true', '1', 'authorized', 'agree'].includes(target);
      if (shouldCheck && !el.checked) {
        el.click();
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      return false;
    }

    if (el.type === 'radio') {
      const val = (el.value || '').toLowerCase();
      const matched =
        val === target ||
        (target === 'yes' && (val === 'yes' || val === 'true' || val === '1' || /\byes\b/.test(labelText))) ||
        (target === 'no' && (val === 'no' || val === 'false' || val === '0' || /\bno\b/.test(labelText))) ||
        labelText.includes(target);
      if (matched && !el.checked) {
        el.click();
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function highlightField(el) {
    el.style.outline = '2px solid #10b981';
    el.style.outlineOffset = '1px';
    el.style.transition = 'outline-color 0.4s ease';
    setTimeout(() => {
      el.style.outline = '';
      el.style.outlineOffset = '';
    }, 2400);
  }

  /* --------------------------- Heuristic Matching -------------------------- */

  function getFieldHint(el) {
    const parts = [];

    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl?.textContent) parts.push(lbl.textContent);
    }

    const wrapLabel = el.closest('label');
    if (wrapLabel?.textContent) parts.push(wrapLabel.textContent);

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      labelledBy.split(/\s+/).forEach((id) => {
        const ref = document.getElementById(id);
        if (ref?.textContent) parts.push(ref.textContent);
      });
    }

    [
      el.getAttribute('aria-label'),
      el.getAttribute('name'),
      el.getAttribute('id'),
      el.getAttribute('placeholder'),
      el.getAttribute('autocomplete'),
      el.getAttribute('data-automation-id'),
      el.getAttribute('data-testid')
    ].forEach((v) => {
      if (v) parts.push(v);
    });

    // Nearby container heading / label for Workday & Lever layouts
    const container = el.closest(
      '[data-automation-id^="formField"], .application-question, .field, .form-group, fieldset, [role="group"]'
    );
    if (container) {
      const legend = container.querySelector('legend, label, .application-label, h3, h4, [data-automation-id="fieldLabel"]');
      if (legend?.textContent && legend.textContent.length < 140) {
        parts.push(legend.textContent);
      }
    }

    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function isVisible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    const type = (el.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || type === 'radio' || type === 'checkbox';
  }

  function collectFormControls(root = document) {
    const out = [];
    const selector = 'input, textarea, select';
    root.querySelectorAll(selector).forEach((el) => {
      if (!el.closest('#applyforge-toolbar-host') && isVisible(el)) {
        out.push(el);
      }
    });
    // Shallow shadow root traversal for modern ATS web components
    root.querySelectorAll('*').forEach((node) => {
      if (node.shadowRoot && node.id !== 'applyforge-toolbar-host') {
        out.push(...collectFormControls(node.shadowRoot));
      }
    });
    return out;
  }

  function buildMatchers(profile, fillEEO) {
    const p = profile.personalInfo || {};
    const l = profile.links || {};
    const wa = profile.workAuthorization || {};
    const eeo = profile.eeo || {};
    const fullName = [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
    const cityState = [p.city, p.state].filter(Boolean).join(', ');
    const fullLocation = [p.city, p.state, p.postalCode].filter(Boolean).join(' ').trim();

    const rules = [
      { key: 'First Name', value: p.firstName, re: /\b(first[\s_-]*name|given[\s_-]*name|fname|legalname.*first)\b/i },
      { key: 'Last Name', value: p.lastName, re: /\b(last[\s_-]*name|family[\s_-]*name|surname|lname|legalname.*last)\b/i },
      { key: 'Preferred Name', value: p.preferredName || p.firstName, re: /\b(preferred[\s_-]*name|nickname)\b/i },
      { key: 'Full Name', value: fullName, re: /\b(full[\s_-]*name|your[\s_-]*name|candidate[\s_-]*name|^name$)\b/i },
      { key: 'Email', value: p.email, re: /\b(e[\s_-]*mail|emailaddress)\b/i },
      { key: 'Phone', value: p.phone, re: /\b(phone|mobile|telephone|cell|phonenumber)\b/i },
      { key: 'Address', value: p.addressLine1, re: /\b(address[\s_-]*line[\s_-]*1|street[\s_-]*address|mailing[\s_-]*address|^address$)\b/i },
      { key: 'City', value: p.city, re: /\b(city|municipality|town)\b/i },
      { key: 'State', value: p.state, re: /\b(state|province|region|countryregion)\b/i },
      { key: 'Postal Code', value: p.postalCode, re: /\b(zip|postal[\s_-]*code|postcode)\b/i },
      { key: 'Country', value: p.country, re: /\b(country)\b/i },
      { key: 'Location', value: cityState || fullLocation, re: /\b(current[\s_-]*location|where.*located|location)\b/i },
      { key: 'Current Title', value: p.currentTitle, re: /\b(current[\s_-]*title|job[\s_-]*title|headline|role[\s_-]*title)\b/i },
      { key: 'Current Company', value: profile.experience?.[0]?.company || '', re: /\b(current[\s_-]*company|current[\s_-]*employer|most[\s_-]*recent[\s_-]*employer)\b/i },
      { key: 'LinkedIn', value: l.linkedin, re: /\b(linkedin|linked[\s_-]*in)\b/i },
      { key: 'GitHub', value: l.github, re: /\b(github|git[\s_-]*hub)\b/i },
      { key: 'Portfolio / Website', value: l.portfolio || l.website || l.github, re: /\b(portfolio|personal[\s_-]*website|website|blog|other[\s_-]*url)\b/i },
      { key: 'Work Auth (US)', value: wa.authorizedToWorkUS, re: /\b(authorized.*work|legally.*authorized|work[\s_-]*authorization|eligible.*work.*u\.?s\.?)\b/i },
      { key: 'Sponsorship', value: wa.requiresSponsorship, re: /\b(sponsor|sponsorship|visa)\b/i },
      { key: 'Relocation', value: wa.willingToRelocate, re: /\b(relocat|willing.*move)\b/i },
      { key: 'Desired Salary', value: wa.desiredSalary, re: /\b(salary|compensation|pay[\s_-]*expectation|desired[\s_-]*pay|expected[\s_-]*rate)\b/i },
      { key: 'Start Date', value: wa.earliestStartDate, re: /\b(start[\s_-]*date|available.*start|earliest[\s_-]*start)\b/i },
      { key: 'Clearance', value: wa.securityClearanceStatus, re: /\b(security[\s_-]*clearance|clearance[\s_-]*level|public[\s_-]*trust)\b/i },
      { key: 'Summary', value: p.summary, re: /\b(summary|cover[\s_-]*letter|additional[\s_-]*information|about[\s_-]*yourself)\b/i, onlyTextarea: true }
    ];

    if (fillEEO) {
      rules.push(
        { key: 'EEO Gender', value: eeo.gender, re: /\b(gender|sex)\b/i },
        { key: 'EEO Hispanic/Latino', value: eeo.hispanicOrLatino, re: /\b(hispanic|latino)\b/i },
        { key: 'EEO Race', value: eeo.race, re: /\b(race|ethnicity)\b/i },
        { key: 'EEO Veteran', value: eeo.veteranStatus, re: /\b(veteran|military)\b/i },
        { key: 'EEO Disability', value: eeo.disabilityStatus, re: /\b(disability|handicap)\b/i }
      );
    }

    return rules;
  }

  async function runAutofill() {
    const store = await chrome.storage.local.get([STORAGE_KEYS.PROFILE, STORAGE_KEYS.SETTINGS]);
    const profile = store[STORAGE_KEYS.PROFILE];
    const settings = store[STORAGE_KEYS.SETTINGS] || {};
    if (!profile) {
      return { ok: false, error: 'No ApplyForge profile found. Open Options → Profile Vault first.' };
    }

    const fillEEO = Boolean(settings.autofill?.fillEEO);
    const shouldHighlight = settings.autofill?.highlightFilled !== false;
    const matchers = buildMatchers(profile, fillEEO);
    const controls = collectFormControls(document);

    let filledCount = 0;
    const filledFields = [];

    for (const el of controls) {
      const hint = getFieldHint(el);
      if (!hint) continue;

      const isTextarea = el.tagName.toLowerCase() === 'textarea';
      const isChoice = el.type === 'radio' || el.type === 'checkbox';

      // Avoid overwriting already-populated non-empty text fields unless exact match? Keep user's text safe.
      if (!isChoice && el.tagName.toLowerCase() !== 'select' && (el.value || '').trim().length > 0) {
        continue;
      }

      // Check custom Q&A exact substring matches first for textareas
      if (isTextarea && Array.isArray(profile.customQA)) {
        const qaHit = profile.customQA.find((qa) => {
          const qWords = (qa.question || '')
            .toLowerCase()
            .split(/\W+/)
            .filter((w) => w.length > 3);
          const hintLower = hint.toLowerCase();
          return qWords.length >= 2 && qWords.filter((w) => hintLower.includes(w)).length >= Math.min(3, qWords.length);
        });
        if (qaHit?.answer) {
          if (setNativeValue(el, qaHit.answer)) {
            filledCount++;
            filledFields.push('Custom Q&A');
            if (shouldHighlight) highlightField(el);
            continue;
          }
        }
      }

      for (const rule of matchers) {
        if (!rule.value) continue;
        if (rule.onlyTextarea && !isTextarea) continue;
        if (!rule.re.test(hint)) continue;

        let didFill = false;
        if (isChoice) {
          didFill = clickRadioOrCheckbox(el, rule.value);
        } else {
          didFill = setNativeValue(el, rule.value);
        }

        if (didFill) {
          filledCount++;
          filledFields.push(rule.key);
          if (shouldHighlight) highlightField(el);
          break;
        }
      }
    }

    showInlineStatus(`Autofilled ${filledCount} field${filledCount === 1 ? '' : 's'} on ${detectATS()}`);
    return {
      ok: true,
      ats: detectATS(),
      filledCount,
      filledFields: Array.from(new Set(filledFields))
    };
  }

  /* ------------------------------ Job Scraper ------------------------------ */

  function firstText(selectors) {
    for (const sel of selectors) {
      const node = document.querySelector(sel);
      const text = node?.innerText?.trim() || node?.textContent?.trim();
      if (text) return text.replace(/\s+/g, ' ');
    }
    return '';
  }

  function scrapeJob() {
    const ats = detectATS();

    const title = firstText([
      '[data-automation-id="jobPostingHeader"]',
      'h1.app-title',
      '.posting-headline h2',
      '.job-details-jobs-unified-top-card__job-title h1',
      '.jobsearch-JobInfoHeader-title',
      'h1'
    ]) || document.title.split('|')[0].split('-')[0].trim();

    let company = firstText([
      '[data-automation-id="company"]',
      '.company-name',
      '.posting-categories .location + *',
      '.job-details-jobs-unified-top-card__company-name',
      '[data-testid="inlineHeader-companyName"]'
    ]);

    if (!company) {
      const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content');
      if (ogSite && !/greenhouse|lever|ashby|workday|icims|smartrecruiters/i.test(ogSite)) {
        company = ogSite.trim();
      } else {
        const hostParts = location.hostname.replace(/^www\./, '').split('.');
        if (ats === 'Workday') {
          company = hostParts[0];
        } else if (ats === 'Greenhouse' || ats === 'Lever' || ats === 'Ashby') {
          company = location.pathname.split('/').filter(Boolean)[0] || hostParts[0];
        } else {
          company = hostParts[0];
        }
        company = company.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      }
    }

    const locationText = firstText([
      '[data-automation-id="locations"]',
      '.location',
      '.posting-categories .location',
      '.job-details-jobs-unified-top-card__bullet'
    ]);

    const jdNode =
      document.querySelector('[data-automation-id="jobPostingDescription"]') ||
      document.querySelector('#content, .job-description, .posting-description, #jobDescriptionText') ||
      document.querySelector('main, article') ||
      document.body;

    const description = (jdNode?.innerText || '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 12000);

    return {
      ats,
      title: title.slice(0, 160),
      company: company.slice(0, 120),
      location: locationText.slice(0, 120),
      url: location.href,
      description
    };
  }

  /* ----------------------- Floating Mini-Toolbar UI ------------------------ */

  function showInlineStatus(text, isError = false) {
    if (!toolbarHost?.shadowRoot) return;
    const status = toolbarHost.shadowRoot.getElementById('af-status');
    if (!status) return;
    status.textContent = text;
    status.classList.toggle('err', isError);
    status.classList.add('show');
    clearTimeout(status.__t);
    status.__t = setTimeout(() => status.classList.remove('show'), 3200);
  }

  function injectToolbar() {
    if (document.getElementById('applyforge-toolbar-host')) return;

    const host = document.createElement('div');
    host.id = 'applyforge-toolbar-host';
    host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483640;';
    const shadow = host.attachShadow({ mode: 'open' });

    const iconUrl = chrome.runtime.getURL('icons/icon48.png');

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .wrap {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 6px;
        }
        .status {
          background: #0f172a;
          color: #f8fafc;
          border: 1px solid #10b981;
          padding: 5px 10px;
          border-radius: 7px;
          font-size: 11.5px;
          box-shadow: 0 6px 18px rgba(0,0,0,0.35);
          opacity: 0;
          transform: translateY(4px);
          transition: all 0.2s ease;
          pointer-events: none;
          max-width: 260px;
        }
        .status.err { border-color: #f43f5e; color: #fecdd3; }
        .status.show { opacity: 1; transform: translateY(0); }
        .bar {
          display: flex;
          align-items: center;
          gap: 6px;
          background: #0f172a;
          border: 1px solid #334155;
          border-radius: 999px;
          padding: 5px 8px 5px 6px;
          box-shadow: 0 10px 28px rgba(0,0,0,0.42);
          color: #f1f5f9;
        }
        .handle {
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: grab;
          padding-right: 4px;
          user-select: none;
        }
        .handle:active { cursor: grabbing; }
        .handle img { width: 22px; height: 22px; border-radius: 6px; display: block; }
        .brand { font-size: 11.5px; font-weight: 700; color: #34d399; letter-spacing: -0.01em; }
        .btn {
          background: #1e293b;
          color: #f1f5f9;
          border: 1px solid #334155;
          border-radius: 999px;
          padding: 5px 10px;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .btn:hover { background: #334155; border-color: #475569; }
        .btn-primary { background: #10b981; border-color: #059669; color: #ffffff; }
        .btn-primary:hover { background: #059669; }
        .icon-btn {
          background: transparent;
          border: none;
          color: #94a3b8;
          cursor: pointer;
          font-size: 13px;
          line-height: 1;
          padding: 4px 5px;
          border-radius: 50%;
        }
        .icon-btn:hover { color: #f1f5f9; background: #1e293b; }
        .collapsed .btn-group, .collapsed .brand { display: none; }
        .btn-group { display: flex; align-items: center; gap: 5px; }
      </style>
      <div class="wrap">
        <div id="af-status" class="status"></div>
        <div id="af-bar" class="bar">
          <div id="af-handle" class="handle" title="Drag ApplyForge toolbar">
            <img src="${iconUrl}" alt="AF" />
            <span class="brand">ApplyForge</span>
          </div>
          <div class="btn-group">
            <button id="af-autofill" class="btn btn-primary" title="Autofill form fields">Autofill Page</button>
            <button id="af-draft" class="btn" title="Draft AI answer for active field or selected text">Draft Answer (AI)</button>
            <button id="af-save" class="btn" title="Save job to tracker">Save Job</button>
            <button id="af-panel" class="icon-btn" title="Open Side Panel">◧</button>
          </div>
          <button id="af-min" class="icon-btn" title="Minimize toolbar">–</button>
        </div>
      </div>
    `;

    document.documentElement.appendChild(host);
    toolbarHost = host;

    const bar = shadow.getElementById('af-bar');
    const handle = shadow.getElementById('af-handle');
    const minBtn = shadow.getElementById('af-min');

    shadow.getElementById('af-autofill').addEventListener('click', () => {
      runAutofill().catch((err) => showInlineStatus(err.message, true));
    });

    shadow.getElementById('af-draft').addEventListener('click', () => {
      const selected = window.getSelection()?.toString()?.trim() || '';
      const fieldHint = lastFocusedField ? getFieldHint(lastFocusedField) : '';
      chrome.runtime.sendMessage({
        type: 'OPEN_SIDEPANEL_DRAFT',
        question: selected || fieldHint || 'Why are you a strong fit for this role?',
        fieldContext: selected || fieldHint
      });
    });

    shadow.getElementById('af-save').addEventListener('click', () => {
      const job = scrapeJob();
      chrome.runtime.sendMessage(
        {
          type: 'SAVE_JOB_FROM_CONTENT',
          job: {
            company: job.company,
            title: job.title,
            url: job.url,
            ats: job.ats,
            status: 'Saved'
          }
        },
        (resp) => {
          if (resp?.ok) {
            showInlineStatus(resp.created ? `Saved: ${job.company}` : `Updated: ${job.company}`);
          } else {
            showInlineStatus(resp?.error || 'Could not save job', true);
          }
        }
      );
    });

    shadow.getElementById('af-panel').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
    });

    minBtn.addEventListener('click', () => {
      toolbarMinimized = !toolbarMinimized;
      bar.classList.toggle('collapsed', toolbarMinimized);
      minBtn.textContent = toolbarMinimized ? '+' : '–';
      minBtn.title = toolbarMinimized ? 'Expand toolbar' : 'Minimize toolbar';
    });

    // Dragging support
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origRight = 20;
    let origBottom = 20;

    handle.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origRight = parseInt(host.style.right || '20', 10);
      origBottom = parseInt(host.style.bottom || '20', 10);
      handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = startX - e.clientX;
      const dy = startY - e.clientY;
      const nextRight = Math.max(8, Math.min(window.innerWidth - 60, origRight + dx));
      const nextBottom = Math.max(8, Math.min(window.innerHeight - 50, origBottom + dy));
      host.style.right = `${nextRight}px`;
      host.style.bottom = `${nextBottom}px`;
    });

    handle.addEventListener('pointerup', (e) => {
      dragging = false;
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });
  }

  async function initToolbar() {
    const store = await chrome.storage.local.get([STORAGE_KEYS.SETTINGS]);
    const show = store[STORAGE_KEYS.SETTINGS]?.autofill?.showFloatingToolbar !== false;
    if (show) {
      injectToolbar();
    }
  }

  /* --------------------------- Message Listener ---------------------------- */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      try {
        switch (msg?.type) {
          case 'AUTOFILL_PAGE': {
            const result = await runAutofill();
            sendResponse(result);
            break;
          }
          case 'SCRAPE_JOB': {
            sendResponse({ ok: true, data: scrapeJob() });
            break;
          }
          case 'GET_ACTIVE_FIELD': {
            const selected = window.getSelection()?.toString()?.trim() || '';
            const hint = lastFocusedField ? getFieldHint(lastFocusedField) : '';
            sendResponse({ ok: true, selected, fieldHint: hint, hasField: Boolean(lastFocusedField) });
            break;
          }
          case 'INJECT_ANSWER': {
            const text = msg.text || '';
            if (lastFocusedField && text) {
              const ok = setNativeValue(lastFocusedField, text);
              if (ok) highlightField(lastFocusedField);
              sendResponse({ ok, injected: ok });
            } else {
              sendResponse({ ok: false, error: 'Click an input or textarea on the job page first.' });
            }
            break;
          }
          case 'TOGGLE_TOOLBAR': {
            const existing = document.getElementById('applyforge-toolbar-host');
            if (existing) {
              existing.style.display = existing.style.display === 'none' ? 'block' : 'none';
            } else {
              injectToolbar();
            }
            sendResponse({ ok: true });
            break;
          }
          default:
            sendResponse({ ok: false, error: 'Unsupported content command.' });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
    })();
    return true;
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initToolbar, { once: true });
  } else {
    initToolbar();
  }
})();
