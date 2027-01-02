/* global chrome, ApplyPilotDefaults, ApplyPilotMatcher, ApplyPilotAccount, ApplyPilotStorage */
(function () {
  'use strict';

  const Defaults = ApplyPilotDefaults;
  const Matcher = ApplyPilotMatcher;
  const Account = ApplyPilotAccount;
  const Storage = ApplyPilotStorage;

  const MAX_RESUME_BYTES = 3.5 * 1024 * 1024; // 3.5 MB

  const state = {
    profile: Object.assign({}, Defaults.DEFAULT_PROFILE),
    settings: Object.assign({}, Defaults.DEFAULT_SETTINGS),
    scoutPrefs: Object.assign({}, Defaults.DEFAULT_SCOUT_PREFS),
    applications: [],
    scoutQueue: [],
    portalAccounts: [],
    activeJd: null,
    ephemeralPassword: '', // NEVER saved to chrome.storage!
    currentTab: null,
    currentJob: null,
    trackerFilter: 'All',
    trackerSearch: '',
    scoutSourceFilter: 'All',
    letterMode: 'template',
    toastTimer: null
  };

  const $ = (id) => document.getElementById(id);

  function showToast(message, variant) {
    const el = $('ui-toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'ui-toast' + (variant ? ' ' + variant : '');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, variant === 'error' ? 5500 : 2800);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'tab-' + tabName);
    });
    if (tabName === 'tracker') {
      renderTracker();
    } else if (tabName === 'scout') {
      renderScout();
    } else if (tabName === 'settings') {
      renderPortalAccounts();
      renderStorageUsage();
    }
  }

  function renderStorageUsage() {
    const textEl = $('storage-usage-text');
    const barEl = $('storage-usage-bar');
    if (!textEl || !barEl || !chrome.storage || !chrome.storage.local || !chrome.storage.local.getBytesInUse) {
      return;
    }
    const quotaBytes = chrome.storage.local.QUOTA_BYTES || 10 * 1024 * 1024;
    chrome.storage.local.getBytesInUse(null, (bytes) => {
      const used = Number(bytes || 0);
      const pct = Math.min(100, Math.round((used / quotaBytes) * 100));
      textEl.textContent = `${formatBytes(used)} / ${formatBytes(quotaBytes)} (${pct}%)`;
      barEl.style.width = Math.max(pct, used > 0 ? 2 : 0) + '%';
      barEl.style.background =
        pct >= 80
          ? 'var(--danger)'
          : pct >= 60
          ? 'var(--warning)'
          : 'linear-gradient(90deg, #4f46e5, #7c3aed)';
    });
  }

  async function requestOptionalAiOriginPermission(providerId, baseUrl) {
    if (!chrome.permissions || !chrome.permissions.request) return true;
    if (providerId !== 'ollama' && providerId !== 'custom') return true;
    try {
      const parsed = new URL(baseUrl || (providerId === 'ollama' ? 'http://localhost:11434' : ''));
      const originPattern = `${parsed.protocol}//${parsed.hostname}/*`;
      const has = await chrome.permissions.contains({ origins: [originPattern] });
      if (has) return true;
      return await chrome.permissions.request({ origins: [originPattern] });
    } catch {
      return true;
    }
  }

  async function getActiveTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  }

  async function ensureInjected(tabId) {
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
        // Ignore CSS injection error
      }
      try {
        await chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          files: ['shared/defaults.js', 'shared/field-matcher.js', 'content/content.js']
        });
        return true;
      } catch {
        return false;
      }
    }
  }

  function isRestrictedUrl(url) {
    return !url || /^(chrome|chrome-extension|edge|about|devtools|view-source):/i.test(url);
  }

  async function scanCurrentTab() {
    const tab = await getActiveTab();
    state.currentTab = tab;

    if (!tab || isRestrictedUrl(tab.url)) {
      state.currentJob = {
        title: 'Open a job posting tab',
        company: 'ApplyPilot works on career sites & job boards',
        location: '',
        ats: 'Ready',
        url: '',
        description: ''
      };
      renderJobCard();
      return;
    }

    const ats = Matcher.detectAts(tab.url);
    state.currentJob = {
      title: tab.title || 'Current Page',
      company: ats,
      location: '',
      ats,
      url: tab.url,
      description: ''
    };
    renderJobCard();

    const ready = await ensureInjected(tab.id);
    if (!ready) return;

    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_EXTRACT_JOB' });
      if (resp && resp.job) {
        state.currentJob = resp.job;
        renderJobCard();
        renderTemplateDraftIfEmpty();
      }
    } catch {
      // Keep fallback info
    }
  }

  function renderJobCard() {
    const job = state.currentJob || {};
    $('job-ats-badge').textContent = job.ats || 'Generic';
    $('job-title').textContent = job.title || 'Untitled Role';
    $('job-company').textContent = job.company || 'Unknown Company';

    const loc = job.location || '';
    $('job-location').textContent = loc;
    $('job-location-sep').classList.toggle('hidden', !loc);

    // Auto-fill Target Job Description only when empty (never overwrite pasted/captured JD when moving to Workday/external Apply!)
    const jdInput = $('tailor-jd-input');
    if (jdInput && !jdInput.value.trim() && job.description && job.description.trim().length >= 80) {
      jdInput.value = job.description.trim();
      renderJdAnalysis();
    } else if (jdInput && jdInput.value.trim()) {
      renderJdAnalysis();
    }

    // Skill match calculation (uses pasted/captured JD when available!)
    const effectiveJd = (jdInput && jdInput.value.trim()) || job.description || '';
    const matchBox = $('job-match-box');
    const match = Matcher.analyzeJobDescription
      ? Matcher.analyzeJobDescription(effectiveJd, state.profile)
      : Matcher.computeSkillMatch(effectiveJd, state.profile);
    const totalKw = match.matched.length + match.missing.length;
    if (match.score !== null && totalKw > 0) {
      matchBox.classList.remove('hidden');
      $('match-score-text').textContent = match.score + '%';
      $('match-progress-bar').style.width = match.score + '%';

      const chipsEl = $('match-chips');
      chipsEl.innerHTML = '';

      match.matched.slice(0, 8).forEach((kw) => {
        const span = document.createElement('span');
        span.className = 'skill-chip matched';
        span.textContent = kw;
        chipsEl.appendChild(span);
      });
      match.missing.slice(0, 6).forEach((kw) => {
        const span = document.createElement('span');
        span.className = 'skill-chip missing';
        span.textContent = '+ ' + kw;
        chipsEl.appendChild(span);
      });
    } else {
      matchBox.classList.add('hidden');
    }

    // Show full 3-step onboarding card for brand-new users (completely blank profile),
    // otherwise show compact reminder bar if name/email are missing.
    const isBrandNew =
      !state.profile.firstName &&
      !state.profile.fullName &&
      !state.profile.email &&
      !state.profile.resume &&
      !state.profile.resumeText;
    const hasCore = Boolean((state.profile.firstName || state.profile.fullName) && state.profile.email);
    $('onboarding-card').classList.toggle('hidden', !isBrandNew);
    $('profile-incomplete-banner').classList.toggle('hidden', hasCore || isBrandNew);

    renderEasyApplyCard(job.easyApply);
    renderWorkdayCard(job.workday);
    // Ensure Account Helper card always shows when Workday reports signup/signin even if authWall was stale
    let effectiveAuth = job.authWall;
    if ((!effectiveAuth || effectiveAuth.authType === 'none') && job.workday && (job.workday.pageState === 'signup' || job.workday.pageState === 'signin' || job.workday.pageState === 'verify-email')) {
      effectiveAuth = Object.assign({}, effectiveAuth || {}, {
        authType: job.workday.pageState === 'verify-email' ? 'none' : job.workday.pageState,
        verifyEmailPending: job.workday.pageState === 'verify-email',
        isWorkday: true,
        domain: Account.getPortalDomainKey(job.url || ''),
        hasConsentCheckbox: Boolean(job.workday.consentRequired),
        consentChecked: false,
        hasCreateAccountLink: true
      });
    }
    renderAccountHelperCard(effectiveAuth);
  }

  function renderWorkdayCard(workday) {
    const card = $('workday-flow-card');
    if (!workday || !workday.isWorkday || workday.pageState === 'none') {
      card.classList.add('hidden');
      return;
    }

    card.classList.remove('hidden');
    const labels = {
      'apply-entry': 'Start Apply',
      signin: 'Sign In',
      signup: 'Create Account',
      'verify-email': 'Verify Email',
      'application-step': workday.stepLabel || 'Form Step'
    };
    $('workday-stage-badge').textContent = labels[workday.pageState] || 'Workday';

    const descEl = $('workday-card-desc');
    const entryActions = $('workday-entry-actions');
    const ddWrap = $('workday-dropdowns-wrap');
    const ddList = $('workday-dropdowns-list');
    ddList.innerHTML = '';

    entryActions.classList.toggle('hidden', workday.pageState !== 'apply-entry');
    $('btn-wd-start').classList.toggle('hidden', !workday.hasAdventureButton);
    $('btn-wd-resume').classList.toggle('hidden', !workday.hasAutofillWithResume);
    $('btn-wd-manual').classList.toggle('hidden', !workday.hasApplyManually);

    if (workday.pageState === 'verify-email') {
      $('workday-card-title').textContent = 'Check Your Email to Verify';
      descEl.textContent = 'Workday sent a verification link. Open your inbox, verify your account, then return and sign in.';
      ddWrap.classList.add('hidden');
    } else if (workday.pageState === 'apply-entry') {
      $('workday-card-title').textContent = 'Workday Apply Entry';
      descEl.textContent = 'Choose how to start — ApplyPilot will assist with account creation and autofill next.';
      ddWrap.classList.add('hidden');
    } else if (workday.pageState === 'signup') {
      $('workday-card-title').textContent = 'Workday Account Setup';
      descEl.textContent = workday.consentRequired
        ? 'Use the Account Helper below to prefill Email & Password, then tick the consent box and click Create Account.'
        : 'Use the Account Helper below to prefill Email & Password and record this portal.';
      ddWrap.classList.add('hidden');
    } else if (workday.pageState === 'signin') {
      $('workday-card-title').textContent = 'Workday Sign-In Gate';
      descEl.textContent = 'No account yet? Use the Account Helper below to switch straight to Create Account.';
      ddWrap.classList.add('hidden');
    } else {
      $('workday-card-title').textContent = 'Workday Application Step';
      descEl.textContent = workday.nextLabel
        ? `Click Autofill This Form, review fields, then click "${workday.nextLabel}".`
        : 'Click Autofill This Form to populate supported fields on this step.';
      if (Array.isArray(workday.unansweredDropdowns) && workday.unansweredDropdowns.length > 0) {
        ddWrap.classList.remove('hidden');
        workday.unansweredDropdowns.forEach((name) => {
          const li = document.createElement('li');
          li.textContent = name;
          ddList.appendChild(li);
        });
      } else {
        ddWrap.classList.add('hidden');
      }
    }
  }

  function renderEasyApplyCard(easyApply) {
    const card = $('easy-apply-card');
    if (!easyApply || !easyApply.isOpen) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    const stageLabels = { next: 'Next Step', review: 'Review Step', submit: 'Final Submit', unknown: 'In Progress' };
    $('easy-apply-stage').textContent = stageLabels[easyApply.stage] || 'Active';
    const pct = typeof easyApply.progressPct === 'number' && easyApply.progressPct > 0 ? easyApply.progressPct : 0;
    $('easy-apply-progress').style.width = Math.min(100, pct) + '%';

    const wrap = $('easy-apply-unanswered-wrap');
    const list = $('easy-apply-unanswered');
    list.innerHTML = '';
    if (Array.isArray(easyApply.unanswered) && easyApply.unanswered.length > 0) {
      wrap.classList.remove('hidden');
      easyApply.unanswered.forEach((lbl) => {
        const li = document.createElement('li');
        li.textContent = lbl;
        list.appendChild(li);
      });
    } else {
      wrap.classList.add('hidden');
    }
  }

  function ensureEphemeralPassword() {
    if (!state.ephemeralPassword) {
      state.ephemeralPassword = Account.generateStrongPassword(16);
    }
    const input = $('signup-password-preview');
    if (input) input.value = state.ephemeralPassword;
  }

  function renderAccountHelperCard(authWall) {
    const card = $('account-helper-card');
    if (!authWall || authWall.authType === 'none') {
      card.classList.add('hidden');
      return;
    }

    const domain = authWall.domain || Account.getPortalDomainKey((state.currentJob && state.currentJob.url) || '');
    const existing = state.portalAccounts.find((a) => a.domain === domain);

    card.classList.remove('hidden');
    $('account-domain-badge').textContent = domain || 'Portal';

    const existingNote = $('account-existing-note');
    if (existing) {
      existingNote.classList.remove('hidden');
      existingNote.textContent = `Account recorded for ${domain}${existing.email ? ' (' + existing.email + ')' : ''}. Sign in using Chrome Password Manager.`;
    } else {
      existingNote.classList.add('hidden');
    }

    const isSignup = authWall.authType === 'signup';
    $('account-signin-actions').classList.toggle('hidden', isSignup);
    $('account-signup-actions').classList.toggle('hidden', !isSignup);

    if (isSignup) {
      $('account-card-title').textContent = authWall.isWorkday ? 'Workday Create Account' : 'Create Account Detected';
      $('account-card-desc').textContent = authWall.hasConsentCheckbox && !authWall.consentChecked
        ? 'Prefill your email & strong password, then tick the highlighted consent box manually before submitting.'
        : 'Prefill your info with a freshly generated strong password (kept only in memory).';
      ensureEphemeralPassword();
    } else if (authWall.verifyEmailPending) {
      $('account-card-title').textContent = 'Verification Email Sent';
      $('account-card-desc').textContent = 'Verify your email inbox to activate the portal account, then sign in.';
      $('btn-switch-signup').classList.add('hidden');
    } else {
      $('account-card-title').textContent = existing ? 'Sign In Detected' : 'No Account Found — Create One?';
      $('account-card-desc').textContent = existing
        ? 'Looks like you already registered on this portal.'
        : 'Need an account to apply? Switch straight to registration and prefill your details.';
      $('btn-switch-signup').classList.toggle('hidden', !authWall.hasCreateAccountLink);
    }
  }

  function renderTemplateDraftIfEmpty() {
    const out = $('cover-letter-output');
    if (out && !out.value.trim() && state.letterMode === 'template') {
      out.value = Matcher.renderTemplate(
        state.profile.coverLetterTemplate || Defaults.DEFAULT_COVER_LETTER_TEMPLATE,
        state.profile,
        state.currentJob || {}
      );
    }
  }

  function showResultBanner(message, variant) {
    const el = $('autofill-result');
    el.textContent = message;
    el.className = 'result-banner' + (variant ? ' ' + variant : '');
  }

  async function handleAutofill(advanceAfterFill) {
    const tab = state.currentTab || (await getActiveTab());
    if (!tab || isRestrictedUrl(tab.url)) {
      showResultBanner('Navigate to a job application page first.', 'warning');
      return;
    }

    const ready = await ensureInjected(tab.id);
    if (!ready) {
      showResultBanner('Cannot access this page (browser restriction).', 'error');
      return;
    }

    const btn = $('btn-autofill');
    const nextBtn = $('btn-fill-next');
    btn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, {
        type: 'APPLYPILOT_AUTOFILL',
        profile: state.profile,
        settings: state.settings,
        advanceAfterFill: Boolean(advanceAfterFill)
      });
      if (resp && resp.ok) {
        const adv = resp.autoAdvance || {};
        if (adv.advanced) {
          showResultBanner(
            `Filled ${resp.filledCount} field${resp.filledCount === 1 ? '' : 's'} — advancing (${adv.label})...`,
            ''
          );
          setTimeout(scanCurrentTab, 1600);
        } else if (adv.attempted && adv.reason) {
          showResultBanner(
            `Filled ${resp.filledCount} field${resp.filledCount === 1 ? '' : 's'} • ${adv.reason}`,
            'warning'
          );
        } else if (resp.filledCount > 0) {
          showResultBanner(
            `Filled ${resp.filledCount} field${resp.filledCount === 1 ? '' : 's'}` +
              (resp.skippedCount > 0 ? ` (${resp.skippedCount} skipped)` : '') +
              ' • Review before submitting.',
            ''
          );
        } else {
          showResultBanner('No matching empty fields found on this page.', 'warning');
        }
        $('btn-undo').disabled = !resp.canUndo;
        if (resp.easyApply) {
          if (state.currentJob) state.currentJob.easyApply = resp.easyApply;
          renderEasyApplyCard(resp.easyApply);
        }
        if (resp.workday) {
          if (state.currentJob) state.currentJob.workday = resp.workday;
          renderWorkdayCard(resp.workday);
        }
      } else {
        showResultBanner((resp && resp.error) || 'Autofill failed on this page.', 'error');
      }
    } catch (err) {
      showResultBanner('Could not run autofill: ' + (err.message || err), 'error');
    } finally {
      btn.disabled = false;
      if (nextBtn) nextBtn.disabled = false;
    }
  }

  async function handleUndo() {
    const tab = state.currentTab || (await getActiveTab());
    if (!tab || isRestrictedUrl(tab.url)) return;
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_UNDO' });
      if (resp && resp.ok) {
        showResultBanner(`Undid ${resp.undoneCount} field change${resp.undoneCount === 1 ? '' : 's'}.`, 'warning');
        $('btn-undo').disabled = true;
      }
    } catch {
      showToast('Nothing to undo on this tab.', 'error');
    }
  }

  async function saveCurrentJobWithStatus(status) {
    const job = state.currentJob;
    if (!job || !job.url) {
      showToast('Open a job posting page first.', 'error');
      return;
    }
    const saved = await Storage.upsertApplication({
      title: job.title || 'Untitled Role',
      company: job.company || 'Unknown Company',
      location: job.location || '',
      ats: job.ats || Matcher.detectAts(job.url),
      url: job.url,
      status
    });
    state.applications = await Storage.getApplications();
    updateTrackerBadge();
    showToast(`${status}: "${saved.title}"`, 'success');
  }

  function updateTrackerBadge() {
    const badge = $('tracker-count-badge');
    if (badge) badge.textContent = String(state.applications.length);
  }

  function updateScoutBadge() {
    const badge = $('scout-count-badge');
    const queued = state.scoutQueue.filter((j) => j.status === 'Queued').length;
    if (badge) badge.textContent = String(queued);
  }

  function renderScoutPrefsForm() {
    const p = state.scoutPrefs;
    $('scout-portal').value = p.portal || 'linkedin';
    $('scout-keywords').value = p.keywords || '';
    $('scout-location').value = p.location || '';
    $('scout-exclude').value = p.excludeKeywords || '';
    $('scout-date').value = p.datePosted != null ? p.datePosted : 'r604800';
    $('scout-exp').value = p.experienceLevel || '';
    $('scout-easy-apply').checked = Boolean(p.easyApplyOnly);
    $('scout-remote').checked = Boolean(p.remoteOnly);
    updateScoutSearchButtonLabel();
  }

  function updateScoutSearchButtonLabel() {
    const sel = $('scout-portal');
    const btn = $('btn-scout-open-search');
    if (!sel || !btn) return;
    const portalMeta = (Defaults.SCOUT_PORTALS || []).find((p) => p.id === sel.value);
    btn.textContent = portalMeta ? `Open ${portalMeta.name}` : 'Open Search';
  }

  async function collectAndSaveScoutPrefs() {
    const next = {
      portal: $('scout-portal').value || 'linkedin',
      keywords: $('scout-keywords').value.trim(),
      location: $('scout-location').value.trim(),
      excludeKeywords: $('scout-exclude').value.trim(),
      datePosted: $('scout-date').value,
      experienceLevel: $('scout-exp').value,
      easyApplyOnly: $('scout-easy-apply').checked,
      remoteOnly: $('scout-remote').checked
    };
    state.scoutPrefs = await Storage.saveScoutPrefs(next);
    return next;
  }

  function renderScout() {
    updateScoutBadge();
    const allQueue = state.scoutQueue.slice().sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));

    // Render portal filter pills dynamically when jobs come from multiple sources
    const filterEl = $('scout-source-filters');
    if (filterEl) {
      filterEl.innerHTML = '';
      const sources = Array.from(new Set(allQueue.map((j) => j.source || 'LinkedIn')));
      if (sources.length > 1) {
        ['All', ...sources].forEach((src) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip-btn' + (state.scoutSourceFilter === src ? ' active' : '');
          const cnt = src === 'All' ? allQueue.length : allQueue.filter((j) => (j.source || 'LinkedIn') === src).length;
          btn.textContent = `${src} (${cnt})`;
          btn.addEventListener('click', () => {
            state.scoutSourceFilter = src;
            renderScout();
          });
          filterEl.appendChild(btn);
        });
      } else {
        state.scoutSourceFilter = 'All';
      }
    }

    const queue =
      state.scoutSourceFilter === 'All'
        ? allQueue
        : allQueue.filter((j) => (j.source || 'LinkedIn') === state.scoutSourceFilter);

    const queuedCount = queue.filter((j) => j.status === 'Queued').length;
    const easyCount = queue.filter((j) => j.isEasyApply).length;
    const scored = queue.filter((j) => typeof j.matchScore === 'number');
    const avg = scored.length ? Math.round(scored.reduce((s, j) => s + j.matchScore, 0) / scored.length) + '%' : '—';

    $('scout-stat-queued').textContent = String(queuedCount);
    $('scout-stat-easy').textContent = String(easyCount);
    $('scout-stat-avg').textContent = avg;

    const listEl = $('scout-list');
    listEl.innerHTML = '';

    if (queue.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No scouted jobs yet. Pick a portal, click "Open Search" (or "Top 3"), browse results, then hit "Scout This Page".';
      listEl.appendChild(empty);
      return;
    }

    queue.forEach((job) => {
      const card = document.createElement('div');
      card.className = 'tracker-item';

      const top = document.createElement('div');
      top.className = 'tracker-item-top';

      const titleWrap = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'tracker-item-title';
      titleEl.textContent = job.title || 'Untitled Role';
      const companyEl = document.createElement('div');
      companyEl.className = 'tracker-item-company';
      companyEl.textContent = [job.company, job.location, job.source || 'LinkedIn'].filter(Boolean).join(' • ');
      titleWrap.appendChild(titleEl);
      titleWrap.appendChild(companyEl);

      const badges = document.createElement('div');
      badges.className = 'scout-badges';
      const ez = document.createElement('span');
      if (job.isEasyApply) {
        ez.className = 'easy-badge';
        ez.textContent = 'Easy';
      } else {
        ez.className = 'ats-badge';
        ez.style.fontSize = '9.5px';
        ez.style.padding = '2px 5px';
        ez.textContent = job.isPublicListing ? 'Portal' : 'External';
      }
      badges.appendChild(ez);
      if (typeof job.matchScore === 'number') {
        const mp = document.createElement('span');
        mp.className = 'match-pill';
        mp.textContent = job.matchScore + '%';
        badges.appendChild(mp);
      }

      top.appendChild(titleWrap);
      top.appendChild(badges);
      card.appendChild(top);

      const meta = document.createElement('div');
      meta.className = 'tracker-item-meta';

      const statusSpan = document.createElement('span');
      statusSpan.style.fontSize = '11px';
      statusSpan.style.fontWeight = '600';
      statusSpan.style.color = job.status === 'Queued' ? 'var(--primary)' : 'var(--text-subtle)';
      statusSpan.textContent = job.status || 'Queued';

      const actions = document.createElement('div');
      actions.className = 'tracker-actions';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'link-btn';
      openBtn.textContent = 'Open';
      openBtn.addEventListener('click', async () => {
        if (job.url) chrome.tabs.create({ url: job.url });
        state.scoutQueue = await Storage.updateScoutJob(job.id, { status: 'Opened' });
        renderScout();
      });
      actions.appendChild(openBtn);

      const trackBtn = document.createElement('button');
      trackBtn.type = 'button';
      trackBtn.className = 'link-btn';
      trackBtn.textContent = 'Track';
      trackBtn.addEventListener('click', async () => {
        await Storage.upsertApplication({
          title: job.title,
          company: job.company,
          location: job.location,
          ats: job.source || Matcher.detectAts(job.url),
          url: job.url,
          status: 'Saved'
        });
        state.applications = await Storage.getApplications();
        updateTrackerBadge();
        showToast('Saved to Tracker!', 'success');
      });
      actions.appendChild(trackBtn);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'link-btn';
      rmBtn.style.color = 'var(--danger)';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', async () => {
        state.scoutQueue = await Storage.removeScoutJob(job.id);
        renderScout();
      });
      actions.appendChild(rmBtn);

      meta.appendChild(statusSpan);
      meta.appendChild(actions);
      card.appendChild(meta);

      listEl.appendChild(card);
    });
  }

  function renderPortalAccounts() {
    const el = $('portal-accounts-list');
    if (!el) return;
    el.innerHTML = '';
    if (!state.portalAccounts.length) {
      const empty = document.createElement('div');
      empty.className = 'helper-note';
      empty.textContent = 'No career portal accounts recorded yet.';
      el.appendChild(empty);
      return;
    }

    state.portalAccounts.forEach((acc) => {
      const row = document.createElement('div');
      row.className = 'portal-account-item';

      const info = document.createElement('div');
      const dom = document.createElement('div');
      dom.className = 'portal-account-domain';
      dom.textContent = acc.domain;
      const meta = document.createElement('div');
      meta.className = 'portal-account-meta';
      meta.textContent = [acc.email || 'No email', acc.ats].filter(Boolean).join(' • ');
      info.appendChild(dom);
      info.appendChild(meta);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'link-btn';
      delBtn.style.color = 'var(--danger)';
      delBtn.textContent = 'Remove';
      delBtn.addEventListener('click', async () => {
        state.portalAccounts = await Storage.deletePortalAccount(acc.domain);
        renderPortalAccounts();
      });

      row.appendChild(info);
      row.appendChild(delBtn);
      el.appendChild(row);
    });
  }

  async function handleScoutCurrentPage() {
    const prefs = await collectAndSaveScoutPrefs();
    const tab = state.currentTab || (await getActiveTab());
    if (!tab || isRestrictedUrl(tab.url)) {
      showToast('Open a job board or career site tab first.', 'error');
      return;
    }

    const ready = await ensureInjected(tab.id);
    if (!ready) {
      showToast('Cannot scan this tab.', 'error');
      return;
    }

    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_SCOUT_PORTAL' });
      if (!resp || !resp.ok) {
        showToast((resp && resp.error) || 'Could not scout jobs on this page.', 'error');
        return;
      }

      const rawJobs = resp.jobs || [];
      if (rawJobs.length === 0) {
        showToast('No visible job cards found. Scroll the list and retry.', 'error');
        return;
      }

      const portalLabel = resp.portal || 'Portal';
      const isPublicView = Boolean(resp.isPublicView);
      const hasAnyEasyBadge = rawJobs.some((j) => j.isEasyApply);
      const filtered = [];
      let excludedCount = 0;
      let locationFiltered = 0;
      let remoteFiltered = 0;
      let keywordFiltered = 0;
      for (const job of rawJobs) {
        // On signed-out public LinkedIn views, Easy Apply badges are hidden in cards even when f_AL=true is active.
        if (prefs.easyApplyOnly && !job.isEasyApply && (!isPublicView || hasAnyEasyBadge)) {
          excludedCount++;
          continue;
        }
        const scored = Account.scoreScoutedJob(job, prefs, state.profile);
        if (scored.excluded) {
          excludedCount++;
          if (scored.excludedReason === 'location') locationFiltered++;
          else if (scored.excludedReason === 'remote') remoteFiltered++;
          else keywordFiltered++;
          continue;
        }
        filtered.push(Object.assign({}, job, { matchScore: scored.score }));
      }

      const saved = await Storage.upsertScoutJobs(filtered);
      state.scoutQueue = saved.items;
      renderScout();
      const details = [];
      if (locationFiltered) details.push(`${locationFiltered} wrong location`);
      if (remoteFiltered) details.push(`${remoteFiltered} non-remote`);
      if (keywordFiltered) details.push(`${keywordFiltered} excluded keyword`);
      const detailStr = details.length ? ` — ${details.join(', ')}` : '';
      const note = isPublicView && prefs.easyApplyOnly && !hasAnyEasyBadge ? ' (public view: sign in to see Easy Apply badges)' : '';
      showToast(`[${portalLabel}] Scouted ${filtered.length} match${filtered.length === 1 ? '' : 'es'} (${saved.addedCount} new, ${excludedCount} filtered${detailStr})${note}.`, 'success');
    } catch {
      showToast('Reload this job portal tab and try scouting again.', 'error');
    }
  }

  function renderTracker() {
    const apps = state.applications || [];
    updateTrackerBadge();

    $('stat-total').textContent = String(apps.length);
    $('stat-applied').textContent = String(apps.filter((a) => a.status === 'Applied').length);
    $('stat-interview').textContent = String(apps.filter((a) => a.status === 'Interview').length);
    $('stat-offer').textContent = String(apps.filter((a) => a.status === 'Offer').length);

    // Filter pills
    const filtersEl = $('tracker-filters');
    filtersEl.innerHTML = '';
    const filterNames = ['All', ...Defaults.TRACKER_STATUSES];
    filterNames.forEach((name) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn' + (state.trackerFilter === name ? ' active' : '');
      const count = name === 'All' ? apps.length : apps.filter((a) => a.status === name).length;
      btn.textContent = `${name} (${count})`;
      btn.addEventListener('click', () => {
        state.trackerFilter = name;
        renderTracker();
      });
      filtersEl.appendChild(btn);
    });

    // Filtered list
    const query = state.trackerSearch.trim().toLowerCase();
    const filtered = apps.filter((a) => {
      const matchesStatus = state.trackerFilter === 'All' || a.status === state.trackerFilter;
      const matchesSearch =
        !query ||
        (a.title || '').toLowerCase().includes(query) ||
        (a.company || '').toLowerCase().includes(query) ||
        (a.location || '').toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });

    const listEl = $('tracker-list');
    listEl.innerHTML = '';

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        apps.length === 0
          ? 'No tracked jobs yet. Save a job from the Apply tab or click "+ Add".'
          : 'No applications match your filter.';
      listEl.appendChild(empty);
      return;
    }

    filtered.forEach((app) => {
      const card = document.createElement('div');
      card.className = 'tracker-item';

      const top = document.createElement('div');
      top.className = 'tracker-item-top';

      const titleWrap = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'tracker-item-title';
      titleEl.textContent = app.title || 'Untitled Role';
      const companyEl = document.createElement('div');
      companyEl.className = 'tracker-item-company';
      companyEl.textContent = [app.company, app.location, app.ats].filter(Boolean).join(' • ');
      titleWrap.appendChild(titleEl);
      titleWrap.appendChild(companyEl);

      const statusSelect = document.createElement('select');
      statusSelect.className = 'status-select';
      statusSelect.dataset.status = app.status || 'Saved';
      Defaults.TRACKER_STATUSES.forEach((st) => {
        const opt = document.createElement('option');
        opt.value = st;
        opt.textContent = st;
        if (st === app.status) opt.selected = true;
        statusSelect.appendChild(opt);
      });
      statusSelect.addEventListener('change', async () => {
        const nextStatus = statusSelect.value;
        statusSelect.dataset.status = nextStatus;
        await Storage.upsertApplication({ id: app.id, status: nextStatus });
        state.applications = await Storage.getApplications();
        renderTracker();
      });

      top.appendChild(titleWrap);
      top.appendChild(statusSelect);
      card.appendChild(top);

      const notes = document.createElement('textarea');
      notes.className = 'tracker-notes';
      notes.rows = 1;
      notes.placeholder = 'Add notes (referral, interview date, salary)...';
      notes.value = app.notes || '';
      notes.addEventListener('change', async () => {
        await Storage.upsertApplication({ id: app.id, notes: notes.value });
        state.applications = await Storage.getApplications();
      });
      card.appendChild(notes);

      const meta = document.createElement('div');
      meta.className = 'tracker-item-meta';

      const dateSpan = document.createElement('span');
      dateSpan.style.fontSize = '11px';
      dateSpan.style.color = 'var(--text-subtle)';
      dateSpan.textContent = app.appliedAt ? 'Added ' + String(app.appliedAt).slice(0, 10) : '';

      const actions = document.createElement('div');
      actions.className = 'tracker-actions';

      if (app.url) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'link-btn';
        openBtn.textContent = 'Open';
        openBtn.addEventListener('click', () => {
          chrome.tabs.create({ url: app.url });
        });
        actions.appendChild(openBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'link-btn';
      delBtn.style.color = 'var(--danger)';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        state.applications = await Storage.deleteApplication(app.id);
        renderTracker();
        showToast('Removed from tracker.');
      });
      actions.appendChild(delBtn);

      meta.appendChild(dateSpan);
      meta.appendChild(actions);
      card.appendChild(meta);

      listEl.appendChild(card);
    });
  }

  function renderProfileForm() {
    const form = $('profile-form');
    const profile = state.profile;
    Array.from(form.elements).forEach((el) => {
      if (!el.name) return;
      if (el.type === 'checkbox') {
        el.checked = Boolean(profile[el.name]);
      } else {
        el.value = profile[el.name] != null ? String(profile[el.name]) : '';
      }
    });

    const resumeStatus = $('resume-status');
    const removeBtn = $('btn-remove-resume');
    if (profile.resume && profile.resume.name) {
      resumeStatus.textContent = `Saved: ${profile.resume.name} (${formatBytes(profile.resume.size)})`;
      removeBtn.classList.remove('hidden');
    } else {
      resumeStatus.textContent = 'No resume uploaded yet.';
      removeBtn.classList.add('hidden');
    }

    updateProfileCompletion();
  }

  function updateProfileCompletion() {
    const p = state.profile;
    const checks = [
      p.firstName || p.fullName,
      p.lastName || p.fullName,
      p.email,
      p.phone,
      p.city || p.location,
      p.country,
      p.linkedin,
      p.currentTitle,
      p.skills,
      p.workAuthorized,
      p.school,
      p.resume && p.resume.name
    ];
    const done = checks.filter(Boolean).length;
    const pct = Math.round((done / checks.length) * 100);
    $('profile-completion-pct').textContent = pct + '%';
    $('profile-completion-bar').style.width = pct + '%';
  }

  function collectProfileFromForm() {
    const form = $('profile-form');
    const next = Object.assign({}, state.profile);
    Array.from(form.elements).forEach((el) => {
      if (!el.name) return;
      if (el.type === 'checkbox') {
        next[el.name] = el.checked;
      } else {
        next[el.name] = el.value.trim();
      }
    });
    return next;
  }

  function syncAiProviderFields(providerId) {
    const pid = Defaults.AI_PROVIDERS[providerId] ? providerId : 'gemini';
    const meta = Defaults.AI_PROVIDERS[pid];
    const cfg = Defaults.resolveAiConfig(state.settings, pid);

    const needsBaseUrl = pid === 'ollama' || pid === 'custom';
    $('set-ai-baseurl-row').classList.toggle('hidden', !needsBaseUrl);
    $('set-ai-baseurl').value = (state.settings.aiBaseUrls && state.settings.aiBaseUrls[pid]) || (pid === 'ollama' ? meta.baseUrl : '');
    $('set-ai-baseurl').placeholder = pid === 'ollama' ? 'http://localhost:11434' : 'https://api.deepseek.com/v1 or http://localhost:1234/v1';

    $('set-ai-key-row').classList.toggle('hidden', pid === 'ollama');
    $('set-ai-key-label').textContent = meta.requiresKey ? 'API Key' : 'API Key (optional)';
    $('set-ai-key').value = (state.settings.aiKeys && state.settings.aiKeys[pid]) || (pid === state.settings.aiProvider ? state.settings.aiApiKey || '' : '');

    $('set-ai-model').value = (state.settings.aiModels && state.settings.aiModels[pid]) || (pid === state.settings.aiProvider ? state.settings.aiModel || '' : '');
    $('set-ai-model').placeholder = 'Default: ' + meta.defaultModel;

    $('set-ai-hint').textContent = meta.keyHint + (meta.supportsPdf ? ' • Supports direct PDF parsing.' : ' • Text parsing (paste Master Resume Text for PDFs).');

    const tailorBtn = $('btn-tailor-ai');
    if (tailorBtn) tailorBtn.textContent = (cfg.shortLabel || 'AI') + ' Tailor';
    const genAiBtn = $('btn-gen-ai');
    if (genAiBtn) genAiBtn.textContent = (cfg.shortLabel || 'AI') + ' Draft';
  }

  function snapshotCurrentProviderInputs() {
    const pid = $('set-ai-provider').value;
    if (!state.settings.aiKeys || typeof state.settings.aiKeys !== 'object') state.settings.aiKeys = {};
    if (!state.settings.aiModels || typeof state.settings.aiModels !== 'object') state.settings.aiModels = {};
    if (!state.settings.aiBaseUrls || typeof state.settings.aiBaseUrls !== 'object') state.settings.aiBaseUrls = {};
    state.settings.aiKeys[pid] = $('set-ai-key').value.trim();
    state.settings.aiModels[pid] = $('set-ai-model').value.trim();
    if (pid === 'ollama' || pid === 'custom') {
      state.settings.aiBaseUrls[pid] = $('set-ai-baseurl').value.trim();
    }
  }

  function renderSettingsForm() {
    const s = state.settings;
    // Migrate legacy single key/model into per-provider maps smoothly
    if (!s.aiKeys || typeof s.aiKeys !== 'object') s.aiKeys = {};
    if (!s.aiModels || typeof s.aiModels !== 'object') s.aiModels = {};
    if (!s.aiBaseUrls || typeof s.aiBaseUrls !== 'object') s.aiBaseUrls = {};
    const activePid = Defaults.AI_PROVIDERS[s.aiProvider] ? s.aiProvider : 'gemini';
    if (s.aiApiKey && !s.aiKeys[activePid]) s.aiKeys[activePid] = s.aiApiKey;
    if (s.aiModel && !s.aiModels[activePid]) s.aiModels[activePid] = s.aiModel;
    if (s.aiBaseUrl && !s.aiBaseUrls[activePid]) s.aiBaseUrls[activePid] = s.aiBaseUrl;

    $('set-floating').checked = Boolean(s.showFloatingButton);
    $('set-overwrite').checked = Boolean(s.overwriteExisting);
    $('set-highlight').checked = Boolean(s.highlightFilledFields);
    $('set-attach-resume').checked = Boolean(s.attachResume);
    $('set-auto-advance').checked = Boolean(s.autoAdvanceSteps);
    $('set-ai-enabled').checked = Boolean(s.aiEnabled);
    $('set-ai-provider').value = activePid;
    $('set-ai-fallback').value = s.aiFallbackProvider || '';
    syncAiProviderFields(activePid);
  }

  async function saveSettingsFromForm() {
    const prevPid = state.settings.aiProvider;
    const pid = $('set-ai-provider').value;
    const nextKeys = Object.assign({}, state.settings.aiKeys || {});
    const nextModels = Object.assign({}, state.settings.aiModels || {});
    const nextBaseUrls = Object.assign({}, state.settings.aiBaseUrls || {});
    nextKeys[pid] = $('set-ai-key').value.trim();
    nextModels[pid] = $('set-ai-model').value.trim();
    if (pid === 'ollama' || pid === 'custom') {
      nextBaseUrls[pid] = $('set-ai-baseurl').value.trim();
    }

    const next = {
      showFloatingButton: $('set-floating').checked,
      overwriteExisting: $('set-overwrite').checked,
      highlightFilledFields: $('set-highlight').checked,
      attachResume: $('set-attach-resume').checked,
      autoAdvanceSteps: $('set-auto-advance').checked,
      autoDetectJobs: true,
      aiEnabled: $('set-ai-enabled').checked,
      aiProvider: pid,
      aiFallbackProvider: $('set-ai-fallback').value,
      aiApiKey: nextKeys[pid] || '',
      aiModel: nextModels[pid] || '',
      aiBaseUrl: nextBaseUrls[pid] || '',
      aiKeys: nextKeys,
      aiModels: nextModels,
      aiBaseUrls: nextBaseUrls
    };
    state.settings = await Storage.saveSettings(next);
    if (prevPid !== pid) syncAiProviderFields(pid);
    else {
      const cfg = Defaults.resolveAiConfig(state.settings, pid);
      if ($('btn-tailor-ai')) $('btn-tailor-ai').textContent = (cfg.shortLabel || 'AI') + ' Tailor';
      if ($('btn-gen-ai')) $('btn-gen-ai').textContent = (cfg.shortLabel || 'AI') + ' Draft';
    }
    const tab = state.currentTab || (await getActiveTab());
    if (tab && !isRestrictedUrl(tab.url)) {
      chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_REFRESH_SETTINGS' }).catch(() => {});
    }
    showToast('Settings saved!', 'success');
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleGenerateLetter(mode) {
    state.letterMode = mode;
    $('btn-gen-template').classList.toggle('active', mode === 'template');
    $('btn-gen-ai').classList.toggle('active', mode === 'ai');
    $('ai-prompt-row').classList.toggle('hidden', mode !== 'ai');

    const out = $('cover-letter-output');
    if (mode === 'template') {
      out.value = Matcher.renderTemplate(
        state.profile.coverLetterTemplate || Defaults.DEFAULT_COVER_LETTER_TEMPLATE,
        state.profile,
        state.currentJob || {}
      );
      showToast('Template updated for this job.', 'success');
      return;
    }

    const aiCfg = Defaults.resolveAiConfig(state.settings);
    if (!state.settings.aiEnabled || !aiCfg.ready) {
      out.value = '';
      showToast(
        !state.settings.aiEnabled
          ? 'Toggle ON "Enable AI Drafting" in Settings to use AI Draft.'
          : `Configure ${aiCfg.label} in Settings to use AI Draft.`,
        'error'
      );
      return;
    }

    const question = $('ai-question-input').value.trim();
    out.value = `Drafting with ${aiCfg.shortLabel}...`;
    const resp = await chrome.runtime.sendMessage({
      type: 'APPLYPILOT_AI_GENERATE',
      mode: question ? 'question' : 'cover-letter',
      prompt: question,
      job: state.currentJob || {}
    });

    if (resp && resp.ok) {
      out.value = resp.text || '';
      showToast(`${resp.provider || aiCfg.shortLabel} draft ready!${resp.usedFallback ? ' (fallback used)' : ''}`, 'success');
    } else {
      out.value = '';
      showToast((resp && resp.error) || 'AI drafting failed.', 'error');
    }
  }

  function renderTailorSummary(data) {
    const box = $('tailor-summary-box');
    const list = $('tailor-changes-list');
    const chips = $('tailor-keyword-chips');
    list.innerHTML = '';
    chips.innerHTML = '';

    const changes = Array.isArray(data.changesSummary) ? data.changesSummary : [];
    const emphasized = Array.isArray(data.emphasizedKeywords) ? data.emphasizedKeywords : [];
    const gaps = Array.isArray(data.gapsToAddress) ? data.gapsToAddress : [];

    if (!changes.length && !emphasized.length && !gaps.length) {
      box.classList.add('hidden');
      return;
    }

    changes.forEach((note) => {
      const li = document.createElement('li');
      li.textContent = note;
      list.appendChild(li);
    });
    emphasized.slice(0, 8).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip matched';
      span.textContent = kw;
      chips.appendChild(span);
    });
    gaps.slice(0, 6).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip missing';
      span.textContent = 'gap: ' + kw;
      chips.appendChild(span);
    });
    box.classList.remove('hidden');
  }

  function getEffectiveJobForTailor() {
    const jdInput = $('tailor-jd-input');
    const typedJd = jdInput ? jdInput.value.trim() : '';
    const cur = state.currentJob || {};
    const saved = state.activeJd || {};
    return {
      title: (cur.title && cur.title !== 'Untitled Role' && cur.title !== 'Create Account' && cur.title !== 'Sign In' ? cur.title : '') || saved.title || cur.title || '',
      company: (cur.company && cur.company !== 'Unknown Company' ? cur.company : '') || saved.company || cur.company || '',
      location: cur.location || saved.location || '',
      url: cur.url || saved.url || '',
      ats: cur.ats || saved.ats || '',
      description: typedJd || cur.description || saved.description || ''
    };
  }

  function renderJdAnalysis() {
    const box = $('jd-analysis-box');
    const metaEl = $('jd-analysis-meta');
    const reqEl = $('jd-required-chips');
    const prefEl = $('jd-preferred-chips');
    const tipsEl = $('jd-tips-list');
    if (!box) return null;

    const jdText = $('tailor-jd-input').value.trim();
    if (!jdText) {
      box.classList.add('hidden');
      return null;
    }

    const analysis = Matcher.analyzeJobDescription(
      jdText,
      Object.assign({}, state.profile, {
        skills: [state.profile.skills, state.profile.resumeText].filter(Boolean).join(', ')
      })
    );

    reqEl.innerHTML = '';
    prefEl.innerHTML = '';
    tipsEl.innerHTML = '';

    const total = analysis.matched.length + analysis.missing.length;
    if (total === 0 && !analysis.experienceHint && analysis.leadershipSignals.length === 0) {
      box.classList.add('hidden');
      return analysis;
    }

    const parts = [];
    if (analysis.score !== null) parts.push(`${analysis.score}% weighted fit`);
    if (analysis.experienceHint) parts.push(analysis.experienceHint);
    metaEl.textContent = parts.join(' • ') || 'Analyzed';

    analysis.requiredMatched.slice(0, 8).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip matched';
      span.textContent = '✓ ' + kw;
      reqEl.appendChild(span);
    });
    analysis.requiredMissing.slice(0, 6).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip missing';
      span.textContent = 'req: ' + kw;
      reqEl.appendChild(span);
    });
    analysis.preferredMatched.slice(0, 4).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip matched';
      span.textContent = '+ ' + kw;
      prefEl.appendChild(span);
    });
    analysis.preferredMissing.slice(0, 4).forEach((kw) => {
      const span = document.createElement('span');
      span.className = 'skill-chip missing';
      span.textContent = 'pref: ' + kw;
      prefEl.appendChild(span);
    });

    const notes = [...analysis.atsTips];
    if (analysis.leadershipSignals.length) {
      notes.unshift(`Role signals: ${analysis.leadershipSignals.join(', ')}`);
    }
    notes.slice(0, 4).forEach((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      tipsEl.appendChild(li);
    });

    box.classList.remove('hidden');
    return analysis;
  }

  function makeResumeSlug() {
    const p = Matcher.deriveProfile(state.profile);
    const j = getEffectiveJobForTailor();
    const parts = [p.fullName || 'Resume', j.company || '', j.title || '']
      .filter(Boolean)
      .join('_')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64);
    return parts || 'Tailored_Resume';
  }

  async function saveTailoredResumeAsActiveFile(text) {
    const fileName = makeResumeSlug() + '.txt';
    const dataUrl = 'data:text/plain;base64,' + encodeUtf8Base64(text);
    const byteSize = new TextEncoder().encode(text).length;
    state.profile.resume = {
      name: fileName,
      type: 'text/plain',
      size: byteSize,
      dataUrl,
      updatedAt: new Date().toISOString()
    };
    await Storage.saveProfile(state.profile);
    renderProfileForm();
    return fileName;
  }

  async function handleTailorOffline() {
    $('btn-tailor-offline').classList.add('active');
    $('btn-tailor-ai').classList.remove('active');
    const effJob = getEffectiveJobForTailor();
    if (!effJob.description) {
      showToast('Paste a Job Description or click Capture Tab first.', 'error');
      return null;
    }
    state.activeJd = await Storage.saveActiveJd(effJob);
    renderJdAnalysis();
    const result = Matcher.tailorResumeOffline(
      state.profile.resumeText || '',
      state.profile,
      effJob
    );
    $('tailor-resume-output').value = result.tailoredResume;
    renderTailorSummary(result);
    showToast('Quick-tailored resume from JD!', 'success');
    return result;
  }

  async function handleTailorAi() {
    $('btn-tailor-ai').classList.add('active');
    $('btn-tailor-offline').classList.remove('active');

    const effJob = getEffectiveJobForTailor();
    if (!effJob.description) {
      showToast('Paste a Job Description or click Capture Tab first.', 'error');
      return null;
    }
    state.activeJd = await Storage.saveActiveJd(effJob);
    renderJdAnalysis();

    const aiCfg = Defaults.resolveAiConfig(state.settings);
    if (!state.settings.aiEnabled || !aiCfg.ready) {
      showToast(
        !state.settings.aiEnabled
          ? 'Toggle ON "Enable AI Drafting" in Settings first.'
          : `Configure ${aiCfg.label} in Settings first.`,
        'error'
      );
      return null;
    }

    const out = $('tailor-resume-output');
    const btn = $('btn-tailor-ai');
    btn.disabled = true;
    out.value = `Tailoring resume for JD with ${aiCfg.shortLabel} (${aiCfg.model})...`;

    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'APPLYPILOT_AI_GENERATE',
        mode: 'tailor-resume',
        masterResume: state.profile.resumeText || '',
        prompt: $('tailor-extra-input').value.trim(),
        job: effJob
      });

      if (resp && resp.ok) {
        out.value = resp.tailoredResume || '';
        renderTailorSummary(resp);
        showToast(`Tailored with ${resp.provider || aiCfg.shortLabel} (${resp.model || 'default'})${resp.usedFallback ? ' [fallback]' : ''}!`, 'success');
        return resp;
      }
      out.value = '';
      $('tailor-summary-box').classList.add('hidden');
      showToast((resp && resp.error) || 'AI tailoring failed.', 'error');
      return null;
    } catch (err) {
      out.value = '';
      showToast('Tailoring error: ' + (err.message || err), 'error');
      return null;
    } finally {
      btn.disabled = false;
    }
  }

  async function handlePrepareAndApply() {
    const effJob = getEffectiveJobForTailor();
    if (!effJob.description) {
      showToast('Paste a Job Description or click Capture Tab on a job posting first.', 'error');
      return;
    }

    const btn = $('btn-prepare-apply');
    btn.disabled = true;
    try {
      state.activeJd = await Storage.saveActiveJd(effJob);
      renderJdAnalysis();

      const aiCfg = Defaults.resolveAiConfig(state.settings);
      const useAi = Boolean(state.settings.aiEnabled && aiCfg.ready);
      const result = useAi ? await handleTailorAi() : await handleTailorOffline();
      const tailoredText = $('tailor-resume-output').value.trim();

      if (!result || !tailoredText) {
        // Fallback to offline tailor if AI returned an error so Prepare & Apply stays productive
        if (useAi) {
          const fallback = await handleTailorOffline();
          if (!fallback) return;
        } else {
          return;
        }
      }

      const finalText = $('tailor-resume-output').value.trim();
      const fileName = await saveTailoredResumeAsActiveFile(finalText);
      if (effJob.url) {
        await Storage.upsertApplication({
          title: effJob.title || 'Untitled Role',
          company: effJob.company || 'Unknown Company',
          location: effJob.location || '',
          ats: effJob.ats || Matcher.detectAts(effJob.url),
          url: effJob.url,
          status: 'Saved',
          notes: `Tailored resume ready (${fileName}).`
        });
        state.applications = await Storage.getApplications();
        updateTrackerBadge();
      }
      showResultBanner(`JD Resume built & set as active file (${fileName})! Ready to autofill or Print/PDF.`, '');
      showToast(`Prepared ${fileName} & tracked job!`, 'success');
    } finally {
      btn.disabled = false;
    }
  }

  function encodeUtf8Base64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // Zero-dependency DOCX text extractor using ZIP Central Directory + native DecompressionStream
  // Handles both standard DOCX and Google Docs / MS Word files using bit-3 Data Descriptors.
  async function extractDocxText(arrayBuffer) {
    if (typeof DecompressionStream === 'undefined') return '';
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder('utf-8');

    // 1. Locate End of Central Directory (EOCD: 0x06054b50) from the end of the file
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return '';

    const cdEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);

    // 2. Walk Central Directory entries (0x02014b50) to find word/document.xml
    for (let e = 0; e < cdEntries && cdOffset + 46 <= bytes.length; e++) {
      if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
      const method = view.getUint16(cdOffset + 10, true);
      const compSize = view.getUint32(cdOffset + 20, true);
      const nameLen = view.getUint16(cdOffset + 28, true);
      const extraLen = view.getUint16(cdOffset + 30, true);
      const commentLen = view.getUint16(cdOffset + 32, true);
      const localHeaderOffset = view.getUint32(cdOffset + 42, true);
      const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));

      if (fileName === 'word/document.xml' && compSize > 0 && localHeaderOffset + 30 <= bytes.length) {
        const localNameLen = view.getUint16(localHeaderOffset + 26, true);
        const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compSize;
        if (dataEnd > bytes.length) return '';

        const compressed = bytes.subarray(dataStart, dataEnd);
        let xml = '';
        if (method === 0) {
          xml = decoder.decode(compressed);
        } else if (method === 8) {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(compressed);
          writer.close();
          const resp = new Response(ds.readable);
          xml = await resp.text();
        }
        return xml
          .replace(/<\/w:p>/gi, '\n')
          .replace(/<w:tab\s*\/>/gi, ' ')
          .replace(/<w:br\s*\/>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/[ \t]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
      cdOffset += 46 + nameLen + extraLen + commentLen;
    }
    return '';
  }

  function applyExtractedProfile(extracted, options) {
    const overwrite = Boolean(options && options.overwrite);
    const fields = [
      'firstName', 'lastName', 'fullName', 'email', 'phone',
      'city', 'state', 'country', 'linkedin', 'github', 'portfolio',
      'currentTitle', 'currentCompany', 'yearsExperience',
      'school', 'degree', 'fieldOfStudy', 'graduationYear', 'gpa',
      'skills', 'summary', 'resumeText'
    ];
    const updated = [];
    for (const key of fields) {
      const val = extracted && extracted[key] != null ? String(extracted[key]).trim() : '';
      if (!val) continue;
      const existing = state.profile[key] != null ? String(state.profile[key]).trim() : '';
      if (!existing || overwrite) {
        state.profile[key] = val;
        updated.push(key);
      }
    }
    return updated;
  }

  async function importProfileFromResume(options) {
    const opts = options || {};
    const resumeFile = opts.resumeFile || state.profile.resume || null;
    const rawText = String(opts.rawText || $('profile-resume-text').value || state.profile.resumeText || '').trim();
    const isPdf = Boolean(
      resumeFile &&
      resumeFile.dataUrl &&
      ((resumeFile.type && /pdf/i.test(resumeFile.type)) || /\.pdf$/i.test(resumeFile.name || ''))
    );

    if (!rawText && !isPdf) {
      showToast('Upload a PDF/DOCX/TXT resume or paste Master Resume Text first.', 'error');
      return;
    }

    const aiCfg = Defaults.resolveAiConfig(state.settings);
    const fbCfg = state.settings.aiFallbackProvider ? Defaults.resolveAiConfig(state.settings, state.settings.aiFallbackProvider) : null;
    const canParsePdf = aiCfg.supportsPdf || Boolean(fbCfg && fbCfg.supportsPdf && fbCfg.ready);
    const useAi = Boolean(state.settings.aiEnabled && aiCfg.ready && (rawText || canParsePdf));

    let extracted = null;
    let sourceLabel = 'offline parser';
    let aiError = '';

    if (useAi) {
      showToast(`Reading resume with ${aiCfg.shortLabel}...`);
      try {
        // Send only resumeText over IPC; service worker reads the saved PDF from chrome.storage.local
        const resp = await chrome.runtime.sendMessage({
          type: 'APPLYPILOT_AI_GENERATE',
          mode: 'parse-resume',
          resumeText: rawText
        });
        if (resp && resp.ok && resp.extracted) {
          extracted = resp.extracted;
          sourceLabel = resp.provider || aiCfg.shortLabel;
        } else {
          aiError = (resp && resp.error) || 'AI parser returned no data.';
        }
      } catch (err) {
        aiError = String(err && err.message ? err.message : err);
      }
    }

    if (!extracted && rawText) {
      extracted = Matcher.parseResumeTextToProfile(rawText);
      sourceLabel = 'offline parser';
    }

    if (!extracted || Object.keys(extracted).length === 0) {
      let msg = 'Could not extract profile details from this resume.';
      if (aiError) {
        msg = aiError;
      } else if (isPdf && !state.settings.aiEnabled) {
        msg = 'Toggle ON "Enable AI Drafting" in Settings (and Save) so Gemini/Claude can read your PDF.';
      } else if (isPdf && !aiCfg.ready) {
        msg = `Configure ${aiCfg.label} in Settings to read PDFs, or paste text into Master Resume Text.`;
      } else if (isPdf && !canParsePdf) {
        msg = `${aiCfg.shortLabel} does not parse PDFs directly — switch to Gemini/Claude (or add one as Fallback), or paste Master Resume Text.`;
      }
      showToast(msg, 'error');
      const statusEl = $('resume-status');
      if (statusEl) {
        statusEl.textContent =
          (state.profile.resume && state.profile.resume.name
            ? `Saved: ${state.profile.resume.name} • `
            : '') + msg;
      }
      return;
    }

    const updated = applyExtractedProfile(extracted, { overwrite: Boolean(opts.overwrite) });
    if (rawText && !state.profile.resumeText) {
      state.profile.resumeText = rawText;
    }
    await Storage.saveProfile(state.profile);
    renderProfileForm();
    renderJobCard();

    if (updated.length > 0) {
      const preview = updated.slice(0, 4).join(', ') + (updated.length > 4 ? ` +${updated.length - 4} more` : '');
      showToast(`Imported (${sourceLabel}): ${preview}`, 'success');
    } else {
      showToast('Profile fields already filled — clear any field to re-import.', 'success');
    }
  }

  function bindEvents() {
    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Side panel open button (popup mode)
    const spBtn = $('btn-open-sidepanel');
    if (spBtn) {
      spBtn.addEventListener('click', async () => {
        const tab = await getActiveTab();
        if (tab && chrome.sidePanel && chrome.sidePanel.open) {
          chrome.sidePanel
            .open({ windowId: tab.windowId })
            .then(() => window.close())
            .catch(() => showToast('Side Panel unavailable in this browser version.', 'error'));
        }
      });
    }

    // Apply tab actions
    $('btn-refresh-job').addEventListener('click', scanCurrentTab);
    $('btn-go-profile').addEventListener('click', () => switchTab('profile'));
    $('btn-onboard-profile').addEventListener('click', () => switchTab('profile'));
    $('btn-onboard-settings').addEventListener('click', () => switchTab('settings'));
    $('btn-onboard-scout').addEventListener('click', () => switchTab('scout'));
    $('btn-autofill').addEventListener('click', () => handleAutofill(false));
    $('btn-fill-next').addEventListener('click', () => handleAutofill(true));
    $('btn-undo').addEventListener('click', handleUndo);
    $('btn-save-job').addEventListener('click', () => saveCurrentJobWithStatus('Saved'));
    $('btn-mark-applied').addEventListener('click', () => saveCurrentJobWithStatus('Applied'));

    // Workday entry actions
    const runWorkdayAction = async (choice) => {
      const tab = state.currentTab || (await getActiveTab());
      if (!tab || isRestrictedUrl(tab.url)) return;
      await ensureInjected(tab.id);
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_WORKDAY_ACTION', choice });
      if (resp && resp.ok) {
        setTimeout(scanCurrentTab, 900);
      } else {
        showToast((resp && resp.error) || 'Workday action unavailable on this step.', 'error');
      }
    };
    $('btn-wd-start').addEventListener('click', () => runWorkdayAction('start'));
    $('btn-wd-resume').addEventListener('click', () => runWorkdayAction('resume'));
    $('btn-wd-manual').addEventListener('click', () => runWorkdayAction('manual'));

    // Account helper actions
    $('btn-switch-signup').addEventListener('click', async () => {
      const tab = state.currentTab || (await getActiveTab());
      if (!tab || isRestrictedUrl(tab.url)) return;
      await ensureInjected(tab.id);
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_SWITCH_SIGNUP' });
      if (resp && resp.ok) {
        showToast('Opened Create Account — click Refresh in a moment.', 'success');
        setTimeout(scanCurrentTab, 900);
      } else {
        showToast((resp && resp.error) || 'Could not switch to Create Account.', 'error');
      }
    });

    $('btn-mark-account-exists').addEventListener('click', async () => {
      const domain = Account.getPortalDomainKey((state.currentJob && state.currentJob.url) || '');
      if (!domain) return;
      state.portalAccounts = await Storage.recordPortalAccount({
        domain,
        email: state.profile.email || '',
        ats: (state.currentJob && state.currentJob.ats) || 'Company Site'
      });
      renderAccountHelperCard(state.currentJob && state.currentJob.authWall);
      renderPortalAccounts();
      showToast(`Saved ${domain} to portal directory.`, 'success');
    });

    $('btn-regen-password').addEventListener('click', () => {
      state.ephemeralPassword = Account.generateStrongPassword(16);
      $('signup-password-preview').value = state.ephemeralPassword;
      showToast('Generated new strong password.');
    });

    $('btn-copy-password').addEventListener('click', async () => {
      ensureEphemeralPassword();
      await navigator.clipboard.writeText(state.ephemeralPassword);
      showToast('Password copied! Save it in Chrome Password Manager.', 'success');
    });

    $('btn-prefill-signup').addEventListener('click', async () => {
      const tab = state.currentTab || (await getActiveTab());
      if (!tab || isRestrictedUrl(tab.url)) return;

      // If email/name isn't filled in Profile yet, try pulling it from the saved resume automatically
      if (!state.profile.email && (state.profile.resumeText || state.profile.resume)) {
        await importProfileFromResume({ overwrite: false });
      }
      if (!state.profile.email) {
        showToast('No email found yet — upload/parse your resume or enter Email in Profile.', 'error');
        return;
      }

      ensureEphemeralPassword();
      await ensureInjected(tab.id);
      const resp = await chrome.tabs.sendMessage(tab.id, {
        type: 'APPLYPILOT_PREFILL_SIGNUP',
        profile: state.profile,
        password: state.ephemeralPassword
      });
      if (resp && resp.ok && resp.filledCount > 0) {
        showResultBanner(`Prefilled ${resp.filledCount} account fields (${state.profile.email}). Save password in Chrome & click Create Account!`, '');
      } else {
        showToast('Could not find signup fields on this page.', 'error');
      }
    });

    $('btn-save-account-meta').addEventListener('click', async () => {
      const domain = Account.getPortalDomainKey((state.currentJob && state.currentJob.url) || '');
      if (!domain) return;
      state.portalAccounts = await Storage.recordPortalAccount({
        domain,
        email: state.profile.email || '',
        ats: (state.currentJob && state.currentJob.ats) || 'Company Site'
      });
      renderAccountHelperCard(state.currentJob && state.currentJob.authWall);
      renderPortalAccounts();
      showToast(`Recorded account for ${domain} (no password stored).`, 'success');
    });

    // Scout tab actions
    $('scout-portal').addEventListener('change', () => {
      updateScoutSearchButtonLabel();
      collectAndSaveScoutPrefs();
    });
    $('btn-scout-open-search').addEventListener('click', async () => {
      const prefs = await collectAndSaveScoutPrefs();
      const url = Account.buildPortalSearchUrl(prefs.portal || 'linkedin', prefs);
      chrome.tabs.create({ url });
    });
    $('btn-scout-open-multi').addEventListener('click', async () => {
      const prefs = await collectAndSaveScoutPrefs();
      const locLower = String(prefs.location || '').toLowerCase();
      const isIndia = /\b(india|hyderabad|bengaluru|bangalore|mumbai|pune|chennai|delhi|noida|gurgaon|gurugram)\b/.test(locLower);
      const topPortals = isIndia ? ['linkedin', 'indeed', 'naukri'] : ['linkedin', 'indeed', 'glassdoor'];
      topPortals.forEach((pid) => {
        chrome.tabs.create({ url: Account.buildPortalSearchUrl(pid, prefs) });
      });
      showToast(`Opened ${topPortals.join(', ')} searches!`, 'success');
    });
    $('btn-scout-scan').addEventListener('click', handleScoutCurrentPage);
    $('btn-scout-open-next').addEventListener('click', async () => {
      const next = state.scoutQueue
        .filter((j) => j.status === 'Queued')
        .sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0))[0];
      if (!next) {
        showToast('No queued jobs left! Scout a new page first.', 'error');
        return;
      }
      if (next.url) chrome.tabs.create({ url: next.url });
      state.scoutQueue = await Storage.updateScoutJob(next.id, { status: 'Opened' });
      renderScout();
      showToast(`Opened (${next.source || 'Portal'}): ${next.title}`, 'success');
    });
    $('btn-scout-save-all').addEventListener('click', async () => {
      if (!state.scoutQueue.length) return showToast('Scout queue is empty.', 'error');
      for (const job of state.scoutQueue) {
        await Storage.upsertApplication({
          title: job.title,
          company: job.company,
          location: job.location,
          ats: job.source || Matcher.detectAts(job.url),
          url: job.url,
          status: 'Saved'
        });
      }
      state.applications = await Storage.getApplications();
      updateTrackerBadge();
      showToast(`Added ${state.scoutQueue.length} jobs to Tracker!`, 'success');
    });
    $('btn-scout-clear').addEventListener('click', async () => {
      if (!state.scoutQueue.length) return;
      state.scoutQueue = await Storage.clearScoutQueue();
      renderScout();
      showToast('Scout queue cleared.');
    });

    // Cover letter actions
    $('btn-gen-template').addEventListener('click', () => handleGenerateLetter('template'));
    $('btn-gen-ai').addEventListener('click', () => handleGenerateLetter('ai'));
    $('btn-copy-letter').addEventListener('click', async () => {
      const text = $('cover-letter-output').value.trim();
      if (!text) return showToast('Nothing to copy yet.', 'error');
      await navigator.clipboard.writeText(text);
      showToast('Copied to clipboard!', 'success');
    });
    $('btn-insert-letter').addEventListener('click', async () => {
      const text = $('cover-letter-output').value.trim();
      if (!text) return showToast('Nothing to insert yet.', 'error');
      const tab = state.currentTab || (await getActiveTab());
      if (!tab || isRestrictedUrl(tab.url)) return showToast('Open a job page first.', 'error');
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { type: 'APPLYPILOT_INSERT_TEXT', text });
        if (resp && resp.ok) showToast('Inserted into page!', 'success');
        else showToast((resp && resp.error) || 'Click a text box on the page first.', 'error');
      } catch {
        showToast('Could not insert text on this page.', 'error');
      }
    });

    // Resume Tailor & Smart Apply actions
    $('btn-jd-capture').addEventListener('click', async () => {
      await scanCurrentTab();
      const desc = (state.currentJob && state.currentJob.description) || '';
      if (!desc) {
        showToast('No job description detected on this tab — paste it manually.', 'error');
        return;
      }
      $('tailor-jd-input').value = desc;
      state.activeJd = await Storage.saveActiveJd(state.currentJob);
      renderJdAnalysis();
      renderJobCard();
      showToast('Captured & saved JD for cross-tab tailoring!', 'success');
    });
    $('btn-jd-analyze').addEventListener('click', async () => {
      const eff = getEffectiveJobForTailor();
      if (!eff.description) {
        showToast('Paste a Job Description first.', 'error');
        return;
      }
      state.activeJd = await Storage.saveActiveJd(eff);
      renderJdAnalysis();
      renderJobCard();
      showToast('Analyzed required & preferred JD keywords!', 'success');
    });
    $('btn-jd-clear').addEventListener('click', async () => {
      $('tailor-jd-input').value = '';
      $('jd-analysis-box').classList.add('hidden');
      state.activeJd = await Storage.saveActiveJd(null);
      renderJobCard();
    });
    $('tailor-jd-input').addEventListener('change', async () => {
      const eff = getEffectiveJobForTailor();
      state.activeJd = eff.description ? await Storage.saveActiveJd(eff) : await Storage.saveActiveJd(null);
      renderJdAnalysis();
      renderJobCard();
    });
    $('btn-prepare-apply').addEventListener('click', handlePrepareAndApply);
    $('btn-tailor-offline').addEventListener('click', handleTailorOffline);
    $('btn-tailor-ai').addEventListener('click', handleTailorAi);
    $('btn-tailor-copy').addEventListener('click', async () => {
      const text = $('tailor-resume-output').value.trim();
      if (!text) return showToast('Tailor a resume first.', 'error');
      await navigator.clipboard.writeText(text);
      showToast('Tailored resume copied!', 'success');
    });
    $('btn-tailor-md').addEventListener('click', () => {
      const text = $('tailor-resume-output').value.trim();
      if (!text) return showToast('Tailor a resume first.', 'error');
      downloadFile(makeResumeSlug() + '.md', text, 'text/markdown;charset=utf-8');
      showToast('Downloaded Markdown resume!', 'success');
    });
    $('btn-tailor-pdf').addEventListener('click', () => {
      const text = $('tailor-resume-output').value.trim();
      if (!text) return showToast('Tailor a resume first.', 'error');
      const html = Matcher.buildPrintableResumeHtml(text, makeResumeSlug());
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      chrome.tabs.create({ url });
      showToast('Opened print preview — choose Save as PDF.', 'success');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
    $('btn-tailor-use-file').addEventListener('click', async () => {
      const text = $('tailor-resume-output').value.trim();
      if (!text) return showToast('Tailor a resume first.', 'error');
      const fileName = await saveTailoredResumeAsActiveFile(text);
      showToast(`Set ${fileName} as active autofill resume!`, 'success');
    });

    // Tracker actions
    $('tracker-search').addEventListener('input', (e) => {
      state.trackerSearch = e.target.value;
      renderTracker();
    });
    $('btn-add-manual').addEventListener('click', () => {
      $('manual-add-form').classList.toggle('hidden');
    });
    $('btn-manual-cancel').addEventListener('click', () => {
      $('manual-add-form').classList.add('hidden');
    });
    $('btn-manual-save').addEventListener('click', async () => {
      const title = $('manual-title').value.trim();
      const company = $('manual-company').value.trim();
      if (!title || !company) {
        showToast('Title and company are required.', 'error');
        return;
      }
      await Storage.upsertApplication({
        title,
        company,
        location: $('manual-location').value.trim(),
        status: $('manual-status').value,
        url: $('manual-url').value.trim(),
        ats: Matcher.detectAts($('manual-url').value.trim())
      });
      state.applications = await Storage.getApplications();
      $('manual-title').value = '';
      $('manual-company').value = '';
      $('manual-location').value = '';
      $('manual-url').value = '';
      $('manual-add-form').classList.add('hidden');
      renderTracker();
      showToast('Added to tracker!', 'success');
    });
    $('btn-export-csv').addEventListener('click', () => {
      if (!state.applications.length) return showToast('No applications to export.', 'error');
      const csv = Storage.applicationsToCsv(state.applications);
      downloadFile('applypilot-applications.csv', csv, 'text/csv;charset=utf-8');
      showToast('Exported CSV!', 'success');
    });

    // Profile actions
    $('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      state.profile = await Storage.saveProfile(collectProfileFromForm());
      updateProfileCompletion();
      renderJobCard();
      showToast('Profile saved!', 'success');
    });

    $('resume-file-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > MAX_RESUME_BYTES) {
        showToast('Resume must be under 3.5 MB.', 'error');
        e.target.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = async () => {
        const resumeObj = {
          name: file.name,
          type: file.type || 'application/pdf',
          size: file.size,
          dataUrl: reader.result,
          updatedAt: new Date().toISOString()
        };
        state.profile.resume = resumeObj;

        let extractedText = '';
        if (/\.(txt|md|markdown)$/i.test(file.name)) {
          extractedText = await file.text();
        } else if (/\.docx$/i.test(file.name)) {
          try {
            const buf = await file.arrayBuffer();
            extractedText = await extractDocxText(buf);
          } catch {
            // Leave empty if DOCX zip is non-standard
          }
        }

        if (extractedText) {
          state.profile.resumeText = extractedText;
        }

        await Storage.saveProfile(state.profile);
        renderProfileForm();

        // Automatically fill empty profile fields (First Name, Last Name, Email, Phone, Links, Skills)
        if (extractedText || /\.pdf$/i.test(file.name)) {
          await importProfileFromResume({ resumeFile: resumeObj, rawText: extractedText, overwrite: false });
        } else {
          showToast('Resume saved locally!', 'success');
        }
      };
      reader.readAsDataURL(file);
    });

    $('btn-import-from-resume').addEventListener('click', () => {
      importProfileFromResume({ overwrite: false });
    });
    $('btn-import-from-resume-top').addEventListener('click', () => {
      importProfileFromResume({ overwrite: false });
    });

    $('btn-remove-resume').addEventListener('click', async () => {
      state.profile.resume = null;
      await Storage.saveProfile(state.profile);
      renderProfileForm();
      showToast('Resume removed.');
    });

    $('resume-text-import').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const text = String(reader.result || '').trim();
        if (!text) {
          showToast('File appears empty.', 'error');
          return;
        }
        state.profile.resumeText = text;
        $('profile-resume-text').value = text;
        await Storage.saveProfile(state.profile);
        await importProfileFromResume({ rawText: text, overwrite: false });
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btn-export-profile').addEventListener('click', () => {
      const payload = JSON.stringify(collectProfileFromForm(), null, 2);
      downloadFile('applypilot-profile.json', payload, 'application/json');
      showToast('Exported profile JSON!', 'success');
    });

    $('import-profile-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');
          state.profile = await Storage.saveProfile(parsed);
          renderProfileForm();
          renderJobCard();
          showToast('Profile imported!', 'success');
        } catch {
          showToast('Invalid profile JSON file.', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Settings actions
    let lastProviderId = $('set-ai-provider').value;
    $('set-ai-provider').addEventListener('change', () => {
      // Save unsaved edits for the previous provider in memory before switching
      if (!state.settings.aiKeys) state.settings.aiKeys = {};
      if (!state.settings.aiModels) state.settings.aiModels = {};
      if (!state.settings.aiBaseUrls) state.settings.aiBaseUrls = {};
      state.settings.aiKeys[lastProviderId] = $('set-ai-key').value.trim();
      state.settings.aiModels[lastProviderId] = $('set-ai-model').value.trim();
      if (lastProviderId === 'ollama' || lastProviderId === 'custom') {
        state.settings.aiBaseUrls[lastProviderId] = $('set-ai-baseurl').value.trim();
      }
      lastProviderId = $('set-ai-provider').value;
      syncAiProviderFields(lastProviderId);
    });

    $('btn-save-settings').addEventListener('click', saveSettingsFromForm);
    $('btn-test-ai').addEventListener('click', async () => {
      const statusEl = $('ai-test-status');
      const btn = $('btn-test-ai');
      statusEl.className = 'ai-status-text';
      statusEl.textContent = 'Testing connection...';
      statusEl.classList.remove('hidden');
      btn.disabled = true;
      try {
        snapshotCurrentProviderInputs();
        const pid = $('set-ai-provider').value;
        const candidate = {
          aiProvider: pid,
          aiApiKey: $('set-ai-key').value.trim(),
          aiModel: $('set-ai-model').value.trim(),
          aiBaseUrl: $('set-ai-baseurl').value.trim(),
          aiKeys: Object.assign({}, state.settings.aiKeys || {}, { [pid]: $('set-ai-key').value.trim() }),
          aiModels: Object.assign({}, state.settings.aiModels || {}, { [pid]: $('set-ai-model').value.trim() }),
          aiBaseUrls: Object.assign({}, state.settings.aiBaseUrls || {}, { [pid]: $('set-ai-baseurl').value.trim() })
        };
        if (pid === 'ollama' || pid === 'custom') {
          await requestOptionalAiOriginPermission(pid, candidate.aiBaseUrl);
        }
        const resp = await chrome.runtime.sendMessage({
          type: 'APPLYPILOT_AI_TEST',
          settings: candidate
        });
        if (resp && resp.ok) {
          statusEl.className = 'ai-status-text ok';
          statusEl.textContent = `Connected to ${resp.provider} (${resp.model})!`;
        } else {
          statusEl.className = 'ai-status-text err';
          statusEl.textContent = (resp && resp.error) || 'Connection failed.';
        }
      } catch (err) {
        statusEl.className = 'ai-status-text err';
        statusEl.textContent = String(err && err.message ? err.message : err);
      } finally {
        btn.disabled = false;
      }
    });
    ['set-floating', 'set-overwrite', 'set-highlight', 'set-attach-resume', 'set-auto-advance'].forEach((id) => {
      $(id).addEventListener('change', saveSettingsFromForm);
    });

    $('btn-clear-data').addEventListener('click', async () => {
      const confirmed = window.confirm('Clear all saved profile data, resumes, tracker entries, and settings?');
      if (!confirmed) return;
      await Storage.clearAllData();
      state.profile = Object.assign({}, Defaults.DEFAULT_PROFILE);
      state.settings = Object.assign({}, Defaults.DEFAULT_SETTINGS);
      state.scoutPrefs = Object.assign({}, Defaults.DEFAULT_SCOUT_PREFS);
      state.applications = [];
      state.scoutQueue = [];
      state.portalAccounts = [];
      state.activeJd = null;
      state.ephemeralPassword = '';
      if ($('tailor-jd-input')) $('tailor-jd-input').value = '';
      if ($('jd-analysis-box')) $('jd-analysis-box').classList.add('hidden');
      renderProfileForm();
      renderSettingsForm();
      renderScoutPrefsForm();
      renderScout();
      renderTracker();
      renderPortalAccounts();
      renderStorageUsage();
      renderJobCard();
      showToast('All local data cleared.', 'success');
    });
  }

  async function init() {
    const [profile, settings, applications, scoutQueue, scoutPrefs, portalAccounts, activeJd] = await Promise.all([
      Storage.getProfile(),
      Storage.getSettings(),
      Storage.getApplications(),
      Storage.getScoutQueue(),
      Storage.getScoutPrefs(),
      Storage.getPortalAccounts(),
      Storage.getActiveJd()
    ]);
    state.profile = profile;
    state.settings = settings;
    state.applications = applications;
    state.scoutQueue = scoutQueue;
    state.scoutPrefs = scoutPrefs;
    state.portalAccounts = portalAccounts;
    state.activeJd = activeJd;

    bindEvents();
    if (activeJd && activeJd.description && $('tailor-jd-input')) {
      $('tailor-jd-input').value = activeJd.description;
    }
    renderProfileForm();
    renderSettingsForm();
    renderScoutPrefsForm();
    renderPortalAccounts();
    renderStorageUsage();
    updateTrackerBadge();
    updateScoutBadge();
    await scanCurrentTab();
    renderJdAnalysis();
    renderTemplateDraftIfEmpty();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
