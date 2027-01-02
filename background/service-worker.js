/* global importScripts, chrome, ApplyPilotStorage, ApplyPilotDefaults, ApplyPilotMatcher, ApplyPilotAccount */
importScripts('../shared/defaults.js', '../shared/field-matcher.js', '../shared/account-helper.js', '../shared/storage.js');

const CONTEXT_MENU_IDS = {
  AUTOFILL: 'applypilot-autofill',
  SAVE_JOB: 'applypilot-save-job',
  OPEN_SIDEPANEL: 'applypilot-open-sidepanel'
};

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_IDS.AUTOFILL,
      title: 'ApplyPilot: Autofill this form',
      contexts: ['page', 'editable']
    });
    chrome.contextMenus.create({
      id: CONTEXT_MENU_IDS.SAVE_JOB,
      title: 'ApplyPilot: Save job to tracker',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: CONTEXT_MENU_IDS.OPEN_SIDEPANEL,
      title: 'ApplyPilot: Open Side Panel',
      contexts: ['page']
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

async function ensureContentScriptInjected(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'APPLYPILOT_PING' });
    return true;
  } catch {
    try {
      await chrome.scripting.insertCSS({
        target: { tabId, allFrames: true },
        files: ['content/content.css']
      });
    } catch {
      // CSS might already exist or frame restricted
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['shared/defaults.js', 'shared/field-matcher.js', 'shared/account-helper.js', 'content/content.js']
      });
      return true;
    } catch {
      return false;
    }
  }
}

async function triggerAutofillOnTab(tabId) {
  if (!tabId) return null;
  const ready = await ensureContentScriptInjected(tabId);
  if (!ready) return { ok: false, error: 'Cannot access this page.' };

  const [profile, settings] = await Promise.all([
    ApplyPilotStorage.getProfile(),
    ApplyPilotStorage.getSettings()
  ]);

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'APPLYPILOT_AUTOFILL',
      profile,
      settings
    });
    return response || { ok: true, filledCount: 0 };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Autofill failed.' };
  }
}

async function triggerSaveJobOnTab(tab) {
  if (!tab || !tab.id) return null;
  const ready = await ensureContentScriptInjected(tab.id);
  let jobInfo = {
    title: tab.title || 'Untitled Role',
    company: '',
    location: '',
    url: tab.url || '',
    ats: ApplyPilotMatcher.detectAts(tab.url || '')
  };

  if (ready) {
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_EXTRACT_JOB' });
      if (resp && resp.job) {
        jobInfo = Object.assign(jobInfo, resp.job);
      }
    } catch {
      // Fall back to tab metadata
    }
  }

  const saved = await ApplyPilotStorage.upsertApplication({
    title: jobInfo.title || tab.title || 'Untitled Role',
    company: jobInfo.company || 'Unknown Company',
    location: jobInfo.location || '',
    url: jobInfo.url || tab.url || '',
    ats: jobInfo.ats || ApplyPilotMatcher.detectAts(tab.url || ''),
    status: 'Saved'
  });

  if (ready) {
    chrome.tabs
      .sendMessage(tab.id, {
        type: 'APPLYPILOT_TOAST',
        message: `Saved "${saved.title}" to Tracker`,
        variant: 'success'
      })
      .catch(() => {});
  }

  return saved;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return;
  if (info.menuItemId === CONTEXT_MENU_IDS.AUTOFILL) {
    await triggerAutofillOnTab(tab.id);
  } else if (info.menuItemId === CONTEXT_MENU_IDS.SAVE_JOB) {
    await triggerSaveJobOnTab(tab);
  } else if (info.menuItemId === CONTEXT_MENU_IDS.OPEN_SIDEPANEL) {
    if (chrome.sidePanel && chrome.sidePanel.open) {
      chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs && tabs[0];
  if (!tab || !tab.id) return;

  if (command === 'autofill-form') {
    await triggerAutofillOnTab(tab.id);
  } else if (command === 'save-job') {
    await triggerSaveJobOnTab(tab);
  }
});

async function callSingleProvider(cfg, systemInstruction, userContent, options) {
  const opts = options || {};
  const maxTokens = opts.maxTokens || 700;
  const temperature = typeof opts.temperature === 'number' ? opts.temperature : 0.6;

  if (!cfg.ready) {
    return {
      ok: false,
      error:
        cfg.id === 'custom' && !cfg.baseUrl
          ? 'Enter a Base URL for Custom AI in Settings.'
          : `Add an API key for ${cfg.label} in Settings.`
    };
  }

  if (opts.inlineData && !cfg.supportsPdf) {
    return {
      ok: false,
      error: `${cfg.shortLabel} does not support direct PDF parsing here. Switch to Gemini or Claude, or paste Master Resume Text.`
    };
  }

  // 1. Google Gemini
  if (cfg.protocol === 'gemini') {
    const url = `${cfg.baseUrl || 'https://generativelanguage.googleapis.com'}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const generationConfig = { temperature, maxOutputTokens: maxTokens };
    if (opts.jsonMode) {
      generationConfig.responseMimeType = 'application/json';
    }
    const parts = [{ text: userContent }];
    if (opts.inlineData && opts.inlineData.data && opts.inlineData.mimeType) {
      parts.push({
        inlineData: {
          mimeType: opts.inlineData.mimeType,
          data: opts.inlineData.data
        }
      });
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ parts }],
        generationConfig
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return { ok: false, error: `Gemini error (${resp.status}): ${errText.slice(0, 220)}` };
    }
    const data = await resp.json();
    const text =
      data &&
      data.candidates &&
      data.candidates[0] &&
      data.candidates[0].content &&
      data.candidates[0].content.parts &&
      data.candidates[0].content.parts.map((p) => p.text || '').join('');
    return { ok: true, text: (text || '').trim(), provider: cfg.shortLabel, model: cfg.model };
  }

  // 2. Anthropic Claude Messages API
  if (cfg.protocol === 'anthropic') {
    const url = `${cfg.baseUrl || 'https://api.anthropic.com/v1'}/messages`;
    const contentBlocks = [];
    if (opts.inlineData && opts.inlineData.data && opts.inlineData.mimeType === 'application/pdf') {
      contentBlocks.push({
        type: 'document',
        source: {
          type: 'base64',
          media_type: 'application/pdf',
          data: opts.inlineData.data
        }
      });
    }
    contentBlocks.push({ type: 'text', text: userContent });

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: maxTokens,
        temperature,
        system: systemInstruction,
        messages: [{ role: 'user', content: contentBlocks }]
      })
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return { ok: false, error: `Claude error (${resp.status}): ${errText.slice(0, 220)}` };
    }
    const data = await resp.json();
    const text =
      data && Array.isArray(data.content)
        ? data.content.filter((b) => b.type === 'text').map((b) => b.text || '').join('')
        : '';
    return { ok: true, text: (text || '').trim(), provider: cfg.shortLabel, model: cfg.model };
  }

  // 3. Local Ollama (/api/chat)
  if (cfg.protocol === 'ollama') {
    const url = `${cfg.baseUrl || 'http://localhost:11434'}/api/chat`;
    const body = {
      model: cfg.model,
      stream: false,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userContent }
      ],
      options: { temperature }
    };
    if (opts.jsonMode) body.format = 'json';

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return { ok: false, error: `Ollama error (${resp.status}): ${errText.slice(0, 220)}` };
    }
    const data = await resp.json();
    const text = data && data.message && data.message.content;
    return { ok: true, text: (text || '').trim(), provider: cfg.shortLabel, model: cfg.model };
  }

  // 4. OpenAI-Compatible (OpenAI, Groq, OpenRouter, Custom)
  const url = ApplyPilotDefaults.buildChatCompletionsUrl(cfg.baseUrl);
  if (!url) {
    return { ok: false, error: `Missing Base URL for ${cfg.label}.` };
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/dambu9/applypilot';
    headers['X-Title'] = 'ApplyPilot';
  }

  const body = {
    model: cfg.model,
    messages: [
      { role: 'system', content: systemInstruction },
      { role: 'user', content: userContent }
    ],
    temperature,
    max_tokens: maxTokens
  };
  if (opts.jsonMode && (cfg.id === 'openai' || cfg.id === 'groq')) {
    body.response_format = { type: 'json_object' };
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errText = await resp.text();
    return { ok: false, error: `${cfg.shortLabel} error (${resp.status}): ${errText.slice(0, 220)}` };
  }
  const data = await resp.json();
  const text =
    data &&
    data.choices &&
    data.choices[0] &&
    data.choices[0].message &&
    data.choices[0].message.content;
  return { ok: true, text: (text || '').trim(), provider: cfg.shortLabel, model: cfg.model };
}

async function callAiProvider(settings, systemInstruction, userContent, options) {
  const primary = ApplyPilotDefaults.resolveAiConfig(settings);
  let primaryRes;
  try {
    primaryRes = await callSingleProvider(primary, systemInstruction, userContent, options);
  } catch (err) {
    primaryRes = {
      ok: false,
      error: `${primary.shortLabel} connection error: ${err && err.message ? err.message : err}`
    };
  }
  if (primaryRes.ok) return primaryRes;

  // Automatic fallback if configured (e.g. on 429 quota or 404 model error)
  const fallbackId = settings && settings.aiFallbackProvider;
  if (fallbackId && fallbackId !== primary.id && ApplyPilotDefaults.AI_PROVIDERS[fallbackId]) {
    const fallbackCfg = ApplyPilotDefaults.resolveAiConfig(settings, fallbackId);
    if (fallbackCfg.ready && (!(options && options.inlineData) || fallbackCfg.supportsPdf)) {
      try {
        const fbRes = await callSingleProvider(fallbackCfg, systemInstruction, userContent, options);
        if (fbRes.ok) {
          return Object.assign({}, fbRes, { usedFallback: true, primaryError: primaryRes.error });
        }
      } catch {
        // Return original primary error below
      }
    }
  }
  return primaryRes;
}

function parseJsonSafe(rawText) {
  if (!rawText) return null;
  const cleaned = String(rawText)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

async function handleAiGenerate(payload) {
  const settings = await ApplyPilotStorage.getSettings();
  const profile = await ApplyPilotStorage.getProfile();
  const primaryCfg = ApplyPilotDefaults.resolveAiConfig(settings);

  if (!settings.aiEnabled || !primaryCfg.ready) {
    return {
      ok: false,
      error: !settings.aiEnabled
        ? 'Toggle ON "Enable AI Drafting" in Settings (and Save).'
        : `Configure ${primaryCfg.label} in Settings first.`
    };
  }

  const job = payload.job || {};
  const promptText = payload.prompt || '';
  const mode = payload.mode || 'cover-letter';

  if (mode === 'parse-resume') {
    const resumeFile = payload.resumeFile || profile.resume || null;
    const rawText = String(payload.resumeText || profile.resumeText || '').trim();
    const isPdf = Boolean(
      resumeFile &&
      resumeFile.dataUrl &&
      ((resumeFile.type && /pdf/i.test(resumeFile.type)) || /\.pdf$/i.test(resumeFile.name || ''))
    );

    if (!rawText && !isPdf) {
      return { ok: false, error: 'Upload a PDF/TXT/DOCX resume or paste Master Resume Text first.' };
    }

    const systemInstruction = [
      'You are an accurate resume parser.',
      'Extract only facts explicitly present in the provided resume. Use empty string "" for any missing field — never guess or fabricate.',
      'Return valid JSON ONLY with these exact keys:',
      '{"firstName":"","lastName":"","fullName":"","email":"","phone":"","city":"","state":"","country":"","linkedin":"","github":"","portfolio":"","currentTitle":"","currentCompany":"","yearsExperience":"","school":"","degree":"","fieldOfStudy":"","graduationYear":"","gpa":"","skills":"","summary":"","resumeText":""}',
      'For skills, return a comma-separated string. For resumeText, return a concise clean Markdown summary of the resume (max 2500 chars) with properly escaped newlines.'
    ].join('\n');

    const userContent = rawText
      ? `Parse this resume into the JSON schema:\n\n${rawText.slice(0, 9000)}`
      : 'Parse the attached PDF resume into the JSON schema.';

    let inlineData = null;
    if (isPdf && !rawText) {
      const split = String(resumeFile.dataUrl).split(',');
      if (split.length === 2) {
        if (!primaryCfg.supportsPdf) {
          const fbId = settings.aiFallbackProvider;
          const fbCfg = fbId ? ApplyPilotDefaults.resolveAiConfig(settings, fbId) : null;
          if (!fbCfg || !fbCfg.supportsPdf || !fbCfg.ready) {
            return {
              ok: false,
              error: `Direct PDF parsing requires Google Gemini or Anthropic Claude (current: ${primaryCfg.shortLabel}). Switch provider or paste Master Resume Text.`
            };
          }
        }
        inlineData = { mimeType: 'application/pdf', data: split[1] };
      } else {
        return { ok: false, error: 'Saved PDF data URL looks invalid. Please re-upload your PDF.' };
      }
    }

    const aiRes = await callAiProvider(settings, systemInstruction, userContent, {
      maxTokens: 4096,
      temperature: 0.1,
      jsonMode: true,
      inlineData
    });
    if (!aiRes.ok) return aiRes;

    const parsed = parseJsonSafe(aiRes.text);
    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        error: `${aiRes.provider || 'AI'} returned non-JSON resume data: ` + String(aiRes.text || '').slice(0, 140)
      };
    }
    return {
      ok: true,
      provider: aiRes.provider,
      model: aiRes.model,
      usedFallback: Boolean(aiRes.usedFallback),
      extracted: parsed
    };
  }

  if (mode === 'tailor-resume') {
    const masterResume =
      String(payload.masterResume || profile.resumeText || '').trim() ||
      ApplyPilotMatcher.buildMasterResumeFallback(profile);

    const analysis = ApplyPilotMatcher.analyzeJobDescription(
      job.description || '',
      Object.assign({}, profile, { skills: [profile.skills, masterResume].filter(Boolean).join(', ') })
    );

    const systemInstruction = [
      'You are an expert ATS-friendly resume strategist and editor.',
      'STRICT TRUTHFULNESS RULES:',
      '- NEVER fabricate jobs, employers, titles, degrees, certifications, metrics, years, or skills that are not supported by the master resume or candidate profile.',
      '- Optimize specifically for the provided Job Description: rewrite the Summary headline, reorder Skills so REQUIRED matched keywords appear first, reorder/sharpen bullet points to naturally mirror exact JD terminology where legitimately backed by experience, and surface leadership/experience fit.',
      '- Use clean single-column Markdown (# Name, ## Section, ### Role, - bullet points).',
      'Return valid JSON ONLY matching this exact schema:',
      '{"tailoredResume": "string (full tailored Markdown resume)", "changesSummary": ["string (concise change note)"], "emphasizedKeywords": ["string"], "gapsToAddress": ["string (required/preferred JD skills NOT clearly backed by the resume)"]}'
    ].join('\n');

    const userContent = [
      'Master Resume / Source Content:',
      masterResume.slice(0, 7000),
      '',
      'Additional Candidate Profile Facts:',
      `Name: ${profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' ')}`,
      `Email: ${profile.email || 'N/A'} | Phone: ${profile.phone || 'N/A'}`,
      `Location: ${profile.location || [profile.city, profile.state, profile.country].filter(Boolean).join(', ')}`,
      `Links: ${[profile.linkedin, profile.github, profile.portfolio].filter(Boolean).join(', ') || 'N/A'}`,
      `Skills: ${profile.skills || 'N/A'}`,
      '',
      'Target Job Posting:',
      `Role: ${job.title || 'N/A'}`,
      `Company: ${job.company || 'N/A'}`,
      `Location: ${job.location || 'N/A'}`,
      `Experience Hint: ${analysis.experienceHint || 'Not specified'}`,
      `Leadership/Domain Signals: ${analysis.leadershipSignals.join(', ') || 'None'}`,
      `REQUIRED Matched Keywords (prioritize first!): ${analysis.requiredMatched.join(', ') || 'None'}`,
      `REQUIRED Missing Keywords (do NOT invent!): ${analysis.requiredMissing.join(', ') || 'None'}`,
      `Preferred Matched Keywords: ${analysis.preferredMatched.join(', ') || 'None'}`,
      `Preferred Missing Keywords (do NOT invent!): ${analysis.preferredMissing.join(', ') || 'None'}`,
      `Full Job Description:\n${String(job.description || '').slice(0, 6000)}`,
      promptText ? `\nExtra user instructions:\n${promptText}` : ''
    ].join('\n');

    const aiRes = await callAiProvider(settings, systemInstruction, userContent, {
      maxTokens: 2600,
      temperature: 0.3,
      jsonMode: true
    });
    if (!aiRes.ok) return aiRes;

    const parsed = parseJsonSafe(aiRes.text);
    if (parsed && typeof parsed.tailoredResume === 'string') {
      return {
        ok: true,
        provider: aiRes.provider,
        model: aiRes.model,
        tailoredResume: parsed.tailoredResume.trim(),
        changesSummary: Array.isArray(parsed.changesSummary) ? parsed.changesSummary : [],
        emphasizedKeywords: Array.isArray(parsed.emphasizedKeywords) ? parsed.emphasizedKeywords : analysis.matched.slice(0, 12),
        gapsToAddress: Array.isArray(parsed.gapsToAddress) ? parsed.gapsToAddress : analysis.missing.slice(0, 10),
        analysis
      };
    }

    // Graceful fallback if provider returned plain Markdown instead of JSON
    return {
      ok: true,
      provider: aiRes.provider,
      model: aiRes.model,
      tailoredResume: aiRes.text,
      changesSummary: [`Tailored using ${aiRes.provider} (${aiRes.model}).`],
      emphasizedKeywords: analysis.matched.slice(0, 12),
      gapsToAddress: analysis.missing.slice(0, 10),
      analysis
    };
  }

  const systemInstruction =
    mode === 'cover-letter'
      ? 'You write concise, tailored, authentic job application cover letters (180-260 words). Do not invent facts or credentials that are not present in the candidate profile. Return only the letter text.'
      : 'You write crisp, truthful, first-person answers to job application screening questions (2-4 sentences). Do not fabricate credentials. Return only the answer text.';

  const userContent = [
    'Candidate Profile:',
    `Name: ${profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' ')}`,
    `Current Role: ${profile.currentTitle || 'N/A'} at ${profile.currentCompany || 'N/A'}`,
    `Years of Experience: ${profile.yearsExperience || 'N/A'}`,
    `Location: ${profile.location || [profile.city, profile.state, profile.country].filter(Boolean).join(', ')}`,
    `Skills: ${profile.skills || 'N/A'}`,
    `Education: ${[profile.degree, profile.fieldOfStudy, profile.school, profile.graduationYear].filter(Boolean).join(', ') || 'N/A'}`,
    `Summary: ${profile.summary || 'N/A'}`,
    '',
    'Job Posting:',
    `Role: ${job.title || 'N/A'}`,
    `Company: ${job.company || 'N/A'}`,
    `Location: ${job.location || 'N/A'}`,
    `Description Excerpt:\n${String(job.description || '').slice(0, 3500)}`,
    '',
    promptText
      ? `Task / Question:\n${promptText}`
      : 'Task: Write a tailored cover letter for this role using only facts from the candidate profile.'
  ].join('\n');

  return callAiProvider(settings, systemInstruction, userContent, {
    maxTokens: 700,
    temperature: 0.6
  });
}

async function handleAiTest(overrideSettings) {
  const saved = await ApplyPilotStorage.getSettings();
  const merged = Object.assign({}, saved, overrideSettings || {});
  const cfg = ApplyPilotDefaults.resolveAiConfig(merged);
  if (!cfg.ready) {
    return {
      ok: false,
      error:
        cfg.id === 'custom' && !cfg.baseUrl
          ? 'Enter a Base URL for Custom AI first.'
          : `Paste an API key for ${cfg.label} first.`
    };
  }
  const res = await callSingleProvider(
    cfg,
    'Reply with the single word OK.',
    'Connection check',
    { maxTokens: 12, temperature: 0 }
  );
  if (!res.ok) return res;
  return { ok: true, provider: res.provider, model: res.model };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'APPLYPILOT_FLOATING_AUTOFILL') {
    const tabId = sender && sender.tab && sender.tab.id;
    triggerAutofillOnTab(tabId)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'APPLYPILOT_AI_GENERATE') {
    handleAiGenerate(message)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (message.type === 'APPLYPILOT_AI_TEST') {
    handleAiTest(message.settings)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (message.type === 'APPLYPILOT_OPEN_SIDEPANEL') {
    const windowId = message.windowId || (sender && sender.tab && sender.tab.windowId);
    if (chrome.sidePanel && chrome.sidePanel.open && windowId) {
      chrome.sidePanel
        .open({ windowId })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    sendResponse({ ok: false, error: 'Side panel API unavailable.' });
    return false;
  }

  return false;
});
