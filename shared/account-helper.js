(function (root) {
  'use strict';

  const Matcher =
    (typeof module !== 'undefined' && module.exports
      ? require('./field-matcher.js')
      : root.ApplyPilotMatcher) || null;

  function getPortalDomainKey(url) {
    if (!url) return '';
    try {
      const parsed = new URL(url);
      return parsed.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function generateStrongPassword(length) {
    const targetLen = Math.max(12, Math.min(32, Number(length) || 16));
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    // Avoid &, <, >, " which some legacy ATS password validators (Workday/Taleo) reject
    const symbols = '!@#$%*?-_';
    const all = upper + lower + digits + symbols;

    const getRand = (max) => {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const arr = new Uint32Array(1);
        crypto.getRandomValues(arr);
        return arr[0] % max;
      }
      return Math.floor(Math.random() * max);
    };

    const chars = [
      upper[getRand(upper.length)],
      lower[getRand(lower.length)],
      digits[getRand(digits.length)],
      symbols[getRand(symbols.length)]
    ];

    while (chars.length < targetLen) {
      chars.push(all[getRand(all.length)]);
    }

    // Fisher-Yates shuffle
    for (let i = chars.length - 1; i > 0; i--) {
      const j = getRand(i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }

    return chars.join('');
  }

  const LOCATION_ALIASES = {
    bengaluru: ['bengaluru', 'bangalore'],
    bangalore: ['bengaluru', 'bangalore'],
    gurugram: ['gurugram', 'gurgaon'],
    gurgaon: ['gurugram', 'gurgaon'],
    mumbai: ['mumbai', 'bombay'],
    bombay: ['mumbai', 'bombay'],
    kolkata: ['kolkata', 'calcutta'],
    chennai: ['chennai', 'madras'],
    nyc: ['nyc', 'new york'],
    sf: ['sf', 'san francisco'],
    la: ['la', 'los angeles'],
    uk: ['uk', 'united kingdom', 'london'],
    usa: ['usa', 'united states', 'u.s.']
  };

  function parseLocationTargets(locationPref) {
    const raw = String(locationPref || '').trim();
    if (!raw) return [];

    // Treat "City, State" / "City, Country" (2 parts where 2nd is short code or country) as ONE target
    const parts = raw
      .split(/[;|/]|\s+or\s+|,\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    if (parts.length === 2 && /^(india|usa|us|united states|uk|united kingdom|canada|germany|singapore|australia|telangana|karnataka|maharashtra|california|texas|new york|[a-z]{2})$/i.test(parts[1])) {
      return [parts[0]];
    }
    return parts;
  }

  function matchesLocationFilter(job, locationPref) {
    const targets = parseLocationTargets(locationPref);
    if (targets.length === 0) return true;

    const jobLoc = String((job && job.location) || '').toLowerCase();
    const jobText = [job && job.location, job && job.title, job && job.snippet].filter(Boolean).join(' ').toLowerCase();

    for (const target of targets) {
      const norm = target.toLowerCase().trim();
      if (!norm) continue;
      if (norm === 'remote') {
        if (/\bremote\b/i.test(jobText)) return true;
        continue;
      }
      const variants = LOCATION_ALIASES[norm] || [norm];
      if (variants.some((v) => jobLoc.includes(v))) return true;
      // Fallback: check snippet/title only if jobLoc was completely empty
      if (!jobLoc && variants.some((v) => jobText.includes(v))) return true;
    }
    return false;
  }

  function buildLinkedInSearchUrl(prefs) {
    const p = prefs || {};
    const pairs = [];
    const pushParam = (k, v) => {
      if (v != null && String(v).trim() !== '') {
        pairs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v).trim()));
      }
    };

    if (p.keywords && p.keywords.trim()) {
      pushParam('keywords', p.keywords.trim());
    }

    let remoteFlag = Boolean(p.remoteOnly);
    const rawLoc = String(p.location || '').trim();
    if (rawLoc) {
      const targets = parseLocationTargets(rawLoc);
      const hasRemoteWord = targets.some((t) => /^remote$/i.test(t));
      const physicalTargets = targets.filter((t) => !/^remote$/i.test(t));
      if (hasRemoteWord) remoteFlag = true;

      if (physicalTargets.length === 1) {
        // Preserve "City, State/Country" if user entered exactly that
        const isCityRegion = /^[^;|/]+,\s*(india|usa|us|united states|uk|united kingdom|canada|germany|singapore|australia|telangana|karnataka|maharashtra|california|texas|new york|[a-z]{2})$/i.test(rawLoc);
        pushParam('location', isCityRegion ? rawLoc : physicalTargets[0]);
      } else if (physicalTargets.length > 1) {
        // LinkedIn URL `location` supports only ONE location cleanly; use the first here
        // and apply multi-location filtering client-side in Scout!
        pushParam('location', physicalTargets[0]);
      }
    }

    if (p.easyApplyOnly) {
      pushParam('f_AL', 'true');
    }
    if (remoteFlag) {
      pushParam('f_WT', '2'); // LinkedIn Remote filter
    }
    if (p.datePosted) {
      pushParam('f_TPR', p.datePosted);
    }
    if (p.experienceLevel) {
      pushParam('f_E', p.experienceLevel);
    }
    pushParam('sortBy', 'DD'); // Most recent
    return 'https://www.linkedin.com/jobs/search/?' + pairs.join('&');
  }

  function scoreScoutedJob(job, prefs, profile) {
    const text = [job.title, job.company, job.location, job.snippet].filter(Boolean).join(' ').toLowerCase();
    const excludeList = String((prefs && prefs.excludeKeywords) || '')
      .split(/[,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const excludedHit = excludeList.find((term) => text.includes(term));
    if (excludedHit) {
      return { score: 0, excluded: true, excludedTerm: excludedHit, excludedReason: 'keyword' };
    }

    if (prefs && prefs.location && String(prefs.location).trim() && !matchesLocationFilter(job, prefs.location)) {
      return { score: 0, excluded: true, excludedTerm: String(prefs.location).trim(), excludedReason: 'location' };
    }

    if (prefs && prefs.remoteOnly && !/\bremote\b/i.test(text)) {
      return { score: 0, excluded: true, excludedTerm: 'remote', excludedReason: 'remote' };
    }

    let score = 40;
    if (job.isEasyApply) score += 15;

    const kwList = String((prefs && prefs.keywords) || '')
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);
    if (kwList.length > 0) {
      const hits = kwList.filter((kw) => text.includes(kw)).length;
      score += Math.round((hits / kwList.length) * 25);
    }

    if (profile && Matcher && Matcher.computeSkillMatch) {
      const skillMatch = Matcher.computeSkillMatch(text, profile);
      if (skillMatch.score !== null) {
        score += Math.round(skillMatch.score * 0.2);
      }
    }

    if (prefs && prefs.remoteOnly && /remote/i.test(text)) {
      score += 10;
    }

    return {
      score: Math.min(100, Math.max(0, score)),
      excluded: false,
      excludedTerm: '',
      excludedReason: ''
    };
  }

  function isLinkedInJobsUrl(url) {
    return /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/jobs\b/i.test(String(url || ''));
  }

  function isWorkdayUrl(url) {
    return /^https?:\/\/[a-z0-9.-]*(myworkdayjobs\.com|myworkdaysite\.com|workday\.com)\b/i.test(String(url || ''));
  }

  function classifyWorkdayPage(signals) {
    const s = signals || {};
    const text = String(s.text || '').toLowerCase();
    if (s.hasVerifyEmailBanner || /\b(verify your email|verification email has been sent|email has been sent to verify|check your email to verify|activate your account)\b/.test(text)) {
      return 'verify-email';
    }
    if (s.hasCreateAccountForm || s.hasVerifyPassword || Number(s.passwordCount || 0) >= 2) {
      return 'signup';
    }
    if (s.hasSignInForm && Number(s.passwordCount || 0) >= 1) {
      return 'signin';
    }
    if (s.hasApplyChoiceModal || (s.hasAdventureButton && !s.hasProgressBar)) {
      return 'apply-entry';
    }
    if (s.hasProgressBar || s.hasBottomNextButton || s.formFieldCount >= 2) {
      return 'application-step';
    }
    return 'none';
  }

  function extractLinkedInJobId(url) {
    const str = String(url || '');
    // Matches both /jobs/view/1234567890 and slugged /jobs/view/role-name-at-company-1234567890
    const m1 = str.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})(?:[/?#]|$)/i);
    if (m1) return m1[1];
    const m2 = str.match(/[?&]currentJobId=(\d{6,})/i);
    if (m2) return m2[1];
    const m3 = str.match(/urn:li:jobPosting:(\d{6,})/i);
    if (m3) return m3[1];
    return '';
  }

  function detectAuthPageType(info) {
    const i = info || {};
    const passwordCount = Number(i.passwordCount || 0);
    const hasConfirmPassword = Boolean(i.hasConfirmPassword);
    const text = String(i.text || '').toLowerCase();
    const url = String(i.url || '').toLowerCase();

    if (hasConfirmPassword || passwordCount >= 2 || i.hasCreateAccountForm) {
      return 'signup';
    }

    const signupSignal =
      Boolean(i.hasCreateAccountForm) ||
      /\/(register|signup|sign-up|create-account|createaccount|new-account|registration\.jsf)\b/.test(url) ||
      /\b(create (an |your |a new )?account|sign up|register now|create candidate profile|new user registration|create login|register as a new user|retype password)\b/.test(text);

    const signinSignal =
      Boolean(i.hasSignInForm) ||
      /\/(login|signin|sign-in|auth|login\.jsf|accessmanagement)\b/.test(url) ||
      /\b(sign in|log in|already have an account|forgot (your )?password|returning applicant|returning user|registered user|new user)\b/.test(text);

    if (passwordCount >= 1 && i.hasCreateAccountForm) {
      return 'signup';
    }
    if (passwordCount >= 1 && i.hasSignInForm && !i.hasCreateAccountForm) {
      return 'signin';
    }
    if (passwordCount >= 1 && signupSignal && !(/\bsign in\b/.test(String(i.heading || '').toLowerCase()))) {
      return 'signup';
    }
    if (passwordCount >= 1 && signinSignal) {
      return 'signin';
    }
    if (signupSignal && i.hasEmailInput) {
      return 'signup';
    }
    if (signinSignal && i.hasEmailInput && passwordCount >= 1) {
      return 'signin';
    }
    return 'none';
  }

  const api = {
    getPortalDomainKey,
    generateStrongPassword,
    parseLocationTargets,
    matchesLocationFilter,
    buildLinkedInSearchUrl,
    scoreScoutedJob,
    isLinkedInJobsUrl,
    isWorkdayUrl,
    classifyWorkdayPage,
    extractLinkedInJobId,
    detectAuthPageType
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.ApplyPilotAccount = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
