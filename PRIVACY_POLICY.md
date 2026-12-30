# Privacy Policy — ApplyPilot Chrome Extension

**Effective Date:** December 30, 2026  
**Extension Name:** ApplyPilot - Job Application Copilot  
**Repository:** https://github.com/dambu9/applypilot

## 1. Overview

ApplyPilot is a **local-first, privacy-first** Chrome extension. ApplyPilot does **not** operate any backend servers, does **not** require account registration, does **not** collect analytics or telemetry, and does **not** sell or share your personal information with third parties.

## 2. Data Stored Locally in Your Browser

All user data you choose to enter or import is stored strictly inside your browser using `chrome.storage.local`:

- **Candidate Profile:** Name, contact details, address, links (LinkedIn, GitHub, Portfolio), work preferences, education, skills, summary, reusable answers, and cover letter template.
- **Resume Files:** Uploaded resume file (PDF/DOCX/TXT/MD, max 3.5 MB) and optional plain-text/Markdown Master Resume Text.
- **Application Tracker & Scout Queue:** Saved/applied job URLs, titles, companies, locations, statuses, and notes.
- **Portal Account Directory (Metadata Only):** Domain name, email used, and ATS name for career portals where you created an account.
- **Settings & Optional AI Configuration:** Extension preferences and any API key/base URL you explicitly enter for third-party AI providers.

### Passwords Are Never Stored
When you use the **Create Account** helper, ApplyPilot generates strong passwords strictly in temporary in-memory UI state so you can copy them into your browser's password manager. ApplyPilot **never** saves passwords to `chrome.storage.local` or anywhere else.

## 3. Data Shared With External Services (Opt-In Only)

ApplyPilot sends data off your device **only** when you explicitly configure and trigger an optional AI feature (**Resume Tailor**, **AI Draft**, **Test Connection**, or **AI PDF/Text Resume Import**):

- Data is sent **directly from your browser** to the AI provider you selected (**Google Gemini**, **Anthropic Claude**, **OpenAI**, **Groq**, **OpenRouter**, local **Ollama**, or your **Custom OpenAI-Compatible** endpoint) using your own API key.
- Each provider handles data under its own privacy policy and terms of service.
- If **Enable AI Drafting** is turned OFF, ApplyPilot makes **zero** external network requests.

## 4. Permissions Usage

- **`activeTab` & `scripting`:** Used when you click ApplyPilot, right-click a page, or press a keyboard shortcut to autofill or scan a job posting on the active tab (including company career pages outside the default ATS list).
- **`storage`:** Saves your profile, resume, settings, tracker, scout queue, and portal metadata locally in `chrome.storage.local`.
- **`contextMenus`:** Adds right-click quick actions for autofill, saving jobs, and opening the Side Panel.
- **`sidePanel`:** Lets you pin ApplyPilot beside long multi-step job applications.
- **`host_permissions` (major job boards & AI APIs):** Automatically activates ApplyPilot's floating button and Easy Apply / Workday / SuccessFactors / Taleo helpers on supported job portals, and permits direct requests to configured AI provider APIs.
- **`optional_host_permissions`:** Requested only if you configure local **Ollama** or a **Custom OpenAI-Compatible** endpoint.

## 5. User Control & Data Deletion

- You can **export** your profile as JSON and your tracker as CSV at any time.
- You can **delete all stored data** at any time via **ApplyPilot → Settings → Privacy & Data → Clear All Local Data**, or by uninstalling the extension.

## 6. Changes & Contact

Updates to this policy will be published in this repository. For questions or issues, please open an issue at https://github.com/dambu9/applypilot/issues.
