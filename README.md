# ApplyPilot — Job Application Copilot (Chrome Extension MV3)

ApplyPilot is a privacy-first **Manifest V3 Chrome Extension** with zero build step and zero backend server. Everything—your profile, resume, scout queue, application tracker, portal directory, and optional API key—lives strictly inside your browser's `chrome.storage.local`.

---

## Screenshots

> Full illustrated walkthrough: **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)**

| Apply & Workday Account Helper | LinkedIn Job Scout | Resume Tailor |
| :---: | :---: | :---: |
| ![Apply Tab](docs/screenshots/01-apply-tab.png) | ![Scout Tab](docs/screenshots/02-scout-tab.png) | ![Resume Tailor](docs/screenshots/06-resume-tailor.png) |

| Application Tracker | Profile & Resume Import | Multi-Provider AI Settings |
| :---: | :---: | :---: |
| ![Tracker Tab](docs/screenshots/03-tracker-tab.png) | ![Profile Tab](docs/screenshots/04-profile-tab.png) | ![Settings Tab](docs/screenshots/05-settings-tab.png) |

---

## Table of Contents
1. [Installation (Load Unpacked in Chrome)](#1-installation-load-unpacked-in-chrome)
2. [Step 1 — Set Up Your Profile & Import from Resume](#2-step-1--set-up-your-profile--import-from-resume)
3. [Step 2 — Optional: Connect Google Gemini (PDF Parsing, Resume Tailor & AI Drafts)](#3-step-2--optional-connect-google-gemini)
4. [Step 3 — Scout Jobs on LinkedIn (`Scout` tab)](#4-step-3--scout-jobs-on-linkedin-scout-tab)
5. [Step 4 — Apply on LinkedIn Easy Apply](#5-step-4--apply-on-linkedin-easy-apply)
6. [Step 5 — Apply & Create Accounts on Workday, SAP SuccessFactors & Oracle Taleo](#6-step-5--apply--create-accounts-on-workday-sap-successfactors--oracle-taleo)
7. [Step 6 — Tailor Your Resume & Cover Letter](#7-step-6--tailor-your-resume--cover-letter)
8. [Step 7 — Track Every Application (`Track` tab)](#8-step-7--track-every-application-track-tab)
9. [Keyboard Shortcuts & Side Panel](#9-keyboard-shortcuts--side-panel)
10. [Supported Platforms & Local Demo Pages](#10-supported-platforms--local-demo-pages)
11. [Privacy, Safety & Troubleshooting](#11-privacy-safety--troubleshooting)

---

## 1. Installation (Load Unpacked in Chrome)

1. Open Chrome and navigate to `chrome://extensions/`.
2. Turn **ON** **Developer mode** (toggle in the top-right corner).
3. Click **Load unpacked**.
4. Select the cloned repository folder (`applypilot/`, the folder containing `manifest.json`).
5. Click the puzzle-piece icon in Chrome's toolbar and **pin ApplyPilot**.
6. *(Optional — to test local demo HTML files)* Click **Details** on the ApplyPilot card and enable **Allow access to file URLs**.
7. **After any code update:** Go back to `chrome://extensions/` and click the **↻ Reload** icon on ApplyPilot, then refresh any open job tabs.

---

## 2. Step 1 — Set Up Your Profile & Import from Resume

1. Open **ApplyPilot → Profile**.
2. Expand **Resume File & Master Text** and upload your resume (`.pdf`, `.docx`, `.txt`, or `.md`, max **3.5 MB**):
   - **`.txt` / `.md`:** Parsed immediately offline to fill blank **First Name, Last Name, Email, Phone, LinkedIn, GitHub, Portfolio, Skills, Degree, GPA, and Summary**.
   - **`.docx`:** Extracted directly in Chrome (supports Microsoft Word, LibreOffice, and Google Docs exports) and fills blank profile fields offline.
   - **`.pdf`:** If **Google Gemini** is enabled in **Settings** (see Step 2), Gemini reads the PDF directly and populates all structured fields + clean Markdown **Master Resume Text**.
3. You can also paste your resume into **Master Resume Text** and click **Import from Resume** (top of **Personal Details**) or **Auto-Fill Profile from Resume**.
   > Existing fields you've already typed are **never overwritten** — clear a field first if you want to re-import it.
4. Review and fill any remaining preferences (Work Authorization, Need Sponsorship, Desired Salary, Notice Period, Willing to Relocate).
5. Click **Save Profile** in the sticky bottom bar.
6. *(Optional)* Use **Export JSON** / **Import** to back up your profile locally.
7. *(Optional)* Expand **Optional EEO Self-ID** if you want diversity fields filled; it is **OFF by default**.

---

## 3. Step 2 — Optional: Connect AI Providers (Multi-Provider Hub)

ApplyPilot supports **7 AI providers** for **Resume Tailoring**, **Cover Letters / Screening Answers**, and **Resume Parsing** — each with its own saved key/model in `chrome.storage.local` plus an optional **Fallback Provider** if your primary hits a `429` quota or `404` error:

| Provider | Default Model | Direct PDF Parsing | API Key |
| :--- | :--- | :---: | :--- |
| **Google Gemini** | `gemini-3.8-flash` | Yes | `aistudio.google.com` |
| **Anthropic Claude** | `claude-sonnet-5-6` | Yes | `console.anthropic.com` |
| **OpenAI** | `gpt-6-luna` | Text only | `platform.openai.com` |
| **Groq** *(fast free tier)* | `openai/gpt-oss-120b` | Text only | `console.groq.com` |
| **OpenRouter** *(100+ models)* | `google/gemini-3.8-flash` | Text only | `openrouter.ai/keys` |
| **Ollama** *(local / free / offline)* | `llama3.3` | Text only | None (`http://localhost:11434`) |
| **Custom OpenAI-Compatible** | `gpt-6-luna` | Text only | Optional (LM Studio, DeepSeek, Mistral, vLLM, etc.) |

1. Open **ApplyPilot → Settings → Optional AI Drafting**.
2. Toggle **ON** **Enable AI Drafting**.
3. Pick your **Provider** (keys and model overrides are remembered **separately** per provider).
4. Enter your **API Key** (or **Base URL** for Ollama / Custom) and optional **Model Override**.
5. *(Optional)* Choose a **Fallback Provider** to auto-retry if the primary hits rate limits or errors.
6. Click **Save Settings** → **Test Connection**.

> All keys stay strictly inside `chrome.storage.local` and are only sent directly to the provider you chose when you trigger an AI action.

---

## 4. Step 3 — Scout Jobs Across 9+ Portals (`Scout` tab)

1. Open **ApplyPilot → Scout**.
2. Pick a **Job Portal** (**LinkedIn**, **Indeed US/India**, **Naukri**, **Glassdoor US/India**, **Wellfound**, **Foundit**, **Instahyre**, **Dice**, or **ZipRecruiter**).
3. Enter your search criteria:
   - **Role / Keywords:** e.g., `Principal Engineer Java`
   - **Location:**
     - Single city: `Hyderabad` or `Hyderabad, India`
     - Multiple cities (comma/pipe/`or` separated): `Hyderabad, Bengaluru` — sends the first city to the portal search URL and filters across **all listed cities** client-side (with aliases like `Bangalore` ↔ `Bengaluru`, `SF` ↔ `San Francisco`, `NYC` ↔ `New York`).
     - Include `Remote` (or check **Remote Only**) to activate each portal's remote filter.
   - **Exclude Keywords:** comma-separated terms to skip (e.g., `Intern, Sales, Junior`).
   - **Date Posted**, **Experience Level**, and **Easy / Quick Apply Only**.
4. Click **Open `<Portal>`** (or **Top 3** to launch LinkedIn + Indeed + Naukri/Glassdoor searches together).
5. Scroll the job list so cards load, then click **Scout This Page**:
   - Works on all 9 job portals (including signed-in & public LinkedIn views) **plus any generic company career site**!
   - Shows a toast breakdown of how many jobs matched vs. were filtered by **wrong location**, **non-remote**, or **excluded keyword**.
6. Filter your queue by portal pill, click **Open Next Queued Job**, or click **Track** / **Track All** (preserving the exact portal source name).

---

## 5. Step 4 — Apply on LinkedIn Easy Apply

1. Open a job on LinkedIn and click **Easy Apply** on the page.
2. Open **ApplyPilot → Apply** (tip: pin the **Side Panel** icon in the top-right header so it stays open beside LinkedIn!).
3. You'll see the **LinkedIn Easy Apply Open** card showing the current step (`Next Step` / `Review Step` / `Final Submit`), progress bar, and any remaining empty screening questions.
4. Click **Autofill Form** (fills only inside the Easy Apply modal — never touches LinkedIn's search bar!), **or** click **Fill & Next →** to fill and advance to the next step automatically when all required fields are complete.
5. On the **Final Submit** step, ApplyPilot always **stops** so you can review and click **Submit application** yourself.

---

## 6. Step 5 — Apply & Create Accounts on Workday, SAP SuccessFactors & Oracle Taleo

ApplyPilot supports external ATS portals — not just LinkedIn Easy Apply:

### Workday (`*.myworkdayjobs.com`)
1. On a Workday job page, ApplyPilot displays the **Workday Application Flow** card:
   - **Apply Entry:** Click **Start Apply**, **Autofill w/ Resume**, or **Apply Manually**.
   - **Sign In Gate:** If no account is recorded for that tenant (e.g., `nationwide.wd1.myworkdayjobs.com`), click **Switch to Create Account**.
   - **Create Account:** Click **Prefill Account Form** — if your Profile email is blank, ApplyPilot automatically pulls it from your saved resume first, fills **Email**, **Password**, and **Verify New Password** with a freshly generated Workday-safe strong password (16 chars, no `& < > "`), and highlights the **Create Account** button (and any consent checkbox if present).
   - Click **Copy** to save the password into **Chrome Password Manager** (ApplyPilot **never** stores passwords!).
   - Complete any checkbox/CAPTCHA, click **Create Account** yourself, then click **Mark Account Created** so ApplyPilot remembers that portal domain & email for next time.
   - **Verify Email:** If Workday shows a verification banner, click the link in your email inbox, then sign in.
   - **Multi-Step Application:** Click **Autofill Form** or **Fill & Next →** on each step. ApplyPilot lists any unanswered custom `"Select One"` dropdowns (`button[aria-haspopup="listbox"]`) so you know what to pick manually before clicking **Save and Continue**.

### SAP SuccessFactors (`*.successfactors.eu`, `*.successfactors.com`, `*.sapsf.*`, `portalcareer`)
- Recognized automatically as **SAP SuccessFactors**.
- Supports classic `fbclc_*` registration fields (`fbclc_userName`, `fbclc_emailConf`, `fbclc_fName`, `fbclc_lName`, `fbclc_phoneNumber`, `fbclc_country`, `fbclc_pwd`, `fbclc_pwdConf`, `fbclc_createAccountButton`) and highlights privacy consent checkboxes (`#dataPrivacyId`) without auto-accepting them.
- Handles `createAccountLink` switching and standard autofill across embedded frames.

### Oracle Taleo (`*.taleo.net`, `login.jsf`)
- Recognized automatically as **Taleo**.
- Detects `login.jsf` / `accessmanagement` sign-in walls, targets **New User** / registration links (`a[id*="NewUser"]`, `a[href*="registration"]`), prefills `login-name1` / `confirmEmail` / password fields, and highlights the Create/Register submit button.

---

## 7. Step 6 — Tailor Your Resume & Cover Letter

In **ApplyPilot → Apply** while viewing any job posting:

### Keyword Match
- Automatically compares the job description against your saved profile skills and shows green **matched** chips and amber **`+ missing`** chips.

### Smart Apply & Resume Tailor (JD-Driven)
1. On any job posting (or after clicking external **Apply** to Workday / SuccessFactors / Taleo / Greenhouse / Lever), your **Target Job Description** is auto-captured — or click **Capture Tab** / paste any JD directly. The JD persists across tabs so it stays with you during signup and multi-step forms.
2. Click **Analyze** to see **Required** vs **Preferred** keyword chips, weighted match `%` (required weighted 2×), experience cues, and leadership signals.
3. *(Optional)* Enter a focus note (e.g., `emphasize Java 21, microservices & leadership`).
4. Click **Build JD Resume & Prepare Apply** (or **Quick Tailor** offline / **AI Tailor** with your configured provider):
   - Prioritizes matched **required** keywords first, followed by **preferred** matches — never fabricating missing skills (missing items appear as `req:` / `pref:` / `gap:` chips).
   - Saves the tailored `.txt` resume as your active autofill attachment and tracks the job.
5. Export anytime:
   - **Copy** — copy clean text/Markdown
   - **Print / PDF** — opens a single-column ATS-friendly preview (press **Ctrl+P / Cmd+P** → **Save as PDF**)
   - **`.md`** — download Markdown file
   - **Use File** — saves the tailored `.txt` resume as your active autofill attachment

### Cover Letter & Quick Answer
- Click **Template** for an instant offline draft using `{{role}}`, `{{company}}`, `{{topSkills}}`, `{{experience}}`, and `{{fullName}}`.
- Click **AI Draft** (optionally pasting a screening question into the input box) to draft with Gemini/OpenAI.
- Click **Copy Text** or click inside a textarea on the page and hit **Insert in Focused Field**.

---

## 8. Step 7 — Track Every Application (`Track` tab)

- Click **Save to Tracker** or **Mark Applied** on the **Apply** tab (or press `Alt+Shift+S`).
- Manage statuses: `Saved`, `Applied`, `Interview`, `Offer`, `Rejected`.
- Search by role/company/location, filter by status pill, add inline notes, add manual entries with **+ Add**, and export everything with **CSV**.

---

## 9. Keyboard Shortcuts & Side Panel

- **`Alt+Shift+F`** — Autofill the current form
- **`Alt+Shift+S`** — Save the current job posting to Tracker
- Right-click any page → **ApplyPilot** context menu (**Autofill this form**, **Save job to tracker**, **Open Side Panel**)
- Click the **Side Panel** icon in the popup header to keep ApplyPilot pinned alongside long multi-step forms.
- Customize shortcuts at `chrome://extensions/shortcuts`.

---

## 10. Supported Platforms & Local Demo Pages

- **ATS & Job Boards:** Workday, SAP SuccessFactors, Oracle Taleo, LinkedIn, Indeed, Greenhouse, Lever, Ashby, SmartRecruiters, BambooHR, Breezy HR, iCIMS, Jobvite, Wellfound, Workable, Rippling, Recruitee, JazzHR, Teamtailor, Naukri, Glassdoor, plus generic HTML forms.
- **Offline Test Pages** *(enable "Allow access to file URLs" in Chrome first)*:
  - [demo/sample-job-form.html](demo/sample-job-form.html) — Job posting with JSON-LD, selects, radios, resume upload, cover letter, and password-skipping test.
  - [demo/sample-workday-signup.html](demo/sample-workday-signup.html) — Simulated Workday Apply Entry → Sign In → Create Account → Consent → Verify Email flow.
- **Automated Unit Tests:** Open [tests/run-tests.html](tests/run-tests.html) in Chrome to run all unit tests.

---

## 11. Privacy, Safety & Troubleshooting

- **Why are passwords never saved?** ApplyPilot generates strong passwords strictly in memory so you can copy them into Chrome Password Manager / 1Password / Bitwarden. Only `{ domain, email, ats }` metadata is saved in **Settings → Known Career Portal Accounts**.
- **Why doesn't ApplyPilot click final Submit, accept consent boxes, or solve CAPTCHAs?** By design — you always review final applications, agree to legal terms deliberately, and complete email verification / CAPTCHAs yourself.
- **My changes didn't show up after an update:** Reload ApplyPilot in `chrome://extensions/` and refresh the open job tab.
- **LinkedIn shows "0 Easy Apply badges" when signed out:** LinkedIn hides Easy Apply badges on public job cards even with `f_AL=true`. Sign in to LinkedIn to see badges; ApplyPilot automatically avoids discarding public cards in that case.
- **Gemini 404 model error:** Leave **Model Override** blank in Settings so ApplyPilot uses `gemini-3.8-flash` (or click **Test Key** to verify).
- **Resume won't parse:** Check the message inside **Profile → Resume File & Master Text**. For `.pdf` files, make sure **Enable AI Drafting** is toggled **ON**, **Save Settings** was clicked, and a PDF-capable provider (**Gemini** or **Claude**) is configured.
- **Ollama returns CORS `403`:** Set the environment variable `OLLAMA_ORIGINS=chrome-extension://*` before running Ollama.
- **Clear everything:** Open **Settings → Privacy & Data → Clear All Local Data**.

## Additional Documentation

- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — Illustrated step-by-step guide with screenshots of every tab and workflow.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — MV3 architecture, storage schema, message protocol, security guarantees, and extension guide.
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — Version history and feature notes.
