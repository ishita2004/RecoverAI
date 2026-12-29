import type { Agent, DecisionType, Stage } from './api/types';

/** Shows paise as rupees. Display only: no amount is ever calculated in the browser. */
export const inr = (minor: number | null) =>
  minor === null ? 'Not valued yet' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: minor % 100 ? 2 : 0, minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);

/** Turns typed rupees into whole paise using text only, so no decimals are lost. Returns null if it is not a valid amount. */
export function toMinor(text: string): number | null {
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  return m ? Number(m[1] + (m[2] ?? '').padEnd(2, '0')) : null;
}

export const STEPS = ['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect'];
const STEP_OF: Record<Stage, number> = { detect: 0, check: 1, prove: 2, value: 3, demand: 4, negotiate: 4, payment: 5, closed: 6, stopped: -1 };
export const stepIndex = (s: Stage) => STEP_OF[s];
export const stepName = (s: Stage) => (s === 'closed' ? 'Closed' : s === 'stopped' ? 'Stopped' : STEPS[STEP_OF[s]]);

export const AGENTS: Record<Agent, string> = { detection: 'Find', eligibility: 'Check', liability: 'Prove', valuation: 'Value', negotiation: 'Ask', payment: 'Collect' };
export const DECISIONS: Record<DecisionType, string> = {
  eligibility_unclear: 'Can we recover?', fault_split: 'Confirm the fault split', write_off: 'Confirm the write-off', demand_issue: 'Approve the demand letter',
  reply_issue: 'Approve the reply', settlement: 'Approve the settlement', legal_action: 'Take this case to court', payment_mismatch: 'Check the payment',
};
export const words = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2027-01-22 becomes 22 Jan 2027. Text only, so no time zone can move the day. */
export const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`; };
export const daysLeft = (n: number) => (n < 0 ? 'The time limit has passed' : n === 0 ? 'Today is the last day' : n === 1 ? '1 day left' : `${n} days left`);
export const initials = (name: string) => (name.includes(' ') ? name.split(' ').map((w) => w[0]).join('').slice(0, 2) : name.replace(/^U-/, ''));
export const time = (iso: string) => iso.slice(0, 16).replace('T', ' ');
