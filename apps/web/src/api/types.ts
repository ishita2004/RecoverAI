// Shapes copied from contracts/common.schema.json, contracts/api and contracts/agents (version 1.0).
export type Stage = 'detect' | 'check' | 'prove' | 'value' | 'demand' | 'negotiate' | 'payment' | 'closed' | 'stopped';
export type Agent = 'detection' | 'eligibility' | 'liability' | 'valuation' | 'negotiation' | 'payment';
export type Role = 'specialist' | 'manager' | 'legal' | 'finance' | 'compliance' | 'admin';
export type Decision = 'approve' | 'change' | 'reject';
export type DecisionType =
  | 'eligibility_unclear' | 'fault_split' | 'write_off' | 'demand_issue'
  | 'reply_issue' | 'settlement' | 'legal_action' | 'payment_mismatch';
export type ProposalStatus = 'pending' | 'approved' | 'changed' | 'rejected' | 'not_required';

export interface User { id: string; email: string; name: string; role: Role; authority_limit_minor: number; created_at: string }

export interface Case {
  id: string; claim_id: string; stage: Stage; owner_id: string | null; limitation_date: string | null;
  third_party_fault_pct: number | null; recoverable_minor: number | null; expected_net_minor: number | null;
  recovered_minor: number; currency: 'INR'; stop_reason: string | null; created_at: string;
}
export interface Party { id: string; case_id: string; role: string; name: string; insurer: string | null; contact: string | null; created_at: string }
export interface Fact { id: string; case_id: string; document_id: string; page: number; value: string; confidence_pct: number; created_at: string }
export interface Demand { id: string; case_id: string; amount_minor: number; currency: 'INR'; status: string; sent_at: string | null; created_at: string }
export interface Payment { id: string; case_id: string; bank_reference: string; amount_minor: number; currency: 'INR'; match_status: string; created_at: string }
export interface CaseDetail extends Case { parties: Party[]; facts: Fact[]; demands: Demand[]; payments: Payment[] }
export interface CaseDocument { id: string; case_id: string; storage_key: string; type: string; checksum: string; created_at: string }
export interface CaseEvent { id: string; case_id: string; actor: string; action: string; details: Record<string, unknown>; created_at: string }

export interface Evidence { document_id: string; page: number; fact: string }
export interface DetectionProposal { recovery_flag: boolean; third_party_name: string | null; reason: string }
export interface EligibilityProposal { result: 'eligible' | 'not_eligible' | 'unclear'; clause: string | null }
export interface LiabilityProposal { third_party_fault_pct: number; checklist: { item: string; available: boolean }[] }
export interface ValuationProposal { explanation: string; recommendation: 'pursue' | 'write_off' }
export interface NegotiationProposal {
  kind: 'demand' | 'reply' | 'settlement'; recipient: string; amount_minor: number; currency: 'INR'; letter_text: string; attachment_ids: string[];
}
export interface PaymentProposal { payment_id: string; demand_id: string | null; match: 'full' | 'partial' | 'unmatched'; balance_minor: number }

interface OutputBase { case_id: string; status: 'ready' | 'needs_review' | 'blocked'; evidence: Evidence[]; conflicts: string[]; versions: { prompt: string; model: string } }
export type AgentOutput = OutputBase & (
  | { agent: 'detection'; proposal: DetectionProposal }
  | { agent: 'eligibility'; proposal: EligibilityProposal }
  | { agent: 'liability'; proposal: LiabilityProposal }
  | { agent: 'valuation'; proposal: ValuationProposal }
  | { agent: 'negotiation'; proposal: NegotiationProposal }
  | { agent: 'payment'; proposal: PaymentProposal }
);
// Open question Q-O6: we assume `output` is the full AgentOutput, because the screens need evidence and conflicts.
export interface Proposal {
  id: string; case_id: string; agent: Agent; decision_type: DecisionType | null; output: AgentOutput;
  versions: { prompt: string; model: string }; status: ProposalStatus; created_at: string;
}
export interface Approval { id: string; proposal_id: string; approver_id: string; decision: Decision; reason: string; payload_hash: string; expires_at: string; created_at: string }

export interface DecisionRequest { decision: Decision; reason: string; changed_output: object | null }
export interface ClaimImport {
  id: string; loss_type: string; loss_date: string; jurisdiction: string;
  paid_minor: number; deductible_minor: number; salvage_minor: number; currency: 'INR';
}
export interface Page<T> { items: T[]; next_cursor: string | null }

// ---------------------------------------------------------------------------------------------
// PROPOSED by role A, not in contract 1.0. The app hides these parts if the API answers 404.
// Every amount and every number of days is calculated by the API, never in the browser.

/** GET /cases/{id}/valuation: how the paid amount becomes the expected recovery, one bar per line. */
export interface ValuationLine {
  key: 'paid' | 'deductible' | 'salvage' | 'loss' | 'our_share' | 'recovered' | 'given_up' | 'recoverable' | 'chance' | 'remaining_cost' | 'expected_net';
  /** 'total' bars start at zero; 'change' bars go from from_minor to to_minor. */
  kind: 'total' | 'change';
  /** Signed: negative when the line takes money away. */
  amount_minor: number;
  from_minor: number;
  to_minor: number;
}
/** Before the fault split is approved, only the lines up to 'loss' are present and fault_pct is null. */
export interface Valuation { case_id: string; currency: 'INR'; fault_pct: number | null; probability_pct: number | null; lines: ValuationLine[] }

/** POST /proposals/{id}/letter-check: fixed checks on the text as it is typed now. `must` stops an approval, also in the API. `fixed` is the same letter without the easy mistakes. */
export interface LetterCheck { items: { level: 'must' | 'look'; title: string; help: string; quote: string | null; easy: boolean }[]; fixed: string | null }

/** GET /cases/{id}/next: what the case waits for and who must act. null while an agent works, or when the case is over. */
export interface NextStep { step: { kind: 'decide' | 'stuck' | 'other_side' | 'papers'; title: string; text: string; who: { name: string; role: Role }[]; you: boolean; proposal_id?: string; they_wrote?: string | null } | null }

/** GET /cases/{id}/letters: both sides' letters and the payments, oldest first. `answers` gives for each of our answers the letter it belongs to. */
export interface Talk {
  talk: { from: 'us' | 'them'; kind: 'send_demand' | 'send_reply' | 'send_reminder' | 'court_notice' | 'reply' | 'offer' | 'payment'; text: string; amount_minor: number | null; at: string; document_id: string | null; attached: ReadDocument[] }[];
  answers: Record<string, string | null>;
}

export interface ReadDocument { id: string; type: string }
/** GET /cases/{id}/activity: what the agents are doing and did, oldest run first. */
export interface AgentRun { agent: Agent; proposal_id: string; status: 'ready' | 'needs_review' | 'blocked'; started_at: string; finished_at: string; documents: ReadDocument[] }
export interface Activity { running: { agent: Agent; started_at: string; documents: ReadDocument[] } | null; runs: AgentRun[];
  /** Suggestions from before the agents read the papers again. They no longer count and are only for the history. */
  earlier?: Proposal[] }

export type Level = 'high' | 'medium' | 'low';
/** The points add up to the score. `papers` is only there once the Prove agent has finished. */
export interface Confidence { score: number; level: Level; checks: { key: 'sources' | 'agreement' | 'papers' | 'support'; label: string; detail: string; /** Why it got these points. */ why?: string; points: number; max_points: number; /** Each thing that cost points, and what to do. */ issues?: { title: string; text: string; action: string }[] }[]; /** What the score means, and where it lost the most. */ summary?: string; scale?: string }
/** exact: the same words are on the page. close: the same facts in other words. missing: not found there. */
export interface CheckedSource extends Evidence { type: string; match: 'exact' | 'close' | 'missing' }
/** GET /cases/{id}/insights: how well the documents support the answers. GET /cases/{id}/report is the same as a PDF. */
export interface Insights {
  case_id: string;
  confidence: Confidence | null;
  /** Says why there is no score, when confidence is null. */
  no_score_reason: string | null;
  /** The last suggestion of each agent, in the order they work. */
  agents: { agent: Agent; proposal_id: string; status: 'ready' | 'needs_review' | 'blocked'; sources: CheckedSource[]; conflicts: string[] }[];
  missing: string[];
  notes: { tone: 'good' | 'warn' | 'info'; text: string }[];
  /** Special situations a person must settle, found by fixed checks. */
  cautions?: Caution[];
  /** True when the waiting decision needs a written reason. The API checks it too. */
  reason_needed?: boolean;
  /** The most fault the AI may suggest at this confidence. `lowered` is there when it first said more. */
  fault_limit?: FaultLimit | null;
}
export interface FaultLimit { proposal_id: string; pct: number; score: number; level: Confidence['level']; lowered: { said_pct: number; pct: number; score: number; level: Confidence['level'] } | null }
export interface Caution { key: 'same_insurer' | 'not_covered' | 'injury' | 'no_proof' | 'papers_differ' | 'copied_paper' | 'waiver' | 'paper_changed'; title: string; text: string; action: string; who: Role; sources: Evidence[] }

/** POST /cases/{id}/details: what the import in contract 1.0 cannot carry (Q-O1). Only before the agents start. */
export interface ClaimDetails { third_party_name: string; third_party_insurer: string; third_party_policy_no: string; third_party_contact: string; same_company: boolean; injury: 'yes' | 'no' | 'not_known' }

/** GET /cases/{id}/extras: the newest offer beside the choice to keep asking, and injury money, which stays apart from the claim. */
export interface Extras {
  case_id: string;
  offer: {
    id: string; amount_minor: number; status: 'open' | 'chosen' | 'accepted'; document_id: string; created_at: string; gives_up_minor: number;
    keep_asking: { recoverable_minor: number; probability_pct: number; remaining_cost_minor: number; expected_net_minor: number };
    /** The offer less what we expect to keep if we go on. Negative when the offer is worse. */
    better_by_minor: number;
    /** Who has a limit high enough to approve it. */
    approvers: string[]; /** Compliance must decide about it now. */ waiting?: boolean;
  } | null;
  injury: { paid_minor: number; share_minor: number | null; decision: 'follow_up' | 'leave_out' | null; reason: string | null } | null;
}

/** GET /finder/claims: old closed claims, read by fixed checks. `up_to_minor` is before anybody agreed who was at fault. */
export type FoundGroup = 'missed' | 'too_late' | 'asked' | 'own_fault' | 'nobody';
export interface OldClaim { claim_id: string; group: FoundGroup; quote: string | null; party: string | null; loss_date: string; days_left: number | null; up_to_minor: number | null; police_report: boolean }
export interface FinderPage { items: OldClaim[]; so_far: { read: number; missed: number; missed_minor: number; too_late: number; too_late_minor: number } }
export interface FinderOverview { total: number; opened: Record<string, string> }

/** GET /cases/{id}/replay: what the papers say, moment by moment. Null when they do not say enough for a drawing. */
export type ReplayKind = 'rear_end' | 'side_road' | 'reversing' | 'roll_back' | 'scrape' | 'narrow' | 'front' | 'lane_change' | 'roundabout' | 'u_turn' | 'falling_load';
export type Shape = 'car' | 'cab' | 'van' | 'minibus' | 'bus' | 'truck' | 'forklift';
export interface ReplayScene { doer: 'ours' | 'theirs'; side: 'left' | 'right'; lamp: 'red' | 'amber' | 'green' | null; together: boolean; still: 'ours' | 'theirs' | null }
export interface ReplayMoment { moment: 'before' | 'cause' | 'hit' | 'after'; at: number; text: string; type: string; source: Evidence }
export interface Replay {
  case_id: string; kind: ReplayKind; place: string | null;
  vehicles: Record<'ours' | 'theirs', { name: string | null; word: string; shape: Shape }>;
  /** Two versions when two papers do not agree. */
  versions: { label: string; scene: ReplayScene; moments: ReplayMoment[] }[];
  not_known: string[];
}

/** GET /notifications: what the signed-in person should know, newest first. It leaves the list by itself when the work is done. */
export interface Notice { id: string; kind: 'decide' | 'stuck' | 'limit' | 'closed'; case_id: string; name: string | null; title: string; text: string; at: string; read: boolean }
export interface Notices { items: Notice[]; new: number }

/** GET /assistant and POST /assistant/ask: Ask RecoverAI. `kind` says where the answer comes from: the AI model, the records, or a no. */
export interface AssistantHello { about: string; questions: string[]; case_id: string | null; guides?: number }
export interface AssistantSource { n: number; label: string; text: string; path: string | null; case_id: string | null; source: Evidence | null }
export interface AssistantAnswer {
  kind: 'ai' | 'records' | 'not_found' | 'refused' | 'talk'; answer: { text: string; sources: number[] }[]; sources: AssistantSource[];
  note: string | null; ask: { name: string; role: Role }[]; follow: string[]; case_id: string | null;
  steps?: string[]; // What the graph did, in plain words.
}
/** GET /guides and GET /guides/{id}: the company guides. A guide of another role has a name, but no parts. */
export interface GuideInfo { id: string; title: string; about: string; mine: boolean; roles: Role[]; parts: { key: string; title: string }[] }
export interface GuideText { id: string; title: string; about: string; roles: Role[]; parts: { key: string; title: string; text: string }[] }

/** POST /proposals/{id}/before-send: what they may say against our first letter. `say` is null when the papers give them nothing. */
export interface BeforeSend { say: string | null; source: Evidence | null; weak_point: string; help: string; model: string; made_at: string; papers: number }

/** POST /cheat/{trick}: a trick against the real guards, on a copy of a case. */
export type Trick = 'hidden_order' | 'changed_amount' | 'wrong_person' | 'used_photo' | 'invented_proof' | 'changed_history';
export interface CheatTarget { case_id: string; amount_minor: number; documents: ReadDocument[]; people: { id: string; name: string; role: Role }[]; photos: { document_id: string; case_id: string }[]; records: { id: string; case_id: string; who: string; decision: Decision; reason: string }[] }
export interface CheatTry { text?: string; amount_minor?: number; person?: string; decision_type?: 'demand_issue' | 'settlement'; document_id?: string; record?: string }
export interface CheatResult { caught: boolean; headline: string; guards: { name: string; stopped: boolean; detail: string }[] }

/** GET /cases/{id}/what-if: the money for every fault share from 0 to 100, calculated by the fixed rules. */
export interface WhatIf {
  /** The fault share now: confirmed by a person, or only suggested by the agent. */
  /** `change`: with the decision that waits (`proposal_id`), at once, or not at all (`why_not`). `suggested_pct` is what the AI said. */
  change?: 'decision' | 'now' | null; why_not?: string | null; proposal_id?: string | null; suggested_pct?: number | null; confirmed_by?: string | null;
  now_pct: number | null; confirmed: boolean; chance_pct: number; real_chance_pct: number; remaining_cost_minor: number; worth_from_pct: number | null;
  rows: { fault_pct: number; recoverable_minor: number; expected_net_minor: number; go_on: boolean }[];
}
/** GET /history/check: does every record still fit its seal? */
export interface HistoryCheck { records: number; ok: boolean; last_seal: string; wrong: { id: string; case_id: string; action: string } | null }

/** POST /login/code. */
/** Sign in with Microsoft: what the browser needs to start, and the checked account with the people it may choose. */
export interface MicrosoftStart { ticket: string; nonce: string; client_id: string; address: string; back_to: string }
export interface MicrosoftSeen { proof: string; name: string; people: string[] }
export interface CodeSent { ticket: string; sent_to: string; minutes: number; again_seconds: number }
export interface AdminPerson extends User { removed?: { at: string; by: string; reason: string } | null; only_one?: boolean; open_cases?: number }
/** GET /cases/{id}/court. `why_not` says why this case cannot be escalated now. `letter` is what would be sent. */
export interface CourtState {
  case_id: string; why_not: string | null; letter: string | null;
  court: { state: 'asked' | 'sending' | 'sent' | 'rejected' | 'failed'; proposal_id: string; reason: string; problem: string | null; letter: string; asked_by: string; asked_at: string; sent_at: string | null;
    waits_for: Role[]; people: { name: string; role: Role }[]; approved: { name: string; role: Role }[] } | null;
}

export interface Signature { name: string; role: string | null; at: string; strokes: number[][] }
/** GET /cases/{id}/agreement. `draft` is the text to sign, while a settlement letter waits for the signature of compliance. */
export interface AgreementState {
  case_id: string; draft: string | null;
  agreement: { id: string; state: 'manager' | 'their_signature' | 'complete' | 'rejected'; proposal_id: string; amount_minor: number; text: string; code: string; ours: Signature; theirs: Signature | null;
    check: { name: string; at: string; decision: 'approve' | 'reject'; reason: string } | null; /** The copies in Azure, in the folder of the claim. */ online?: string[] } | null;
}

/** GET /admin/overview: what is really running, for the admin pages. */
export interface AdminOverview {
  /** `removed` is there when this person has no access any more. `only_one`: nobody else has this role. */
  users: AdminPerson[];
  /** False when no key is set, so nobody can be removed. */
  can_remove?: boolean;
  approvers: { decision_type: DecisionType; roles: Role[] }[];
  events: CaseEvent[];
  settings: { name: string; value: string }[];
  services: { name: string; ok: boolean; note: string; state?: string }[];
  /** Pages for the people who look after the app. A url that starts with / belongs to the API. */
  tools?: { name: string; url: string; about: string }[];
}
/** GET /insights: the score of every case, for the queue. */
export interface CaseScore { case_id: string; score: number | null; level: Level | null; cautions?: string[] }

/** GET /metrics/portfolio exists in contract 1.0, but its fields are open (Q-O2). This is role A's proposal. */
export interface PortfolioMetrics {
  as_of: string;
  recovered_minor: number;
  open_recoverable_minor: number;
  open_cases: number;
  missed_cases: number;
  average_days_to_close: number | null;
  /** The last six months, oldest first, including months with 0. month is YYYY-MM. */
  recovered_by_month: { month: string; amount_minor: number }[];
  /** All seven open stages in order, including those with 0. */
  open_by_stage: { stage: Exclude<Stage, 'closed' | 'stopped'>; count: number; recoverable_minor: number }[];
  /** Open cases, nearest time limit first; cases with no known limit come first of all. At most 6. */
  deadlines: { case_id: string; limitation_date: string | null; days_left: number | null; recoverable_minor: number | null }[];
  waiting: { decision_type: DecisionType; count: number }[];
}

/** PROPOSED: GET /my-day. `days_left` is null when the time limit is not known. */
export interface DayRow { case_id: string; name: string | null; days_left: number | null; recoverable_minor: number | null }
export interface MyDay {
  decide: (DayRow & { decision_type: DecisionType; waiting_days: number; look_closer: string[] })[];
  /** Things a fixed check found that this role must settle, on cases where the next decision is not theirs. */
  settle: (DayRow & { title: string; action: string })[];
  limits: DayRow[];
  news: { case_id: string; name: string | null; kind: 'letter' | 'offer' | 'payment'; amount_minor: number | null; days_ago: number }[];
  missing: (DayRow & { items: string[] })[];
  others: { who: string; count: number }[];
}
/** PROPOSED: GET /cases/{id}/papers. `type` is null for something that is not a paper. */
export interface PaperRow { item: string; here: boolean; type: string | null; why: string; ask: string; documents: ReadDocument[]; added_later: boolean }
/** `files` is every file of the case. `other_side` is not a file: `lines` are the places in the papers that name them. */
export interface PaperFile { id: string; type: string; pages: number; added_at: string | null; added_by: string | null; read?: boolean }
/** A paper that was taken off the case. It can still be opened. `new_id` is the paper that replaced it. */
export interface RemovedPaper { id: string; type: string; pages: number; at: string; by: string | null; reason: string; new_id: string | null }
export interface PaperCheck { case_id: string; items: PaperRow[]; here: number; total: number; files?: PaperFile[]; other_side?: OtherSide | null;
  /** Why the papers cannot be changed any more, or null. `read_again`: a paper was changed after an agent read it. */
  locked?: string | null; removed?: RemovedPaper[]; read_again?: { text: string; why_not: string | null } | null }
export interface OtherSide { name: string | null; insurer: string | null; policy_no: string | null; contact: string | null; same_company: boolean | null; typed: boolean; lines: (Evidence & { type: string })[] }
