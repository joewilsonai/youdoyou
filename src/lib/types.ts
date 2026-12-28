export type VerdictLevel = "review" | "strong_apply" | "apply_tailored" | "stretch" | "skip";

export type TrackerStatus =
  | "evaluated"
  | "shortlisted"
  | "applied"
  | "interviewing"
  | "offer"
  | "rejected"
  | "no_answer"
  | "skipped";

export type AiMode = "demo" | "free_hosted" | "byok";
export type ByokProvider = "openrouter" | "anthropic" | "openai" | "gemini";

export interface AiRequestConfig {
  mode: AiMode;
  provider?: ByokProvider;
  apiKey?: string;
  model?: string;
}

export interface ExperienceItem {
  id: string;
  company: string;
  role: string;
  location: string;
  dates: string;
  bullets: string[];
}

export interface ProjectItem {
  id: string;
  name: string;
  link?: string;
  summary: string;
  tech: string[];
}

export interface EducationItem {
  school: string;
  degree: string;
  year: string;
}

export interface MasterResume {
  /** Reviewed facts. Never used as an independent source for removed entries. */
  confirmedFacts?: Array<{
    kind: "summary" | "headline" | "competency" | "bullet";
    text: string;
    roleId?: string;
    source: "user";
    at: string;
  }>;
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  github?: string;
  website?: string;
  targetRoles: string[];
  summary: string;
  coreCompetencies: string[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  education: EducationItem[];
  certifications: string[];
  /** Optional quick coach prompts surfaced when bullets lack metrics */
  weakBulletTips?: Array<{
    role: string;
    original: string;
    question: string;
  }>;
}

export interface JobPosting {
  id: string;
  title: string;
  company: string;
  location: string;
  salaryRange: string;
  url?: string;
  directApplyUrl?: string;
  directApplySource?: string;
  directApplyCheckedAt?: string;
  sourceAts: "greenhouse" | "lever" | "ashby" | "linkedin" | "direct" | "pasted";
  rawText: string;
  fetchedAt: string;
  livenessStatus: "active" | "closed" | "unknown";
}

export interface LinkedInCapturedContact {
  name: string;
  role: string;
  relationship: string;
  linkedinUrl?: string;
  isRecruiter?: boolean;
  degree?: string;
}

export interface SavedLinkedInJob {
  id: string;
  linkedinJobId?: string;
  title: string;
  company: string;
  location: string;
  workplaceType?: string;
  salaryRange: string;
  url: string;
  rawText: string;
  savedAt: string;
  importedAt?: string;
  evaluatedWorkspaceId?: string;
  connectionsCount?: number;
  alumniCount?: number;
  connectionsSummary?: string;
  contacts?: LinkedInCapturedContact[];
}

export interface LizMemoryEntry {
  id: string;
  source: "user" | "model";
  text: string;
  screen?: string;
  timestamp: string;
}

export interface FitAxis {
  label: string;
  score: number; // 1.0 - 5.0
  note: string;
}

export interface RequirementMatch {
  severity?: "low" | "medium" | "high";
  roleId?: string;
  requirement: string;
  status: "verified" | "partial" | "missing";
  evidenceQuote: string;
  sourceRole: string;
}

export interface SkillGap {
  gap: string;
  severity: "high" | "medium" | "low";
  honestStrategy: string;
  canBridge: boolean;
}

export interface StarStory {
  question: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  sourceRole: string;
}

export interface EvaluationReport {
  fitModel?: { version: 1; estimate: number; evidenceOnly?: boolean };
  overallScore: number; // 1.0 - 5.0
  verdict: VerdictLevel;
  verdictHeadline: string;
  verdictSummary: string;
  applyThresholdMet: boolean;
  axes: FitAxis[];
  blockB_matches: RequirementMatch[];
  blockC_gaps: SkillGap[];
  blockD_compLevel: {
    targetLevel: string;
    candidateCalibration: string;
    compAssessment: string;
    titleSignal: string;
  };
  blockE_tailorPlan: {
    edits?: import("./resume-writing").EditChoice[];
    proof?: { requirement: string; roleId: string; sourceRole: string; quote: string }[];
    summaryAngle: string;
    keywordsToGround: string[];
    bulletsToLeadWith: string[];
    doNotClaim: string[];
  };
  blockF_interview: {
    starStories: StarStory[];
    redFlagQuestionsToAsk: string[];
    likelyPushback: string[];
  };
  blockG_legitimacy: {
    trustLevel: "high" | "caution" | "high_risk";
    signals: string[];
    promptInjectionDetected: boolean;
    promptInjectionQuote?: string;
  };
  blockH_application: {
    coverLetter?:string;
    headline?:string;
    about?:string;
    coverNote: string;
    outreachMessage: string;
    applicationQuestions: Array<{
      question: string;
      answer: string;
    }>;
  };
}

export interface ResumeDiffItem {
  id: string;
  section: string;
  role: string;
  kind: "reframed" | "reordered" | "kept" | "trimmed";
  before: string;
  after: string;
  reason: string;
  verifiedSource: string;
}

export interface TailoredResumeResult {
  headline: string;
  summary: string;
  coreCompetencies: string[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  diffs: ResumeDiffItem[];
  integrityAudit: {
    fabricatedSkillsCount: number;
    verifiedBulletCount: number;
    reframedBulletCount: number;
    unverifiedTermsFlagged: string[];
    auditNote: string;
  };
}

export interface SubmitChecklist {
  reviewedScorecard: boolean;
  verifiedZeroFabrications: boolean;
  checkedAtsLint: boolean;
  reviewedCoverNote: boolean;
  readyToPressSubmitMyself: boolean;
}

export type ReasoningEffort = "minimal" | "low" | "medium" | "high";
export type WorkspaceRefreshScope = "resume_only" | "delta_rescore";

export type RelationshipWarmth =
  | "cold"
  | "warm_contact"
  | "referral_requested"
  | "referral_submitted"
  | "recruiter_active"
  | "hiring_manager_direct";

export interface JobContact {
  id: string;
  name: string;
  role: string;
  relationship: string;
  email?: string;
  linkedinUrl?: string;
  isRecruiter?: boolean;
}

export interface JobRelationship {
  warmth: RelationshipWarmth;
  contacts: JobContact[];
  routingNote?: string;
}

export type ActivityChannel =
  | "email"
  | "linkedin_dm"
  | "recruiter_call"
  | "interview"
  | "referral"
  | "note";

export interface JobActivityEntry {
  id: string;
  date: string; // ISO date or timestamp
  channel: ActivityChannel;
  contactName?: string;
  summary: string;
  rawContent?: string;
}

export type StatusHistoryEventType =
  | "evaluated"
  | "status_change"
  | "rescored"
  | "resume_rewritten"
  | "resume_edited"
  | "direct_link_found"
  | "warmth_change"
  | "contact_added"
  | "comms_logged";

export interface StatusHistoryEntry {
  id: string;
  type: StatusHistoryEventType;
  label: string;
  timestamp: string; // Full ISO timestamp
  detail?: string;
}

export interface ApplicationWorkspace {
  letterReason?: { jobId: string; company: string; title: string; text: string };
  letterField?: import("./letter-requirements").LetterField;
  companyPage?: { company: string; url: string; checkedAt: string; excerpts: string[] };
  fromAlert?: boolean;
  resumePending?:boolean;
  id: string;
  isDemo?: boolean;
  job: JobPosting;
  evaluation: EvaluationReport;
  tailored: TailoredResumeResult;
  trackerStatus: TrackerStatus;
  checklist: SubmitChecklist;
  notes: string;
  createdAt?: string;
  appliedAt?: string;
  updatedAt: string;
  evaluatedMasterHash?: string;
  previousOverallScore?: number;
  lastRefreshedAt?: string;
  relationship?: JobRelationship;
  activityLog?: JobActivityEntry[];
  statusHistory?: StatusHistoryEntry[];
  /** Set on a job brought in from applications.md until its real posting is scored. */
  imported?: {
    /** The score in the file, or null when it had none. */
    score: number | null;
    statusText: string;
  };
  aiMeta?: {
    provider: string;
    model: string;
    mode: AiMode;
  };
}

export type CvTemplateId = "modern" | "executive" | "compact";

export interface AtsLintFinding {
  id: string;
  rule: string;
  status: "pass" | "warn";
  detail: string;
}

export interface FlaggedTermLocation {
  section: "competency" | "headline" | "summary" | "experience" | "project";
  label: string;
  expId?: string;
  bulletIdx?: number;
  projId?: string;
  competencyIdx?: number;
  excerpt: string;
}

export interface FlaggedResumeTerm {
  term: string;
  locations: FlaggedTermLocation[];
}

export interface AtsLintResult {
  score: number; // 0 - 100
  passed: number;
  total: number;
  findings: AtsLintFinding[];
  flaggedItems?: FlaggedResumeTerm[];
}

export interface ApplyPacket {
  workspaceId: string;
  company: string;
  title: string;
  directApplyUrl?: string;
  resumeFilename: string;
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  github?: string;
  website?: string;
  currentRole?: string;
  currentCompany?: string;
  summary: string;
  coverNote: string;
  outreachMessage: string;
  applicationQuestions: Array<{ question: string; answer: string }>;
  updatedAt: string;
}

export interface CapturedInboxMessage {
  id: string;
  source: "linkedin_dm" | "linkedin_notification" | "email" | "pasted";
  senderName?: string;
  senderRole?: string;
  senderLinkedinUrl?: string;
  subject?: string;
  companyHint?: string;
  url?: string;
  rawText: string;
  capturedAt: string;
  processed?: boolean;
}

export type InboxParsedKind =
  | "recruiter_outreach"
  | "interview_invite"
  | "application_update"
  | "rejection"
  | "offer"
  | "referral_update"
  | "job_alert"
  | "scam_warning"
  | "other";

export interface InboxParsedItem {
  id: string;
  kind: InboxParsedKind;
  channel: ActivityChannel;
  company: string;
  roleTitle?: string;
  matchedWorkspaceId?: string;
  matchedWorkspaceLabel?: string;
  contact?: {
    name: string;
    role: string;
    email?: string;
    linkedinUrl?: string;
    isRecruiter?: boolean;
    relationship?: string;
  };
  summary: string;
  nextAction?: string;
  suggestedStatus?: TrackerStatus;
  suggestedWarmth?: RelationshipWarmth;
  jobLead?: {
    title: string;
    company: string;
    location: string;
    salaryRange: string;
    url?: string;
    rawText: string;
  };
  scamSignals?: string[];
  rawExcerpt: string;
  receivedAt?: string;
}

