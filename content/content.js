(function () {
  'use strict';

  if (window.__APPLYPILOT_CONTENT_LOADED__) return;
  window.__APPLYPILOT_CONTENT_LOADED__ = true;

  const Matcher = window.ApplyPilotMatcher;
  const Defaults = window.ApplyPilotDefaults;
  const Account = window.ApplyPilotAccount;
  if (!Matcher || !Defaults) return;

  let lastUndoSnapshots = [];
  let lastFocusedEditable = null;
  let floatingPillDismissed = false;
  let toastTimer = null;

  document.addEventListener(
    'focusin',
    (e) => {
      const target = e.target;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && /^(text|search|url|email|tel|)$/i.test(target.type)) ||
          target.isContentEditable)
      ) {
        lastFocusedEditable = target;
      }
    },
    true
  );

  function showToast(message, variant) {
    if (window !== window.top) return;
    let el = document.getElementById('applypilot-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'applypilot-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.documentElement.appendChild(el);
    }
    el.className = '';
    el.textContent = message;
    if (variant) el.classList.add('ap-' + variant);
    // Force reflow for transition
    void el.offsetWidth;
    el.classList.add('ap-visible');

    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (el) el.classList.remove('ap-visible');
    }, 3600);
  }

  function isElementVisible(el) {
    if (!el || el.disabled) return false;
    if (el.type === 'hidden') return false;
    // File inputs are often visually hidden with custom upload buttons; still allow filling them!
    if (el.type === 'file') return true;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function queryAllDeep(selector, root) {
    const results = [];
    const scope = root || document;

    try {
      results.push(...scope.querySelectorAll(selector));
    } catch {
      // Ignore invalid selector in exotic root
    }

    const walkerRoot = scope === document ? document.documentElement : scope;
    if (!walkerRoot) return results;

    const all = walkerRoot.querySelectorAll ? walkerRoot.querySelectorAll('*') : [];
    for (let i = 0; i < all.length; i++) {
      const node = all[i];
      if (node.shadowRoot) {
        results.push(...queryAllDeep(selector, node.shadowRoot));
      }
    }
    return results;
  }

  function cleanText(raw, maxLen) {
    if (!raw) return '';
    const txt = String(raw).replace(/\s+/g, ' ').replace(/\*/g, '').trim();
    return maxLen && txt.length > maxLen ? txt.slice(0, maxLen) : txt;
  }

  function getElementLabelText(el) {
    const parts = [];
    const rootNode = el.getRootNode && el.getRootNode();

    // 1. Explicit <label for="id">
    if (el.id) {
      try {
        const selector = `label[for="${CSS.escape(el.id)}"]`;
        const lbl =
          (rootNode && rootNode.querySelector && rootNode.querySelector(selector)) ||
          document.querySelector(selector);
        if (lbl && lbl.textContent) {
          parts.push(cleanText(lbl.textContent, 160));
        }
      } catch {
        // Ignore invalid escape
      }
    }

    // 2. aria-labelledby
    const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ids = labelledBy.split(/\s+/).filter(Boolean);
      const refTexts = ids
        .map((id) => {
          const target =
            (rootNode && rootNode.getElementById && rootNode.getElementById(id)) ||
            document.getElementById(id);
          return target ? cleanText(target.textContent, 120) : '';
        })
        .filter(Boolean);
      if (refTexts.length > 0) parts.push(refTexts.join(' '));
    }

    // 3. Wrapping <label>
    const parentLabel = el.closest && el.closest('label');
    if (parentLabel && parentLabel.textContent) {
      parts.push(cleanText(parentLabel.textContent, 160));
    }

    // 4. Nearby ATS container prompt / heading / label
    if (parts.length === 0) {
      const container =
        el.closest &&
        el.closest(
          '[data-automation-id^="formField"], .application-question, .field, .form-group, .form-field, [class*="field-wrapper"], [class*="FormField"], [class*="input-group"], fieldset'
        );
      if (container) {
        const candidate = container.querySelector('legend, label, [class*="label"], [data-automation-id*="label"], h3, h4');
        if (candidate && candidate !== el && !candidate.contains(el)) {
          parts.push(cleanText(candidate.textContent, 160));
        } else if (container.tagName === 'FIELDSET') {
          const leg = container.querySelector('legend');
          if (leg) parts.push(cleanText(leg.textContent, 160));
        }
      }
    }

    // 5. Immediate previous sibling text if still empty
    if (parts.length === 0 && el.previousElementSibling) {
      const prev = el.previousElementSibling;
      if (/^(LABEL|SPAN|DIV|P|STRONG|H3|H4|H5)$/.test(prev.tagName)) {
        const txt = cleanText(prev.textContent, 120);
        if (txt && txt.length <= 100) parts.push(txt);
      }
    }

    return parts.filter(Boolean).join(' ').trim();
  }

  function getFieldMeta(el) {
    const dataAttr = [
      el.getAttribute('data-automation-id'),
      el.getAttribute('data-testid'),
      el.getAttribute('data-test'),
      el.getAttribute('data-field'),
      el.getAttribute('data-qa'),
      el.getAttribute('data-name')
    ]
      .filter(Boolean)
      .join(' ');

    return {
      tag: el.tagName ? el.tagName.toLowerCase() : 'input',
      type: (el.type || '').toLowerCase(),
      name: el.name || '',
      id: el.id || '',
      placeholder: el.placeholder || '',
      autocomplete: el.getAttribute('autocomplete') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      role: el.getAttribute('role') || '',
      dataAttr,
      label: getElementLabelText(el)
    };
  }

  function setNativeValue(el, value) {
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    let proto = null;
    if (tag === 'input') proto = window.HTMLInputElement.prototype;
    else if (tag === 'textarea') proto = window.HTMLTextAreaElement.prototype;
    else if (tag === 'select') proto = window.HTMLSelectElement.prototype;

    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }

    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
  }

  function setNativeChecked(el, checked) {
    const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'checked');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, checked);
    } else {
      el.checked = checked;
    }
    el.dispatchEvent(new Event('click', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  function dataUrlToFile(resume) {
    if (!resume || !resume.dataUrl || !resume.name) return null;
    try {
      const parts = resume.dataUrl.split(',');
      if (parts.length !== 2) return null;
      const mimeMatch = parts[0].match(/:(.*?);/);
      const mime = resume.type || (mimeMatch ? mimeMatch[1] : 'application/pdf');
      const binary = atob(parts[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new File([bytes], resume.name, { type: mime });
    } catch {
      return null;
    }
  }

  function attachResumeToInput(el, resume) {
    if (typeof DataTransfer === 'undefined') return false;
    const file = dataUrlToFile(resume);
    if (!file) return false;
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return true;
    } catch {
      return false;
    }
  }

  function highlightElement(el) {
    if (!el || !el.classList) return;
    el.classList.add('applypilot-filled-highlight');
    setTimeout(() => {
      el.classList.remove('applypilot-filled-highlight');
    }, 3200);
  }

  function getRadioQuestionText(radios) {
    if (!radios || radios.length === 0) return '';
    const first = radios[0];
    const fieldset = first.closest && first.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend && legend.textContent) return cleanText(legend.textContent, 200);
    }
    const container =
      first.closest &&
      first.closest(
        '[data-automation-id^="formField"], .application-question, .field, .form-group, .form-field, [role="radiogroup"], [class*="question"]'
      );
    if (container) {
      const aria = container.getAttribute('aria-label');
      if (aria) return cleanText(aria, 200);
      const labelledBy = container.getAttribute('aria-labelledby');
      if (labelledBy) {
        const node = document.getElementById(labelledBy.split(/\s+/)[0]);
        if (node) return cleanText(node.textContent, 200);
      }
      const qEl = container.querySelector('label, h3, h4, p, [class*="label"], [class*="title"]');
      if (qEl && !qEl.querySelector('input[type="radio"]')) {
        return cleanText(qEl.textContent, 200);
      }
    }
    return cleanText(first.name || '', 120);
  }

  function getOptionTextForRadio(radio) {
    const lbl = getElementLabelText(radio);
    if (lbl) return lbl;
    if (radio.nextSibling && radio.nextSibling.textContent) {
      const txt = cleanText(radio.nextSibling.textContent, 80);
      if (txt) return txt;
    }
    return radio.value || '';
  }

  function resolveValueForKey(key, profile, job) {
    if (key === 'coverLetterText') {
      return Matcher.renderTemplate(
        profile.coverLetterTemplate || Defaults.DEFAULT_COVER_LETTER_TEMPLATE,
        profile,
        job
      );
    }
    if (key === 'resume') return profile.resume || null;
    const val = profile[key];
    return val != null && String(val).trim() !== '' ? String(val).trim() : '';
  }

  function highlightNextAction(el) {
    if (!el || !el.classList) return;
    el.classList.add('applypilot-next-highlight');
    setTimeout(() => {
      el.classList.remove('applypilot-next-highlight');
    }, 5000);
  }

  function findEasyApplyModal() {
    const selectors = [
      '.jobs-easy-apply-modal',
      '[data-test-modal-id="easy-apply-modal"]',
      'div[role="dialog"].artdeco-modal'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && isElementVisible(el)) {
        const text = (el.textContent || '').toLowerCase();
        if (sel !== 'div[role="dialog"].artdeco-modal' || /\b(apply to|easy apply|submit application|next|review)\b/.test(text)) {
          return el;
        }
      }
    }
    return null;
  }

  function inspectEasyApplyModal(modal) {
    if (!modal) return null;
    const progressEl = modal.querySelector('progress, [aria-label*="progress" i]');
    const progressPct = progressEl ? Number(progressEl.getAttribute('value') || progressEl.value || 0) : null;
    const buttons = Array.from(modal.querySelectorAll('button')).filter(isElementVisible);
    const submitBtn = buttons.find((b) => /\bsubmit application\b/i.test(b.textContent || b.getAttribute('aria-label') || ''));
    const reviewBtn = buttons.find((b) => /\breview\b/i.test(b.textContent || b.getAttribute('aria-label') || ''));
    const nextBtn = buttons.find((b) => /\b(next|continue)\b/i.test(b.textContent || b.getAttribute('aria-label') || ''));

    // Identify unanswered required-looking fields inside the modal
    const fields = queryAllDeep('input, textarea, select', modal).filter((el) => {
      if (!isElementVisible(el)) return false;
      const t = (el.type || '').toLowerCase();
      return !['hidden', 'submit', 'button', 'checkbox', 'radio', 'file'].includes(t);
    });
    const unanswered = [];
    for (const f of fields) {
      if (!f.value || !String(f.value).trim()) {
        const lbl = getElementLabelText(f) || f.placeholder || f.name || '';
        if (lbl) unanswered.push(cleanText(lbl, 120));
      }
    }

    return {
      isOpen: true,
      stage: submitBtn ? 'submit' : reviewBtn ? 'review' : nextBtn ? 'next' : 'unknown',
      progressPct,
      unanswered: unanswered.slice(0, 8),
      actionBtn: submitBtn || reviewBtn || nextBtn || null
    };
  }

  function scoutLinkedInJobs() {
    if (!Account || !Account.isLinkedInJobsUrl(window.location.href)) {
      return {
        ok: false,
        error: 'Open a LinkedIn Jobs search or recommended jobs page first.',
        jobs: []
      };
    }

    const cards = Array.from(
      document.querySelectorAll(
        'li.jobs-search-results__list-item, li.scaffold-layout__list-item, div.job-card-container, div[data-job-id], ul.jobs-search__results-list li, div.base-search-card, div[data-entity-urn^="urn:li:jobPosting:"]'
      )
    );

    const isPublicView = Boolean(
      document.querySelector('ul.jobs-search__results-list, .base-search-card, a[data-tracking-control-name*="public_jobs"]')
    );

    const seen = new Set();
    const jobs = [];

    for (const card of cards) {
      const urnHolder = card.hasAttribute('data-entity-urn')
        ? card
        : card.querySelector('[data-entity-urn^="urn:li:jobPosting:"]');
      const entityUrn = urnHolder ? urnHolder.getAttribute('data-entity-urn') : '';

      const linkEl = card.querySelector(
        'a.base-card__full-link, a[href*="/jobs/view/"], a.job-card-list__title--link, a.job-card-container__link'
      );
      const rawHref = linkEl ? linkEl.href : '';
      const jobId =
        card.getAttribute('data-job-id') ||
        card.getAttribute('data-occludable-job-id') ||
        (card.querySelector('[data-job-id]') && card.querySelector('[data-job-id]').getAttribute('data-job-id')) ||
        Account.extractLinkedInJobId(entityUrn) ||
        Account.extractLinkedInJobId(rawHref);

      const url = jobId
        ? `https://www.linkedin.com/jobs/view/${jobId}/`
        : rawHref
        ? rawHref.split('?')[0]
        : '';

      const dedupeKey = jobId || url;
      if (!dedupeKey || seen.has(dedupeKey)) continue;

      const titleEl = card.querySelector(
        'h3.base-search-card__title, .job-card-list__title--link strong, .job-card-list__title--link, .job-card-container__link strong, .artdeco-entity-lockup__title a, .artdeco-entity-lockup__title, h3'
      );
      const companyEl = card.querySelector(
        'h4.base-search-card__subtitle a, h4.base-search-card__subtitle, .artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .job-card-container__company-name, h4'
      );
      const locEl = card.querySelector(
        'span.job-search-card__location, .artdeco-entity-lockup__caption, .job-card-container__metadata-item, .job-search-card__location'
      );

      const title = cleanText((titleEl && titleEl.textContent) || '', 140);
      if (!title) continue;

      const company = cleanText((companyEl && companyEl.textContent) || '', 100) || 'Unknown Company';
      const location = cleanText((locEl && locEl.textContent) || '', 100);
      const cardText = cleanText(card.innerText || card.textContent || '', 400);
      const isEasyApply = /\beasy apply\b/i.test(cardText);

      seen.add(dedupeKey);
      jobs.push({
        jobId: jobId || '',
        title,
        company,
        location,
        url,
        isEasyApply,
        isPublicListing: isPublicView,
        snippet: cardText,
        source: 'LinkedIn'
      });
    }

    // Fallback: if single job view page is open, capture it
    if (jobs.length === 0) {
      const info = extractJobInfo();
      const singleId = Account.extractLinkedInJobId(window.location.href);
      if (info && info.title && singleId) {
        jobs.push({
          jobId: singleId,
          title: info.title,
          company: info.company,
          location: info.location,
          url: `https://www.linkedin.com/jobs/view/${singleId}/`,
          isEasyApply: Boolean(
            document.querySelector(
              '.jobs-apply-button--top-card, button[aria-label*="Easy Apply" i], .top-card-layout__cta-container button.apply-button[data-tracking-control-name="public_jobs_apply-link-onsite"]'
            )
          ),
          isPublicListing: isPublicView,
          snippet: cleanText(info.description || '', 400),
          source: 'LinkedIn'
        });
      }
    }

    return {
      ok: true,
      url: window.location.href,
      isPublicView,
      jobs
    };
  }

  function absUrl(href) {
    if (!href) return '';
    try {
      return new URL(href, window.location.href).href.split('#')[0];
    } catch {
      return String(href).split('#')[0];
    }
  }

  function scoutWithConfig(portalName, config) {
    const cards = Array.from(document.querySelectorAll(config.cardSelector));
    const seen = new Set();
    const jobs = [];

    for (const card of cards) {
      const linkEl = config.linkSelector ? card.querySelector(config.linkSelector) : card.querySelector('a[href]');
      const rawHref = (linkEl && linkEl.getAttribute('href')) || (card.tagName === 'A' ? card.getAttribute('href') : '');
      const url = absUrl(rawHref);
      const jobId =
        (config.idAttr && card.getAttribute(config.idAttr)) ||
        (linkEl && config.idAttr && linkEl.getAttribute(config.idAttr)) ||
        url.split('?')[0];

      const key = jobId || url;
      if (!key || seen.has(key)) continue;

      const titleEl = card.querySelector(config.titleSelector);
      const title = cleanText((titleEl && titleEl.textContent) || (linkEl && linkEl.textContent) || '', 140);
      if (!title || title.length < 3) continue;

      const companyEl = config.companySelector ? card.querySelector(config.companySelector) : null;
      const locEl = config.locationSelector ? card.querySelector(config.locationSelector) : null;
      const cardText = cleanText(card.innerText || card.textContent || '', 450);

      seen.add(key);
      jobs.push({
        jobId: String(jobId || '').slice(0, 80),
        title,
        company: cleanText((companyEl && companyEl.textContent) || '', 100) || portalName,
        location: cleanText((locEl && locEl.textContent) || '', 100),
        url: url || window.location.href,
        isEasyApply: config.easyRegex ? config.easyRegex.test(cardText) : false,
        snippet: cardText,
        source: portalName
      });
    }

    return { ok: true, portal: portalName, url: window.location.href, isPublicView: false, jobs };
  }

  function scoutGenericCareerPage() {
    const portalName = Matcher.detectAts(window.location.href);
    const seen = new Set();
    const jobs = [];
    const links = Array.from(document.querySelectorAll('a[href]')).filter(isElementVisible);

    for (const a of links) {
      const href = absUrl(a.getAttribute('href'));
      if (!href || !/^https?:\/\//i.test(href)) continue;
      if (!/\/(job|jobs|position|opening|posting|vacancy|role)\b/i.test(href)) continue;
      if (/\/(jobs\/search|jobs\/?\?|login|signin|saved|alert)/i.test(href)) continue;
      const cleanHref = href.split('?')[0];
      if (seen.has(cleanHref)) continue;

      const title = cleanText(a.textContent || '', 120);
      if (!title || title.length < 4 || title.length > 120) continue;
      if (/^(view all|see all|apply|apply now|learn more|read more|next|previous|jobs|careers|search jobs|back)$/i.test(title)) continue;

      const card = a.closest('li, article, tr, [class*="card" i], [class*="job" i], [class*="posting" i]');
      const snippet = card ? cleanText(card.innerText || '', 300) : title;
      const locEl = card && card.querySelector('[class*="loc" i], [data-testid*="location" i], .location');
      const compEl = card && card.querySelector('[class*="comp" i], [class*="company" i], [data-testid*="company" i]');

      seen.add(cleanHref);
      jobs.push({
        jobId: cleanHref,
        title,
        company: cleanText((compEl && compEl.textContent) || '', 90) || guessCompanyFromHost(window.location.href) || portalName,
        location: cleanText((locEl && locEl.textContent) || '', 90),
        url: href,
        isEasyApply: /\b(easy apply|easily apply|1-click apply|quick apply)\b/i.test(snippet),
        snippet,
        source: portalName
      });
      if (jobs.length >= 40) break;
    }

    // Fallback: single job posting view
    if (jobs.length === 0) {
      const info = extractJobInfo();
      if (info && info.isJobPage && info.title && info.title !== 'Untitled Role') {
        jobs.push({
          jobId: window.location.href.split('?')[0],
          title: info.title,
          company: info.company,
          location: info.location,
          url: window.location.href,
          isEasyApply: false,
          snippet: cleanText(info.description || '', 400),
          source: info.ats || portalName
        });
      }
    }

    return { ok: true, portal: portalName, url: window.location.href, isPublicView: false, jobs };
  }

  function scoutCurrentPortalJobs() {
    const portal = Account && Account.detectScoutPortal ? Account.detectScoutPortal(window.location.href) : null;
    const id = portal ? portal.id : 'generic';

    if (id === 'linkedin') {
      return Object.assign({ portal: 'LinkedIn' }, scoutLinkedInJobs());
    }

    const configs = {
      indeed: {
        cardSelector: 'div.job_seen_beacon, td.resultContent, li:has(h2.jobTitle)',
        linkSelector: 'h2.jobTitle a, a.jcs-JobTitle, a[data-jk]',
        titleSelector: 'h2.jobTitle span[title], h2.jobTitle a, a.jcs-JobTitle',
        companySelector: '[data-testid="company-name"], span.companyName',
        locationSelector: '[data-testid="text-location"], div.companyLocation',
        idAttr: 'data-jk',
        easyRegex: /\b(easily apply|easy apply)\b/i
      },
      naukri: {
        cardSelector: 'div.srp-jobtuple-wrapper, div.cust-job-tuple, article.jobTuple',
        linkSelector: 'a.title, a.jobTitle',
        titleSelector: 'a.title, a.jobTitle',
        companySelector: 'a.comp-name, a.subTitle, .comp-name',
        locationSelector: 'span.locWdth, li.location span, .locWdth',
        idAttr: 'data-job-id',
        easyRegex: /\b(quick apply|easy apply|apply on naukri)\b/i
      },
      glassdoor: {
        cardSelector: 'li[data-test="jobListing"], div[class*="JobCard_jobCardContainer"], li.react-job-listing',
        linkSelector: 'a[data-test="job-title"], a[class*="JobCard_jobTitle"], a.jobLink',
        titleSelector: 'a[data-test="job-title"], a[class*="JobCard_jobTitle"], a.jobLink',
        companySelector: '[class*="EmployerProfile_compactEmployerName"], span.job-search-key-l2wjgv, [data-test="emp-name"]',
        locationSelector: '[data-test="emp-location"], div[class*="JobCard_location"]',
        idAttr: 'data-jobid',
        easyRegex: /\beasy apply\b/i
      },
      wellfound: {
        cardSelector: '[data-test="StartupResult"], div[class*="styles_jobListing"], div[data-test="JobListing"]',
        linkSelector: 'a[href*="/jobs/"]',
        titleSelector: 'a[href*="/jobs/"], [data-test="job-title"]',
        companySelector: 'h2, [data-test="startup-name"], a[href*="/company/"]',
        locationSelector: '[class*="styles_location"], span[class*="location" i]',
        easyRegex: /\b(apply|quick apply)\b/i
      },
      foundit: {
        cardSelector: 'div.srpResultCardContainer, div.cardContainer, div.jobTuple',
        linkSelector: 'div.jobTitle a, a[href*="/job/"]',
        titleSelector: 'div.jobTitle, a.title',
        companySelector: 'div.companyName, span.companyName',
        locationSelector: 'div.details .location, div.bodyRow .details',
        easyRegex: /\b(quick apply|easy apply)\b/i
      },
      instahyre: {
        cardSelector: 'div.opportunity-block, div.employer-block, div[ng-repeat*="opportunity"]',
        linkSelector: 'a[href*="/job-"], a.opportunity-link, a[href*="instahyre.com/job"]',
        titleSelector: '.company-name, .job-title, h3',
        companySelector: '.company-name, .employer-name',
        locationSelector: '.job-locations, .locations',
        easyRegex: /\bapply\b/i
      },
      dice: {
        cardSelector: 'dhi-search-card, div[data-cy="search-card"], div.card-body',
        linkSelector: 'a[data-cy="card-title-link"], a.card-title-link',
        titleSelector: 'a[data-cy="card-title-link"], a.card-title-link',
        companySelector: '[data-cy="search-result-company-name"], a.companyName',
        locationSelector: '[data-cy="search-result-location"], span.search-result-location',
        easyRegex: /\beasy apply\b/i
      },
      ziprecruiter: {
        cardSelector: 'article.job_result, div.job_content, li[data-job-id]',
        linkSelector: 'a.job_link, a[data-testid="job-card-title"]',
        titleSelector: 'h2.title, a.job_link, [data-testid="job-card-title"]',
        companySelector: '[data-testid="job-card-company"], a.company_name, .hiring_company_text',
        locationSelector: '[data-testid="job-card-location"], a.location, .location',
        easyRegex: /\b(1-click apply|quick apply|easy apply)\b/i
      }
    };

    if (portal && configs[portal.id]) {
      const res = scoutWithConfig(portal.name, configs[portal.id]);
      if (res.jobs.length > 0) return res;
    }

    return scoutGenericCareerPage();
  }

  function findCreateAccountTrigger() {
    // Workday, SAP SuccessFactors, Oracle Taleo & known ATS explicit selectors first
    const explicitSelectors = [
      '[data-automation-id="createAccountLink"]',
      '#fbclc_createAccountLink',
      'a[id*="fbclc_createAccount" i]',
      'button[id*="fbclc_createAccount" i]',
      'a[id*="createAccount" i]',
      'button[id*="createAccount" i]',
      'a[data-testid*="createAccount" i]',
      'button[data-testid*="createAccount" i]',
      'a[id*="NewUser" i]',
      'a[id*="newUser" i]',
      'a[id*="register" i]',
      'a[data-automation-id*="createAccount" i]',
      'button[data-automation-id*="createAccount" i]',
      'a[href*="createaccount" i]',
      'a[href*="create-account" i]',
      'a[href*="registration" i]',
      'a[href*="register" i]',
      'a[href*="signup" i]',
      'a[href*="sign-up" i]'
    ];
    for (const sel of explicitSelectors) {
      const el = queryAllDeep(sel).find(isElementVisible);
      if (el) return el;
    }

    const candidates = Array.from(document.querySelectorAll('a, button, input[type="button"], [role="button"], span[role="link"]')).filter(isElementVisible);
    const regex = /\b(create (an |your |a new )?account|sign ?up|register|new user|new (applicant|candidate)|don'?t have an account|first time (user|applicant))\b/i;
    const negRegex = /\b(sign in|log in|forgot|reset|google|apple|linkedin|facebook)\b/i;

    for (const el of candidates) {
      const txt = cleanText((el.value || el.textContent || '') + ' ' + (el.getAttribute('aria-label') || ''), 100);
      if (!txt || txt.length > 70) continue;
      if (regex.test(txt) && !negRegex.test(txt)) {
        return el;
      }
    }
    return null;
  }

  function findSignupSubmitButton() {
    const explicitSelectors = [
      '[data-automation-id="noCaptchaWrapper"] [data-automation-id="click_filter"]',
      '[data-automation-id="createAccountSubmitButton"]',
      '#fbclc_createAccountButton',
      'button[id*="createAccountButton" i]',
      'input[id*="createAccountButton" i]',
      'button[data-automation-id*="createAccountSubmit" i]',
      'button[id*="register" i]',
      'input[type="submit"][value*="Create" i]',
      'input[type="button"][value*="Create" i]',
      'input[type="submit"][value*="Register" i]',
      'button[type="submit"]'
    ];
    for (const sel of explicitSelectors) {
      const el = queryAllDeep(sel).find((node) => {
        if (!isElementVisible(node)) return false;
        const txt = cleanText(node.value || node.textContent || node.getAttribute('aria-label') || '', 80);
        return sel !== 'button[type="submit"]' || /\b(create account|sign ?up|register)\b/i.test(txt);
      });
      if (el) return el;
    }

    const candidates = Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]')).filter(isElementVisible);
    for (const el of candidates) {
      const txt = cleanText(el.value || el.textContent || el.getAttribute('aria-label') || '', 80);
      if (/\b(create account|sign ?up|register|next|continue)\b/i.test(txt) && !/\b(sign in|log in|cancel|back)\b/i.test(txt)) {
        return el;
      }
    }
    return null;
  }

  function findConsentCheckbox() {
    // Check for privacy/consent checkboxes on SuccessFactors (#dataPrivacyId) too
    const explicit = queryAllDeep('[data-automation-id="createAccountCheckbox"], #dataPrivacyId, input[type="checkbox"][data-automation-id*="agree" i], input[type="checkbox"][data-automation-id*="consent" i]').find(isElementVisible);
    if (explicit) return explicit;
    const boxes = queryAllDeep('input[type="checkbox"]').filter(isElementVisible);
    for (const box of boxes) {
      const lbl = getElementLabelText(box).toLowerCase();
      if (/\b(read and agree|acknowledge|privacy|terms|consent|create account)\b/.test(lbl)) {
        return box;
      }
    }
    return null;
  }

  function isWorkdayPage() {
    return (
      (Account && Account.isWorkdayUrl(window.location.href)) ||
      Boolean(
        document.querySelector(
          '[data-automation-id="adventureButton"], [data-automation-id="authSection"], [data-automation-id="signInContent"], [data-automation-id="applyFlowPage"], [data-automation-id="signInFormo"], [data-automation-id="createAccountForm"], [data-automation-id="bottom-navigation-next-button"]'
        )
      )
    );
  }

  function inspectWorkdayState() {
    if (!isWorkdayPage()) return null;
    const passwordInputs = queryAllDeep(
      'input[type="password"], [data-automation-id="password"] input, [data-automation-id="verifyPassword"] input, input[data-automation-id="password"], input[data-automation-id="verifyPassword"]'
    ).filter(isElementVisible);
    const authTitle = cleanText(pickFirstText(['#authViewTitle', '[data-automation-id="authHeader"]'], 80), 80);
    const hasCreateAccountBtn = Boolean(queryAllDeep('[data-automation-id="createAccountSubmitButton"], [data-automation-id="noCaptchaWrapper"] [data-automation-id="click_filter"][aria-label*="Create Account" i]').find(isElementVisible));
    const hasVerifyPassword = Boolean(queryAllDeep('[data-automation-id="verifyPassword"]').find(isElementVisible));
    const hasCreateAccountForm =
      Boolean(queryAllDeep('[data-automation-id="createAccountForm"]').find(isElementVisible)) ||
      hasVerifyPassword ||
      hasCreateAccountBtn ||
      /^create account$/i.test(authTitle);
    const hasSignInForm =
      !hasCreateAccountForm &&
      (Boolean(queryAllDeep('[data-automation-id="signInForm"], [data-automation-id="signInFormo"], [data-automation-id="signInContent"]').find(isElementVisible)) ||
        /^sign in$/i.test(authTitle));
    const hasAdventureButton = Boolean(queryAllDeep('[data-automation-id="adventureButton"]').find(isElementVisible));
    const hasApplyManually = Boolean(queryAllDeep('[data-automation-id="applyManually"]').find(isElementVisible));
    const hasAutofillWithResume = Boolean(queryAllDeep('[data-automation-id="autofillWithResume"]').find(isElementVisible));
    const hasApplyChoiceModal = hasApplyManually || hasAutofillWithResume;
    const hasProgressBar = Boolean(queryAllDeep('[data-automation-id="progressBar"]').find(isElementVisible));
    const nextBtn = queryAllDeep('[data-automation-id="bottom-navigation-next-button"]').find(isElementVisible) || null;
    const hasVerifyEmailBanner = Boolean(queryAllDeep('[data-automation-id="emailVerificationBanner"]').find(isElementVisible));
    const formFields = queryAllDeep('[data-automation-id^="formField"]').filter(isElementVisible);

    const activeStepEl = queryAllDeep('[data-automation-id="progressBarActiveStep"], [aria-current="step"]').find(isElementVisible);
    const stepLabel = activeStepEl ? cleanText(activeStepEl.textContent || '', 80) : '';
    const nextLabel = nextBtn ? cleanText(nextBtn.textContent || '', 40) : '';
    const bodyText = document.body ? cleanText(document.body.innerText || '', 2500) : '';

    // Detect unanswered Workday custom listbox dropdowns (buttons with "Select One")
    const unansweredDropdowns = [];
    for (const btn of queryAllDeep('[data-automation-id^="formField"] button[aria-haspopup="listbox"]').filter(isElementVisible)) {
      const valTxt = cleanText(btn.textContent || '', 60).toLowerCase();
      if (!valTxt || valTxt === 'select one' || valTxt === 'select') {
        const container = btn.closest('[data-automation-id^="formField"]');
        const lblEl = container && container.querySelector('label, [data-automation-id*="label"]');
        const lbl = lblEl ? cleanText(lblEl.textContent || '', 90) : 'Dropdown field';
        unansweredDropdowns.push(lbl);
      }
    }

    const pageState = Account
      ? Account.classifyWorkdayPage({
          hasVerifyEmailBanner,
          hasCreateAccountForm,
          hasVerifyPassword,
          hasSignInForm,
          hasApplyChoiceModal,
          hasAdventureButton,
          hasProgressBar,
          formFieldCount: formFields.length,
          hasBottomNextButton: Boolean(nextBtn),
          passwordCount: passwordInputs.length,
          text: bodyText
        })
      : 'none';

    return {
      isWorkday: true,
      pageState,
      stepLabel,
      nextLabel,
      hasAdventureButton,
      hasApplyManually,
      hasAutofillWithResume,
      unansweredDropdowns: unansweredDropdowns.slice(0, 6),
      consentRequired: Boolean(findConsentCheckbox() && !findConsentCheckbox().checked),
      nextBtn
    };
  }

  function triggerWorkdayEntryAction(choice) {
    const map = {
      start: '[data-automation-id="adventureButton"]',
      manual: '[data-automation-id="applyManually"]',
      resume: '[data-automation-id="autofillWithResume"]'
    };
    const sel = map[choice];
    if (!sel) return { ok: false, error: 'Unknown Workday action.' };
    const el = queryAllDeep(sel).find(isElementVisible);
    if (!el) return { ok: false, error: 'Button not visible on this Workday page.' };
    highlightNextAction(el);
    el.click();
    showToast(`Clicked "${cleanText(el.textContent || choice, 40)}".`, 'success');
    return { ok: true };
  }

  function detectAuthWall() {
    const passwordInputs = queryAllDeep(
      'input[type="password"], [data-automation-id="password"] input, [data-automation-id="verifyPassword"] input, input[data-automation-id="password"], input[data-automation-id="verifyPassword"]'
    ).filter(isElementVisible);
    const emailInputs = queryAllDeep(
      'input[type="email"], [data-automation-id="email"] input, input[data-automation-id="email"], #fbclc_userName, #fbclc_emailConf, input[id*="login-name1" i], input[name*="email" i], input[id*="email" i], input[autocomplete="username"], input[autocomplete="email"]'
    ).filter(isElementVisible);
    const authTitle = cleanText(pickFirstText(['#authViewTitle', '[data-automation-id="authHeader"]'], 80), 80);
    const hasCreateAccountBtn = Boolean(
      queryAllDeep('[data-automation-id="createAccountSubmitButton"], #fbclc_createAccountButton, [data-automation-id="noCaptchaWrapper"] [data-automation-id="click_filter"][aria-label*="Create Account" i]').find(isElementVisible)
    );
    const hasVerifyPassword = Boolean(queryAllDeep('[data-automation-id="verifyPassword"], #fbclc_pwdConf, input[id*="confirmPassword" i]').find(isElementVisible));
    const hasCreateAccountForm =
      Boolean(queryAllDeep('[data-automation-id="createAccountForm"]').find(isElementVisible)) ||
      hasVerifyPassword ||
      hasCreateAccountBtn ||
      /^create account$/i.test(authTitle);
    const hasSignInForm =
      !hasCreateAccountForm &&
      Boolean(queryAllDeep('[data-automation-id="signInForm"], [data-automation-id="signInFormo"], [data-automation-id="signInContent"]').find(isElementVisible));
    const hasConfirmPassword = hasVerifyPassword || passwordInputs.some((el) => {
      const meta = (el.name + ' ' + el.id + ' ' + el.placeholder + ' ' + (el.getAttribute('data-automation-id') || '') + ' ' + getElementLabelText(el)).toLowerCase();
      return /confirm|verify|re-?enter|repeat|retype/.test(meta);
    });
    const heading = authTitle || pickFirstText(['[data-automation-id="authHeader"]', 'h1', 'h2'], 120);
    const bodySnippet = document.body ? cleanText(document.body.innerText || '', 2000) : '';
    const createTrigger = findCreateAccountTrigger();
    const workday = inspectWorkdayState();
    const consentBox = findConsentCheckbox();

    let authType = Account
      ? Account.detectAuthPageType({
          passwordCount: passwordInputs.length,
          hasConfirmPassword,
          hasCreateAccountForm,
          hasSignInForm,
          hasEmailInput: emailInputs.length > 0,
          heading,
          text: heading + ' ' + bodySnippet,
          url: window.location.href
        })
      : 'none';

    // Always keep Workday pageState and authType in sync so the Account Helper card is never hidden
    if (workday && workday.pageState === 'signup') authType = 'signup';
    else if (workday && workday.pageState === 'signin' && authType === 'none') authType = 'signin';

    return {
      authType, // 'signup' | 'signin' | 'none'
      domain: Account ? Account.getPortalDomainKey(window.location.href) : '',
      isWorkday: Boolean(workday),
      verifyEmailPending: Boolean(workday && workday.pageState === 'verify-email'),
      hasConsentCheckbox: Boolean(consentBox),
      consentChecked: Boolean(consentBox && consentBox.checked),
      hasPasswordInput: passwordInputs.length > 0,
      passwordCount: passwordInputs.length,
      hasCreateAccountLink: Boolean(createTrigger),
      createAccountText: createTrigger ? cleanText(createTrigger.textContent || '', 60) : '',
      heading
    };
  }

  function switchToCreateAccount() {
    const trigger = findCreateAccountTrigger();
    if (!trigger) {
      return { ok: false, error: 'Could not find a "Create Account" link or button on this page.' };
    }
    trigger.scrollIntoView({ behavior: 'smooth', block: 'center' });
    highlightNextAction(trigger);
    trigger.click();
    showToast('Switched to Create Account flow.', 'success');
    return { ok: true, clickedText: cleanText(trigger.textContent || '', 60) };
  }

  function prefillCreateAccount(rawProfile, generatedPassword) {
    const profile = Matcher.deriveProfile(rawProfile || {});
    let filledCount = 0;

    // 1. Fill email (including Workday data-automation-id="email" which may be type="text"), name, phone, country
    const inputs = queryAllDeep('input, select').filter((el) => {
      if (!isElementVisible(el) || el.readOnly) return false;
      const t = (el.type || '').toLowerCase();
      return !['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password'].includes(t);
    });

    for (const el of inputs) {
      const meta = getFieldMeta(el);
      const dataAuto = (el.getAttribute('data-automation-id') || '').toLowerCase();
      const elId = (el.id || '').toLowerCase();
      const inEmailWrapper = Boolean(el.closest && el.closest('[data-automation-id="email"]'));
      const combined = (meta.label + ' ' + meta.name + ' ' + meta.id + ' ' + meta.placeholder + ' ' + meta.autocomplete + ' ' + dataAuto).toLowerCase();
      const isSuccessFactorsEmail = elId === 'fbclc_username' || elId === 'fbclc_emailconf';
      const isTaleoEmail = /login-name1|confirmemail/.test(elId);
      if ((dataAuto === 'email' || inEmailWrapper || isSuccessFactorsEmail || isTaleoEmail || /\b(confirm|verify|re-?enter|retype|repeat)\s*(e-?mail)\b/.test(combined)) && profile.email) {
        setNativeValue(el, profile.email);
        highlightElement(el);
        filledCount++;
        continue;
      }
      if (/\buser\s*name\b/.test(combined) && profile.email) {
        setNativeValue(el, profile.email);
        highlightElement(el);
        filledCount++;
        continue;
      }
      const match = Matcher.matchField(meta, { includeEeo: false });
      if (!match) continue;
      if (!['email', 'firstName', 'lastName', 'fullName', 'phone', 'country'].includes(match.key)) continue;
      const desired = profile[match.key];
      if (!desired) continue;
      if (el.tagName.toLowerCase() === 'select') {
        const opts = Array.from(el.options || []).map((o) => ({ value: o.value, text: o.text || o.value }));
        const matched = Matcher.matchOption(opts, desired);
        if (matched) {
          setNativeValue(el, matched.value);
          highlightElement(el);
          filledCount++;
        }
      } else {
        setNativeValue(el, desired);
        highlightElement(el);
        filledCount++;
      }
    }

    // 2. Fill password + confirm/verify password fields when user explicitly requested signup prefill
    if (generatedPassword) {
      const pwInputs = queryAllDeep(
        'input[type="password"], [data-automation-id="password"] input, [data-automation-id="verifyPassword"] input, input[data-automation-id="password"], input[data-automation-id="verifyPassword"]'
      ).filter((el) => el.tagName === 'INPUT' && isElementVisible(el) && !el.readOnly);
      const seenPw = new Set();
      for (const pw of pwInputs) {
        if (seenPw.has(pw)) continue;
        seenPw.add(pw);
        setNativeValue(pw, generatedPassword);
        highlightElement(pw);
        filledCount++;
      }
    }

    // Highlight consent checkbox (NEVER auto-tick legal agreements!) and Create Account button
    const consentBox = findConsentCheckbox();
    const consentUnchecked = Boolean(consentBox && !consentBox.checked);
    if (consentUnchecked) {
      highlightNextAction(consentBox.closest('label') || consentBox);
    }

    const submitBtn = findSignupSubmitButton();
    if (submitBtn) {
      highlightNextAction(submitBtn);
    }

    if (window === window.top) {
      if (filledCount > 0) {
        const consentNote = consentUnchecked ? ' Tick consent checkbox,' : '';
        showToast(`Prefilled ${filledCount} signup field${filledCount === 1 ? '' : 's'}.${consentNote} save password in Chrome & click Create Account!`, 'success');
      } else {
        showToast('No signup fields found on this page.', 'warning');
      }
    }

    return {
      ok: true,
      filledCount,
      consentUnchecked,
      domain: Account ? Account.getPortalDomainKey(window.location.href) : ''
    };
  }

  function isFinalSubmitLabel(text) {
    return /\b(submit|submit application|create account|send application|finish|complete application)\b/i.test(String(text || ''));
  }

  function hasVisibleCaptcha() {
    return Boolean(
      queryAllDeep(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, [data-sitekey]'
      ).find(isElementVisible)
    );
  }

  function getBlockingReasons(scopeEl, workdayInfo) {
    const reasons = [];
    if (hasVisibleCaptcha()) {
      reasons.push('CAPTCHA detected');
    }
    const consent = findConsentCheckbox();
    if (consent && !consent.checked && (!scopeEl || scopeEl === document || scopeEl.contains(consent))) {
      reasons.push('consent checkbox unchecked');
    }

    const reqFields = queryAllDeep('input[required], input[aria-required="true"], textarea[required], textarea[aria-required="true"], select[required], select[aria-required="true"]', scopeEl || document).filter((el) => {
      if (!isElementVisible(el) || el.disabled) return false;
      const t = (el.type || '').toLowerCase();
      return !['hidden', 'submit', 'button', 'radio', 'checkbox', 'file'].includes(t);
    });
    const emptyReq = reqFields.filter((el) => !String(el.value || '').trim());
    if (emptyReq.length > 0) {
      reasons.push(`${emptyReq.length} required field${emptyReq.length === 1 ? '' : 's'} still empty`);
    }

    if (workdayInfo && Array.isArray(workdayInfo.unansweredDropdowns) && workdayInfo.unansweredDropdowns.length > 0) {
      reasons.push(`${workdayInfo.unansweredDropdowns.length} Workday dropdown${workdayInfo.unansweredDropdowns.length === 1 ? '' : 's'} to pick`);
    }

    return reasons;
  }

  function findIntermediateNextButton(easyApplyInfo, workdayInfo) {
    if (easyApplyInfo && easyApplyInfo.actionBtn) {
      const txt = cleanText(easyApplyInfo.actionBtn.textContent || easyApplyInfo.actionBtn.getAttribute('aria-label') || '', 60);
      if (!isFinalSubmitLabel(txt) && /\b(next|review|continue)\b/i.test(txt)) {
        return { el: easyApplyInfo.actionBtn, label: txt || 'Next' };
      }
      return null;
    }
    if (workdayInfo && workdayInfo.nextBtn) {
      const txt = cleanText(workdayInfo.nextLabel || workdayInfo.nextBtn.textContent || '', 60);
      if (!isFinalSubmitLabel(txt) && /\b(save and continue|next|continue|review)\b/i.test(txt)) {
        return { el: workdayInfo.nextBtn, label: txt || 'Save and Continue' };
      }
      return null;
    }
    // Generic ATS multi-step next button (never clicks Submit / Create Account!)
    const btns = Array.from(document.querySelectorAll('button, input[type="submit"], [role="button"]')).filter(isElementVisible);
    for (const btn of btns) {
      const txt = cleanText(btn.value || btn.textContent || btn.getAttribute('aria-label') || '', 60);
      if (!isFinalSubmitLabel(txt) && /^(next|next step|continue|save & continue|save and continue|review)$/i.test(txt)) {
        return { el: btn, label: txt };
      }
    }
    return null;
  }

  function runAutofill(rawProfile, rawSettings, runOptions) {
    const opts = runOptions || {};
    const profile = Matcher.deriveProfile(rawProfile || {});
    const settings = Object.assign({}, Defaults.DEFAULT_SETTINGS, rawSettings || {});
    const job = extractJobInfo();

    const overwrite = Boolean(settings.overwriteExisting);
    const shouldHighlight = Boolean(settings.highlightFilledFields);
    const shouldAttachResume = Boolean(settings.attachResume);
    const includeEeo = Boolean(profile.fillEeo);

    // Scope inside LinkedIn Easy Apply modal when open so we never touch site search/nav bars
    const easyApplyModal = findEasyApplyModal();
    const searchRoot = easyApplyModal || document;
    const elements = queryAllDeep('input, textarea, select', searchRoot);
    const radioGroups = new Map();
    const snapshots = [];
    const filledKeys = new Set();
    let filledCount = 0;
    let skippedCount = 0;

    for (const el of elements) {
      if (!isElementVisible(el)) continue;

      const tag = el.tagName.toLowerCase();
      const type = (el.type || '').toLowerCase();

      if (type === 'radio') {
        const groupKey = el.name || el.getAttribute('aria-label') || 'unnamed_' + Math.random();
        if (!radioGroups.has(groupKey)) radioGroups.set(groupKey, []);
        radioGroups.get(groupKey).push(el);
        continue;
      }

      if (type === 'checkbox') {
        // Skip generic checkboxes (e.g. terms of service / consent) to stay safe
        continue;
      }

      if (el.readOnly) continue;

      const meta = getFieldMeta(el);
      const match = Matcher.matchField(meta, { includeEeo });
      if (!match) continue;

      const key = match.key;

      // File upload (Resume)
      if (type === 'file' && key === 'resume') {
        if (!shouldAttachResume || !profile.resume) {
          skippedCount++;
          continue;
        }
        if (el.files && el.files.length > 0 && !overwrite) {
          skippedCount++;
          continue;
        }
        const attached = attachResumeToInput(el, profile.resume);
        if (attached) {
          filledCount++;
          filledKeys.add('resume');
          if (shouldHighlight) highlightElement(el);
        } else {
          skippedCount++;
        }
        continue;
      }

      const desiredValue = resolveValueForKey(key, profile, job);
      if (!desiredValue) {
        skippedCount++;
        continue;
      }

      if (tag === 'select') {
        const currentOption = el.options && el.options[el.selectedIndex];
        const hasValue =
          el.value &&
          el.selectedIndex > 0 &&
          currentOption &&
          !/^(select|choose|--)/i.test(currentOption.text || '');
        if (hasValue && !overwrite) {
          skippedCount++;
          continue;
        }

        const options = Array.from(el.options || []).map((o) => ({
          value: o.value,
          text: o.text || o.label || o.value,
          element: o
        }));
        const matchedOpt = Matcher.matchOption(options, desiredValue);
        if (matchedOpt) {
          snapshots.push({ el, kind: 'select', previousValue: el.value });
          setNativeValue(el, matchedOpt.value);
          filledCount++;
          filledKeys.add(key);
          if (shouldHighlight) highlightElement(el);
        } else {
          skippedCount++;
        }
        continue;
      }

      // Standard input / textarea
      if (el.value && el.value.trim() !== '' && !overwrite) {
        skippedCount++;
        continue;
      }

      snapshots.push({ el, kind: 'value', previousValue: el.value });
      setNativeValue(el, desiredValue);
      filledCount++;
      filledKeys.add(key);
      if (shouldHighlight) highlightElement(el);
    }

    // Handle radio button groups (work authorization, sponsorship, relocation, EEO)
    for (const [, radios] of radioGroups.entries()) {
      if (radios.length < 2) continue;
      const alreadyChecked = radios.some((r) => r.checked);
      if (alreadyChecked && !overwrite) {
        skippedCount++;
        continue;
      }

      const question = getRadioQuestionText(radios);
      const match = Matcher.matchField(
        { tag: 'input', type: 'radio', label: question, name: radios[0].name || '' },
        { includeEeo }
      );
      if (!match) continue;

      const desiredValue = resolveValueForKey(match.key, profile, job);
      if (!desiredValue) {
        skippedCount++;
        continue;
      }

      const options = radios.map((r) => ({
        value: r.value || '',
        text: getOptionTextForRadio(r),
        element: r
      }));
      const matchedOpt = Matcher.matchOption(options, desiredValue);
      if (matchedOpt && matchedOpt.element) {
        const prevState = radios.map((r) => ({ r, checked: r.checked }));
        snapshots.push({ kind: 'radio', prevState });
        setNativeChecked(matchedOpt.element, true);
        filledCount++;
        filledKeys.add(match.key);
        if (shouldHighlight) highlightElement(matchedOpt.element.closest('label') || matchedOpt.element);
      } else {
        skippedCount++;
      }
    }

    if (snapshots.length > 0) {
      lastUndoSnapshots = snapshots;
    }

    const easyApplyInfo = easyApplyModal ? inspectEasyApplyModal(easyApplyModal) : null;
    const workdayInfo = !easyApplyModal ? inspectWorkdayState() : null;
    const nextCandidate = findIntermediateNextButton(easyApplyInfo, workdayInfo);
    const shouldAutoAdvance = Boolean(opts.advanceAfterFill || settings.autoAdvanceSteps);
    let advanceResult = { attempted: false, advanced: false, reason: '' };

    if (easyApplyInfo && easyApplyInfo.actionBtn) {
      highlightNextAction(easyApplyInfo.actionBtn);
    } else if (workdayInfo && workdayInfo.nextBtn && !isFinalSubmitLabel(workdayInfo.nextLabel)) {
      highlightNextAction(workdayInfo.nextBtn);
    }

    if (shouldAutoAdvance) {
      advanceResult.attempted = true;
      if (filledCount === 0 && !opts.advanceAfterFill) {
        advanceResult.reason = 'No fields filled on this step.';
      } else if (!nextCandidate) {
        advanceResult.reason =
          (easyApplyInfo && easyApplyInfo.stage === 'submit') || (workdayInfo && isFinalSubmitLabel(workdayInfo.nextLabel))
            ? 'Final Submit step — review and submit manually.'
            : 'No intermediate Next / Save & Continue button found.';
      } else {
        const blockers = getBlockingReasons(searchRoot, workdayInfo);
        if (blockers.length > 0) {
          advanceResult.reason = 'Paused: ' + blockers.join(', ') + '.';
        } else {
          // Safe intermediate step advance!
          highlightNextAction(nextCandidate.el);
          setTimeout(() => {
            try {
              if (nextCandidate.el && nextCandidate.el.isConnected && !nextCandidate.el.disabled) {
                nextCandidate.el.click();
              }
            } catch {
              // Element detached
            }
          }, 900);
          advanceResult.advanced = true;
          advanceResult.label = nextCandidate.label;
          advanceResult.reason = `Advancing via "${nextCandidate.label}"...`;
        }
      }
    }

    if (window === window.top) {
      if (advanceResult.advanced) {
        showToast(`Filled ${filledCount} field${filledCount === 1 ? '' : 's'} — clicking "${advanceResult.label}"...`, 'success');
      } else if (advanceResult.attempted && advanceResult.reason) {
        showToast(`Filled ${filledCount}. ${advanceResult.reason}`, 'warning');
      } else if (filledCount > 0) {
        const extra =
          easyApplyInfo && easyApplyInfo.stage === 'next'
            ? ' Click highlighted Next!'
            : easyApplyInfo && easyApplyInfo.stage === 'review'
            ? ' Click highlighted Review!'
            : easyApplyInfo && easyApplyInfo.stage === 'submit'
            ? ' Review carefully before clicking Submit!'
            : workdayInfo && workdayInfo.nextLabel
            ? ` Review & click "${workdayInfo.nextLabel}"!`
            : ' Review before submitting!';
        showToast(`ApplyPilot filled ${filledCount} field${filledCount === 1 ? '' : 's'}.${extra}`, 'success');
      } else {
        showToast('No matching empty fields found on this page.', 'warning');
      }
    }

    return {
      ok: true,
      filledCount,
      skippedCount,
      canUndo: lastUndoSnapshots.length > 0,
      filledKeys: Array.from(filledKeys),
      autoAdvance: advanceResult,
      easyApply: easyApplyInfo
        ? {
            isOpen: true,
            stage: easyApplyInfo.stage,
            progressPct: easyApplyInfo.progressPct,
            unanswered: easyApplyInfo.unanswered
          }
        : null,
      workday: workdayInfo
        ? {
            isWorkday: true,
            pageState: workdayInfo.pageState,
            stepLabel: workdayInfo.stepLabel,
            nextLabel: workdayInfo.nextLabel,
            hasAdventureButton: workdayInfo.hasAdventureButton,
            hasApplyManually: workdayInfo.hasApplyManually,
            hasAutofillWithResume: workdayInfo.hasAutofillWithResume,
            unansweredDropdowns: workdayInfo.unansweredDropdowns,
            consentRequired: workdayInfo.consentRequired
          }
        : null
    };
  }

  function runUndo() {
    if (!lastUndoSnapshots || lastUndoSnapshots.length === 0) {
      return { ok: false, undoneCount: 0 };
    }
    let undone = 0;
    for (const snap of lastUndoSnapshots) {
      try {
        if (snap.kind === 'radio' && Array.isArray(snap.prevState)) {
          for (const item of snap.prevState) {
            if (item.r && item.r.isConnected) {
              setNativeChecked(item.r, item.checked);
            }
          }
          undone++;
        } else if (snap.el && snap.el.isConnected) {
          setNativeValue(snap.el, snap.previousValue || '');
          undone++;
        }
      } catch {
        // Element may have been detached by SPA
      }
    }
    lastUndoSnapshots = [];
    if (window === window.top && undone > 0) {
      showToast(`Undid ${undone} field change${undone === 1 ? '' : 's'}.`, 'warning');
    }
    return { ok: true, undoneCount: undone };
  }

  function insertTextIntoFocused(text) {
    if (!text) return { ok: false, error: 'Nothing to insert.' };
    const target = lastFocusedEditable && lastFocusedEditable.isConnected ? lastFocusedEditable : null;
    if (!target) {
      return { ok: false, error: 'Click inside a text box on the page first.' };
    }
    target.focus();
    if (target.isContentEditable) {
      document.execCommand('insertText', false, text);
    } else {
      setNativeValue(target, text);
    }
    highlightElement(target);
    return { ok: true };
  }

  function parseJsonLdJobPosting() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script.textContent || '{}');
        const candidates = Array.isArray(parsed)
          ? parsed
          : parsed['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
        for (const item of candidates) {
          const type = item && item['@type'];
          if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) {
            const loc = item.jobLocation;
            const locObj = Array.isArray(loc) ? loc[0] : loc;
            const addr = locObj && locObj.address;
            const locationStr = addr
              ? [addr.addressLocality, addr.addressRegion, addr.addressCountry]
                  .filter((v) => v && typeof v === 'string')
                  .join(', ')
              : '';
            const rawDesc = item.description ? String(item.description).replace(/<[^>]+>/g, ' ') : '';
            return {
              title: cleanText(item.title || '', 140),
              company: cleanText((item.hiringOrganization && item.hiringOrganization.name) || '', 100),
              location: cleanText(locationStr, 100),
              description: cleanText(rawDesc, 6000)
            };
          }
        }
      } catch {
        // Ignore malformed JSON-LD
      }
    }
    return null;
  }

  function guessCompanyFromHost(url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      const pathParts = new URL(url).pathname.split('/').filter(Boolean);
      if (/(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|breezy\.hr|recruitee\.com)$/i.test(host)) {
        if (pathParts[0] && !/^(jobs|careers|apply|embed)$/i.test(pathParts[0])) {
          return pathParts[0]
            .replace(/[-_]+/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
        }
      }
      if (/\.myworkdayjobs\.com$/i.test(host)) {
        const sub = host.split('.')[0];
        if (sub) return sub.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      }
      const root = host.split('.')[0] || '';
      if (root && !/^(linkedin|indeed|glassdoor|naukri|wellfound|boards|jobs|careers)$/.test(root)) {
        return root.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      }
    } catch {
      // ignore
    }
    return '';
  }

  function pickFirstText(selectors, maxLen) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent) {
        const txt = cleanText(el.textContent, maxLen || 140);
        if (txt) return txt;
      }
    }
    return '';
  }

  function extractJobInfo() {
    const url = window.location.href;
    const ats = Matcher.detectAts(url);
    const jsonLd = parseJsonLdJobPosting();

    let title = (jsonLd && jsonLd.title) || '';
    let company = (jsonLd && jsonLd.company) || '';
    let location = (jsonLd && jsonLd.location) || '';
    let description = (jsonLd && jsonLd.description) || '';

    if (!title) {
      title = pickFirstText([
        '[data-automation-id="jobTitleHeading"]',
        '.app-title',
        '.posting-headline h2',
        '[data-automation-id="jobPostingHeader"]',
        '.job-details-jobs-unified-top-card__job-title',
        '.jobs-unified-top-card__job-title',
        'h1.top-card-layout__title',
        '.top-card-layout__title',
        '.topcard__title',
        '[data-testid="jobsearch-JobInfoHeader-title"]',
        'h1.job-title',
        'h1'
      ]);
    }
    if (!title) {
      const ogTitle = document.querySelector('meta[property="og:title"]');
      title = cleanText((ogTitle && ogTitle.content) || document.title || '', 140);
    }

    if (!company) {
      company = pickFirstText([
        '.company-name',
        '.job-details-jobs-unified-top-card__company-name',
        '.jobs-unified-top-card__company-name',
        'a.topcard__org-name-link',
        '[data-testid="inlineHeader-companyName"]',
        '[data-company-name="true"]'
      ], 100);
    }
    if (!company) {
      const atMatch = title.match(/\bat\s+([^|\-–—]+)$/i);
      if (atMatch && atMatch[1]) company = cleanText(atMatch[1], 80);
    }
    if (!company) {
      company = guessCompanyFromHost(url);
    }

    if (!location) {
      location = pickFirstText([
        '.location',
        '.posting-categories .location',
        '[data-automation-id="locations"]',
        '.job-details-jobs-unified-top-card__primary-description-container',
        '.topcard__flavor-row .topcard__flavor.topcard__flavor--bullet',
        '[data-testid="job-location"]',
        '[data-testid="inlineHeader-companyLocation"]'
      ], 100);
    }

    if (!description) {
      const descEl = document.querySelector(
        '#content, .job-description, #jobDescriptionText, .jobs-description__content, .show-more-less-html__markup, .description__text--rich, [data-automation-id="jobPostingDescription"], .posting-page, main, article'
      );
      if (descEl && descEl.innerText) {
        description = cleanText(descEl.innerText, 6000);
      } else if (document.body && document.body.innerText) {
        description = cleanText(document.body.innerText, 4000);
      }
    }

    // Count fillable-looking fields on the page
    const inputs = queryAllDeep('input, textarea, select').filter(isElementVisible);
    const hasForm = inputs.some((el) => {
      const t = (el.type || '').toLowerCase();
      return !['hidden', 'submit', 'button', 'search', 'checkbox', 'radio'].includes(t);
    });

    const isJobPage =
      Boolean(jsonLd) ||
      ats !== 'Company Site' ||
      /\/(job|jobs|career|careers|apply|application|position|posting|opening|vacancy)\b/i.test(url) ||
      (hasForm && /\b(resume|cv|cover letter|linkedin|apply|application)\b/i.test(document.body ? document.body.innerText.slice(0, 6000) : ''));

    const easyApplyModal = findEasyApplyModal();
    const easyApplyInfo = easyApplyModal ? inspectEasyApplyModal(easyApplyModal) : null;
    const workdayInfo = inspectWorkdayState();
    const authWall = detectAuthWall();

    return {
      title: title || 'Untitled Role',
      company: company || 'Unknown Company',
      location: location || '',
      description: description || '',
      url,
      ats,
      isJobPage,
      isLinkedInJobs: Account ? Account.isLinkedInJobsUrl(url) : false,
      easyApply: easyApplyInfo
        ? {
            isOpen: true,
            stage: easyApplyInfo.stage,
            progressPct: easyApplyInfo.progressPct,
            unanswered: easyApplyInfo.unanswered
          }
        : null,
      workday: workdayInfo
        ? {
            isWorkday: true,
            pageState: workdayInfo.pageState,
            stepLabel: workdayInfo.stepLabel,
            nextLabel: workdayInfo.nextLabel,
            hasAdventureButton: workdayInfo.hasAdventureButton,
            hasApplyManually: workdayInfo.hasApplyManually,
            hasAutofillWithResume: workdayInfo.hasAutofillWithResume,
            unansweredDropdowns: workdayInfo.unansweredDropdowns,
            consentRequired: workdayInfo.consentRequired
          }
        : null,
      authWall,
      fieldCount: inputs.length
    };
  }

  function removeFloatingPill() {
    const existing = document.getElementById('applypilot-floating-pill');
    if (existing) existing.remove();
  }

  function ensureFloatingPill() {
    if (window !== window.top || floatingPillDismissed) return;
    if (document.getElementById('applypilot-floating-pill')) return;

    const info = extractJobInfo();
    if (!info.isJobPage || info.fieldCount < 2) return;

    const pill = document.createElement('button');
    pill.id = 'applypilot-floating-pill';
    pill.type = 'button';
    pill.title = 'Click to autofill this job application (Alt+Shift+F)';
    pill.innerHTML = `
      <span class="ap-pill-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 2L11 13"></path>
          <path d="M22 2L15 22L11 13L2 9L22 2Z"></path>
        </svg>
      </span>
      <span class="ap-pill-text">ApplyPilot Fill</span>
      <span class="ap-pill-close" title="Hide on this page" role="button" aria-label="Dismiss">&times;</span>
    `;

    pill.addEventListener('click', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('ap-pill-close')) {
        e.stopPropagation();
        floatingPillDismissed = true;
        removeFloatingPill();
        return;
      }
      pill.style.opacity = '0.75';
      try {
        chrome.runtime.sendMessage({ type: 'APPLYPILOT_FLOATING_AUTOFILL' }, () => {
          pill.style.opacity = '1';
          if (chrome.runtime && chrome.runtime.lastError) {
            showToast('Reload this tab to reconnect ApplyPilot.', 'warning');
          }
        });
      } catch {
        pill.style.opacity = '1';
        showToast('Reload this tab to reconnect ApplyPilot.', 'warning');
      }
    });

    document.documentElement.appendChild(pill);
  }

  function syncFloatingPillSetting() {
    if (window !== window.top) return;
    try {
      chrome.storage.local.get([Defaults.STORAGE_KEYS.SETTINGS], (res) => {
        const settings = Object.assign(
          {},
          Defaults.DEFAULT_SETTINGS,
          (res && res[Defaults.STORAGE_KEYS.SETTINGS]) || {}
        );
        if (settings.showFloatingButton) {
          ensureFloatingPill();
        } else {
          removeFloatingPill();
        }
      });
    } catch {
      // Extension context may be invalidated during reload
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === 'APPLYPILOT_PING') {
      sendResponse({ ok: true, isTop: window === window.top });
      return false;
    }

    if (message.type === 'APPLYPILOT_AUTOFILL') {
      const result = runAutofill(message.profile, message.settings, {
        advanceAfterFill: Boolean(message.advanceAfterFill)
      });
      sendResponse(result);
      return false;
    }

    if (message.type === 'APPLYPILOT_UNDO') {
      sendResponse(runUndo());
      return false;
    }

    if (message.type === 'APPLYPILOT_EXTRACT_JOB') {
      if (window !== window.top) return false;
      sendResponse({ ok: true, job: extractJobInfo() });
      return false;
    }

    if (message.type === 'APPLYPILOT_INSERT_TEXT') {
      sendResponse(insertTextIntoFocused(message.text));
      return false;
    }

    if (message.type === 'APPLYPILOT_TOAST') {
      showToast(message.message, message.variant);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === 'APPLYPILOT_SCOUT_PORTAL' || message.type === 'APPLYPILOT_SCOUT_LINKEDIN') {
      if (window !== window.top) return false;
      sendResponse(scoutCurrentPortalJobs());
      return false;
    }

    if (message.type === 'APPLYPILOT_SWITCH_SIGNUP') {
      if (window !== window.top) return false;
      sendResponse(switchToCreateAccount());
      return false;
    }

    if (message.type === 'APPLYPILOT_PREFILL_SIGNUP') {
      sendResponse(prefillCreateAccount(message.profile, message.password));
      return false;
    }

    if (message.type === 'APPLYPILOT_WORKDAY_ACTION') {
      if (window !== window.top) return false;
      sendResponse(triggerWorkdayEntryAction(message.choice));
      return false;
    }

    if (message.type === 'APPLYPILOT_REFRESH_SETTINGS') {
      floatingPillDismissed = false;
      syncFloatingPillSetting();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // Initial check (and handle SPA route changes cleanly)
  if (window === window.top) {
    setTimeout(syncFloatingPillSetting, 700);
    let lastHref = window.location.href;
    const observer = new MutationObserver(() => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        floatingPillDismissed = false;
        removeFloatingPill();
        setTimeout(syncFloatingPillSetting, 900);
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
