(function (root) {
  'use strict';

  const defaults =
    (typeof module !== 'undefined' && module.exports
      ? require('./defaults.js')
      : root.ApplyPilotDefaults) || {};

  const COMMON_SKILL_KEYWORDS = defaults.COMMON_SKILL_KEYWORDS || [];

  function normalizeText(value) {
    if (value == null) return '';
    return String(value)
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[_./\-\[\]()]+/g, ' ')
      .replace(/[^a-z0-9+#\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitCamelCase(value) {
    if (value == null) return '';
    return String(value).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  }

  function buildSearchCorpus(meta) {
    const label = normalizeText(meta.label);
    const ariaLabel = normalizeText(meta.ariaLabel);
    const placeholder = normalizeText(meta.placeholder);
    const autocomplete = normalizeText(meta.autocomplete);
    const name = normalizeText(splitCamelCase(meta.name));
    const id = normalizeText(splitCamelCase(meta.id));
    const dataTest = normalizeText(splitCamelCase(meta.dataAttr));
    const type = normalizeText(meta.type);

    return {
      label,
      ariaLabel,
      placeholder,
      autocomplete,
      name,
      id,
      dataTest,
      type,
      combined: [label, ariaLabel, placeholder, autocomplete, name, id, dataTest]
        .filter(Boolean)
        .join(' ')
    };
  }

  function deriveProfile(profile) {
    const p = Object.assign({}, profile || {});
    const full = (p.fullName || '').trim();
    const first = (p.firstName || '').trim();
    const last = (p.lastName || '').trim();

    if (!full && (first || last)) {
      p.fullName = [first, last].filter(Boolean).join(' ');
    }
    if ((!first || !last) && full) {
      const parts = full.split(/\s+/);
      if (!first) p.firstName = parts[0] || '';
      if (!last && parts.length > 1) p.lastName = parts.slice(1).join(' ');
    }
    if (!p.location) {
      p.location = [p.city, p.state, p.country].filter(Boolean).join(', ');
    }
    return p;
  }

  // Rules ordered with specific patterns and negative guards to minimize false positives.
  const FIELD_RULES = [
    {
      key: 'resume',
      types: ['file'],
      patterns: [/\bresume\b/, /\bcv\b/, /curriculum vitae/, /upload.*resume/, /attach.*resume/, /systemfield resume/, /document/],
      negative: [/cover\s*letter/, /portfolio/, /transcript/, /photo/, /avatar/, /picture/, /headshot/, /image/],
      weight: 100
    },
    {
      key: 'email',
      autocomplete: ['email'],
      types: ['email'],
      patterns: [/\be ?mail\b/, /email address/, /e-mail/, /\bfbclc user ?name\b/, /\buser ?name\b.*email/],
      negative: [/confirm/, /verify/, /retype/, /referral/, /friend/, /manager/, /recruiter/, /company email/, /work email alert/, /subscribe/],
      weight: 95
    },
    {
      key: 'phone',
      autocomplete: ['tel', 'tel-national', 'tel-local'],
      types: ['tel'],
      patterns: [/\bphone\b/, /\bmobile\b/, /\btelephone\b/, /\bcell\b/, /contact number/, /phone number/, /\btel\b/, /\bfbclc phone/],
      negative: [/country code/, /itu code/, /extension/, /\bext\b/, /emergency/, /reference/, /fax/],
      weight: 95
    },
    {
      key: 'firstName',
      autocomplete: ['given-name'],
      patterns: [/\bfirst name\b/, /\bgiven name\b/, /\bfname\b/, /\bfirstname\b/, /legal.*first/, /preferred first/, /\bfbclc f ?name\b/],
      negative: [/last/, /middle/, /company/, /manager/, /referral/, /emergency/, /reference/],
      weight: 92
    },
    {
      key: 'lastName',
      autocomplete: ['family-name'],
      patterns: [/\blast name\b/, /\bfamily name\b/, /\bsurname\b/, /\blname\b/, /\blastname\b/, /legal.*last/, /\bfbclc l ?name\b/],
      negative: [/first/, /middle/, /company/, /manager/, /referral/, /emergency/, /reference/],
      weight: 92
    },
    {
      key: 'fullName',
      autocomplete: ['name'],
      patterns: [/\bfull name\b/, /\byour name\b/, /\blegal name\b/, /\bcandidate name\b/, /\bapplicant name\b/, /^name$/, /\bsystemfield name\b/],
      negative: [/first/, /last/, /middle/, /company/, /employer/, /school/, /university/, /college/, /city/, /country/, /user ?name/, /file ?name/, /project/, /reference/, /emergency/, /referral/, /preferred/],
      weight: 86
    },
    {
      key: 'linkedin',
      patterns: [/\blinkedin\b/, /linkedin url/, /linkedin profile/, /urls linkedin/],
      negative: [],
      weight: 96
    },
    {
      key: 'github',
      patterns: [/\bgithub\b/, /github url/, /github profile/, /urls github/],
      negative: [],
      weight: 96
    },
    {
      key: 'portfolio',
      patterns: [/\bportfolio\b/, /\bpersonal website\b/, /\bpersonal site\b/, /\bwebsite\b/, /\bweb site\b/, /\bblog\b/, /urls portfolio/],
      negative: [/company website/, /employer website/, /linkedin/, /github/, /twitter/],
      weight: 82
    },
    {
      key: 'otherUrl',
      patterns: [/\bother url\b/, /\bother website\b/, /\bother link\b/, /\badditional link\b/, /\btwitter\b/, /\bx profile\b/],
      negative: [/linkedin/, /github/, /portfolio/],
      weight: 70
    },
    {
      key: 'postalCode',
      autocomplete: ['postal-code'],
      patterns: [/\bpostal code\b/, /\bzip code\b/, /\bzip\b/, /\bpostcode\b/, /\bpincode\b/, /\bpin code\b/],
      negative: [],
      weight: 90
    },
    {
      key: 'street',
      autocomplete: ['street-address', 'address-line1'],
      patterns: [/\bstreet address\b/, /\baddress line 1\b/, /\bmailing address\b/, /\bhome address\b/, /\baddress\b/],
      negative: [/email/, /ip address/, /line 2/, /url/, /web/, /company/, /employer/],
      weight: 78
    },
    {
      key: 'city',
      autocomplete: ['address-level2'],
      patterns: [/\bcity\b/, /\btown\b/, /\bmunicipality\b/],
      negative: [/company/, /university/, /school/, /ethnicity/, /citizenship/],
      weight: 84
    },
    {
      key: 'state',
      autocomplete: ['address-level1'],
      patterns: [/\bstate\b/, /\bprovince\b/, /\bregion\b/, /\bstate province\b/],
      negative: [/country/, /united states/, /statement/, /status/, /disability/, /veteran/],
      weight: 80
    },
    {
      key: 'country',
      autocomplete: ['country', 'country-name'],
      patterns: [/\bcountry\b/, /\bcountry region\b/, /\bnation\b/, /\bfbclc country\b/],
      negative: [/country code/, /dial code/, /phone code/, /citizenship/],
      weight: 84
    },
    {
      key: 'location',
      patterns: [/\bcurrent location\b/, /\blocation\b/, /\bwhere are you located\b/, /\bwhere are you based\b/, /\bcity state\b/, /\blocation city\b/],
      negative: [/preferred location/, /work location preference/, /office/, /relocat/, /url/, /job location/],
      weight: 74
    },
    {
      key: 'currentCompany',
      autocomplete: ['organization'],
      patterns: [/\bcurrent company\b/, /\bcurrent employer\b/, /\bmost recent company\b/, /\bmost recent employer\b/, /\bcompany\b/, /\bemployer\b/, /\borganization\b/, /\borg\b/],
      negative: [/why/, /how did you hear/, /school/, /university/, /college/, /website/, /email/, /size/, /address/, /name of referral/],
      weight: 76
    },
    {
      key: 'currentTitle',
      autocomplete: ['organization-title'],
      patterns: [/\bcurrent title\b/, /\bcurrent role\b/, /\bjob title\b/, /\bmost recent title\b/, /\bheadline\b/, /\bposition title\b/, /\boccupation\b/],
      negative: [/desired/, /target/, /applied/, /salutation/, /prefix/, /mr ms/],
      weight: 80
    },
    {
      key: 'yearsExperience',
      patterns: [/\byears of experience\b/, /\byears experience\b/, /\btotal experience\b/, /\bhow many years\b/, /\byoe\b/, /\bwork experience years\b/],
      negative: [/company/, /management/, /graduation/],
      weight: 84
    },
    {
      key: 'desiredSalary',
      patterns: [/\bsalary\b/, /\bcompensation\b/, /\bdesired pay\b/, /\bexpected ctc\b/, /\bcurrent ctc\b/, /\bpay expectation\b/, /\brate expectation\b/, /\bbase pay\b/],
      negative: [/currency/, /history disclaimer/],
      weight: 84
    },
    {
      key: 'noticePeriod',
      patterns: [/\bnotice period\b/, /\bhow soon can you start\b/, /\bavailability\b/, /\bwhen can you start\b/],
      negative: [/date/, /interview/],
      weight: 80
    },
    {
      key: 'earliestStartDate',
      patterns: [/\bstart date\b/, /\bearliest start\b/, /\bavailable start\b/, /\bdate available\b/],
      negative: [/notice/, /education/, /degree/, /employment start/],
      weight: 78
    },
    {
      key: 'workAuthorized',
      patterns: [
        /\bauthorized to work\b/,
        /\blegally authorized\b/,
        /\beligible to work\b/,
        /\bright to work\b/,
        /\bwork authorization\b/,
        /\blegally eligible\b/,
        /\bpermit to work\b/
      ],
      negative: [/sponsorship/, /visa.*require/, /require.*visa/],
      weight: 94
    },
    {
      key: 'requireSponsorship',
      patterns: [
        /\brequire sponsorship\b/,
        /\bneed sponsorship\b/,
        /\bvisa sponsorship\b/,
        /\bsponsorship now or in the future\b/,
        /\brequire.*visa\b/,
        /\bneed.*visa\b/,
        /\bfuture sponsorship\b/,
        /\bsponsorship\b/
      ],
      negative: [],
      weight: 96
    },
    {
      key: 'willingToRelocate',
      patterns: [/\brelocat\w*\b/, /\bwilling to relocate\b/, /\bopen to relocation\b/],
      negative: [/assistance/, /package/],
      weight: 88
    },
    {
      key: 'workPreference',
      patterns: [/\bwork preference\b/, /\bremote.*hybrid\b/, /\bhybrid.*remote\b/, /\bwork arrangement\b/, /\bon site.*remote\b/, /\bworkplace type\b/],
      negative: [],
      weight: 80
    },
    {
      key: 'school',
      patterns: [/\bschool\b/, /\buniversity\b/, /\bcollege\b/, /\binstitution\b/, /\balma mater\b/],
      negative: [/high school diploma/, /company/, /city/],
      weight: 84
    },
    {
      key: 'degree',
      patterns: [/\bdegree\b/, /\beducation level\b/, /\bhighest education\b/, /\bhighest qualification\b/, /\bqualification\b/],
      negative: [/year/, /date/, /field/, /major/, /gpa/],
      weight: 82
    },
    {
      key: 'fieldOfStudy',
      patterns: [/\bfield of study\b/, /\bmajor\b/, /\bdiscipline\b/, /\bspecialization\b/, /\bcourse of study\b/, /\bconcentration\b/],
      negative: [],
      weight: 84
    },
    {
      key: 'graduationYear',
      patterns: [/\bgraduation year\b/, /\byear of graduation\b/, /\bgrad year\b/, /\bpassing year\b/, /\bexpected graduation\b/],
      negative: [],
      weight: 84
    },
    {
      key: 'gpa',
      patterns: [/\bgpa\b/, /\bcgpa\b/, /\bgrade point\b/],
      negative: [],
      weight: 86
    },
    {
      key: 'coverLetterText',
      tags: ['textarea'],
      patterns: [/\bcover letter\b/, /\bletter of interest\b/, /\bcover note\b/],
      negative: [/upload/, /file/, /attach/],
      weight: 94
    },
    {
      key: 'whyCompany',
      tags: ['textarea'],
      patterns: [/why do you want to work/, /why are you interested/, /why this role/, /why us/, /what excites you about/, /motivation for applying/, /why join/],
      negative: [],
      weight: 90
    },
    {
      key: 'summary',
      tags: ['textarea'],
      patterns: [/tell us about yourself/, /\babout you\b/, /\bprofessional summary\b/, /\bsummary\b/, /\bbio\b/, /\bintroduce yourself\b/, /elevator pitch/],
      negative: [/company/, /job/],
      weight: 78
    },
    {
      key: 'additionalInfo',
      tags: ['textarea'],
      patterns: [/additional information/, /anything else/, /comments/, /additional notes/, /other information/, /message to hiring/],
      negative: [/heard about/, /referral/],
      weight: 72
    },
    // Opt-in EEO fields
    {
      key: 'gender',
      eeo: true,
      patterns: [/\bgender\b/, /\bgender identity\b/, /\bsex\b/],
      negative: [/pronoun/],
      weight: 88
    },
    {
      key: 'ethnicity',
      eeo: true,
      patterns: [/\bethnicity\b/, /\brace\b/, /\bhispanic\b/, /\blatino\b/, /\bracial\b/],
      negative: [],
      weight: 88
    },
    {
      key: 'veteranStatus',
      eeo: true,
      patterns: [/\bveteran\b/, /\bmilitary\b/, /\bprotected veteran\b/],
      negative: [],
      weight: 90
    },
    {
      key: 'disabilityStatus',
      eeo: true,
      patterns: [/\bdisability\b/, /\bdisabled\b/, /\bhandicap\b/],
      negative: [],
      weight: 90
    }
  ];

  const BLOCKED_INPUT_TYPES = new Set([
    'hidden', 'submit', 'button', 'reset', 'image', 'password', 'search', 'color', 'range'
  ]);

  const BLOCKED_FIELD_PATTERNS = [
    /\bpassword\b/,
    /\bpasscode\b/,
    /\botp\b/,
    /\bverification code\b/,
    /\bsecurity code\b/,
    /\bcaptcha\b/,
    /\brecaptcha\b/,
    /\bhcaptcha\b/,
    /\bturnstile\b/,
    /\bcsrf\b/,
    /\bcredit card\b/,
    /\bcard number\b/,
    /\bcvv\b/,
    /\bssn\b/,
    /\bsocial security\b/,
    /\baadhaar\b/,
    /\bpassport number\b/,
    /\bsearch\b/,
    /\bnewsletter\b/,
    /\bpromo code\b/,
    /\bcoupon\b/
  ];

  function isBlockedField(meta) {
    const type = normalizeText(meta.type);
    if (BLOCKED_INPUT_TYPES.has(type)) return true;

    const corpus = buildSearchCorpus(meta);
    if (meta.role === 'searchbox' || corpus.autocomplete === 'one-time-code' || corpus.autocomplete === 'current-password' || corpus.autocomplete === 'new-password') {
      return true;
    }

    for (const pattern of BLOCKED_FIELD_PATTERNS) {
      if (pattern.test(corpus.name) || pattern.test(corpus.id) || pattern.test(corpus.placeholder)) {
        return true;
      }
      if (pattern.test(corpus.label) && !/job search/.test(corpus.label)) {
        // Allow resume/cover/etc. if it's purely talking about something benign, otherwise block.
        if (/\bpassword|captcha|recaptcha|hcaptcha|turnstile|otp|ssn|social security|credit card|cvv|card number|csrf|aadhaar|passport number\b/.test(corpus.label)) {
          return true;
        }
      }
    }
    return false;
  }

  function matchField(meta, options) {
    const opts = options || {};
    if (!meta || isBlockedField(meta)) return null;

    const tag = normalizeText(meta.tag || 'input');
    const type = normalizeText(meta.type || (tag === 'input' ? 'text' : tag));
    const corpus = buildSearchCorpus(meta);

    if (!corpus.combined && !type) return null;

    let bestMatch = null;

    for (const rule of FIELD_RULES) {
      if (rule.eeo && !opts.includeEeo) continue;
      if (rule.tags && !rule.tags.includes(tag)) continue;

      // File inputs only match resume
      if (type === 'file' && rule.key !== 'resume') continue;
      if (type !== 'file' && rule.key === 'resume') continue;

      let score = 0;

      // Autocomplete exact match is strongest signal
      if (rule.autocomplete && corpus.autocomplete && rule.autocomplete.includes(corpus.autocomplete)) {
        score += 120;
      }

      // Input type match
      if (rule.types && rule.types.includes(type)) {
        score += 65;
      }

      // Negative guards
      let rejected = false;
      for (const neg of rule.negative || []) {
        if (
          neg.test(corpus.label) ||
          neg.test(corpus.ariaLabel) ||
          neg.test(corpus.name) ||
          neg.test(corpus.id) ||
          neg.test(corpus.dataTest)
        ) {
          rejected = true;
          break;
        }
      }
      if (rejected) continue;

      // Positive pattern match weighted by signal source
      for (const pat of rule.patterns) {
        if (pat.test(corpus.label)) score += rule.weight;
        else if (pat.test(corpus.ariaLabel)) score += Math.round(rule.weight * 0.92);
        else if (pat.test(corpus.dataTest)) score += Math.round(rule.weight * 0.9);
        else if (pat.test(corpus.name)) score += Math.round(rule.weight * 0.88);
        else if (pat.test(corpus.id)) score += Math.round(rule.weight * 0.85);
        else if (pat.test(corpus.placeholder)) score += Math.round(rule.weight * 0.75);
      }

      if (score >= 65 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { key: rule.key, score };
      }
    }

    return bestMatch;
  }

  const SYNONYM_MAP = {
    yes: ['yes', 'y', 'true', 'authorized', 'i am authorized', 'i am legally authorized', 'i am eligible', 'yes i am', 'willing', 'agree'],
    no: ['no', 'n', 'false', 'not authorized', 'not eligible', 'do not require', 'i do not require', 'no sponsorship', 'none', 'unwilling'],
    us: ['united states', 'united states of america', 'usa', 'u s a', 'u s', 'us'],
    in: ['india', 'in', 'ind'],
    uk: ['united kingdom', 'uk', 'u k', 'great britain', 'gb', 'england'],
    ca: ['canada', 'ca', 'can'],
    au: ['australia', 'au', 'aus'],
    de: ['germany', 'de', 'deu'],
    sg: ['singapore', 'sg', 'sgp'],
    bachelor: ['bachelor', 'bachelors', 'bachelor of science', 'bachelor of arts', 'bachelor of technology', 'b tech', 'btech', 'b e', 'be', 'bs', 'ba', 'b s', 'b a', 'undergraduate'],
    master: ['master', 'masters', 'master of science', 'master of arts', 'master of technology', 'm tech', 'mtech', 'm s', 'ms', 'ma', 'mba', 'postgraduate', 'graduate'],
    phd: ['phd', 'ph d', 'doctorate', 'doctoral'],
    decline: ['decline', 'prefer not', 'do not wish', 'choose not', 'i prefer not']
  };

  function expandSynonyms(value) {
    const norm = normalizeText(value);
    if (!norm) return [];
    const out = new Set([norm]);
    for (const group of Object.values(SYNONYM_MAP)) {
      if (group.includes(norm)) {
        for (const item of group) out.add(item);
      }
    }
    return Array.from(out);
  }

  /**
   * Matches a desired value against an array of option objects: [{ value, text }]
   * Returns the best option or null.
   */
  function matchOption(options, desiredValue) {
    if (!Array.isArray(options) || options.length === 0) return null;
    const normDesired = normalizeText(desiredValue);
    if (!normDesired) return null;

    const synonyms = expandSynonyms(desiredValue);

    let best = null;
    let bestScore = 0;

    for (const opt of options) {
      const normText = normalizeText(opt.text);
      const normVal = normalizeText(opt.value);

      // Skip placeholder options like "-- Select --"
      if (
        (!normText && !normVal) ||
        /^(select|choose|please select|none selected|--|\.\.\.)/.test(normText)
      ) {
        continue;
      }

      let score = 0;

      // Exact match
      if (normText === normDesired || normVal === normDesired) {
        score = 100;
      } else if (synonyms.includes(normText) || synonyms.includes(normVal)) {
        score = 92;
      } else if (
        (normText.startsWith(normDesired + ' ') || normText.endsWith(' ' + normDesired)) &&
        normDesired.length >= 2
      ) {
        score = 82;
      // Avoid matching "no" inside "not specified" or "yes" inside "yesterday"
      } else if (normDesired.length >= 3 && (normText.includes(normDesired) || normDesired.includes(normText))) {
        if (normText.length >= 3) {
          score = 68;
        }
      }

      // Check synonym containment for phrases like "Yes, I am authorized to work..." or "Bachelor's Degree"
      if (score < 82) {
        for (const syn of synonyms) {
          if (syn.length >= 3 && (normText.includes(syn) || normVal === syn)) {
            if (normDesired === 'no' && /\bi am authorized\b|\bi do require\b|\bi am eligible\b/.test(normText)) continue;
            if (normDesired === 'yes' && /\bdo not\b|\bnot authorized\b|\bnot eligible\b/.test(normText)) continue;
            score = Math.max(score, 72);
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        best = opt;
      }
    }

    return bestScore >= 68 ? best : null;
  }

  function detectAts(url) {
    if (!url) return 'Generic';
    let hostname = '';
    try {
      hostname = new URL(url).hostname.toLowerCase();
    } catch {
      hostname = String(url).toLowerCase();
    }
    const patterns = defaults.ATS_PATTERNS || [];
    for (const ats of patterns) {
      if (ats.hosts.some((h) => hostname === h || hostname.endsWith('.' + h))) {
        return ats.name;
      }
    }
    return 'Company Site';
  }

  function extractKeywordsFromText(text) {
    if (!text) return [];
    const lower = ' ' + String(text).toLowerCase() + ' ';
    const found = [];

    for (const kw of COMMON_SKILL_KEYWORDS) {
      // Safe boundary matching including symbols like c++, c#, .net, node.js
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const flags = kw.length === 1 ? '' : 'i';
      const targetKw = kw.length === 1 ? kw.toUpperCase() : escaped;
      const sourceText = kw.length === 1 ? ' ' + String(text) + ' ' : lower;
      const regex = new RegExp(`(?:^|[^a-zA-Z0-9+#])${targetKw}(?:$|[^a-zA-Z0-9+#])`, flags);
      if (regex.test(sourceText)) {
        found.push(kw);
      }
    }
    return found;
  }

  function parseUserSkills(profile) {
    const raw = [profile && profile.skills, profile && profile.summary]
      .filter(Boolean)
      .join(', ');
    if (!raw) return [];

    const explicit = String((profile && profile.skills) || '')
      .split(/[,;\n|]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);

    const detected = extractKeywordsFromText(raw);
    return Array.from(new Set([...explicit, ...detected]));
  }

  function computeSkillMatch(jobDescription, profile) {
    const jobKeywords = extractKeywordsFromText(jobDescription);
    if (jobKeywords.length === 0) {
      return { score: null, matched: [], missing: [], jobKeywords: [] };
    }

    const userSkills = new Set(parseUserSkills(profile));
    const userRaw = String([profile && profile.skills, profile && profile.summary, profile && profile.currentTitle].filter(Boolean).join(' ')).toLowerCase();

    const matched = [];
    const missing = [];

    for (const kw of jobKeywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^a-z0-9+#])${escaped}(?:$|[^a-z0-9+#])`, 'i');
      if (userSkills.has(kw) || regex.test(userRaw)) {
        matched.push(kw);
      } else {
        missing.push(kw);
      }
    }

    const score = Math.round((matched.length / jobKeywords.length) * 100);
    return { score, matched, missing, jobKeywords };
  }

  function renderTemplate(template, profile, job) {
    const p = deriveProfile(profile);
    const j = job || {};
    const match = computeSkillMatch(j.description || '', p);
    const topSkillsList =
      match.matched.length > 0
        ? match.matched.slice(0, 5)
        : (p.skills || '')
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 5);

    const topSkills = topSkillsList.length > 0 ? topSkillsList.join(', ') : 'software engineering and problem solving';
    const experience = p.yearsExperience
      ? `${p.yearsExperience}${/\byear/i.test(String(p.yearsExperience)) ? '' : ' years'}`
      : 'proven';

    const vars = {
      role: j.title || 'this role',
      company: j.company || 'your company',
      location: j.location || p.location || '',
      fullName: p.fullName || '',
      firstName: p.firstName || '',
      lastName: p.lastName || '',
      email: p.email || '',
      phone: p.phone || '',
      linkedin: p.linkedin || '',
      github: p.github || '',
      portfolio: p.portfolio || '',
      currentTitle: p.currentTitle || 'professional',
      currentCompany: p.currentCompany || '',
      experience,
      topSkills,
      skills: topSkills,
      summary: p.summary || ''
    };

    return String(template || '')
      .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => (vars[key] !== undefined ? vars[key] : ''))
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function buildMasterResumeFallback(profile) {
    const p = deriveProfile(profile);
    const lines = [];
    if (p.fullName) lines.push('# ' + p.fullName);
    const contact = [p.email, p.phone, p.location, p.linkedin, p.github, p.portfolio].filter(Boolean);
    if (contact.length) lines.push(contact.join(' | '));
    lines.push('');

    if (p.summary || p.currentTitle) {
      lines.push('## Summary');
      lines.push(
        p.summary ||
          `${p.currentTitle}${p.currentCompany ? ' at ' + p.currentCompany : ''}${p.yearsExperience ? ' with ' + p.yearsExperience + ' years of experience' : ''}.`
      );
      lines.push('');
    }

    if (p.skills) {
      lines.push('## Skills');
      lines.push(p.skills);
      lines.push('');
    }

    if (p.currentTitle || p.currentCompany) {
      lines.push('## Experience');
      lines.push(`### ${p.currentTitle || 'Role'}${p.currentCompany ? ' — ' + p.currentCompany : ''}`);
      lines.push('- Add your key achievements in Profile -> Master Resume Text for richer tailoring.');
      lines.push('');
    }

    if (p.school || p.degree) {
      lines.push('## Education');
      lines.push([p.degree, p.fieldOfStudy, p.school, p.graduationYear].filter(Boolean).join(', '));
    }

    return lines.join('\n').trim();
  }

  function splitJdSections(jdText) {
    const raw = String(jdText || '');
    const lines = raw.split(/\r?\n/);
    let current = 'general';
    const buckets = { required: [], preferred: [], general: [] };

    const reqHdr = /\b(required|requirements|must[ -]have|minimum qualifications|basic qualifications|what you bring|who you are|key skills|mandatory|essential)\b/i;
    const prefHdr = /\b(preferred|nice[ -]to[ -]have|bonus|good to have|plus|desired|additional qualifications|optional)\b/i;
    const otherHdr = /\b(about (us|the company|the team)|benefits|perks|compensation|salary|equal opportunity|eeo|responsibilities|what you'?ll do|day[ -]to[ -]day)\b/i;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const isBullet = /^[-*•]\s+/.test(trimmed);
      const hasTrailingContent = /:\s+\S+/.test(trimmed);
      const isHeader = !isBullet && !hasTrailingContent && !trimmed.endsWith('.') && trimmed.length <= 60;
      if (isHeader) {
        if (prefHdr.test(trimmed)) {
          current = 'preferred';
          continue;
        }
        if (reqHdr.test(trimmed)) {
          current = 'required';
          continue;
        }
        if (otherHdr.test(trimmed)) {
          current = 'general';
          continue;
        }
      }
      buckets[current].push(trimmed);
    }

    return {
      requiredText: buckets.required.join('\n'),
      preferredText: buckets.preferred.join('\n'),
      generalText: buckets.general.join('\n')
    };
  }

  function extractDynamicTechTerms(text) {
    const raw = String(text || '');
    const found = new Set();
    const stopAcronyms = new Set([
      'THE', 'AND', 'FOR', 'NOT', 'YOU', 'OUR', 'ARE', 'ALL', 'ANY', 'NEW', 'WHO', 'HOW', 'CAN', 'HAS', 'HAD', 'BUT',
      'USA', 'INDIA', 'UTC', 'EST', 'PST', 'IST', 'GMT', 'CEO', 'CTO', 'VP', 'HR', 'JD', 'CV', 'EEO', 'PDF', 'DOC',
      'YES', 'REQ', 'MIN', 'MAX', 'PREF', 'LTD', 'INC', 'LLC', 'COM', 'ORG', 'NET', 'FAQ', 'URL', 'ID'
    ]);

    // Capture meaningful uppercase tech acronyms (2-7 chars) e.g. REST, SOAP, AWS, GCP, IAM, SQL, ETL, TDD, BDD, SaaS, SLO, SLA
    const acrMatches = raw.match(/\b[A-Z][A-Z0-9/+.#-]{1,6}\b/g) || [];
    for (const m of acrMatches) {
      const clean = m.replace(/[.,;:]+$/, '');
      if (clean.length < 2 || stopAcronyms.has(clean)) continue;
      if (/^\d+$/.test(clean)) continue;
      if (/^[A-Z]{2,6}$/.test(clean) || /[0-9/+.#]/.test(clean)) {
        found.add(clean.toLowerCase());
      }
    }

    // Capture versioned technologies e.g. "Java 17", "Java 21", "Python 3", "Angular 16"
    const verMatches = raw.match(/\b(java|python|node|angular|react|spring boot|spring|dotnet|\.net|c\+\+|go)\s+\d{1,2}\b/gi) || [];
    for (const vm of verMatches) {
      found.add(vm.toLowerCase().replace(/\s+/g, ' ').trim());
    }

    return Array.from(found);
  }

  function analyzeJobDescription(jdText, profile) {
    const raw = String(jdText || '').trim();
    if (!raw) {
      return {
        score: null,
        requiredMatched: [],
        requiredMissing: [],
        preferredMatched: [],
        preferredMissing: [],
        matched: [],
        missing: [],
        experienceHint: '',
        leadershipSignals: [],
        atsTips: []
      };
    }

    const sections = splitJdSections(raw);
    const hasExplicitSections = Boolean(sections.requiredText || sections.preferredText);
    const reqSource = hasExplicitSections ? sections.requiredText + '\n' + sections.generalText : raw;
    const prefSource = sections.preferredText;

    const reqSet = new Set([
      ...extractKeywordsFromText(reqSource),
      ...extractDynamicTechTerms(reqSource)
    ]);
    const prefSet = new Set([
      ...extractKeywordsFromText(prefSource),
      ...extractDynamicTechTerms(prefSource)
    ]);
    // Remove duplicates from preferred if already required
    for (const k of reqSet) prefSet.delete(k);

    const userSkills = new Set(parseUserSkills(profile));
    const userRaw = String([
      profile && profile.skills,
      profile && profile.summary,
      profile && profile.currentTitle,
      profile && profile.resumeText
    ].filter(Boolean).join(' ')).toLowerCase();

    const isMatched = (kw) => {
      if (userSkills.has(kw)) return true;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?:^|[^a-z0-9+#])${escaped}(?:$|[^a-z0-9+#])`, 'i');
      return regex.test(userRaw);
    };

    const requiredMatched = [];
    const requiredMissing = [];
    for (const kw of reqSet) {
      if (isMatched(kw)) requiredMatched.push(kw);
      else requiredMissing.push(kw);
    }

    const preferredMatched = [];
    const preferredMissing = [];
    for (const kw of prefSet) {
      if (isMatched(kw)) preferredMatched.push(kw);
      else preferredMissing.push(kw);
    }

    const totalWeight = (reqSet.size * 2) + prefSet.size;
    const matchedWeight = (requiredMatched.length * 2) + preferredMatched.length;
    const score = totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : null;

    const expMatch = raw.match(/\b(\d{1,2})\s*\+?\s*(?:to\s*\d{1,2}\s*)?years?\s+(?:of\s+)?(?:experience|software|engineering)/i);
    const experienceHint = expMatch ? `${expMatch[1]}+ years` : '';

    const leadershipSignals = [];
    const leadChecks = [
      { label: 'Mentoring', pat: /\bmentor(ing|ship)?\b/i },
      { label: 'Architecture', pat: /\barchitect(ure|ing)?\b/i },
      { label: 'People Management', pat: /\b(engineering manager|manage a team|direct reports|hiring|performance reviews)\b/i },
      { label: 'Cross-functional', pat: /\bcross[- ]functional\b/i },
      { label: 'Stakeholders', pat: /\bstakeholder/i },
      { label: 'System Design', pat: /\bsystem design\b/i }
    ];
    for (const chk of leadChecks) {
      if (chk.pat.test(raw)) leadershipSignals.push(chk.label);
    }

    const atsTips = [];
    if (requiredMatched.length > 0) {
      atsTips.push(`Surface top matched required skills (${requiredMatched.slice(0, 4).join(', ')}) in your Summary & Skills.`);
    }
    if (requiredMissing.length > 0) {
      atsTips.push(`Required JD gaps not seen in your resume: ${requiredMissing.slice(0, 5).join(', ')} — only add if you truly have them.`);
    }
    if (experienceHint) {
      atsTips.push(`Mention your years of experience clearly (JD asks for ${experienceHint}).`);
    }

    return {
      score,
      requiredMatched,
      requiredMissing,
      preferredMatched,
      preferredMissing,
      matched: [...requiredMatched, ...preferredMatched],
      missing: [...requiredMissing, ...preferredMissing],
      experienceHint,
      leadershipSignals,
      atsTips
    };
  }

  function tailorResumeOffline(masterText, profile, job) {
    const p = deriveProfile(profile);
    const j = job || {};
    const baseText = String(masterText || '').trim() || buildMasterResumeFallback(p);
    const analysis = analyzeJobDescription(
      j.description || '',
      Object.assign({}, p, { skills: [p.skills, baseText].filter(Boolean).join(', ') })
    );

    const rawSkills = String(p.skills || '')
      .split(/[,;\n|]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const reqMatchedSet = new Set(analysis.requiredMatched.map((k) => k.toLowerCase()));
    const prefMatchedSet = new Set(analysis.preferredMatched.map((k) => k.toLowerCase()));
    const reqSkills = [];
    const prefSkills = [];
    const otherSkills = [];
    for (const sk of rawSkills) {
      const low = sk.toLowerCase();
      if (reqMatchedSet.has(low)) reqSkills.push(sk);
      else if (prefMatchedSet.has(low)) prefSkills.push(sk);
      else otherSkills.push(sk);
    }

    const orderedSkills = [...reqSkills, ...prefSkills, ...otherSkills];
    const targetHeader = j.title
      ? `Target Role: ${j.title}${j.company ? ' at ' + j.company : ''}`
      : '';

    const changesSummary = [];
    let output = baseText;

    if (orderedSkills.length > 0 && /##\s*Skills/i.test(output)) {
      output = output.replace(/(##\s*Skills\s*\r?\n)([^\r\n#][^\r\n]*)/i, (_, hdr) => {
        return hdr + orderedSkills.join(', ');
      });
      changesSummary.push(`Reordered Skills: ${reqSkills.length} required match(es) first, ${prefSkills.length} preferred next.`);
    } else if (analysis.matched.length > 0) {
      output =
        output +
        `\n\n## Highlighted Relevant Skills\n${analysis.matched.slice(0, 14).join(', ')}`;
      changesSummary.push(`Appended ${analysis.matched.slice(0, 14).length} matching JD keyword(s) supported by your profile.`);
    }

    if (targetHeader) {
      changesSummary.push(`Aligned focus for ${j.title}${j.company ? ' at ' + j.company : ''}.`);
    }
    if (analysis.experienceHint) {
      changesSummary.push(`JD experience target: ${analysis.experienceHint}.`);
    }
    if (analysis.requiredMissing.length > 0) {
      changesSummary.push(`Required gaps (NOT fabricated — add only if true): ${analysis.requiredMissing.slice(0, 8).join(', ')}.`);
    } else if (analysis.missing.length > 0) {
      changesSummary.push(`Preferred gaps (verify if applicable): ${analysis.missing.slice(0, 6).join(', ')}.`);
    }

    return {
      tailoredResume: output.trim(),
      emphasizedKeywords: [...analysis.requiredMatched, ...analysis.preferredMatched].slice(0, 14),
      gapsToAddress: [...analysis.requiredMissing, ...analysis.preferredMissing].slice(0, 10),
      changesSummary,
      analysis
    };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildPrintableResumeHtml(markdownText, docTitle) {
    const safeTitle = escapeHtml(docTitle || 'Tailored Resume');
    const lines = String(markdownText || '').split(/\r?\n/);
    const htmlParts = [];
    let inList = false;

    const closeList = () => {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
    };

    const inlineFormat = (txt) =>
      escapeHtml(txt)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        closeList();
        continue;
      }
      if (line.startsWith('# ')) {
        closeList();
        htmlParts.push(`<h1>${inlineFormat(line.slice(2))}</h1>`);
      } else if (line.startsWith('## ')) {
        closeList();
        htmlParts.push(`<h2>${inlineFormat(line.slice(3))}</h2>`);
      } else if (line.startsWith('### ')) {
        closeList();
        htmlParts.push(`<h3>${inlineFormat(line.slice(4))}</h3>`);
      } else if (/^[-*•]\s+/.test(line)) {
        if (!inList) {
          htmlParts.push('<ul>');
          inList = true;
        }
        htmlParts.push(`<li>${inlineFormat(line.replace(/^[-*•]\s+/, ''))}</li>`);
      } else if (/^---+$/.test(line)) {
        closeList();
        htmlParts.push('<hr />');
      } else {
        closeList();
        htmlParts.push(`<p>${inlineFormat(line)}</p>`);
      }
    }
    closeList();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      max-width: 780px;
      margin: 24px auto;
      padding: 0 28px;
      font-size: 10.5pt;
      line-height: 1.42;
    }
    h1 { font-size: 20pt; margin: 0 0 4px; letter-spacing: -0.02em; }
    h2 {
      font-size: 11.5pt;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #1e293b;
      border-bottom: 1.25px solid #cbd5e1;
      padding-bottom: 2px;
      margin: 14px 0 6px;
    }
    h3 { font-size: 10.5pt; margin: 9px 0 2px; color: #0f172a; }
    p { margin: 3px 0; }
    ul { margin: 3px 0 6px 18px; padding: 0; }
    li { margin-bottom: 2px; }
    hr { border: none; border-top: 1px solid #e2e8f0; margin: 10px 0; }
    .print-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      border-radius: 8px;
      padding: 8px 12px;
      margin-bottom: 18px;
      font-size: 12px;
      color: #312e81;
    }
    .print-bar button {
      background: #4f46e5;
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-weight: 600;
      cursor: pointer;
    }
    @media print {
      .print-bar { display: none !important; }
      body { margin: 0; padding: 0.45in 0.5in; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar">
    <span>ATS-friendly preview — press <strong>Ctrl+P</strong> (or <strong>Cmd+P</strong>) and choose <strong>Save as PDF</strong>.</span>
  </div>
  ${htmlParts.join('\n  ')}
</body>
</html>`;
  }

  function toTitleCaseName(raw) {
    return String(raw || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => {
        if (word === word.toUpperCase() && word.length > 1) {
          return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        }
        return word;
      })
      .join(' ');
  }

  function parseResumeTextToProfile(rawText) {
    const text = String(rawText || '');
    if (!text.trim()) return {};

    const out = {};
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*#+\s*/, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    // 1. Name from top lines (skip generic headings, emails, URLs, phone numbers)
    const skipNamePattern = /^(resume|curriculum vitae|cv|profile|summary|objective|contact|page\s+\d+|updated\b)/i;
    for (let i = 0; i < Math.min(6, lines.length); i++) {
      let candidate = lines[i].split(/[|•·,–—]/)[0].trim();
      candidate = candidate.replace(/^name\s*[:\-]\s*/i, '').trim();
      if (!candidate || candidate.length < 3 || candidate.length > 52) continue;
      if (skipNamePattern.test(candidate)) continue;
      if (/[@\d:/\\]/.test(candidate)) continue;
      if (/\b(linkedin|github|portfolio|http|www|engineer|developer|manager|analyst|architect|designer|consultant|street|road|ave|india|usa|united states)\b/i.test(candidate)) continue;

      const words = candidate.split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w));
      if (words.length >= 2 && words.length <= 4) {
        const cleanFull = toTitleCaseName(words.join(' '));
        const parts = cleanFull.split(/\s+/);
        out.fullName = cleanFull;
        out.firstName = parts[0];
        out.lastName = parts.slice(1).join(' ');
        break;
      }
    }

    // 2. Email
    const emailMatch = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (emailMatch) out.email = emailMatch[0];

    // 3. Phone (prefer lines with phone formatting, avoid matching 4-digit years)
    const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}\b/);
    if (phoneMatch && phoneMatch[0].replace(/\D/g, '').length >= 10) {
      out.phone = phoneMatch[0].trim();
    }

    // 4. URLs (LinkedIn, GitHub, Portfolio)
    const linkedinMatch = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i);
    if (linkedinMatch) {
      out.linkedin = /^https?:\/\//i.test(linkedinMatch[0]) ? linkedinMatch[0] : 'https://' + linkedinMatch[0];
    }

    const githubMatch = text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i);
    if (githubMatch) {
      out.github = /^https?:\/\//i.test(githubMatch[0]) ? githubMatch[0] : 'https://' + githubMatch[0];
    }

    const allUrls = text.match(/https?:\/\/[^\s|,)<>]+/gi) || [];
    const portfolioUrl = allUrls.find((u) => !/linkedin\.com|github\.com|mailto:/i.test(u));
    if (portfolioUrl) out.portfolio = portfolioUrl.replace(/[.,;]+$/, '');

    // 5. Skills (combine explicit Skills section + detected dictionary keywords)
    const detectedSkills = extractKeywordsFromText(text);
    const skillsSectionMatch = text.match(/(?:^|\n)\s*(?:#{1,3}\s*)?(?:technical\s+)?skills\s*[:\n]+([\s\S]{3,450}?)(?=\n\s*(?:#{1,3}\s*|[A-Z][A-Za-z ]{2,28}:?\s*\n)|$)/i);
    let skillItems = [];
    if (skillsSectionMatch && skillsSectionMatch[1]) {
      skillItems = skillsSectionMatch[1]
        .replace(/\b[A-Za-z &/]+:\s*/g, '')
        .split(/[,;|•\n]+/)
        .map((s) => s.replace(/^[-*]\s*/, '').trim())
        .filter((s) => s.length >= 2 && s.length <= 32);
    }
    const mergedSkills = Array.from(new Set([...skillItems, ...detectedSkills])).slice(0, 25);
    if (mergedSkills.length > 0) out.skills = mergedSkills.join(', ');

    // 6. Summary snippet
    const summaryMatch = text.match(/(?:^|\n)\s*(?:#{1,3}\s*)?(?:professional\s+)?(?:summary|profile|objective)\s*[:\n]+([\s\S]{15,450}?)(?=\n\s*(?:#{1,3}\s*|\n|$))/i);
    if (summaryMatch && summaryMatch[1]) {
      out.summary = summaryMatch[1].replace(/\s+/g, ' ').trim();
    }

    // 7. Degree & GPA hints
    if (/\b(ph\.?d|doctorate)\b/i.test(text)) out.degree = 'PhD';
    else if (/\b(master(?:'s)?|m\.?\s?tech|m\.?\s?s\.?|mba)\b/i.test(text)) out.degree = 'Master of Science';
    else if (/\b(bachelor(?:'s)?|b\.?\s?tech|b\.?\s?e\.?|b\.?\s?s\.?|b\.?\s?a\.?)\b/i.test(text)) out.degree = 'Bachelor of Science';

    const gpaMatch = text.match(/\b(?:c?gpa)\s*[:\-]?\s*(\d\.\d{1,2})/i);
    if (gpaMatch) out.gpa = gpaMatch[1];

    return out;
  }

  const api = {
    normalizeText,
    splitCamelCase,
    deriveProfile,
    isBlockedField,
    matchField,
    matchOption,
    detectAts,
    extractKeywordsFromText,
    computeSkillMatch,
    analyzeJobDescription,
    renderTemplate,
    buildMasterResumeFallback,
    tailorResumeOffline,
    parseResumeTextToProfile,
    escapeHtml,
    buildPrintableResumeHtml
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.ApplyPilotMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
