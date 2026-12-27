# ApplyPilot Architecture

ApplyPilot is a **zero-build, zero-backend Chrome Extension (Manifest V3)** designed to run completely locally inside the browser.

## Component Overview

```
┌─────────────────────────────────────────────────────────────┐
│  Popup / Side Panel UI  (ui/popup.html, sidepanel.html)     │
│  Controller: ui/ui.js   Styles: ui/ui.css                   │
└──────────────┬───────────────────────────┬──────────────────┘
               │ chrome.tabs.sendMessage   │ chrome.runtime.sendMessage
               ▼                           ▼
┌──────────────────────────────┐  ┌────────────────────────────────────┐
│  Content Script              │  │  Background Service Worker         │
│  content/content.js + .css   │  │  background/service-worker.js      │
│  - Job & JSON-LD extractor   │  │  - Context menus & commands        │
│  - Shadow DOM autofill       │  │  - Multi-provider AI proxy         │
│  - LinkedIn Scout & EasyApp  │  │    (Gemini, Claude, OpenAI, Groq,  │
│  - Workday / SF / Taleo auth │  │     OpenRouter, Ollama, Custom)    │
│  - Safe auto-advance guard   │  │  - Automatic fallback provider     │
└──────────────┬───────────────┘  └──────────────────┬─────────────────┘
               │                                     │
               ▼                                     ▼
┌──────────────────────────────────────────────────────────────────────┐
│  Shared UMD Modules (browser global + Node/test compatible)          │
│  - shared/defaults.js       (schema, ATS list, AI_PROVIDERS hub)     │
│  - shared/field-matcher.js  (field/option rules, tailor, parser)     │
│  - shared/account-helper.js (LinkedIn URL/filter, Workday, password) │
│  - shared/storage.js        (chrome.storage.local CRUD + CSV export) │
└──────────────────────────────────────────────────────────────────────┘
```

## Storage Keys (`chrome.storage.local`)

| Key | Purpose | Sensitive Data? |
| :--- | :--- | :--- |
| `applypilot_profile` | Contact info, links, work prefs, resume file data URL, `resumeText` | Local only |
| `applypilot_settings` | Autofill behavior, `aiProvider`, `aiFallbackProvider`, `aiKeys`, `aiModels`, `aiBaseUrls` | Local only |
| `applypilot_applications` | Job tracker entries (`Saved`, `Applied`, `Interview`, `Offer`, `Rejected`) | Local only |
| `applypilot_scout_queue` | LinkedIn scouted jobs ranked by match `%` | Local only |
| `applypilot_scout_prefs` | Saved search keywords, location(s), exclusions, filters | Local only |
| `applypilot_portal_accounts` | Domain + email metadata of portals where you created an account | **Never stores passwords** |

## Message Protocol

| Message Type | Direction | Purpose |
| :--- | :--- | :--- |
| `APPLYPILOT_PING` | UI / SW → Content | Check if content script is injected |
| `APPLYPILOT_EXTRACT_JOB` | UI / SW → Content | Extract job metadata, Easy Apply, Workday & auth state |
| `APPLYPILOT_AUTOFILL` | UI / SW → Content | Run scoped autofill (`advanceAfterFill` opt-in) |
| `APPLYPILOT_UNDO` | UI → Content | Restore previous field values from last fill |
| `APPLYPILOT_INSERT_TEXT` | UI → Content | Insert cover letter / answer into focused field |
| `APPLYPILOT_SCOUT_LINKEDIN` | UI → Content | Scan visible signed-in or public LinkedIn job cards |
| `APPLYPILOT_WORKDAY_ACTION` | UI → Content | Trigger Workday Apply / Autofill w/ Resume / Apply Manually |
| `APPLYPILOT_SWITCH_SIGNUP` | UI → Content | Click Create Account / New User link on sign-in wall |
| `APPLYPILOT_PREFILL_SIGNUP` | UI → Content | Fill signup email/name/phone/country + ephemeral password |
| `APPLYPILOT_AI_GENERATE` | UI → SW | `cover-letter`, `question`, `tailor-resume`, or `parse-resume` |
| `APPLYPILOT_AI_TEST` | UI → SW | Test active AI provider connectivity |
| `APPLYPILOT_REFRESH_SETTINGS` | UI → Content | Re-sync floating pill visibility |

## Security & Safety Guarantees

1. **No password persistence:** Generated passwords exist strictly in popup/side-panel memory (`state.ephemeralPassword`) for copy-to-Chrome-Password-Manager.
2. **Sensitive field blocking:** Normal autofill blocks `password`, `otp`, `captcha`, `recaptcha`, `hcaptcha`, `turnstile`, `ssn`, `credit card`, `cvv`, and `search` inputs.
3. **Human-in-the-loop:** Final `Submit`, `Submit application`, `Create Account`, and legal consent checkboxes are never auto-clicked or silently ticked.
4. **Auto-advance guardrails:** Intermediate `Next` / `Save and Continue` auto-advance pauses immediately if any required input is empty, any Workday custom dropdown is still `"Select One"`, any consent box is unchecked, or a CAPTCHA is present.
5. **Anti-XSS & MV3 CSP safety:** UI lists use DOM `.textContent`/`.value` (no untrusted `innerHTML`), and printable resume HTML escapes all user/AI strings with zero inline JS.

## Extending ApplyPilot

- **Add a new ATS host:** Append an entry to `ATS_PATTERNS` in `shared/defaults.js`.
- **Add a field matching rule:** Add a weighted rule with negative guards to `FIELD_RULES` in `shared/field-matcher.js`.
- **Add an OpenAI-compatible AI provider:** Add one entry to `AI_PROVIDERS` in `shared/defaults.js`, add `<option>` tags to `ui/popup.html` and `ui/sidepanel.html`, and the service worker + UI pick it up automatically.

## Local Testing

- **Unit tests:** Open `tests/run-tests.html` in Chrome (39 automated tests covering matching, synonyms, ATS detection, LinkedIn URL/location filtering, Workday stage classification, password rules, resume parser, resume tailor, and AI provider resolution).
- **Demo pages:** Enable **Allow access to file URLs** on ApplyPilot in `chrome://extensions/`, then open:
  - `demo/sample-job-form.html`
  - `demo/sample-workday-signup.html`
