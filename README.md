# ApplyForge â€” Local-First Job Application Copilot (Manifest V3)

ApplyForge is an original, privacy-first **Chrome Manifest V3 Extension** with a dark/light **slate-and-emerald** UI, heuristic form autofill (standard HTML + React/Vue controlled inputs), a dual AI backend (**Local LM Studio over Tailscale** or **Google Gemini API**), guardrail-safe answer drafting, job match scoring with red-flag detection, and a built-in application tracker with **CSV export**.

All profile data, EEO answers, API keys, and saved applications stay **strictly in `chrome.storage.local`**â€”zero external telemetry, zero third-party cloud sync.

---

## Features

1. **Original MV3 Architecture & UI**
   - Fresh SVG icon (`icons/icon.svg` + `icon16.png` / `icon48.png` / `icon128.png`) and slate/emerald theme with dark/light toggle.
   - **Popup Dashboard**: Quick page ATS detection, Autofill, Save Job, Side Panel toggle, and quick metrics.
   - **Live Side Panel (`sidePanel` API)**: 4 tabs (`Assist`, `Match`, `Drafts`, `Tracker`) for side-by-side application help.
   - **Options / Vault Manager**: Full editor for profile data, JSON import/export, guardrails, AI backend settings, and job tracker table.

2. **Smart Form Autofill Engine (`src/content/content.js`)**
   - Detects Workday, Greenhouse, Lever, Ashby, iCIMS, SmartRecruiters, Workable, Jobvite, BambooHR, Taleo, LinkedIn, Indeed, and generic forms.
   - Uses native `HTMLInputElement` / `HTMLTextAreaElement` / `HTMLSelectElement` prototype value setters and dispatches `input`, `change`, and `blur` events for React/Vue compatibility.
   - Heuristic matching across `label[for]`, wrapping `<label>`, `aria-label`, `aria-labelledby`, `name`, `id`, `placeholder`, `autocomplete`, and Workday `data-automation-id`.
   - **Draggable, minimizable floating mini-toolbar** rendered inside an isolated Shadow DOM (`Autofill Page`, `Draft Answer (AI)`, `Save Job`, `Open Panel`).

3. **Standardized JSON Profile Vault (`applyforge-profile.json`)**
   - Compatible with a shared Android companion app.
   - Sections: `personalInfo`, `links`, `workAuthorization`, `education`, `experience`, `skills`, `eeo` (local-only optional self-ID), `customQA`, `guardrails`, and `exclusions`.
   - Includes a clean, non-sensitive sample template (`applyforge-profile-template.json`).

4. **Dual AI Backend Switch**
   - **Local LLM (OpenAI-compatible)**: Defaults to `http://localhost:1234/v1` with model `gemma-4-26b-a4b-it-heretic-apex` and optional API key. Includes **Test Connection**.
   - **Google Gemini API (BYO key)**: Direct `generativelanguage.googleapis.com` requests with selectable `gemini-2.5-flash` or `gemini-2.5-pro`.

5. **Built-in Job Application Tracker + CSV Export**
   - Tracks Company, Title, URL, Date, Status, Match Score, ATS, and Notes locally.
   - One-click CSV export formatted cleanly for spreadsheets and **Kentucky Unemployment Work Search Logs**.

---

## Installation (`Load unpacked` in Chrome)

1. Unzip `applyforge-chrome-extension.zip` to a permanent folder (for example `~/extensions/applyforge`).
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the extracted `applyforge` folder (the directory containing `manifest.json`).
5. Pin **ApplyForge** from the Extensions puzzle menu for one-click access.

---

## Tailscale + LM Studio Setup (CORS Tips)

ApplyForge defaults to your local OpenAI-compatible server at:

```text
http://localhost:1234/v1
Model: gemma-4-26b-a4b-it-heretic-apex
```

If Chrome blocks requests with a CORS or network error:

1. In **LM Studio â†’ Developer / Local Server**, enable **Enable CORS** (or launch the server with `--cors`).
2. Bind the server to `0.0.0.0` (or your Tailscale interface IP `YOUR_LOCAL_OR_TAILSCALE_IP`) rather than `127.0.0.1` only.
3. Confirm both devices are connected to the same Tailscale tailnet (`tailscale status`).
4. Verify in terminal:
   ```bash
   curl http://localhost:1234/v1/models
   ```
5. Open **ApplyForge â†’ Options â†’ AI Backend** and click **Test Connection**.

If you change the IP or port (for example, to Ollama on `:11434/v1`), update the Base URL in **Options â†’ AI Backend**.

---

## Google Gemini API Setup (Optional Cloud Fallback)

1. Create a personal API key in Google AI Studio.
2. Open **ApplyForge â†’ Options â†’ AI Backend**.
3. Switch **Active AI Provider** to **Google Gemini API (BYO Key)**.
4. Paste your key (stored strictly in `chrome.storage.local`), select `gemini-2.5-flash` or `gemini-2.5-pro`, click **Save Settings**, then **Test Connection**.

---

## Importing Your Personal Facts (`MASTER_RESUME.md`)

No sensitive SSN, credentials, or private contact details are hardcoded in this repository. To personalize your Vault:

1. Open **ApplyForge â†’ Options â†’ Profile Vault**.
2. Fill in your contact details, links, and work history â€” or copy `applyforge-profile-template.json`, populate it locally from your `MASTER_RESUME.md`, and click **Import JSON**.
3. Keep these key factual guardrails intact (already pre-seeded in the sample template):
   - **Location**: City, State (ZIP) - Remote or hybrid/on-site preferences.
   - **Experience**: Your years of experience and target domains.
   - **Education**: **Your degree/credits status** (guardrail example: never claim an incomplete degree as finished).
   - **Clearance**: Your security clearance status (if applicable).
   - **Recent Role Dates**: Accurate dates for your most recent position.
   - **Hard Exclusions**: Automatically flag **Excluded Role / Keyword** roles (and **Excluded Company**) as Red Flags during match scoring.

---

## Android Companion Schema (`applyforge-profile.json`)

Both the Chrome extension and an Android companion app can share the same exported JSON:

```json
{
  "schemaVersion": "1.0.0",
  "meta": { "profileName": "...", "updatedAt": "...", "companionApp": "applyforge-android-compatible" },
  "personalInfo": { "firstName": "", "lastName": "", "email": "", "phone": "", "city": "", "state": "", "postalCode": "", "country": "United States", "currentTitle": "", "yearsExperience": "", "summary": "" },
  "links": { "linkedin": "", "github": "", "portfolio": "", "website": "" },
  "workAuthorization": { "authorizedToWorkUS": "Yes", "requiresSponsorship": "No", "willingToRelocate": "No", "earliestStartDate": "", "desiredSalary": "", "securityClearanceStatus": "" },
  "education": [],
  "experience": [],
  "skills": [],
  "eeo": { "gender": "", "hispanicOrLatino": "", "race": "", "veteranStatus": "", "disabilityStatus": "" },
  "customQA": [],
  "guardrails": [],
  "exclusions": []
}
```
