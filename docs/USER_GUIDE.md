# ApplyPilot — Illustrated User Guide

A visual walkthrough covering every workflow in **ApplyPilot** — from first-time setup and resume import to LinkedIn scouting, Workday/SuccessFactors/Taleo account creation, AI resume tailoring, and application tracking.

---

## 1. Install the Extension (Load Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/dambu9/applypilot.git
   ```
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the cloned `applypilot/` folder (the directory containing `manifest.json`).
5. Pin **ApplyPilot** from Chrome's puzzle-piece toolbar menu.
6. *(Optional)* Click **Details** → enable **Allow access to file URLs** if you want to test the offline HTML demo pages in `demo/`.

---

## 2. Set Up Your Profile & Import from Resume

Open **ApplyPilot → Profile** to configure your details once.

![Profile Tab](screenshots/04-profile-tab.png)

- Expand **Resume File & Master Text** and upload your `.pdf`, `.docx`, `.txt`, or `.md` resume (max 3.5 MB).
- Click **Import from Resume** (top of **Personal Details**) or **Auto-Fill Profile from Resume** to automatically extract **First Name, Last Name, Email, Phone, Links, Skills, Degree, GPA, and Summary**.
  - `.txt` / `.md` / `.docx` parse **offline** with zero API key.
  - `.pdf` parses directly using **Google Gemini** or **Anthropic Claude** (configure in **Settings**).
- Existing fields you've already typed are **never overwritten** — clear a field first if you want to re-import it.
- Click **Save Profile** in the sticky bottom bar.

---

## 3. Configure Autofill & Multi-Provider AI (`Settings`)

Open **ApplyPilot → Settings** to control autofill behavior and optionally enable AI drafting.

![Settings Tab](screenshots/05-settings-tab.png)

### Autofill Behavior
- **Floating Fill Button** — Shows a quick **ApplyPilot Fill** pill on detected job pages.
- **Overwrite Existing Values** — Off by default so manual edits stay safe.
- **Highlight Filled Fields** — Briefly outlines fields ApplyPilot modified.
- **Auto-Attach Saved Resume** — Populates standard `<input type="file">` resume uploads automatically.
- **Auto-Advance Intermediate Steps** — Off by default. When enabled (or when using **Fill & Next →**), automatically clicks **Next** / **Save and Continue** only when no required fields, Workday `"Select One"` dropdowns, consent boxes, or CAPTCHAs block progress. **Never** clicks final **Submit** or **Create Account**.

### Optional AI Drafting (7 Providers)
Toggle **ON** **Enable AI Drafting**, pick your provider, enter your key (or local Base URL for Ollama / Custom), and click **Save Settings → Test Connection**.

| Provider | Default Model | Direct PDF Parsing |
| :--- | :--- | :---: |
| Google Gemini | `gemini-3.8-flash` | Yes |
| Anthropic Claude | `claude-3-5-sonnet-latest` | Yes |
| OpenAI | `gpt-4o-mini` | Text only |
| Groq *(fast free tier)* | `llama-3.3-70b-versatile` | Text only |
| OpenRouter *(100+ models)* | `google/gemini-2.0-flash-001` | Text only |
| Ollama *(local / free / offline)* | `llama3.2` | Text only |
| Custom OpenAI-Compatible | `gpt-4o-mini` | Text only |

- Keys, model overrides, and base URLs are remembered **separately** per provider inside `chrome.storage.local`.
- Choose an optional **Fallback Provider** to auto-retry if your primary hits a `429` quota or `404` error.

---

## 4. Scout Jobs on LinkedIn (`Scout` Tab)

Open **ApplyPilot → Scout** to build filtered searches and rank visible job cards.

![Scout Tab](screenshots/02-scout-tab.png)

1. Enter **Role / Keywords** (e.g., `Principal Engineer Java`).
2. Enter **Location**:
   - Single city: `Hyderabad` or `Hyderabad, India`
   - Multiple cities: `Hyderabad, Bengaluru` — sends the first city to LinkedIn's URL (since LinkedIn's query param accepts only one city reliably) and filters across **all listed cities** client-side with aliases (`Bangalore` ↔ `Bengaluru`, `SF` ↔ `San Francisco`, `NYC` ↔ `New York`).
   - Add `Remote` (or tick **Remote Only**) to set LinkedIn's `f_WT=2` filter.
3. Optional: add **Exclude Keywords** (`Intern, Junior`), pick **Date Posted** / **Experience Level**, or check **Easy Apply Only**.
4. Click **Open LinkedIn Search**, scroll the job list so cards load, then click **Scout This Page**.
5. Review ranked matches (`Easy` vs. `EXTERNAL` badge + match `%`), and click **Open Next Queued Job** or **Track / Track All**.

---

## 5. Apply on LinkedIn Easy Apply, Workday, SuccessFactors & Taleo (`Apply` Tab)

Open **ApplyPilot → Apply** while viewing a job posting or portal login/signup screen (tip: click the **Side Panel** icon in the top-right header to keep ApplyPilot pinned beside long applications).

![Apply Tab with Workday Account Helper](screenshots/01-apply-tab.png)

### Keyword Match & Autofill
- ApplyPilot extracts job metadata and displays your **Keyword Match** score with green matched chips and amber **`+ missing`** chips.
- Click **Autofill Form** (`Alt+Shift+F`) to fill supported fields, or **Fill & Next →** to fill and advance intermediate steps safely.
- Click **Undo** anytime to revert the last fill.

### Creating Accounts on Workday, SAP SuccessFactors & Oracle Taleo
- On **Sign In** walls, ApplyPilot checks **Known Career Portal Accounts** (domain & email metadata only — zero passwords). If none is recorded, click **Switch to Create Account**.
- On **Create Account** screens, ApplyPilot generates a strong, ATS-safe password **strictly in memory** (avoids `& < > "`).
- Click **Prefill Account Form** — if Profile email is blank, ApplyPilot automatically extracts it from your saved resume first, then fills Email, Password, and Verify Password.
- Click **Copy** to save the password into **Chrome Password Manager**, tick any highlighted privacy consent checkbox manually, click **Create Account** on the page, and click **Mark Account Created**.
- If **Workday** shows a verification email banner, click the link in your inbox before signing in.

> You can try the Workday signup flow offline with `demo/sample-workday-signup.html`.

![Workday Demo Entry Page](screenshots/07-workday-demo.png)

---

## 6. Tailor Your Resume & Cover Letter

Scroll down inside the **Apply** tab to customize your resume and cover letter for the active job posting.

![Resume Tailor Card](screenshots/06-resume-tailor.png)

- Click **Quick Tailor** *(offline, zero API key)* to reorder your Skills section so matching keywords appear first and list missing skills honestly as `gap:` chips.
- Click **Gemini Tailor** *(or your active provider: Claude / Groq / OpenAI / Ollama / etc.)* to sharpen summary & bullets using strict anti-hallucination rules and view **Tailoring Notes**.
- Export your tailored resume with one click:
  - **Copy** — copy clean Markdown/text
  - **Print / PDF** — opens an ATS-friendly single-column print preview (press **Ctrl+P / Cmd+P** → **Save as PDF**)
  - **`.md`** — download Markdown file
  - **Use File** — saves the tailored `.txt` resume as your active autofill attachment

---

## 7. Track Every Application (`Track` Tab)

Open **ApplyPilot → Track** to manage your pipeline.

![Tracker Tab](screenshots/03-tracker-tab.png)

- Save jobs from the **Apply** tab (`Alt+Shift+S`) or **Scout** queue, or add entries manually with **+ Add**.
- Update status (`Saved`, `Applied`, `Interview`, `Offer`, `Rejected`), filter by pill, search by role/company/location, and store inline notes.
- Click **CSV** anytime to export your tracker.

---

## Troubleshooting

- **After updating the repo:** Go to `chrome://extensions/`, click **↻ Reload** on ApplyPilot, and refresh open job tabs.
- **Local Ollama CORS `403`:** Set `OLLAMA_ORIGINS=chrome-extension://*` before running Ollama.
- **PDF resume won't parse:** Verify **Enable AI Drafting** is toggled **ON**, **Save Settings** was clicked, and either **Google Gemini** or **Anthropic Claude** is configured (or paste text into **Master Resume Text**).
- **Clear local data:** Open **Settings → Privacy & Data → Clear All Local Data**.
