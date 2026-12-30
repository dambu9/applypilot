# Chrome Web Store Listing Draft

Use these copy-paste fields when submitting **ApplyPilot** in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## Listing Details

- **Name:** `ApplyPilot - Job Application Copilot`
- **Category:** `Productivity` (or `Workflow & Planning`)
- **Language:** `English`
- **Privacy Policy URL:** `https://github.com/dambu9/applypilot/blob/main/PRIVACY_POLICY.md`
- **Homepage URL:** `https://github.com/dambu9/applypilot`
- **Support URL:** `https://github.com/dambu9/applypilot/issues`

### Short Description (129 / 132 chars)
```
Autofill job applications on LinkedIn, Workday & major ATS portals. Includes scouting, resume tailoring, tracker & signup helper.
```

### Detailed Description
```
ApplyPilot is a privacy-first job application copilot that runs 100% locally in your browser — no account, no subscription, and no backend server.

KEY FEATURES
• Smart One-Click Autofill (Alt+Shift+F) — Fills personal details, links (LinkedIn, GitHub, Portfolio), location, work preferences, authorization, education, and resume uploads across Greenhouse, Lever, Workday, SAP SuccessFactors, Oracle Taleo, Ashby, SmartRecruiters, LinkedIn Easy Apply, Indeed, and company career sites.
• Resume-to-Profile Import — Import First Name, Last Name, Email, Phone, Links, Skills, Education, and Summary directly from your resume (.txt/.md/.docx offline, or .pdf via Gemini / Claude).
• LinkedIn Job Scout — Build filtered LinkedIn searches (supporting single/multi-city location filtering, Remote, Experience Level, and Exclude Keywords), scan visible cards (signed-in or public view), and work through a ranked Apply Queue.
• Portal Account Creation Helper — Detects Sign-In and Create Account screens on Workday, SAP SuccessFactors, Oracle Taleo, and external portals. Generates strong, ATS-safe passwords strictly in memory (never saved — copy directly into Chrome Password Manager) and remembers which domains you've registered on (metadata only).
• Safe Multi-Step Flow — Use "Fill & Next →" (or opt-in Auto-Advance) on intermediate Next / Save & Continue steps. Always pauses on missing required fields, unchecked consent boxes, CAPTCHAs, and final Submit / Create Account buttons.
• Resume Tailor & Cover Letter Helper — Compare job keywords against your profile, tailor your resume offline or with AI (with honest gap reporting and ATS-friendly Print/PDF export), and insert tailored cover letters into any focused text box.
• Multi-Provider AI Hub (Optional, BYO Key) — Supports Google Gemini, Anthropic Claude, OpenAI, Groq, OpenRouter, local Ollama, and Custom OpenAI-compatible endpoints with per-provider saved keys and optional fallback retry.
• Built-In Application Tracker (Alt+Shift+S) — Track Saved, Applied, Interview, Offer, and Rejected jobs with search, filters, inline notes, and CSV export.

PRIVACY & SAFETY
• Zero tracking, zero telemetry, zero backend servers.
• All profile data, resumes, tracker entries, and optional API keys remain strictly inside chrome.storage.local.
• Passwords are never persisted. Sensitive fields (passwords, OTPs, CAPTCHAs, SSNs, credit cards) are blocked during standard autofill.
• Never auto-submits final applications or silently checks legal consent boxes.
```

---

## Single Purpose Statement
```
Helps job seekers scout, tailor resumes for, autofill, and track job applications across job boards and ATS career portals while keeping all data local in the browser.
```

## Permission Justifications (for Review Tab)
- **`activeTab`:** Injects and runs the autofill/extraction script on the active tab when the user clicks the extension icon, uses the context menu, or presses a keyboard shortcut (so company career sites outside the default ATS list work too).
- **`scripting`:** Injects ApplyPilot's local content script and CSS into the active tab when invoked on a company career site.
- **`storage`:** Stores the user's profile, uploaded resume, settings, application tracker, scout queue, and portal metadata (never passwords) strictly locally via `chrome.storage.local`.
- **`contextMenus`:** Provides right-click quick actions for autofilling forms, saving jobs to the tracker, and opening the Side Panel.
- **`sidePanel`:** Displays ApplyPilot in Chrome's Side Panel alongside multi-step job applications.
- **`host_permissions` (major ATS/job boards):** Enables ApplyPilot's optional floating fill button and Easy Apply / Workday / SuccessFactors / Taleo helpers on supported job portals, plus direct requests to user-configured AI provider APIs when opted in.
- **`optional_host_permissions`:** Requested only when a user configures local Ollama (`localhost`/`127.0.0.1`) or a custom OpenAI-compatible HTTPS endpoint.

## Assets to Upload
- **Store icon:** `icons/icon128.png` (`128×128`)
- **Small promo tile:** `docs/store-assets/promo-tile-440x280.png` (`440×280`, 24-bit RGB, no alpha)
- **Screenshots:**
  - `docs/store-assets/store-screenshot-1-1280x800.png` (`1280×800`, 24-bit RGB, no alpha)
  - `docs/store-assets/store-screenshot-2-1280x800.png` (`1280×800`, 24-bit RGB, no alpha)
- **Package zip:** Generated by `scripts/package.ps1` → `dist/applypilot-v1.2.0.zip`
