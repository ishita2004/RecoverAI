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

export interface ReadDocument { id: string; type: string }
/** GET /cases/{id}/activity: what the agents are doing and did, oldest run first. */
export interface AgentRun { agent: Agent; proposal_id: string; status: 'ready' | 'needs_review' | 'blocked'; started_at: string; finished_at: string; documents: ReadDocument[] }
export interface Activity { running: { agent: Agent; started_at: string; documents: ReadDocument[] } | null; runs: AgentRun[] }

export type Level = 'high' | 'medium' | 'low';
/** The points add up to the score. `papers` is only there once the Prove agent has finished. */
export interface Confidence { score: number; level: Level; checks: { key: 'sources' | 'agreement' | 'papers' | 'support'; label: string; detail: string; points: number; max_points: number }[] }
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
}
export interface Caution { key: 'same_insurer' | 'not_covered' | 'injury' | 'no_proof' | 'papers_differ' | 'copied_paper'; title: string; text: string; action: string; who: Role; sources: Evidence[] }

/** POST /cases/{id}/details: what the import in contract 1.0 cannot carry (Q-O1). Only before the agents start. */
export interface ClaimDetails { third_party_name: string; third_party_insurer: string; same_company: boolean; injury: 'yes' | 'no' | 'not_known' }

/** GET /cases/{id}/extras: the newest offer beside the choice to keep asking, and injury money, which stays apart from the claim. */
export interface Extras {
  case_id: string;
  offer: {
    id: string; amount_minor: number; status: 'open' | 'chosen' | 'accepted'; document_id: string; created_at: string; gives_up_minor: number;
    keep_asking: { recoverable_minor: number; probability_pct: number; remaining_cost_minor: number; expected_net_minor: number };
    /** The offer less what we expect to keep if we go on. Negative when the offer is worse. */
    better_by_minor: number;
    /** Who has a limit high enough to approve it. */
    approvers: string[];
  } | null;
  injury: { paid_minor: number; share_minor: number | null; decision: 'follow_up' | 'leave_out' | null; reason: string | null } | null;
}

/** GET /admin/overview: what is really running, for the admin pages. */
export interface AdminOverview {
  users: User[];
  approvers: { decision_type: DecisionType; roles: Role[] }[];
  events: CaseEvent[];
  settings: { name: string; value: string }[];
  services: { name: string; ok: boolean; note: string }[];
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
