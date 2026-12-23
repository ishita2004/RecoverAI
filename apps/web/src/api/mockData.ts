// Invented data only. Amounts are fixed replies that stand in for packages/rules; nothing here calculates them.
import type { Agent, AgentOutput, Case, CaseDetail, CaseDocument, CaseEvent, DecisionType, Demand, EligibilityProposal, Evidence, NegotiationProposal, Payment, PaymentProposal, Proposal, ProposalStatus, Stage, User } from './types';

const versions = (prompt: string) => ({ prompt, model: 'mock-model' });
export const later = (time: string, seconds: number) => new Date(Date.parse(time) + seconds * 1000).toISOString();

// Authority limits are still undecided, so every limit is 0 here.
export const users: User[] = ([
  ['U-1', 'Asha Menon', 'specialist'], ['U-2', 'Imran Shaikh', 'manager'], ['U-3', 'Leela Nair', 'legal'],
  ['U-4', 'Tom Dsouza', 'finance'], ['U-5', 'Priya Das', 'compliance'], ['U-6', 'Dev Rao', 'admin'],
] as const).map(([id, name, role]) => ({ id, name, role, email: `${name.split(' ')[0].toLowerCase()}@example.com`, authority_limit_minor: 0, created_at: '2026-07-01T04:00:00Z' }));

// ------------------------------------------------------------------ cases

const mk = (n: number, created_at: string, c: Partial<Case>, other: string | null, more: Partial<CaseDetail> = {}, insurer: string | null = null): CaseDetail => ({
  id: `C-${n}`, claim_id: `CL-${n}`, stage: 'detect', owner_id: 'U-1', limitation_date: null, third_party_fault_pct: null,
  recoverable_minor: null, expected_net_minor: null, recovered_minor: 0, currency: 'INR', stop_reason: null, created_at, ...c,
  parties: other ? [{ id: `PT-${n}`, case_id: `C-${n}`, role: 'third_party', name: other, insurer, contact: null, created_at }] : [],
  facts: [], demands: [], payments: [], ...more,
});
const fact = (id: string, n: number, document_id: string, page: number, value: string, confidence_pct: number, created_at: string) => ({ id, case_id: `C-${n}`, document_id, page, value, confidence_pct, created_at });
const demand = (id: string, n: number, amount_minor: number, sent_at: string): Demand => ({ id, case_id: `C-${n}`, amount_minor, currency: 'INR', status: 'sent', sent_at, created_at: sent_at });
const payment = (id: string, n: number, bank_reference: string, amount_minor: number, match_status: string, created_at: string): Payment => ({ id, case_id: `C-${n}`, bank_reference, amount_minor, currency: 'INR', match_status, created_at });

export const cases = (): CaseDetail[] => [
  mk(1008, '2026-07-06T06:29:00Z', { stage: 'closed', limitation_date: '2029-06-30', third_party_fault_pct: 100, recoverable_minor: 0, expected_net_minor: 0, recovered_minor: 7500000 }, 'Sunrise Couriers', {
    facts: [fact('F-4', 1008, 'D-22', 1, 'The van driver said he reversed without looking', 96, '2026-07-06T06:30:20Z')],
    demands: [demand('DM-3', 1008, 7500000, '2026-07-08T05:12:31Z')],
    payments: [payment('PY-2', 1008, 'NEFT-DEMO-3108', 7500000, 'full', '2026-09-18T07:20:00Z')],
  }),
  mk(1012, '2026-07-21T05:02:00Z', { stage: 'closed', limitation_date: '2029-07-11', third_party_fault_pct: 60, recoverable_minor: 0, expected_net_minor: 0, recovered_minor: 9000000 }, 'Metro Tiles', {
    facts: [fact('F-5', 1012, 'D-25', 2, 'The truck changed lane without a signal', 90, '2026-07-21T05:03:20Z')],
    demands: [demand('DM-4', 1012, 9000000, '2026-07-27T06:40:11Z')],
    payments: [
      payment('PY-3', 1012, 'NEFT-DEMO-3377', 4000000, 'partial', '2026-09-30T09:05:00Z'),
      payment('PY-4', 1012, 'NEFT-DEMO-3920', 5000000, 'full', '2026-10-29T10:15:00Z'),
    ],
  }, 'Lotus Demo Insurance'),
  mk(1015, '2026-08-11T07:10:00Z', { stage: 'stopped', limitation_date: '2029-08-04', stop_reason: 'Not eligible: the policy does not allow recovery from a family member who was driving with permission.' }, 'A. Fernandes'),
  mk(1034, '2026-12-01T08:00:00Z', { stage: 'negotiate', limitation_date: '2029-10-14', third_party_fault_pct: 90, recoverable_minor: 19800000, expected_net_minor: 12960000 }, 'Harbour Foods', {
    facts: [fact('F-6', 1034, 'D-19', 1, 'The delivery truck crossed the centre line', 93, '2026-12-01T08:01:20Z')],
    demands: [demand('DM-5', 1034, 19800000, '2026-12-04T05:30:41Z')],
  }, 'Banyan Demo Insurance'),
  mk(1038, '2026-12-09T05:40:00Z', { stage: 'demand', limitation_date: '2027-01-18', third_party_fault_pct: 100, recoverable_minor: 44000000, expected_net_minor: 31500000 }, 'Northline Logistics', {
    facts: [fact('F-1', 1038, 'D-3', 1, 'Driver failed to stop', 94, '2026-12-09T05:41:20Z')],
  }),
  mk(1031, '2026-11-27T06:15:00Z', { stage: 'negotiate', limitation_date: '2028-11-02', third_party_fault_pct: 80, recoverable_minor: 24000000, expected_net_minor: 14400000 }, 'K. Verma', {
    demands: [demand('DM-2', 1031, 24000000, '2026-12-10T09:00:01Z')],
  }),
  mk(1019, '2026-10-19T04:45:00Z', { stage: 'payment', limitation_date: '2028-06-09', third_party_fault_pct: 100, recoverable_minor: 3000000, expected_net_minor: 1900000, recovered_minor: 6000000 }, 'Citywide Cabs', {
    demands: [demand('DM-1', 1019, 9000000, '2026-10-22T09:00:01Z')],
    payments: [payment('PY-1', 1019, 'NEFT-DEMO-4471', 6000000, 'partial', '2026-12-22T08:10:00Z')],
  }),
  mk(1042, '2026-12-14T05:36:00Z', { stage: 'prove', limitation_date: '2029-03-13' }, 'R. Pillai', {
    facts: [
      fact('F-2', 1042, 'D-7', 2, 'Third party failed to give way', 92, '2026-12-14T05:37:20Z'),
      fact('F-3', 1042, 'D-1', 1, 'Other car came out of the side road', 81, '2026-12-14T05:37:10Z'),
    ],
  }),
  mk(1047, '2026-12-18T10:05:00Z', { stage: 'check' }, 'Unknown driver'),
  mk(1026, '2026-11-25T09:20:00Z', { stage: 'value', limitation_date: '2028-02-27', third_party_fault_pct: 20, recoverable_minor: 600000, expected_net_minor: -440000 }, 'S. Iyer'),
  mk(1050, '2026-12-22T11:30:00Z', { stage: 'detect', limitation_date: '2029-12-02', owner_id: null }, null),
];

/** What the rules use for each case. The chance and the cost are testing values, because nobody provides them yet. */
export interface Claim { paid: number; deductible: number; salvage: number; probability_pct: number; remaining_cost: number }
export const claims: Record<string, Claim> = {
  'C-1008': { paid: 7000000, deductible: 500000, salvage: 0, probability_pct: 100, remaining_cost: 0 },
  'C-1012': { paid: 15500000, deductible: 1000000, salvage: 1500000, probability_pct: 100, remaining_cost: 0 },
  'C-1015': { paid: 4200000, deductible: 300000, salvage: 0, probability_pct: 60, remaining_cost: 800000 },
  'C-1019': { paid: 8500000, deductible: 500000, salvage: 0, probability_pct: 70, remaining_cost: 200000 },
  'C-1026': { paid: 2800000, deductible: 200000, salvage: 0, probability_pct: 60, remaining_cost: 800000 },
  'C-1031': { paid: 31000000, deductible: 1000000, salvage: 2000000, probability_pct: 65, remaining_cost: 1200000 },
  'C-1034': { paid: 22500000, deductible: 1500000, salvage: 2000000, probability_pct: 70, remaining_cost: 900000 },
  'C-1038': { paid: 45000000, deductible: 1000000, salvage: 2000000, probability_pct: 75, remaining_cost: 1500000 },
  'C-1042': { paid: 19000000, deductible: 1000000, salvage: 2000000, probability_pct: 60, remaining_cost: 800000 },
  'C-1047': { paid: 6400000, deductible: 500000, salvage: 0, probability_pct: 60, remaining_cost: 800000 },
  'C-1050': { paid: 8000000, deductible: 500000, salvage: 500000, probability_pct: 60, remaining_cost: 800000 },
};

// ------------------------------------------------------------------ documents

/** Page breaks in `text` are form feeds, as in packages/documents. */
export const documents: (Pick<CaseDocument, 'id' | 'case_id' | 'type' | 'created_at'> & { text: string })[] = ([
  ['D-21', 'C-1008', 'claim_notes', '2026-07-06T06:30:10Z', "CLAIM NOTES, CL-1008\n\nThe car was parked outside the customer's office.\n\nCustomer said: A delivery van reversed into my parked car. The name on the van was Sunrise Couriers."],
  ['D-22', 'C-1008', 'police_report', '2026-07-06T06:30:20Z', 'POLICE REPORT, CL-1008\n\nThe insured car was parked and empty.\n\nThe van driver said he reversed without looking.'],
  ['D-23', 'C-1008', 'repair_bill', '2026-07-06T06:30:30Z', 'REPAIR BILL, CL-1008\n\nRear door and side panel replaced.\nTotal bill: ₹75,000'],
  ['D-24', 'C-1012', 'claim_notes', '2026-07-21T05:03:10Z', 'CLAIM NOTES, CL-1012\n\nCustomer said: A Metro Tiles truck moved into my lane and hit my car. Customer was slow to brake.'],
  ['D-25', 'C-1012', 'police_report', '2026-07-21T05:03:20Z', 'POLICE REPORT, CL-1012\n\nPlace: ring road, second lane.\nTwo vehicles involved.\fSTATEMENTS\n\nWitness 1: The truck changed lane without a signal.\n\nWitness 2: The car behind was late to brake.'],
  ['D-26', 'C-1012', 'repair_bill', '2026-07-21T05:03:30Z', 'REPAIR BILL, CL-1012\n\nFront of the car rebuilt.\nTotal bill: ₹1,65,000\nOld parts sold for: ₹15,000'],
  ['D-27', 'C-1015', 'claim_notes', '2026-08-11T07:11:10Z', 'CLAIM NOTES, CL-1015\n\nCustomer said: My brother was driving and hit the gate post. I gave him the keys.\n\nName of the driver: A. Fernandes.'],
  ['D-28', 'C-1015', 'policy', '2026-08-11T07:11:20Z', 'POLICY FILE, CL-1015\n\nClause 9. No recovery from a family member who was driving with permission.'],
  ['D-13', 'C-1019', 'claim_notes', '2026-10-19T04:46:10Z', 'CLAIM NOTES, CL-1019\n\nCustomer said: A Citywide taxi hit my car from behind while I was waiting to turn.'],
  ['D-14', 'C-1019', 'police_report', '2026-10-19T04:46:20Z', 'POLICE REPORT, CL-1019\n\nThe insured car was waiting to turn.\n\nThe taxi driver was following too closely and could not stop.'],
  ['D-12', 'C-1026', 'claim_notes', '2026-11-25T09:21:10Z', 'CLAIM NOTES, CL-1026\n\nOur customer changed lane without signalling. The other car braked late.\n\nName of the other driver: S. Iyer.'],
  ['D-15', 'C-1031', 'claim_notes', '2026-11-27T06:16:10Z', 'CLAIM NOTES, CL-1031\n\nCustomer said: The other car turned across my path at the crossing. The driver gave his name as K. Verma.'],
  ['D-16', 'C-1031', 'police_report', '2026-11-27T06:16:20Z', 'POLICE REPORT, CL-1031\n\nK. Verma turned right in front of the insured car.\n\nThe insured car was driving slightly above the speed limit.'],
  ['D-17', 'C-1031', 'repair_bill', '2026-11-27T06:16:30Z', 'REPAIR BILL, CL-1031\n\nFront axle and engine cover replaced.\nTotal bill: ₹3,20,000\nOld parts sold for: ₹20,000'],
  ['D-9', 'C-1031', 'letter', '2026-12-21T08:30:00Z', 'REPLY FROM K. VERMA\n\nI received your letter. Please explain how you reached this amount.'],
  ['D-18', 'C-1034', 'claim_notes', '2026-12-01T08:01:10Z', 'CLAIM NOTES, CL-1034\n\nCustomer said: A Harbour Foods truck came onto my side of the road.'],
  ['D-19', 'C-1034', 'police_report', '2026-12-01T08:01:20Z', 'POLICE REPORT, CL-1034\n\nThe delivery truck crossed the centre line in the bend.\n\nThe insured car was close to the centre line.'],
  ['D-20', 'C-1034', 'repair_bill', '2026-12-01T08:01:30Z', 'REPAIR BILL, CL-1034\n\nLeft side of the car rebuilt.\nTotal bill: ₹2,40,000\nOld parts sold for: ₹20,000'],
  ['D-2', 'C-1038', 'claim_notes', '2026-12-09T05:41:10Z', 'CLAIM NOTES, CL-1038\n\nCustomer said: I was standing at the red signal when a Northline truck hit me from behind.'],
  ['D-3', 'C-1038', 'police_report', '2026-12-09T05:41:20Z', 'POLICE REPORT, CL-1038\n\nThe insured vehicle was standing at the signal.\n\nDriver failed to stop and hit the insured vehicle from behind.'],
  ['D-1', 'C-1042', 'claim_notes', '2026-12-14T05:37:10Z', 'CLAIM NOTES, CL-1042\n\nCustomer called about damage to the left front of the car. Repairs approved and paid.\n\nCustomer said: Other car came out of the side road. No photos sent yet.'],
  ['D-7', 'C-1042', 'police_report', '2026-12-14T05:37:20Z', 'POLICE REPORT, CL-1042\n\nPlace: junction of the main road and a side road.\nTwo vehicles involved.\fSTATEMENT OF ATTENDING OFFICER\n\nBoth vehicles were at the junction when I arrived.\n\nThird party failed to give way when entering the junction from the side road.\n\nWitness 1 said the signal was green for the insured vehicle.\nWitness 2 said the signal was red for the insured vehicle.'],
  ['D-10', 'C-1047', 'claim_notes', '2026-12-18T10:06:10Z', 'CLAIM NOTES, CL-1047\n\nCustomer said: The other driver hit my car in the car park. He told me he works for one of your partners. He did not give his name.'],
  ['D-11', 'C-1047', 'policy', '2026-12-18T10:06:20Z', 'POLICY FILE, CL-1047\n\nClause 14. Recovery waived for named partners.'],
] as const).map(([id, case_id, type, created_at, text]) => ({ id, case_id, type, created_at, text }));

// ------------------------------------------------------------------ suggestions from the agents

const doc = (id: string, page: number, fact: string): Evidence => ({ document_id: id, page, fact });

const proposal = (id: string, created_at: string, decision_type: DecisionType | null, status: ProposalStatus, prompt: string, output: Omit<AgentOutput, 'versions'>): Proposal => ({
  id, case_id: output.case_id, agent: output.agent, decision_type, status, created_at, versions: versions(prompt),
  output: { ...output, versions: versions(prompt) } as AgentOutput,
});

/** One short function per agent, so each suggestion below fits on a few lines. */
const agents = (case_id: string) => ({
  find: (id: string, at: string, name: string, reason: string, evidence: Evidence[]) =>
    proposal(id, at, null, 'not_required', 'detection-1', { case_id, agent: 'detection', status: 'ready', conflicts: [], evidence, proposal: { recovery_flag: true, third_party_name: name, reason } }),
  check: (id: string, at: string, result: EligibilityProposal['result'], clause: string | null, evidence: Evidence[], conflicts: string[] = []) =>
    proposal(id, at, result === 'unclear' ? 'eligibility_unclear' : null, result === 'unclear' ? 'pending' : 'not_required', 'eligibility-1',
      { case_id, agent: 'eligibility', status: result === 'unclear' ? 'needs_review' : 'ready', conflicts, evidence, proposal: { result, clause } }),
  prove: (id: string, at: string, status: ProposalStatus, pct: number, have: string[], missing: string[], evidence: Evidence[], conflicts: string[] = []) =>
    proposal(id, at, 'fault_split', status, 'liability-3', { case_id, agent: 'liability', status: conflicts.length ? 'needs_review' : 'ready', conflicts, evidence,
      proposal: { third_party_fault_pct: pct, checklist: [...have.map((item) => ({ item, available: true })), ...missing.map((item) => ({ item, available: false }))] } }),
  value: (id: string, at: string, explanation: string, evidence: Evidence[], recommendation: 'pursue' | 'write_off' = 'pursue') =>
    proposal(id, at, recommendation === 'write_off' ? 'write_off' : null, recommendation === 'write_off' ? 'pending' : 'not_required', 'valuation-1',
      { case_id, agent: 'valuation', status: 'ready', conflicts: [], evidence, proposal: { recommendation, explanation } }),
  ask: (id: string, at: string, status: ProposalStatus, letter: Pick<NegotiationProposal, 'kind' | 'recipient' | 'amount_minor' | 'letter_text' | 'attachment_ids'>, evidence: Evidence[]) =>
    proposal(id, at, letter.kind === 'demand' ? 'demand_issue' : 'reply_issue', status, 'negotiation-1',
      { case_id, agent: 'negotiation', status: letter.kind === 'demand' ? 'ready' : 'needs_review', conflicts: [], evidence, proposal: { ...letter, currency: 'INR' } }),
  collect: (id: string, at: string, status: ProposalStatus, result: PaymentProposal) =>
    proposal(id, at, result.match === 'full' ? null : 'payment_mismatch', status, 'payment-1',
      { case_id, agent: 'payment', status: result.match === 'full' ? 'ready' : 'needs_review', conflicts: [], evidence: [], proposal: result }),
});

const demandLetter = (recipient: string, amount_minor: number, amount: string, cause: string, attachment_ids: string[]) => ({
  kind: 'demand' as const, recipient, amount_minor, attachment_ids,
  letter_text: `To: ${recipient}\n\n${cause}\n\nWe have paid our customer for this loss and now ask you to repay ${amount}.\n\nPlease reply to this letter with your payment or your reasons for disputing it.`,
});

export const proposals = (): Proposal[] => {
  const [a1008, a1012, a1015, a1019, a1026, a1031, a1034, a1038, a1042, a1047] = [1008, 1012, 1015, 1019, 1026, 1031, 1034, 1038, 1042, 1047].map((n) => agents(`C-${n}`));
  return [
    a1008.find('P-11', '2026-07-06T06:31:05Z', 'Sunrise Couriers', 'The claim notes say a delivery van reversed into the parked car.', [doc('D-21', 1, 'A delivery van reversed into my parked car')]),
    a1008.check('P-12', '2026-07-06T06:31:14Z', 'eligible', null, [doc('D-21', 1, 'A delivery van reversed into my parked car')]),
    a1008.prove('P-13', '2026-07-06T06:31:28Z', 'approved', 100, ['Police report', 'Repair bill'], ['Photos of the damage'], [doc('D-22', 1, 'The van driver said he reversed without looking')]),
    a1008.value('P-14', '2026-07-07T05:20:18Z', 'The other driver admitted the mistake, so the claim is strong and worth asking for.', [doc('D-22', 1, 'The insured car was parked and empty')]),
    a1008.ask('P-15', '2026-07-07T05:20:31Z', 'approved', demandLetter('Sunrise Couriers', 7500000, '₹75,000', "Your van reversed into our customer's parked car. The police report records that your driver did not look.", ['D-22', 'D-23']), [doc('D-22', 1, 'The van driver said he reversed without looking')]),
    a1008.collect('P-16', '2026-09-18T07:20:12Z', 'not_required', { payment_id: 'PY-2', demand_id: 'DM-3', match: 'full', balance_minor: 0 }),

    a1012.find('P-17', '2026-07-21T05:04:05Z', 'Metro Tiles', 'The claim notes say a truck moved into our customer\'s lane.', [doc('D-24', 1, 'A Metro Tiles truck moved into my lane')]),
    a1012.check('P-18', '2026-07-21T05:04:14Z', 'eligible', null, [doc('D-24', 1, 'A Metro Tiles truck moved into my lane')]),
    a1012.prove('P-19', '2026-07-21T05:04:28Z', 'changed', 60, ['Police report', 'Witness statements', 'Repair bill'], ['Photos of the damage'],
      [doc('D-25', 2, 'The truck changed lane without a signal'), doc('D-25', 2, 'The car behind was late to brake')], ['Witness 1: the truck caused it', 'Witness 2: our customer was late to brake']),
    a1012.value('P-20', '2026-07-24T09:10:18Z', 'We expect to get back more than it costs, even with a shared fault.', [doc('D-25', 2, 'The truck changed lane without a signal')]),
    a1012.ask('P-21', '2026-07-24T09:10:31Z', 'approved', demandLetter('Metro Tiles', 9000000, '₹90,000', "Your truck moved into our customer's lane without a signal and damaged the car. We ask only for your share of the loss.", ['D-25', 'D-26']), [doc('D-25', 2, 'The truck changed lane without a signal')]),
    a1012.collect('P-22', '2026-09-30T09:05:12Z', 'approved', { payment_id: 'PY-3', demand_id: 'DM-4', match: 'partial', balance_minor: 5000000 }),
    a1012.collect('P-23', '2026-10-29T10:15:12Z', 'not_required', { payment_id: 'PY-4', demand_id: 'DM-4', match: 'full', balance_minor: 0 }),

    a1015.find('P-24', '2026-08-11T07:12:05Z', 'A. Fernandes', 'The claim notes say another person was driving.', [doc('D-27', 1, 'My brother was driving and hit the gate post')]),
    a1015.check('P-25', '2026-08-11T07:12:14Z', 'not_eligible', 'No recovery from a family member who was driving with permission', [doc('D-28', 1, 'No recovery from a family member who was driving with permission'), doc('D-27', 1, 'I gave him the keys')]),

    a1019.find('P-26', '2026-10-19T04:47:05Z', 'Citywide Cabs', 'The claim notes say a taxi hit the car from behind.', [doc('D-13', 1, 'A Citywide taxi hit my car from behind')]),
    a1019.check('P-27', '2026-10-19T04:47:14Z', 'eligible', null, [doc('D-13', 1, 'A Citywide taxi hit my car from behind')]),
    a1019.prove('P-28', '2026-10-19T04:47:28Z', 'approved', 100, ['Police report'], ['Photos of the damage'], [doc('D-14', 1, 'The taxi driver was following too closely')]),
    a1019.value('P-29', '2026-10-20T06:05:18Z', 'The police report is clear, so the claim is worth asking for.', [doc('D-14', 1, 'The insured car was waiting to turn')]),
    a1019.ask('P-30', '2026-10-20T06:05:31Z', 'approved', demandLetter('Citywide Cabs', 9000000, '₹90,000', "Your taxi hit our customer's car from behind. The police report records that your driver was following too closely.", ['D-14']), [doc('D-14', 1, 'The taxi driver was following too closely')]),
    a1019.collect('P-6', '2026-12-22T08:10:12Z', 'pending', { payment_id: 'PY-1', demand_id: 'DM-1', match: 'partial', balance_minor: 3000000 }),

    a1026.find('P-31', '2026-11-25T09:22:05Z', 'S. Iyer', 'The claim notes say the other car braked late.', [doc('D-12', 1, 'The other car braked late')]),
    a1026.check('P-32', '2026-11-25T09:22:14Z', 'eligible', null, [doc('D-12', 1, 'The other car braked late')]),
    a1026.prove('P-33', '2026-11-25T09:22:28Z', 'approved', 20, [], ['Police report', 'Photos of the damage'], [doc('D-12', 1, 'Our customer changed lane without signalling'), doc('D-12', 1, 'The other car braked late')]),
    a1026.value('P-8', '2026-12-15T10:40:18Z', 'The cost still to spend is more than we expect to get back.', [doc('D-12', 1, 'Our customer changed lane without signalling')], 'write_off'),

    a1031.find('P-34', '2026-11-27T06:17:05Z', 'K. Verma', 'The claim notes say the other car turned across our customer\'s path.', [doc('D-15', 1, 'The other car turned across my path')]),
    a1031.check('P-35', '2026-11-27T06:17:14Z', 'eligible', null, [doc('D-15', 1, 'The other car turned across my path')]),
    a1031.prove('P-36', '2026-11-27T06:17:28Z', 'approved', 80, ['Police report', 'Repair bill'], ['Photos of the damage'], [doc('D-16', 1, 'K. Verma turned right in front of the insured car'), doc('D-16', 1, 'The insured car was driving slightly above the speed limit')]),
    a1031.value('P-37', '2026-12-08T07:30:18Z', 'Most of the fault is with the other driver and the amount is well above the cost.', [doc('D-16', 1, 'K. Verma turned right in front of the insured car')]),
    a1031.ask('P-38', '2026-12-08T07:30:31Z', 'approved', demandLetter('K. Verma', 24000000, '₹2,40,000', "You turned right in front of our customer's car. We ask only for your share of the loss.", ['D-16', 'D-17']), [doc('D-16', 1, 'K. Verma turned right in front of the insured car')]),
    a1031.ask('P-5', '2026-12-21T08:30:14Z', 'pending', { kind: 'reply', recipient: 'K. Verma', amount_minor: 24000000, attachment_ids: [],
      letter_text: `To: K. Verma

Thank you for your reply. You asked how the amount was reached.

The repair bill is attached to our first letter. We still ask you to repay ₹2,40,000.` }, [doc('D-9', 1, 'Please explain how you reached this amount')]),

    a1034.find('P-39', '2026-12-01T08:02:05Z', 'Harbour Foods', 'The claim notes say a truck came onto our customer\'s side of the road.', [doc('D-18', 1, 'A Harbour Foods truck came onto my side of the road')]),
    a1034.check('P-40', '2026-12-01T08:02:14Z', 'eligible', null, [doc('D-18', 1, 'A Harbour Foods truck came onto my side of the road')]),
    a1034.prove('P-41', '2026-12-01T08:02:28Z', 'approved', 90, ['Police report', 'Repair bill'], ['Photos of the damage'], [doc('D-19', 1, 'The delivery truck crossed the centre line'), doc('D-19', 1, 'The insured car was close to the centre line')]),
    a1034.value('P-42', '2026-12-03T06:15:18Z', 'The police report supports the claim and the other side is insured.', [doc('D-19', 1, 'The delivery truck crossed the centre line')]),
    a1034.ask('P-43', '2026-12-03T06:15:31Z', 'approved', demandLetter('Harbour Foods', 19800000, '₹1,98,000', "Your truck crossed the centre line and hit our customer's car. We ask only for your share of the loss.", ['D-19', 'D-20']), [doc('D-19', 1, 'The delivery truck crossed the centre line')]),

    a1038.find('P-44', '2026-12-09T05:42:05Z', 'Northline Logistics', 'The claim notes say a truck hit the car from behind.', [doc('D-2', 1, 'a Northline truck hit me from behind')]),
    a1038.check('P-45', '2026-12-09T05:42:14Z', 'eligible', null, [doc('D-2', 1, 'a Northline truck hit me from behind')]),
    a1038.prove('P-46', '2026-12-09T05:42:28Z', 'approved', 100, ['Police report'], ['Photos of the damage'], [doc('D-3', 1, 'Driver failed to stop')]),
    a1038.value('P-47', '2026-12-11T04:50:18Z', 'The amount is high and the police report is clear. The time limit is near, so ask soon.', [doc('D-3', 1, 'The insured vehicle was standing at the signal')]),
    a1038.ask('P-4', '2026-12-11T04:50:31Z', 'pending', demandLetter('Northline Logistics', 44000000, '₹4,40,000', "Our customer's vehicle was damaged in a collision with your vehicle. The police report records that your driver failed to stop.", ['D-3']), [doc('D-3', 1, 'Driver failed to stop')]),

    a1042.find('P-1', '2026-12-14T05:38:05Z', 'R. Pillai', 'The claim notes say another car came out of a side road.', [doc('D-1', 1, 'Other car came out of the side road')]),
    a1042.check('P-2', '2026-12-14T05:38:14Z', 'eligible', null, [doc('D-1', 1, 'Other car came out of the side road')]),
    a1042.prove('P-3', '2026-12-14T05:38:28Z', 'pending', 70, ['Police report', 'Witness statements'], ['Photos of the damage'],
      [doc('D-7', 2, 'Third party failed to give way'), doc('D-1', 1, 'Other car came out of the side road')],
      ['Witness 1: the signal was green for our customer', 'Witness 2: the signal was red for our customer']),

    a1047.find('P-48', '2026-12-18T10:07:05Z', 'Unknown driver', 'The claim notes say another driver hit the car in a car park.', [doc('D-10', 1, 'The other driver hit my car in the car park')]),
    a1047.check('P-7', '2026-12-18T10:07:14Z', 'unclear', 'Recovery waived for named partners', [doc('D-11', 1, 'Recovery waived for named partners'), doc('D-10', 1, 'he works for one of your partners')],
      ['Claim notes: the driver works for a partner', 'Policy file: no partner is named']),
  ];
};

/** The Value and Ask suggestions that follow when the 70% fault split on the sample claim is approved. */
export const next1042 = (): Proposal[] => {
  const a = agents('C-1042');
  return [
    a.value('P-9', '', 'The police report supports the claim and the expected net recovery is above the remaining cost.', [doc('D-7', 2, 'Third party failed to give way')]),
    a.ask('P-10', '', 'pending', demandLetter('R. Pillai', 12600000, '₹1,26,000', "Our customer's car was damaged when you entered the junction from the side road. The police report records that you failed to give way.", ['D-7']), [doc('D-7', 2, 'Third party failed to give way')]),
  ];
};

/** Invented working times. The mock also waits this long before a new suggestion appears. */
export const SECONDS: Record<Agent, number> = { detection: 3, eligibility: 4, liability: 9, valuation: 4, negotiation: 7, payment: 3 };

// ------------------------------------------------------------------ history

/** Who decided each finished suggestion, when and why. */
const decided: Record<string, [user: string, at: string, reason: string]> = {
  'P-13': ['U-1', '2026-07-07T05:20:10Z', ''],
  'P-15': ['U-1', '2026-07-08T05:12:30Z', ''],
  'P-19': ['U-1', '2026-07-24T09:10:10Z', 'The second witness says our customer was late to brake, so 60% is fair.'],
  'P-21': ['U-1', '2026-07-27T06:40:10Z', ''],
  'P-22': ['U-4', '2026-10-01T05:30:00Z', 'Metro Tiles will pay the rest next month.'],
  'P-28': ['U-1', '2026-10-20T06:05:10Z', ''],
  'P-30': ['U-1', '2026-10-22T09:00:00Z', ''],
  'P-33': ['U-1', '2026-12-15T10:40:10Z', 'Our customer agrees that he did not signal.'],
  'P-36': ['U-1', '2026-12-08T07:30:10Z', ''],
  'P-38': ['U-1', '2026-12-10T09:00:00Z', ''],
  'P-41': ['U-1', '2026-12-03T06:15:10Z', ''],
  'P-43': ['U-1', '2026-12-04T05:30:40Z', ''],
  'P-46': ['U-1', '2026-12-11T04:50:10Z', ''],
};

/** Where a case goes after a suggestion that no longer waits for a person. */
function stageAfter({ output: o }: Proposal): Stage {
  if (o.agent === 'eligibility') return o.proposal.result === 'eligible' ? 'prove' : 'stopped';
  if (o.agent === 'payment') return o.proposal.match === 'full' ? 'closed' : 'negotiate';
  return ({ detection: 'check', liability: 'value', valuation: 'demand', negotiation: 'negotiate' } as const)[o.agent];
}

/** The history is built from the rows above, so it always agrees with them. The action names are the ones the worker and the local API use. */
export function events(): CaseEvent[] {
  const rows: Omit<CaseEvent, 'id'>[] = [];
  for (const c of cases()) {
    const add = (created_at: string, actor: string, action: string, details: CaseEvent['details']) => rows.push({ case_id: c.id, actor, action, details, created_at });
    const move = (at: string, stage: Stage) => add(at, 'worker', 'stage_changed', { stage, reason: stage === 'stopped' ? c.stop_reason : null });

    add(c.created_at, 'U-1', 'claim_imported', { claim_id: c.claim_id });
    for (const d of documents.filter((x) => x.case_id === c.id)) add(d.created_at, d.type === 'letter' ? 'other_side' : 'U-1', 'document_added', { document_id: d.id, type: d.type });
    for (const p of proposals().filter((x) => x.case_id === c.id)) {
      if (p.agent === 'detection' && !c.limitation_date) add(later(p.created_at, -SECONDS.detection), 'worker', 'urgent_for_legal', { reason: 'no limitation date' });
      add(p.created_at, `agent:${p.agent}`, 'proposal_saved', { proposal_id: p.id, status: p.output.status, decision_type: p.decision_type });
      if (p.status === 'pending') continue;
      const [user, at, reason] = decided[p.id] ?? [null, p.created_at, ''];
      if (user) add(at, user, 'decision_recorded', { proposal_id: p.id, decision: p.status === 'changed' ? 'change' : 'approve', reason });
      if (p.agent === 'negotiation') add(later(at, 1), 'worker', 'action_result', { action_type: 'send_demand', unique_key: `send_demand:${p.id.replace('P', 'A')}`, status: 'sent', reason: null });
      move(later(at, 2), stageAfter(p));
    }
    for (const y of c.payments) {
      add(y.created_at, 'bank', 'payment_received', { payment_id: y.id, amount_minor: y.amount_minor });
      move(later(y.created_at, 1), 'payment');
    }
  }
  return rows.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).map((e, i) => ({ id: `E-${i + 1}`, ...e }));
}
