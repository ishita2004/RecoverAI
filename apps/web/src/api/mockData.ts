// Invented data only. Amounts are fixed replies that stand in for packages/rules; nothing here calculates them.
import type { AgentOutput, Case, CaseDetail, CaseEvent, DecisionType, Proposal, ProposalStatus, User } from './types';

const T = '2026-12-23T05:36:00Z';
const versions = (prompt: string) => ({ prompt, model: 'mock-model' });

// Authority limits are still undecided, so every limit is 0 here.
export const users: User[] = ([
  ['U-1', 'Asha Menon', 'specialist'], ['U-2', 'Imran Shaikh', 'manager'], ['U-3', 'Leela Nair', 'legal'],
  ['U-4', 'Tom Dsouza', 'finance'], ['U-5', 'Priya Das', 'compliance'], ['U-6', 'Dev Rao', 'admin'],
] as const).map(([id, name, role]) => ({ id, name, role, email: `${name.split(' ')[0].toLowerCase()}@example.com`, authority_limit_minor: 0, created_at: T }));

const mk = (n: number, c: Partial<Case>, other: string | null, more: Partial<CaseDetail> = {}): CaseDetail => ({
  id: `C-${n}`, claim_id: `CL-${n}`, stage: 'detect', owner_id: 'U-1', limitation_date: null, third_party_fault_pct: null,
  recoverable_minor: null, expected_net_minor: null, recovered_minor: 0, currency: 'INR', stop_reason: null, created_at: T, ...c,
  parties: other ? [{ id: `PT-${n}`, case_id: `C-${n}`, role: 'third_party', name: other, insurer: null, contact: null, created_at: T }] : [],
  facts: [], demands: [], payments: [], ...more,
});

export const cases = (): CaseDetail[] => [
  mk(1038, { stage: 'demand', limitation_date: '2027-01-18', third_party_fault_pct: 100, recoverable_minor: 44000000, expected_net_minor: 31500000 }, 'Northline Logistics', {
    facts: [{ id: 'F-1', case_id: 'C-1038', document_id: 'D-3', page: 1, value: 'Driver failed to stop', confidence_pct: 94, created_at: T }],
  }),
  mk(1031, { stage: 'negotiate', limitation_date: '2028-11-02', third_party_fault_pct: 80, recoverable_minor: 24000000, expected_net_minor: 14400000 }, 'K. Verma', {
    demands: [{ id: 'DM-2', case_id: 'C-1031', amount_minor: 24000000, currency: 'INR', status: 'sent', sent_at: '2026-12-10T09:00:00Z', created_at: T }],
  }),
  mk(1019, { stage: 'payment', limitation_date: '2028-06-09', third_party_fault_pct: 100, recoverable_minor: 3000000, expected_net_minor: 1900000, recovered_minor: 6000000 }, 'Citywide Cabs', {
    demands: [{ id: 'DM-1', case_id: 'C-1019', amount_minor: 9000000, currency: 'INR', status: 'sent', sent_at: '2026-11-20T09:00:00Z', created_at: T }],
    payments: [{ id: 'PY-1', case_id: 'C-1019', bank_reference: 'NEFT-DEMO-4471', amount_minor: 6000000, currency: 'INR', match_status: 'partial', created_at: '2026-12-22T08:10:00Z' }],
  }),
  mk(1042, { stage: 'prove', limitation_date: '2029-03-13' }, 'R. Pillai', {
    facts: [
      { id: 'F-2', case_id: 'C-1042', document_id: 'D-7', page: 2, value: 'Third party failed to give way', confidence_pct: 92, created_at: T },
      { id: 'F-3', case_id: 'C-1042', document_id: 'D-1', page: 1, value: 'Other car came out of the side road', confidence_pct: 81, created_at: T },
    ],
  }),
  mk(1047, { stage: 'check' }, 'Unknown driver'),
  mk(1026, { stage: 'value', limitation_date: '2028-02-27', third_party_fault_pct: 20, recoverable_minor: 600000, expected_net_minor: -440000 }, 'S. Iyer'),
  mk(1050, { stage: 'detect', limitation_date: '2029-12-02', owner_id: null }, null),
];

export const doc = (id: string, page: number, fact: string) => ({ document_id: id, page, fact });

export const proposal = (id: string, decision_type: DecisionType | null, status: ProposalStatus, prompt: string, output: Omit<AgentOutput, 'versions'>): Proposal => ({
  id, case_id: output.case_id, agent: output.agent, decision_type, status, created_at: T, versions: versions(prompt),
  output: { ...output, versions: versions(prompt) } as AgentOutput,
});

export const proposals = (): Proposal[] => [
  proposal('P-1', null, 'not_required', 'detection-1', { case_id: 'C-1042', agent: 'detection', status: 'ready', conflicts: [],
    proposal: { recovery_flag: true, third_party_name: 'R. Pillai', reason: 'The claim notes say another car came out of a side road.' },
    evidence: [doc('D-1', 1, 'Other car came out of the side road')] }),
  proposal('P-2', null, 'not_required', 'eligibility-1', { case_id: 'C-1042', agent: 'eligibility', status: 'ready', conflicts: [],
    proposal: { result: 'eligible', clause: null }, evidence: [doc('D-1', 1, 'Other car came out of the side road')] }),
  proposal('P-3', 'fault_split', 'pending', 'liability-3', { case_id: 'C-1042', agent: 'liability', status: 'needs_review',
    proposal: { third_party_fault_pct: 70, checklist: [{ item: 'Police report', available: true }, { item: 'Witness statements', available: true }, { item: 'Photos of the damage', available: false }] },
    evidence: [doc('D-7', 2, 'Third party failed to give way'), doc('D-1', 1, 'Other car came out of the side road')],
    conflicts: ['Witness 1: the signal was green for our customer', 'Witness 2: the signal was red for our customer'] }),
  proposal('P-4', 'demand_issue', 'pending', 'negotiation-1', { case_id: 'C-1038', agent: 'negotiation', status: 'ready', conflicts: [],
    proposal: { kind: 'demand', recipient: 'Northline Logistics', amount_minor: 44000000, currency: 'INR', attachment_ids: ['D-3'],
      letter_text: `To: Northline Logistics

Our customer's vehicle was damaged in a collision with your vehicle. The police report records that your driver failed to stop.

We have paid our customer for this loss and now ask you to repay ₹4,40,000.

Please reply to this letter with your payment or your reasons for disputing it.` },
    evidence: [doc('D-3', 1, 'Driver failed to stop')] }),
  proposal('P-5', 'reply_issue', 'pending', 'negotiation-1', { case_id: 'C-1031', agent: 'negotiation', status: 'needs_review', conflicts: [],
    proposal: { kind: 'reply', recipient: 'K. Verma', amount_minor: 24000000, currency: 'INR', attachment_ids: [],
      letter_text: `To: K. Verma

Thank you for your reply. You asked how the amount was reached.

The repair bill is attached to our first letter. We still ask you to repay ₹2,40,000.` },
    evidence: [doc('D-9', 1, 'Please explain how you reached this amount')] }),
  proposal('P-6', 'payment_mismatch', 'pending', 'payment-1', { case_id: 'C-1019', agent: 'payment', status: 'needs_review', conflicts: [],
    proposal: { payment_id: 'PY-1', demand_id: 'DM-1', match: 'partial', balance_minor: 3000000 }, evidence: [] }),
  proposal('P-7', 'eligibility_unclear', 'pending', 'eligibility-1', { case_id: 'C-1047', agent: 'eligibility', status: 'needs_review',
    proposal: { result: 'unclear', clause: 'Recovery waived for named partners' }, evidence: [doc('D-11', 1, 'Recovery waived for named partners')],
    conflicts: ['Claim notes: the driver works for a partner', 'Policy file: no partner is named'] }),
  proposal('P-8', 'write_off', 'pending', 'valuation-1', { case_id: 'C-1026', agent: 'valuation', status: 'ready', conflicts: [],
    proposal: { recommendation: 'write_off', explanation: 'The cost still to spend is more than we expect to get back.' }, evidence: [doc('D-12', 1, 'Our customer changed lane without signalling')] }),
];

/** Sent once the 70% fault split on the sample claim is approved. */
export const demand1042 = () => [
  proposal('P-9', null, 'not_required', 'valuation-1', { case_id: 'C-1042', agent: 'valuation', status: 'ready', conflicts: [],
    proposal: { recommendation: 'pursue', explanation: 'The police report supports the claim and the expected net recovery is above the remaining cost.' },
    evidence: [doc('D-7', 2, 'Third party failed to give way')] }),
  proposal('P-10', 'demand_issue', 'pending', 'negotiation-1', { case_id: 'C-1042', agent: 'negotiation', status: 'ready', conflicts: [],
    proposal: { kind: 'demand', recipient: 'R. Pillai', amount_minor: 12600000, currency: 'INR', attachment_ids: ['D-7'],
      letter_text: `To: R. Pillai

Our customer's car was damaged when you entered the junction from the side road. The police report records that you failed to give way.

We have paid our customer for this loss and now ask you to repay ₹1,26,000.

Please reply to this letter with your payment or your reasons for disputing it.` },
    evidence: [doc('D-7', 2, 'Third party failed to give way')] }),
];

// Page breaks are form feeds, as in packages/documents.
export const documents: Record<string, string> = {
  'D-1': 'CLAIM NOTES, CL-1042\n\nCustomer called about damage to the left front of the car. Repairs approved and paid.\n\nCustomer said: Other car came out of the side road. No photos sent yet.',
  'D-3': 'POLICE REPORT, CL-1038\n\nThe insured vehicle was standing at the signal.\n\nDriver failed to stop and hit the insured vehicle from behind.',
  'D-7': 'POLICE REPORT, CL-1042\n\nPlace: junction of the main road and a side road.\nTwo vehicles involved.\fSTATEMENT OF ATTENDING OFFICER\n\nBoth vehicles were at the junction when I arrived.\n\nThird party failed to give way when entering the junction from the side road.\n\nWitness 1 said the signal was green for the insured vehicle.\nWitness 2 said the signal was red for the insured vehicle.',
  'D-9': 'REPLY FROM K. VERMA\n\nI received your letter. Please explain how you reached this amount.',
  'D-11': 'POLICY FILE, CL-1047\n\nClause 14. Recovery waived for named partners.',
  'D-12': 'CLAIM NOTES, CL-1026\n\nOur customer changed lane without signalling. The other car braked late.',
};

export const events = (): CaseEvent[] => ([
  ['C-1042', 'U-1', 'claim_imported', { claim_id: 'CL-1042' }, '05:36'],
  ['C-1042', 'detection', 'proposal_created', { proposal_id: 'P-1' }, '05:37'],
  ['C-1042', 'eligibility', 'proposal_created', { proposal_id: 'P-2' }, '05:39'],
  ['C-1042', 'system', 'limitation_date_set', { limitation_date: '2029-03-13' }, '05:40'],
  ['C-1042', 'liability', 'proposal_created', { proposal_id: 'P-3' }, '05:42'],
  ['C-1038', 'negotiation', 'proposal_created', { proposal_id: 'P-4' }, '05:50'],
  ['C-1031', 'negotiation', 'proposal_created', { proposal_id: 'P-5' }, '05:52'],
  ['C-1019', 'payment', 'proposal_created', { proposal_id: 'P-6' }, '05:55'],
] as [string, string, string, Record<string, unknown>, string][]).map(([case_id, actor, action, details, t], i) =>
  ({ id: `E-${i + 1}`, case_id, actor, action, details, created_at: `2026-12-23T${t}:00Z` }));
