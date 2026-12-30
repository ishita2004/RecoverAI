import { createContext, useContext } from 'react';
import type { DecisionType, Role, User } from './api/types';

/** What each role sees and does. This only decides what is shown: the API checks every request again (WHO_MAY in server.py). */
interface Work { pages: [path: string, name: string][]; does: string }
const DAY: [string, string] = ['my-day', 'My day'], QUEUE: [string, string] = ['', 'Case queue'], MISSED: [string, string] = ['missed-money', 'Missed money'];
const RESULTS: [string, string] = ['results', 'Results'], LOG: [string, string] = ['activity', 'Activity log'], GUIDES: [string, string] = ['guides', 'Guides'];

/** The first page of the list opens after signing in. */
export const WORK: Record<Role, Work> = {
  specialist: { pages: [DAY, QUEUE, MISSED, ['new-claim', 'New claim'], GUIDES], does: 'Adds claims, confirms who was at fault and approves the letters' },
  manager: { pages: [DAY, QUEUE, RESULTS, MISSED, GUIDES], does: 'Follows the results, and approves settlements and cases that go to court' },
  legal: { pages: [DAY, QUEUE, GUIDES], does: 'Decides unclear policies, injury money and which cases go to court' },
  finance: { pages: [DAY, QUEUE, RESULTS, GUIDES], does: 'Checks payments that do not match' },
  compliance: { pages: [LOG, QUEUE, RESULTS, ['cheat', 'Try to cheat it'], GUIDES], does: 'Reads every case and record, decides about offers and signs the settlements' },
  admin: { pages: [['people', 'People and access'], LOG, ['settings', 'Settings'], ['health', 'System health'], GUIDES], does: 'Looks after people, settings and the system, and sees no claims' },
};

export const startPage = (role: Role) => WORK[role].pages[0][0];
/** A case opens from the queue, so whoever has the queue may open a case. */
export const mayOpen = (role: Role, page: string) => ['home', 'home-2', 'home-3'].includes(page) || WORK[role].pages.some(([path]) => path === (page === 'cases' || page === 'sign-in' ? '' : page));

type Action = 'ask_court' | 'add_papers' | 'edit_papers' | 'change_fault' | 'new_claim' | 'try_again' | 'settle' | 'add_injury' | 'decide_injury';
const ACTIONS: Record<Action, Role[]> = {
  ask_court: ['specialist', 'manager'],
  edit_papers: ['specialist'], change_fault: ['specialist'], add_papers: ['specialist', 'manager', 'legal', 'finance'], new_claim: ['specialist'], try_again: ['specialist', 'manager', 'legal', 'finance'],
  settle: ['compliance'], add_injury: ['specialist', 'legal'], decide_injury: ['legal'],
};
/** Role D's rule, packages/rules/settings.py. A settlement depends on the limit of the person instead. */
const APPROVES: Record<Exclude<DecisionType, 'settlement'>, Role[]> = {
  eligibility_unclear: ['legal'], fault_split: ['specialist'], write_off: ['specialist'], demand_issue: ['specialist'], reply_issue: ['specialist'], legal_action: ['legal', 'manager'], payment_mismatch: ['finance'],
};

export const Me = createContext<User | null>(null);
/** Without a signed-in person (a single part in a test) everything is shown. */
export function useMay() {
  const me = useContext(Me);
  return {
    me,
    may: (action: Action) => !me || ACTIONS[action].includes(me.role),
    mayDecide: (type: DecisionType, amount = 0) => !me || (type === 'settlement' ? me.authority_limit_minor >= amount : APPROVES[type].includes(me.role)),
  };
}
export const whoDecides = (type: DecisionType) => (type === 'settlement' ? 'compliance, and then the manager' : APPROVES[type].join(' or '));
