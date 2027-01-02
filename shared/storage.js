(function (root) {
  'use strict';

  const defaults =
    (typeof module !== 'undefined' && module.exports
      ? require('./defaults.js')
      : root.ApplyPilotDefaults) || {};

  const { DEFAULT_PROFILE, DEFAULT_SETTINGS, DEFAULT_SCOUT_PREFS, STORAGE_KEYS } = defaults;

  function getArea() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    throw new Error('chrome.storage.local is not available');
  }

  function storageGet(key) {
    return new Promise((resolve) => {
      getArea().get([key], (result) => resolve(result ? result[key] : undefined));
    });
  }

  function storageSet(obj) {
    return new Promise((resolve, reject) => {
      getArea().set(obj, () => {
        if (chrome.runtime && chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });
  }

  async function getProfile() {
    const saved = await storageGet(STORAGE_KEYS.PROFILE);
    return Object.assign({}, DEFAULT_PROFILE, saved || {});
  }

  async function saveProfile(profile) {
    const merged = Object.assign({}, DEFAULT_PROFILE, profile || {});
    await storageSet({ [STORAGE_KEYS.PROFILE]: merged });
    return merged;
  }

  async function getSettings() {
    const saved = await storageGet(STORAGE_KEYS.SETTINGS);
    return Object.assign({}, DEFAULT_SETTINGS, saved || {});
  }

  async function saveSettings(settings) {
    const merged = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    await storageSet({ [STORAGE_KEYS.SETTINGS]: merged });
    return merged;
  }

  async function getApplications() {
    const saved = await storageGet(STORAGE_KEYS.APPLICATIONS);
    return Array.isArray(saved) ? saved : [];
  }

  async function saveApplications(apps) {
    const list = Array.isArray(apps) ? apps : [];
    await storageSet({ [STORAGE_KEYS.APPLICATIONS]: list });
    return list;
  }

  function createApplicationId() {
    return 'app_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  async function upsertApplication(entry) {
    const apps = await getApplications();
    const cleanUrl = (entry.url || '').split('#')[0];
    const existingIndex = apps.findIndex(
      (a) => (entry.id && a.id === entry.id) || (cleanUrl && (a.url || '').split('#')[0] === cleanUrl)
    );

    const now = new Date().toISOString();
    if (existingIndex >= 0) {
      apps[existingIndex] = Object.assign({}, apps[existingIndex], entry, {
        updatedAt: now
      });
    } else {
      apps.unshift(
        Object.assign(
          {
            id: createApplicationId(),
            title: 'Untitled Role',
            company: 'Unknown Company',
            location: '',
            ats: 'Company Site',
            url: cleanUrl,
            status: 'Saved',
            notes: '',
            appliedAt: now,
            updatedAt: now
          },
          entry,
          { url: cleanUrl }
        )
      );
    }

    await saveApplications(apps);
    return existingIndex >= 0 ? apps[existingIndex] : apps[0];
  }

  async function deleteApplication(id) {
    const apps = await getApplications();
    const next = apps.filter((a) => a.id !== id);
    await saveApplications(next);
    return next;
  }

  // Scout Queue (LinkedIn scouted jobs)
  async function getScoutQueue() {
    const saved = await storageGet(STORAGE_KEYS.SCOUT_QUEUE);
    return Array.isArray(saved) ? saved : [];
  }

  async function saveScoutQueue(items) {
    const list = Array.isArray(items) ? items : [];
    await storageSet({ [STORAGE_KEYS.SCOUT_QUEUE]: list });
    return list;
  }

  async function upsertScoutJobs(newJobs) {
    const existing = await getScoutQueue();
    const byKey = new Map();
    for (const item of existing) {
      const k = item.jobId || (item.url || '').split('?')[0];
      if (k) byKey.set(k, item);
    }

    const now = new Date().toISOString();
    let addedCount = 0;
    for (const job of newJobs || []) {
      const cleanUrl = (job.url || '').split('#')[0];
      const key = job.jobId || cleanUrl.split('?')[0];
      if (!key) continue;
      if (byKey.has(key)) {
        const prev = byKey.get(key);
        byKey.set(key, Object.assign({}, prev, job, {
          status: prev.status || 'Queued',
          updatedAt: now
        }));
      } else {
        addedCount++;
        byKey.set(key, Object.assign({
          id: 'scout_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          jobId: job.jobId || '',
          title: job.title || 'Untitled Role',
          company: job.company || 'Unknown Company',
          location: job.location || '',
          url: cleanUrl,
          isEasyApply: Boolean(job.isEasyApply),
          matchScore: typeof job.matchScore === 'number' ? job.matchScore : null,
          status: 'Queued', // 'Queued' | 'Opened' | 'Applied' | 'Skipped'
          source: job.source || 'LinkedIn',
          scoutedAt: now,
          updatedAt: now
        }, job, { url: cleanUrl }));
      }
    }

    const merged = Array.from(byKey.values());
    await saveScoutQueue(merged);
    return { items: merged, addedCount };
  }

  async function updateScoutJob(id, patch) {
    const queue = await getScoutQueue();
    const next = queue.map((item) =>
      item.id === id ? Object.assign({}, item, patch, { updatedAt: new Date().toISOString() }) : item
    );
    await saveScoutQueue(next);
    return next;
  }

  async function removeScoutJob(id) {
    const queue = await getScoutQueue();
    const next = queue.filter((item) => item.id !== id);
    await saveScoutQueue(next);
    return next;
  }

  async function clearScoutQueue() {
    await saveScoutQueue([]);
    return [];
  }

  async function getScoutPrefs() {
    const saved = await storageGet(STORAGE_KEYS.SCOUT_PREFS);
    return Object.assign({}, DEFAULT_SCOUT_PREFS, saved || {});
  }

  async function saveScoutPrefs(prefs) {
    const merged = Object.assign({}, DEFAULT_SCOUT_PREFS, prefs || {});
    await storageSet({ [STORAGE_KEYS.SCOUT_PREFS]: merged });
    return merged;
  }

  // Portal Account Directory (METADATA ONLY — NEVER stores passwords)
  async function getPortalAccounts() {
    const saved = await storageGet(STORAGE_KEYS.PORTAL_ACCOUNTS);
    return Array.isArray(saved) ? saved : [];
  }

  async function recordPortalAccount(entry) {
    if (!entry || !entry.domain) return [];
    const domain = String(entry.domain).toLowerCase().trim();
    const accounts = await getPortalAccounts();
    const idx = accounts.findIndex((a) => a.domain === domain);
    const now = new Date().toISOString();
    // Explicitly whitelist safe metadata fields — never persist password values!
    const safeRecord = {
      domain,
      email: entry.email ? String(entry.email).trim() : '',
      ats: entry.ats ? String(entry.ats).trim() : 'Company Site',
      note: entry.note ? String(entry.note).trim() : 'Save password in Chrome Password Manager',
      createdAt: idx >= 0 ? accounts[idx].createdAt : now,
      updatedAt: now
    };
    if (idx >= 0) {
      accounts[idx] = Object.assign({}, accounts[idx], safeRecord);
    } else {
      accounts.unshift(safeRecord);
    }
    await storageSet({ [STORAGE_KEYS.PORTAL_ACCOUNTS]: accounts });
    return accounts;
  }

  async function deletePortalAccount(domain) {
    const target = String(domain || '').toLowerCase().trim();
    const accounts = await getPortalAccounts();
    const next = accounts.filter((a) => a.domain !== target);
    await storageSet({ [STORAGE_KEYS.PORTAL_ACCOUNTS]: next });
    return next;
  }

  async function getActiveJd() {
    const saved = await storageGet(STORAGE_KEYS.ACTIVE_JD);
    return saved && typeof saved === 'object' ? saved : null;
  }

  async function saveActiveJd(entry) {
    if (!entry) {
      await storageSet({ [STORAGE_KEYS.ACTIVE_JD]: null });
      return null;
    }
    const clean = {
      title: String(entry.title || '').trim(),
      company: String(entry.company || '').trim(),
      location: String(entry.location || '').trim(),
      url: String(entry.url || '').trim(),
      ats: String(entry.ats || '').trim(),
      description: String(entry.description || '').trim().slice(0, 12000),
      updatedAt: new Date().toISOString()
    };
    await storageSet({ [STORAGE_KEYS.ACTIVE_JD]: clean });
    return clean;
  }

  async function clearAllData() {
    await new Promise((resolve) => getArea().clear(resolve));
  }

  function escapeCsvCell(value) {
    const str = value == null ? '' : String(value);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function applicationsToCsv(apps) {
    const headers = ['Title', 'Company', 'Location', 'Status', 'ATS', 'Applied Date', 'URL', 'Notes'];
    const rows = [headers.join(',')];
    for (const app of apps || []) {
      const dateStr = app.appliedAt ? String(app.appliedAt).slice(0, 10) : '';
      rows.push(
        [
          app.title,
          app.company,
          app.location,
          app.status,
          app.ats,
          dateStr,
          app.url,
          app.notes
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return rows.join('\r\n');
  }

  const api = {
    getProfile,
    saveProfile,
    getSettings,
    saveSettings,
    getApplications,
    saveApplications,
    upsertApplication,
    deleteApplication,
    getScoutQueue,
    saveScoutQueue,
    upsertScoutJobs,
    updateScoutJob,
    removeScoutJob,
    clearScoutQueue,
    getScoutPrefs,
    saveScoutPrefs,
    getPortalAccounts,
    recordPortalAccount,
    deletePortalAccount,
    getActiveJd,
    saveActiveJd,
    clearAllData,
    applicationsToCsv
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.ApplyPilotStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
