/** Shared types and the list of facts the product works with. */

export type FactType = "text" | "number" | "money" | "date" | "yesno" | "sprinkler" | "zone";
export type FactDef = { label: string; type: FactType; perLocation: boolean; required: boolean };

export const FACTS = {
  insured_name: { label: "Legal name", type: "text", perLocation: false, required: true },
  business_description: { label: "What they do", type: "text", perLocation: false, required: true },
  occupancy: { label: "Occupancy", type: "text", perLocation: false, required: true },
  effective_date: { label: "Cover starts", type: "date", perLocation: false, required: true },
  coverage_requested: { label: "Cover requested", type: "text", perLocation: false, required: true },
  prior_cancellation: { label: "Cancelled or non-renewed in 5 years", type: "yesno", perLocation: false, required: true },
  competing_insurers: { label: "Other insurers are looking at this", type: "yesno", perLocation: false, required: false },
  ammonia_lb: { label: "Ammonia on site (lb)", type: "number", perLocation: false, required: false },
  insulated_panels: { label: "Combustible insulated panels", type: "yesno", perLocation: false, required: false },
  dust_collection: { label: "Dust collection", type: "yesno", perLocation: false, required: false },
  spray_booth: { label: "Enclosed spray booth", type: "yesno", perLocation: false, required: false },
  loss_run_valued: { label: "Loss run valued on", type: "date", perLocation: false, required: true },
  /** Found by code, never by an agent. See totals.ts. */
  stated_total: { label: "Total insured value, as stated", type: "money", perLocation: false, required: false },
  address: { label: "Address", type: "text", perLocation: true, required: true },
  construction: { label: "Construction", type: "text", perLocation: true, required: true },
  year_built: { label: "Year built", type: "number", perLocation: true, required: true },
  area_sqft: { label: "Area (sq ft)", type: "number", perLocation: true, required: true },
  roof_year: { label: "Roof year", type: "number", perLocation: true, required: true },
  sprinklers: { label: "Sprinklers", type: "sprinkler", perLocation: true, required: true },
  flood_zone: { label: "Flood zone, as submitted", type: "zone", perLocation: true, required: false },
  building_value: { label: "Building value", type: "money", perLocation: true, required: true },
  contents_value: { label: "Contents value", type: "money", perLocation: true, required: true },
  bi_value: { label: "Business income value", type: "money", perLocation: true, required: false },
} as const satisfies Record<string, FactDef>;

export type FactKey = keyof typeof FACTS;
export const FACT_KEYS = Object.keys(FACTS) as [FactKey, ...FactKey[]];
/** What the agents are asked to read. */
export const AGENT_KEYS = FACT_KEYS.filter((k) => k !== "stated_total") as [FactKey, ...FactKey[]];

export type Cite = { doc: string; line: number; quote: string };
/** Set when a person changed what the agents read. */
export type Entered = { name: string; at: string; reason: string; previous?: string; /** The person checked the value and kept it. */ confirmed?: boolean };
export type Fact = Cite & {
  id: string; key: FactKey; location: number; value: string; norm: string;
  /** true when the quoted words were found in the document and carry the value */
  verified: boolean; problem?: string;
  /** Where the agent said it was, when code found it on another line, or on none. */ said?: Cite;
  enteredBy?: Entered;
};
export type Loss = Cite & { id: string; date: string; line_of_business: string; description: string; incurred: number; verified: boolean; said?: Cite; enteredBy?: Entered };
export type Premium = Cite & { id: string; period: string; amount: number; verified: boolean; said?: Cite; enteredBy?: Entered };
export type Note = Cite & { id: string; text: string; verified: boolean };

export type CheckResult = "pass" | "refer" | "decline" | "missing" | /** An agent read it, and code could not find it in a document. A person checks it. */ "unmatched" | "conflict";
export type Check = { id: string; title: string; result: CheckResult; detail: string; sources: string[]; /** Set on a contradiction that the broker's reply has already answered. A person settles it, and nobody asks again. */ answered?: boolean };

export type Finding = { id: string; severity: "info" | "attention" | "serious"; title: string; detail: string; sources: string[]; unsupported?: boolean };

export type Action = "quote" | "refer" | "decline" | "ask_broker";
export type Reason = { text: string; sources: string[]; unsupported?: boolean };
export type Question = { question: string; why: string; blocks_decision: boolean };
export type Recommendation = {
  action: Action; headline: string; summary: string; reasons: Reason[]; counterpoints: Reason[];
  questions: Question[]; conditions: string[]; broker_email: { subject: string; body: string };
  /** set when the guideline checks overrode what the agent proposed */
  adjusted?: { from: Action; why: string; /** The read is older than the guide it is now held to. */ older?: boolean };
};

/** A line the agent saw come back from a stand-in system. Kept so sources can be opened later. */
export type RecordHit = { ref: string; kind: "policy" | "submission" | "broker" | "hazard" | "guideline"; title: string; body: string };

export type RiskFactor = { id: string; title: string; detail: string; effect: "raises" | "lowers"; weight: "high" | "medium" | "low"; appetite: string[]; sources: string[] };

export type AgentName = "intake" | "verification" | "risk" | "triage" | "intelligence";
export type StageInfo = { name: AgentName; model: string; promptHash: string; inputTokens: number; outputTokens: number; ms: number; apiCalls: number; toolCalls: number };

export type RunResult = {
  /** Set when this is a saved run of the same documents, and not a read made just now. */
  saved?: { readAt: string };
  /** Set when a person went on without the agents after a change. The guide was applied, but the agents did not look again. */
  unchecked?: string;
  /** The documents this read covers. A newer document means the file has to be read again. */
  read?: string[];
  /** Files that arrived but have no text in them. While any are open, nothing can be quoted. */
  unreadable?: string[];
  /** The documents that came with a reply from the broker. */
  replied?: string[];
  facts: Fact[]; losses: Loss[]; premiums: Premium[]; notes: Note[];
  checks: Check[]; findings: Finding[]; records: RecordHit[];
  risk: { summary: string; factors: RiskFactor[] };
  recommendation: Recommendation | null; stages: StageInfo[]; guidelineVersion: string;
};

export type DocLine = { n: number; text: string };
export type Doc = { ref: string; filename: string; sha256: string; lines: DocLine[] };

export const EMPTY_RESULT: RunResult = { facts: [], losses: [], premiums: [], notes: [], checks: [], findings: [], records: [], risk: { summary: "", factors: [] }, recommendation: null, stages: [], guidelineVersion: "" };

export type Role = "assistant" | "underwriter" | "senior" | "chief" | "compliance";
export type User = { id: string; name: string; email: string; role: Role; title: string };

export const USERS: User[] = [
  { id: "u1", name: "Maya Ellison", email: "assistant@tarnfield.example", role: "assistant", title: "Underwriting assistant" },
  { id: "u2", name: "Rob Castellan", email: "underwriter@tarnfield.example", role: "underwriter", title: "Underwriter" },
  { id: "u5", name: "Helen Marsh", email: "senior@tarnfield.example", role: "senior", title: "Senior underwriter" },
  { id: "u3", name: "Ingrid Vale", email: "chief@tarnfield.example", role: "chief", title: "Chief Underwriting Officer" },
  { id: "u4", name: "Samuel Okoro", email: "compliance@tarnfield.example", role: "compliance", title: "Compliance lead" },
];

export type Decision = "quote" | "decline" | "refer";
/** What each role may decide. Compliance and assistants cannot decide at all. */
export const MAY_DECIDE: Record<Role, Decision[]> = { assistant: [], compliance: [], underwriter: ["quote", "decline", "refer"], senior: ["quote", "decline", "refer"], chief: ["quote", "decline"] };
export const MAY_PREPARE: Role[] = ["assistant", "underwriter", "senior", "chief"];

/** "referred" is with the senior underwriter, "escalated" with the Chief Underwriting Officer. */
export type Status = "new" | "review" | "underwriter" | "broker" | "referred" | "escalated" | "quoted" | "declined";
export const ACTION_LABEL: Record<Action, string> = { quote: "Quote", refer: "Refer", decline: "Decline", ask_broker: "Ask the broker first" };
export const isClosed = (s: Status) => s === "quoted" || s === "declined";
