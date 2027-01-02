(function (root) {
  'use strict';

  const DEFAULT_COVER_LETTER_TEMPLATE = `Dear Hiring Team,

I am excited to apply for the {{role}} position at {{company}}. With {{experience}} of experience as a {{currentTitle}}, I bring hands-on expertise in {{topSkills}} and a track record of delivering reliable, high-impact results.

What draws me to {{company}} is the opportunity to contribute to meaningful work where my background aligns closely with the role's needs. {{summary}}

I would welcome the chance to discuss how my skills can support your team. Thank you for considering my application.

Best regards,
{{fullName}}
{{email}} | {{phone}}
{{linkedin}}`;

  const DEFAULT_PROFILE = {
    firstName: '',
    lastName: '',
    fullName: '',
    email: '',
    phone: '',
    street: '',
    city: '',
    state: '',
    postalCode: '',
    country: '',
    location: '',

    linkedin: '',
    github: '',
    portfolio: '',
    otherUrl: '',

    currentTitle: '',
    currentCompany: '',
    yearsExperience: '',
    desiredSalary: '',
    noticePeriod: '',
    earliestStartDate: '',
    workAuthorized: '', // 'Yes' | 'No' | ''
    requireSponsorship: '', // 'Yes' | 'No' | ''
    willingToRelocate: '', // 'Yes' | 'No' | ''
    workPreference: '', // 'Remote' | 'Hybrid' | 'On-site' | ''

    school: '',
    degree: '',
    fieldOfStudy: '',
    graduationYear: '',
    gpa: '',

    skills: '', // comma-separated
    summary: '',
    whyCompany: '',
    additionalInfo: '',
    coverLetterTemplate: DEFAULT_COVER_LETTER_TEMPLATE,

    // Optional EEO fields (strictly opt-in, empty by default)
    fillEeo: false,
    gender: '',
    ethnicity: '',
    veteranStatus: '',
    disabilityStatus: '',

    // Saved resume metadata + base64 data URL (kept locally)
    resume: null, // { name, type, size, dataUrl, updatedAt }
    // Master plain-text/Markdown resume used for offline & Gemini tailoring
    resumeText: ''
  };

  const AI_PROVIDERS = {
    gemini: {
      id: 'gemini',
      label: 'Google Gemini',
      shortLabel: 'Gemini',
      protocol: 'gemini',
      defaultModel: 'gemini-3.8-flash',
      requiresKey: true,
      supportsPdf: true,
      keyHint: 'Get a key at aistudio.google.com',
      baseUrl: 'https://generativelanguage.googleapis.com'
    },
    openai: {
      id: 'openai',
      label: 'OpenAI',
      shortLabel: 'OpenAI',
      protocol: 'openai-compat',
      defaultModel: 'gpt-6-luna',
      requiresKey: true,
      supportsPdf: false,
      keyHint: 'Get a key at platform.openai.com',
      baseUrl: 'https://api.openai.com/v1'
    },
    anthropic: {
      id: 'anthropic',
      label: 'Anthropic Claude',
      shortLabel: 'Claude',
      protocol: 'anthropic',
      defaultModel: 'claude-sonnet-5-6',
      requiresKey: true,
      supportsPdf: true,
      keyHint: 'Get a key at console.anthropic.com',
      baseUrl: 'https://api.anthropic.com/v1'
    },
    groq: {
      id: 'groq',
      label: 'Groq (Fast Free Tier)',
      shortLabel: 'Groq',
      protocol: 'openai-compat',
      defaultModel: 'openai/gpt-oss-120b',
      requiresKey: true,
      supportsPdf: false,
      keyHint: 'Get a free key at console.groq.com',
      baseUrl: 'https://api.groq.com/openai/v1'
    },
    openrouter: {
      id: 'openrouter',
      label: 'OpenRouter (100+ Models)',
      shortLabel: 'OpenRouter',
      protocol: 'openai-compat',
      defaultModel: 'google/gemini-3.8-flash',
      requiresKey: true,
      supportsPdf: false,
      keyHint: 'Get a key at openrouter.ai/keys',
      baseUrl: 'https://openrouter.ai/api/v1'
    },
    ollama: {
      id: 'ollama',
      label: 'Ollama (Local / Free / Offline)',
      shortLabel: 'Ollama',
      protocol: 'ollama',
      defaultModel: 'llama3.3',
      requiresKey: false,
      supportsPdf: false,
      keyHint: 'Runs locally — no API key needed (ollama.com)',
      baseUrl: 'http://localhost:11434'
    },
    custom: {
      id: 'custom',
      label: 'Custom OpenAI-Compatible',
      shortLabel: 'Custom AI',
      protocol: 'openai-compat',
      defaultModel: 'gpt-6-luna',
      requiresKey: false,
      supportsPdf: false,
      keyHint: 'Works with LM Studio, DeepSeek, Mistral, Together, vLLM, etc.',
      baseUrl: ''
    }
  };

  const DEPRECATED_MODEL_MIGRATIONS = {
    gemini: ['gemini-2.0-flash', 'models/gemini-2.0-flash', 'gemini-2.5-flash', 'models/gemini-2.5-flash', 'gemini-1.5-flash'],
    openai: ['gpt-4o-mini', 'gpt-3.5-turbo'],
    anthropic: ['claude-3-5-sonnet-latest', 'claude-3-5-sonnet-20241022', 'claude-3-sonnet-20240229'],
    groq: ['llama-3.3-70b-versatile', 'llama-3.1-70b-versatile', 'llama3-70b-8192'],
    openrouter: ['google/gemini-2.0-flash-001', 'google/gemini-2.5-flash']
  };

  const DEFAULT_SETTINGS = {
    showFloatingButton: true,
    overwriteExisting: false,
    highlightFilledFields: true,
    attachResume: true,
    autoDetectJobs: true,
    autoAdvanceSteps: false, // Opt-in: advances intermediate Next/Save & Continue steps only (never Submit or Create Account)
    // Optional multi-provider AI settings (keys stored strictly locally)
    aiEnabled: false,
    aiProvider: 'gemini', // any key in AI_PROVIDERS
    aiFallbackProvider: '', // optional secondary provider id on 429/error
    aiApiKey: '', // legacy single-key field kept synced with active provider
    aiModel: '', // legacy single-model field kept synced with active provider
    aiBaseUrl: '', // used by 'ollama' and 'custom'
    aiKeys: {}, // { gemini: '...', openai: '...', anthropic: '...', ... }
    aiModels: {}, // { gemini: '...', openai: '...', ollama: 'llama3.2', ... }
    aiBaseUrls: {} // { ollama: 'http://localhost:11434', custom: 'http://localhost:1234/v1' }
  };

  const TRACKER_STATUSES = [
    'Saved',
    'Applied',
    'Interview',
    'Offer',
    'Rejected'
  ];

  const ATS_PATTERNS = [
    { name: 'Greenhouse', hosts: ['greenhouse.io', 'boards.greenhouse.io', 'job-boards.greenhouse.io'] },
    { name: 'Lever', hosts: ['lever.co', 'jobs.lever.co'] },
    { name: 'Workday', hosts: ['myworkdayjobs.com', 'myworkdaysite.com', 'workday.com'] },
    { name: 'Ashby', hosts: ['ashbyhq.com', 'jobs.ashbyhq.com'] },
    { name: 'SmartRecruiters', hosts: ['smartrecruiters.com', 'jobs.smartrecruiters.com'] },
    { name: 'LinkedIn', hosts: ['linkedin.com'] },
    { name: 'Indeed', hosts: ['indeed.com'] },
    { name: 'BambooHR', hosts: ['bamboohr.com'] },
    { name: 'Breezy HR', hosts: ['breezy.hr'] },
    { name: 'iCIMS', hosts: ['icims.com'] },
    { name: 'Jobvite', hosts: ['jobvite.com'] },
    { name: 'Taleo', hosts: ['taleo.net'] },
    { name: 'SAP SuccessFactors', hosts: ['successfactors.eu', 'successfactors.com', 'sapsf.eu', 'sapsf.com', 'jobs2web.com'] },
    { name: 'Wellfound', hosts: ['wellfound.com', 'angel.co'] },
    { name: 'Workable', hosts: ['workable.com', 'apply.workable.com'] },
    { name: 'Rippling', hosts: ['ats.rippling.com'] },
    { name: 'Recruitee', hosts: ['recruitee.com'] },
    { name: 'JazzHR', hosts: ['applytojob.com'] },
    { name: 'Teamtailor', hosts: ['teamtailor.com'] },
    { name: 'Naukri', hosts: ['naukri.com'] },
    { name: 'Glassdoor', hosts: ['glassdoor.com', 'glassdoor.co.in'] },
    { name: 'Foundit', hosts: ['foundit.in', 'monsterindia.com'] },
    { name: 'Instahyre', hosts: ['instahyre.com'] },
    { name: 'Dice', hosts: ['dice.com'] },
    { name: 'ZipRecruiter', hosts: ['ziprecruiter.com'] },
    { name: 'Monster', hosts: ['monster.com'] }
  ];

  const COMMON_SKILL_KEYWORDS = [
    'javascript', 'typescript', 'python', 'java', 'c++', 'c#', 'go', 'golang', 'rust', 'ruby', 'php', 'swift', 'kotlin', 'scala', 'r', 'sql', 'nosql',
    'react', 'next.js', 'nextjs', 'vue', 'angular', 'svelte', 'node.js', 'nodejs', 'express', 'fastapi', 'django', 'flask', 'spring boot', 'spring', '.net', 'graphql', 'rest', 'grpc',
    'html', 'css', 'tailwind', 'sass', 'redux', 'webpack', 'vite',
    'aws', 'azure', 'gcp', 'google cloud', 'docker', 'kubernetes', 'k8s', 'terraform', 'ansible', 'jenkins', 'github actions', 'ci/cd', 'linux', 'nginx',
    'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'elasticsearch', 'dynamodb', 'bigquery', 'snowflake', 'kafka', 'rabbitmq', 'airflow', 'spark', 'dbt',
    'machine learning', 'deep learning', 'nlp', 'llm', 'genai', 'generative ai', 'rag', 'langchain', 'pytorch', 'tensorflow', 'scikit-learn', 'pandas', 'numpy', 'openai', 'transformers', 'computer vision',
    'git', 'agile', 'scrum', 'jira', 'figma', 'product management', 'a/b testing', 'data analysis', 'tableau', 'power bi', 'excel', 'analytics', 'cybersecurity', 'oauth', 'jwt', 'microservices', 'distributed systems', 'system design', 'unit testing', 'playwright', 'cypress', 'jest', 'pytest',
    'spring cloud', 'hibernate', 'jpa', 'maven', 'gradle', 'junit', 'mockito', 'swagger', 'openapi', 'soap', 'websockets', 'event-driven', 'cqrs', 'tdd', 'bdd', 'ddd', 'clean architecture', 'observability', 'prometheus', 'grafana', 'opentelemetry', 'splunk', 'datadog', 'elk', 'helm', 'istio', 'eks', 'gke', 'aks', 's3', 'lambda', 'sqs', 'sns', 'iam', 'vpc', 'cloudformation', 'oracle', 'db2', 'cassandra', 'neo4j', 'vector db', 'pinecone', 'pgvector', 'mcp', 'agentic', 'prompt engineering', 'fine-tuning', 'azure devops', 'gitlab ci', 'bitbucket', 'sonarqube', 'selenium', 'postman', 'security', 'soc2', 'gdpr', 'pci', 'hipaa', 'mentoring', 'stakeholder management', 'architecture', 'scalability', 'high availability', 'latency'
  ];

  const DEFAULT_SCOUT_PREFS = {
    portal: 'linkedin', // 'linkedin' | 'indeed' | 'naukri' | 'glassdoor' | 'wellfound' | 'foundit' | 'instahyre' | 'dice' | 'ziprecruiter'
    keywords: '',
    location: '',
    excludeKeywords: '',
    easyApplyOnly: false,
    remoteOnly: false,
    datePosted: 'r604800', // Past week
    experienceLevel: '' // '' | '2' | '3' | '4' | '5'
  };

  const SCOUT_PORTALS = [
    { id: 'linkedin', name: 'LinkedIn', easyApplyLabel: 'Easy Apply' },
    { id: 'indeed', name: 'Indeed', easyApplyLabel: 'Easily apply' },
    { id: 'naukri', name: 'Naukri', easyApplyLabel: 'Quick Apply' },
    { id: 'glassdoor', name: 'Glassdoor', easyApplyLabel: 'Easy Apply' },
    { id: 'wellfound', name: 'Wellfound', easyApplyLabel: 'Quick Apply' },
    { id: 'foundit', name: 'Foundit', easyApplyLabel: 'Quick Apply' },
    { id: 'instahyre', name: 'Instahyre', easyApplyLabel: 'Apply' },
    { id: 'dice', name: 'Dice', easyApplyLabel: 'Easy Apply' },
    { id: 'ziprecruiter', name: 'ZipRecruiter', easyApplyLabel: '1-Click Apply' }
  ];

  const STORAGE_KEYS = {
    PROFILE: 'applypilot_profile',
    SETTINGS: 'applypilot_settings',
    APPLICATIONS: 'applypilot_applications',
    SCOUT_QUEUE: 'applypilot_scout_queue',
    SCOUT_PREFS: 'applypilot_scout_prefs',
    PORTAL_ACCOUNTS: 'applypilot_portal_accounts',
    ACTIVE_JD: 'applypilot_active_jd'
  };

  function normalizeAiBaseUrl(baseUrl, fallback) {
    const raw = String(baseUrl || fallback || '').trim().replace(/\/+$/, '');
    return raw;
  }

  function buildChatCompletionsUrl(baseUrl) {
    const clean = normalizeAiBaseUrl(baseUrl);
    if (!clean) return '';
    if (/\/chat\/completions$/i.test(clean)) return clean;
    if (/\/v\d+$/i.test(clean)) return clean + '/chat/completions';
    return clean + '/v1/chat/completions';
  }

  function resolveAiConfig(settings, overrideProviderId) {
    const s = settings || {};
    const providerId =
      overrideProviderId && AI_PROVIDERS[overrideProviderId]
        ? overrideProviderId
        : AI_PROVIDERS[s.aiProvider]
        ? s.aiProvider
        : 'gemini';
    const meta = AI_PROVIDERS[providerId];
    const keysMap = s.aiKeys && typeof s.aiKeys === 'object' ? s.aiKeys : {};
    const modelsMap = s.aiModels && typeof s.aiModels === 'object' ? s.aiModels : {};
    const baseUrlsMap = s.aiBaseUrls && typeof s.aiBaseUrls === 'object' ? s.aiBaseUrls : {};

    const isPrimary = !overrideProviderId || overrideProviderId === s.aiProvider;
    const apiKey = String(
      keysMap[providerId] != null && keysMap[providerId] !== ''
        ? keysMap[providerId]
        : isPrimary
        ? s.aiApiKey || ''
        : ''
    ).trim();

    let model = String(
      modelsMap[providerId] != null && modelsMap[providerId] !== ''
        ? modelsMap[providerId]
        : isPrimary
        ? s.aiModel || ''
        : ''
    ).trim();

    const deprecatedList = DEPRECATED_MODEL_MIGRATIONS[providerId] || [];
    if (!model || deprecatedList.includes(model)) {
      model = meta.defaultModel;
    }
    if (providerId === 'gemini') {
      model = model.replace(/^models\//, '');
    }

    const baseUrl = normalizeAiBaseUrl(
      baseUrlsMap[providerId] || (isPrimary ? s.aiBaseUrl : ''),
      meta.baseUrl
    );

    return {
      id: providerId,
      label: meta.label,
      shortLabel: meta.shortLabel,
      protocol: meta.protocol,
      requiresKey: meta.requiresKey,
      supportsPdf: meta.supportsPdf,
      keyHint: meta.keyHint,
      apiKey,
      model,
      baseUrl,
      ready: Boolean(
        (!meta.requiresKey || apiKey) &&
          (meta.id !== 'custom' || baseUrl)
      )
    };
  }

  const api = {
    DEFAULT_COVER_LETTER_TEMPLATE,
    DEFAULT_PROFILE,
    DEFAULT_SETTINGS,
    DEFAULT_SCOUT_PREFS,
    SCOUT_PORTALS,
    AI_PROVIDERS,
    normalizeAiBaseUrl,
    buildChatCompletionsUrl,
    resolveAiConfig,
    TRACKER_STATUSES,
    ATS_PATTERNS,
    COMMON_SKILL_KEYWORDS,
    STORAGE_KEYS
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.ApplyPilotDefaults = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
