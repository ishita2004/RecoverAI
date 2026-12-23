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
