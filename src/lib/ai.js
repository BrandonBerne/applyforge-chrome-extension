/**
 * ApplyForge Dual AI Backend Client
 * Supports:
 *  1) Local LLM (OpenAI-compatible â€” LM Studio over Tailscale, Ollama, vLLM, etc.)
 *  2) Google Gemini API (BYO key â€” generativelanguage.googleapis.com)
 */

function normalizeBaseUrl(url) {
  return (url || 'http://localhost:1234/v1').trim().replace(/\/+$/, '');
}

export function buildProfileBrief(profile) {
  const p = profile?.personalInfo || {};
  const wa = profile?.workAuthorization || {};
  const edu = (profile?.education || [])
    .map((e) => `${e.institution}: ${e.degree} (${e.credits || (e.completed ? 'Completed' : 'Incomplete')})`)
    .join('; ');
  const exp = (profile?.experience || [])
    .slice(0, 6)
    .map((e) => {
      const bullets = Array.isArray(e.highlights) ? e.highlights.slice(0, 3).join(' | ') : '';
      return `- ${e.title}${e.displayTitle && e.displayTitle !== e.title ? ` (display: ${e.displayTitle})` : ''} @ ${e.company} (${e.startDate || '?'}â€“${e.current ? 'Present' : e.endDate || '?'}): ${bullets}`;
    })
    .join('\n');
  const qa = (profile?.customQA || [])
    .slice(0, 8)
    .map((item) => `Q: ${item.question}\nA: ${item.answer}`)
    .join('\n');

  return [
    `Name: ${[p.firstName, p.lastName].filter(Boolean).join(' ') || '(Candidate)'}`,
    `Location: ${[p.city, p.state, p.country].filter(Boolean).join(', ')}`,
    `Target Title: ${p.currentTitle || 'N/A'} | Experience: ${p.yearsExperience || 'N/A'}`,
    `Work Auth: US Authorized=${wa.authorizedToWorkUS || 'N/A'}, Sponsorship Needed=${wa.requiresSponsorship || 'N/A'}, Clearance=${wa.securityClearanceStatus || 'None stated'}`,
    `Summary: ${p.summary || 'N/A'}`,
    `Skills: ${(profile?.skills || []).join(', ') || 'None listed'}`,
    `Education: ${edu || 'None listed'}`,
    `Recent Experience:\n${exp || 'None listed'}`,
    qa ? `Approved Q&A Bank:\n${qa}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildGuardrailsBlock(profile) {
  const rules = profile?.guardrails || [];
  const exclusions = profile?.exclusions || [];
  const lines = [];
  if (rules.length) {
    lines.push('STRICT FACTUAL GUARDRAILS (NEVER VIOLATE):');
    rules.forEach((r) => lines.push(`- ${r}`));
  }
  if (exclusions.length) {
    lines.push(`HARD EXCLUSIONS (flag as Red Flags if present): ${exclusions.join(', ')}`);
  }
  lines.push('Never invent skills, degrees, certifications, employers, dates, or clearances not in the profile.');
  return lines.join('\n');
}

async function callLocalOpenAI({ baseUrl, model, apiKey, systemPrompt, userPrompt, temperature = 0.25, maxTokens = 700 }) {
  const endpoint = `${normalizeBaseUrl(baseUrl)}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey && apiKey.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || 'gemma-4-26b-a4b-it-heretic-apex',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature,
        max_tokens: maxTokens
      })
    });
  } catch (err) {
    throw new Error(
      `Cannot reach Local LLM at ${endpoint}. Check Tailscale connectivity and ensure LM Studio server is running with CORS enabled (--cors or Enable CORS in Server Settings). Details: ${err.message}`
    );
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Local LLM HTTP ${res.status}: ${body.slice(0, 240) || res.statusText}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('Local LLM returned an empty response.');
  }
  return text.trim();
}

async function callGemini({ apiKey, model, systemPrompt, userPrompt, temperature = 0.25, maxTokens = 700 }) {
  const key = (apiKey || '').trim();
  if (!key) {
    throw new Error('Gemini API key is missing. Add it in Options â†’ AI Backend.');
  }
  const cleanModel = (model || 'gemini-2.5-flash').trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(key)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens
      }
    })
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Gemini API HTTP ${res.status}: ${body.slice(0, 240) || res.statusText}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (!text) {
    throw new Error('Gemini API returned an empty response.');
  }
  return text.trim();
}

export async function generateCompletion(settings, { systemPrompt, userPrompt, temperature, maxTokens }) {
  const temp = typeof temperature === 'number' ? temperature : (settings.temperature ?? 0.25);
  const maxT = typeof maxTokens === 'number' ? maxTokens : (settings.maxTokens ?? 700);

  if (settings.aiProvider === 'gemini') {
    return callGemini({
      apiKey: settings.gemini?.apiKey,
      model: settings.gemini?.model,
      systemPrompt,
      userPrompt,
      temperature: temp,
      maxTokens: maxT
    });
  }

  return callLocalOpenAI({
    baseUrl: settings.local?.baseUrl,
    model: settings.local?.model,
    apiKey: settings.local?.apiKey,
    systemPrompt,
    userPrompt,
    temperature: temp,
    maxTokens: maxT
  });
}

export async function testAiConnection(settings) {
  const started = performance.now();

  if (settings.aiProvider === 'gemini') {
    const text = await callGemini({
      apiKey: settings.gemini?.apiKey,
      model: settings.gemini?.model,
      systemPrompt: 'Reply with OK only.',
      userPrompt: 'Ping',
      temperature: 0,
      maxTokens: 10
    });
    const ms = Math.round(performance.now() - started);
    return { ok: true, provider: 'Gemini API', model: settings.gemini?.model, latencyMs: ms, reply: text };
  }

  const baseUrl = normalizeBaseUrl(settings.local?.baseUrl);
  const headers = {};
  if (settings.local?.apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${settings.local.apiKey.trim()}`;
  }

  try {
    const modelsRes = await fetch(`${baseUrl}/models`, { method: 'GET', headers });
    if (modelsRes.ok) {
      const modelsData = await modelsRes.json();
      const ids = Array.isArray(modelsData?.data) ? modelsData.data.map((m) => m.id) : [];
      const ms = Math.round(performance.now() - started);
      return {
        ok: true,
        provider: 'Local LLM (OpenAI-compatible)',
        model: settings.local?.model,
        latencyMs: ms,
        availableModels: ids.slice(0, 8)
      };
    }
  } catch (err) {
    throw new Error(
      `Connection failed to ${baseUrl}. Ensure Tailscale is connected and LM Studio CORS is enabled. (${err.message})`
    );
  }

  // Fallback minimal completion probe
  const reply = await callLocalOpenAI({
    baseUrl,
    model: settings.local?.model,
    apiKey: settings.local?.apiKey,
    systemPrompt: 'Reply with OK only.',
    userPrompt: 'Ping',
    temperature: 0,
    maxTokens: 10
  });
  const ms = Math.round(performance.now() - started);
  return { ok: true, provider: 'Local LLM (OpenAI-compatible)', model: settings.local?.model, latencyMs: ms, reply };
}

export async function generateTailoredAnswer({ settings, profile, question, fieldContext, jobData }) {
  const systemPrompt = [
    'You are ApplyForge, an honest, crisp job-application writing assistant.',
    'Write in first person, natural and direct (no fluff, no buzzword filler, no markdown headers).',
    'Keep answers concise (2â€“5 sentences unless the question asks for detail).',
    buildGuardrailsBlock(profile)
  ].join('\n\n');

  const userPrompt = [
    `APPLICATION QUESTION:\n${question}`,
    fieldContext ? `FIELD CONTEXT / SELECTED TEXT:\n${fieldContext}` : '',
    jobData?.title || jobData?.company
      ? `TARGET ROLE: ${jobData.title || 'Unknown'} at ${jobData.company || 'Unknown'}`
      : '',
    jobData?.description
      ? `JOB DESCRIPTION EXCERPT:\n${jobData.description.slice(0, 3500)}`
      : '',
    `CANDIDATE PROFILE:\n${buildProfileBrief(profile)}`,
    'Draft the final ready-to-paste answer now.'
  ]
    .filter(Boolean)
    .join('\n\n');

  return generateCompletion(settings, { systemPrompt, userPrompt, temperature: 0.25, maxTokens: 500 });
}

export async function analyzeJobMatch({ settings, profile, jobData }) {
  const exclusions = profile?.exclusions || [];
  const jdLower = `${jobData?.title || ''} ${jobData?.company || ''} ${jobData?.description || ''}`.toLowerCase();
  const deterministicRedFlags = exclusions
    .filter((ex) => ex && jdLower.includes(ex.toLowerCase()))
    .map((ex) => `Hard exclusion matched: "${ex}"`);

  const systemPrompt = [
    'You are ApplyForge Job Match Analyzer.',
    'Return ONLY valid JSON with no markdown fences and no extra commentary.',
    'Exact schema:',
    '{"score": number (0-100), "matchedSkills": string[], "missingSkills": string[], "redFlags": string[], "summary": string}',
    buildGuardrailsBlock(profile)
  ].join('\n\n');

  const userPrompt = [
    `TARGET JOB: ${jobData?.title || 'Unknown'} at ${jobData?.company || 'Unknown'}`,
    `JOB DESCRIPTION:\n${(jobData?.description || '').slice(0, 5500)}`,
    `CANDIDATE PROFILE:\n${buildProfileBrief(profile)}`,
    'Evaluate fit strictly against the candidate profile and guardrails. Flag any unheld degrees, clearances, or excluded technologies/companies in redFlags.'
  ].join('\n\n');

  const raw = await generateCompletion(settings, { systemPrompt, userPrompt, temperature: 0.1, maxTokens: 650 });

  let parsed = null;
  try {
    const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
  } catch {
    return {
      score: 0,
      matchedSkills: [],
      missingSkills: [],
      redFlags: deterministicRedFlags,
      summary: raw.slice(0, 400),
      parseError: true
    };
  }

  const mergedFlags = Array.from(
    new Set([...(Array.isArray(parsed.redFlags) ? parsed.redFlags : []), ...deterministicRedFlags])
  );

  let score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
  if (deterministicRedFlags.length > 0 && score > 35) {
    score = 25;
  }

  return {
    score,
    matchedSkills: Array.isArray(parsed.matchedSkills) ? parsed.matchedSkills.slice(0, 12) : [],
    missingSkills: Array.isArray(parsed.missingSkills) ? parsed.missingSkills.slice(0, 12) : [],
    redFlags: mergedFlags,
    summary: typeof parsed.summary === 'string' ? parsed.summary : ''
  };
}

export async function generateDraft({ settings, profile, jobData, kind = 'cover_letter', customNotes = '' }) {
  const isNote = kind === 'recruiter_note';
  const systemPrompt = [
    'You are ApplyForge, an authentic, grounded career writing assistant.',
    isNote
      ? 'Write a tight, human recruiter outreach note (65â€“110 words, friendly, zero corporate clichÃ©s, ready to send).'
      : 'Write a crisp, tailored cover letter (220â€“320 words, 3 short paragraphs + sign-off, concrete, zero buzzword fluff).',
    buildGuardrailsBlock(profile)
  ].join('\n\n');

  const userPrompt = [
    `DRAFT TYPE: ${isNote ? 'Recruiter Note / Follow-Up' : 'Cover Letter'}`,
    `TARGET JOB: ${jobData?.title || 'Target Role'} at ${jobData?.company || 'Company'}`,
    jobData?.description ? `JOB DESCRIPTION EXCERPT:\n${jobData.description.slice(0, 4000)}` : '',
    customNotes ? `USER NOTES / ANGLE:\n${customNotes}` : '',
    `CANDIDATE PROFILE:\n${buildProfileBrief(profile)}`
  ]
    .filter(Boolean)
    .join('\n\n');

  return generateCompletion(settings, {
    systemPrompt,
    userPrompt,
    temperature: 0.35,
    maxTokens: isNote ? 300 : 800
  });
}
