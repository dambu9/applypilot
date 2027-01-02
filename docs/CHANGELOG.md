# Changelog

All notable changes to **ApplyPilot** are documented here.

## [1.4.0] - 2027-01-02

### Added
- **Smart Apply & Persistent Job Description (`Apply` tab)**: Added an editable **Target Job Description** box (`Capture Tab`, `Analyze`, `Clear`) persisted in `applypilot_active_jd` so the JD follows you when jumping from LinkedIn/Indeed/Naukri to an external **Apply** portal (Workday, SuccessFactors, Taleo, Greenhouse, Lever).
- **Deep JD Keyword Analyzer (`analyzeJobDescription`)**: Separates **Required / Must-Have** vs **Preferred / Nice-to-Have** sections, extracts versioned tech (`Java 21`) & uppercase acronyms (`REST`, `AWS`, `SLO`, `ETL`), detects experience & leadership signals (`9+ years`, `Mentoring`, `Architecture`, `People Management`), computes a weighted match score (required weighted 2×), and shows actionable ATS tips.
- **One-Click `Build JD Resume & Prepare Apply`**: Saves the active JD, builds a tailored resume matched strictly to the JD (AI or offline fallback without fabricating missing skills), attaches it as your active autofill file, and logs the job in Tracker.

## [1.3.1] - 2026-12-30

### Changed
- Updated all default AI provider model IDs to current active releases:
  - OpenAI: `gpt-4o-mini` → `gpt-6-luna`
  - Anthropic Claude: `claude-3-5-sonnet-latest` → `claude-sonnet-5-6`
  - Groq: `llama-3.3-70b-versatile` → `openai/gpt-oss-120b`
  - OpenRouter: `google/gemini-2.0-flash-001` → `google/gemini-3.8-flash`
  - Ollama: `llama3.2` → `llama3.3`
  - Custom OpenAI-Compatible: `gpt-4o-mini` → `gpt-6-luna`
  - Google Gemini: `gemini-3.8-flash` (auto-migrates `gemini-2.0-flash` / `gemini-2.5-flash` / `gemini-1.5-flash`)
- Added `DEPRECATED_MODEL_MIGRATIONS` in `shared/defaults.js` so previously saved deprecated model overrides automatically upgrade to the active default.

## [1.3.0] - 2026-12-30

### Added
- **Multi-Portal Job Scout (9 Portals + Any Career Site)**: Expanded scouting beyond LinkedIn to support **Indeed (US/India)**, **Naukri**, **Glassdoor (US/India)**, **Wellfound**, **Foundit**, **Instahyre**, **Dice**, and **ZipRecruiter**, plus a generic career-site link fallback.
- **Portal Search Hub**: Added a **Job Portal** selector, dynamic **Open `<Portal>`** button, **Top 3** multi-tab launcher (LinkedIn + Indeed + Naukri for India locations, or LinkedIn + Indeed + Glassdoor otherwise), and portal source filter pills in the Scout Queue.
- **Exact Source Attribution**: Scout queue cards display the portal source and save the real portal name into the Application Tracker.

## [1.2.0] - 2026-12-30

### Added
- **Chrome Web Store Readiness**:
  - Added `PRIVACY_POLICY.md`, MIT `LICENSE`, `docs/STORE_LISTING.md`, and `scripts/package.ps1` (outputs clean Store zip to `dist/applypilot-v1.2.0.zip`).
  - Added **1280×800** Store screenshots and **440×280** small promo tile (24-bit RGB, no alpha) under `docs/store-assets/`.
  - Added `docs/USER_GUIDE.md` with embedded screenshots of every tab and workflow.
- **UX Polish**:
  - Added a 3-step **First-Run Onboarding Card** on the **Apply** tab when the profile is empty.
  - Added a **Local Storage Usage Meter** (`getBytesInUse` vs. 10 MB quota) inside **Settings → Privacy & Data**.
  - Added graceful handling for `"Extension context invalidated"` after extension reloads with a clear reload-tab toast.

### Changed
- Tightened `manifest.json` permissions: removed unused `tabs` permission (eliminates *"Read your browsing history"* warning), scoped `content_scripts.matches` and `host_permissions` to supported job boards/ATS hosts + AI API endpoints, and moved Ollama/custom HTTPS endpoints to `optional_host_permissions`.
- Bumped `manifest.json` version to `1.2.0` and sharpened the Store description (129 chars).
- Removed local machine path references from `README.md` and replaced personal sample text in `tests/run-tests.html`.

## [1.1.0] - 2026-12-27

### Added
- **Multi-Provider AI Hub**: Added **7 AI providers** (`Gemini`, `Anthropic Claude`, `OpenAI`, `Groq`, `OpenRouter`, `Ollama` local/offline, and `Custom OpenAI-Compatible`) with per-provider saved API keys, model overrides, base URLs, dynamic UI labels, and optional **Fallback Provider** auto-retry.
- **Resume Tailor (Offline + AI)**: Added Master Resume Text storage, `.txt`/`.md` import, offline skill-reordering tailor (never fabricates skills), AI tailoring with change notes and gap chips, copy, `.md` download, **Use File**, and MV3-safe **Print / Save as PDF** preview.
- **Resume-to-Profile Import**: Added automatic and one-click extraction of First Name, Last Name, Email, Phone, Links, Skills, Education, and Summary from `.txt`/`.md`, `.docx` (ZIP Central Directory + `DecompressionStream`), and `.pdf` (via Gemini or Claude multimodal support).
- **Workday Account & Multi-Step Flow**: Added dedicated support for Workday (`myworkdayjobs.com`), including live Nationwide Workday selectors (`signInContent`, `signInFormo`, `#authViewTitle`, `noCaptchaWrapper [data-automation-id="click_filter"]`), apply-entry actions, consent highlighting, verify-email detection, custom `"Select One"` dropdown warnings, and Workday-safe password generation.
- **Safe Multi-Step Auto-Advance**: Added **Fill & Next →** button and opt-in **Auto-Advance Intermediate Steps** setting with strict blocker checks (required fields, Workday dropdowns, consent boxes, CAPTCHAs, and never clicking final Submit / Create Account).
- **SAP SuccessFactors & Oracle Taleo Support**: Added ATS detection, classic `fbclc_*` field rules, `#dataPrivacyId` consent highlighting, `login.jsf` wall detection, and Taleo `New User` registration link targeting.
- **LinkedIn Scout & Public View Fixes**: Added signed-out public card selectors (`ul.jobs-search__results-list`, `.base-search-card`, `data-entity-urn`), slugged job ID parsing, strict single/multi-location filtering with city aliases, `"Remote"` → `f_WT=2` extraction, and `%20` URL encoding.
- **Documentation**: Rewrote `README.md` with an 11-section step-by-step guide, added an in-extension **Quick Guide** card in Settings, added `docs/ARCHITECTURE.md`, and added `demo/sample-workday-signup.html`.

### Changed
- Updated default Google Gemini model to `gemini-3.8-flash` (with automatic migration from `gemini-2.0-flash` and `models/` prefix stripping).
- Expanded browser unit test suite in `tests/run-tests.html` to **39 passing tests**.

## [1.0.0] - 2026-12-19

### Added
- Initial Manifest V3 Chrome Extension with Profile & Resume Vault, smart autofill engine (Shadow DOM + React/Vue/Angular safe + Undo), job detection & keyword match bar, Cover Letter & Quick Answer helper, Application Tracker with CSV export, LinkedIn Easy Apply modal helper, Popup + Side Panel UI, keyboard shortcuts (`Alt+Shift+F`, `Alt+Shift+S`), and generated extension icons.
