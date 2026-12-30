import type { DecisionType, Proposal } from './api/types';

/** Short explanations for the case page. They follow the real steps in apps/worker/worker/stages.py, so change them together. */

const FIRST: Partial<Record<DecisionType, string[]>> = {
  fault_split: ['Read the sources. Click one to see it in its paper.', 'Keep the suggested share, or move the slider if you think it is not fair.'],
  eligibility_unclear: ['Read why the agent is not sure, and the sources.', 'Decide if the policy lets us ask for this money.'],
  write_off: ['Compare what we can get with what it costs. The Money tab shows both.', 'Decide if we stop here or go on.'],
  demand_issue: ['Read the letter. You can edit the words, but not the amount.', 'Look at what they may say back, under Before you send.'],
  reply_issue: ['Read what they wrote.', 'Check that our answer fits it. You can edit the words, but not the amount.'],
  settlement: ['Read the letter that accepts the offer.', 'Sign the settlement agreement.'],
  payment_mismatch: ['Compare the payment with the amount we asked for.', 'Decide if this payment is right for this case.'],
};

/** The same for compliance, when the other side made an offer. */
export const OFFER_STEPS = ['Compare their offer with what we expect to keep if we go on.', 'Press Take the offer, or Keep asking for all of it.'];

/** What the person must do now, in order. */
export function howTo(p: Proposal | undefined, reasonNeeded?: boolean): string[] {
  const first = p?.decision_type && FIRST[p.decision_type];
  if (!first) return [];
  return reasonNeeded ? [...first, 'Write a short reason. It is needed here.', `Press ${p.decision_type === 'settlement' ? 'Sign the settlement' : 'Approve'} or Reject.`] : [...first, `Press ${p.decision_type === 'settlement' ? 'Sign the settlement' : 'Approve'}. A reason is only needed if you reject it` + (p.decision_type === 'fault_split' ? ' or change the share.' : '.')];
}

const WAITS = 'Nothing is sent. The case waits until you press Try again or add a paper.';
const AFTER: Partial<Record<DecisionType, [yes: string, no: string]>> = {
  fault_split: ['The Value agent works out the amount. Nothing is sent to the other side yet.', 'The case waits until you press Try again or add a paper.'],
  eligibility_unclear: ['We may ask for the money, and the Prove agent starts.', 'We may not ask for it, and the case stops.'],
  write_off: ['The case stops, and we do not ask for the money.', 'We go on, and the Ask agent writes a letter.'],
  demand_issue: ['The letter goes to the other side, and we wait for their reply.', WAITS],
  reply_issue: ['Our answer goes to the other side, and we wait for them again.', WAITS],
  settlement: ['You sign the agreement, and the manager must approve it. Then the other side signs it and pays.', 'Nothing is sent, and their offer is open again.'],
  payment_mismatch: ['The case waits until finance has sorted out the payment.', 'The case waits until finance has sorted out the payment.'],
};

/** What happens after each button. */
export function afterwards(p: Proposal): [yes: string, no: string] | null {
  if (!p.decision_type) return null;
  if (p.output.agent === 'payment' && p.output.proposal.match === 'partial') return ['We accept this part, and the case stays open for the rest.', AFTER.payment_mismatch![1]];
  return AFTER[p.decision_type] ?? null;
}

/** One line under the tabs. Papers explains itself. */
export const TAB_HELP: Record<string, string> = {
  decision: 'The paper with the fact marked in yellow, and then what the agent suggests.',
  letters: 'Everything we and the other side wrote to each other.',
  accident: 'A drawing to help you picture the accident. It is not proof.',
  insights: 'How well the papers support the answers, and what to look at before you decide.',
  money: 'What we paid, what we can ask for and what we expect to keep.',
  history: 'Who did what, and when.',
};
