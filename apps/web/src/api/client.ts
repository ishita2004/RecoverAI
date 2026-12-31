import { mockFetch } from './mock';
import type { Activity, AdminOverview, AdminPerson, AgreementState, Approval, AssistantAnswer, AssistantHello, BeforeSend, Case, CaseDetail, CaseDocument, CaseEvent, CaseScore, CheatResult, CheatTarget, CheatTry, ClaimDetails, CodeSent, CourtState, ClaimImport, DecisionRequest, Extras, MicrosoftSeen, MicrosoftStart, FinderOverview, FinderPage, GuideInfo, GuideText, HistoryCheck, Insights, LetterCheck, MyDay, NextStep, Notices, Page, PaperCheck, PortfolioMetrics, Proposal, Replay, Talk, Trick, User, Valuation, WhatIf } from './types';

const asked: string = import.meta.env.VITE_API_URL ?? '';
/** In Docker it is just /api: the same address as the page, so localhost and 127.0.0.1 both work. */
const API_URL = asked.startsWith('/') ? window.location.origin + asked : asked;
/** With no API address set, every request goes to the mock in mock.ts. Nothing else in the app knows the difference. */
export const usingMock = API_URL === '';
/** A local API accepts the mock users too. A real server never shows them. */
export const mockLogin = usingMock || ['localhost', '127.0.0.1'].includes(new URL(API_URL).hostname);

/** The demo page where a person plays the other side. Only the local API has it. */
export const otherSideUrl = !usingMock && mockLogin ? `${API_URL}/other-side` : null;

/** A page of the API itself, such as Swagger. */
export const pageUrl = (url: string) => (url.startsWith('/') ? API_URL + url : url);

const TOKEN_KEY = 'recoverai_token';
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await (usingMock ? mockFetch(path, { ...init, headers }) : fetch(API_URL + path, { ...init, headers }));
  } catch {
    throw new ApiError(0, 'unreachable', 'The API did not answer. Check that it is running, then try again.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const problem = new ApiError(res.status, body?.error?.code ?? 'unknown', body?.error?.message ?? `The API returned status ${res.status}.`);
    // The sign-in has ended, for example after eight hours. App.tsx then shows the sign-in page.
    if (res.status === 401 && token && path !== '/me' && !path.startsWith('/login') && token === getToken()) { setToken(null); window.dispatchEvent(new CustomEvent('signed-out', { detail: problem.message })); }
    throw problem;
  }
  return res;
}
const get = async <T>(path: string) => (await (await send(path)).json()) as T;
const post = async <T>(path: string, body: object) => (await (await send(path, { method: 'POST', body: JSON.stringify(body) })).json()) as T;
const id = encodeURIComponent;

const optional = <T>(request: Promise<T>) => request.catch((e: unknown) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });

/** Follows next_cursor until the list is complete. */
async function all<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<T> = await get(path + (cursor ? `?cursor=${id(cursor)}` : ''));
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

export const api = {
  me: () => get<User>('/me'),
  cases: () => all<Case>('/cases'),
  case: (c: string) => get<CaseDetail>(`/cases/${id(c)}`),
  events: (c: string) => all<CaseEvent>(`/cases/${id(c)}/events`),
  proposals: (c: string) => all<Proposal>(`/cases/${id(c)}/proposals`),
  decide: (p: string, body: DecisionRequest) => post<Approval>(`/proposals/${id(p)}/decision`, body),
  importClaim: (body: ClaimImport) => post<Case>('/claims/import', body),
  addDocument: async (c: string, file: File, type: string) => {
    const form = new FormData();
    form.set('file', file);
    form.set('type', type);
    return (await (await send(`/cases/${id(c)}/documents`, { method: 'POST', body: form })).json()) as CaseDocument;
  },
  /** `file` only for 'replace'. */
  editDocument: async (c: string, d: string, body: { action: 'type' | 'replace' | 'remove'; type?: string; reason: string; file?: File }) => {
    const form = new FormData();
    Object.entries(body).forEach(([k, v]) => { if (v) form.set(k, v); });
    return (await (await send(`/cases/${id(c)}/documents/${id(d)}/edit`, { method: 'POST', body: form })).json()) as { document_id: string | null };
  },
  changeFault: (c: string, pct: number, reason: string) => post<{ pct: number; worth_it: boolean }>(`/cases/${id(c)}/fault-share`, { pct, reason }),
  readAgain: (c: string) => post<{ starts_in_seconds: number }>(`/cases/${id(c)}/read-again`, {}),
  documentContent: async (d: string) => (await send(`/documents/${id(d)}/content`)).blob(),
  metrics: () => get<Partial<PortfolioMetrics>>('/metrics/portfolio'),
  // Proposed endpoints: null when this API does not have them.
  valuation: (c: string) => optional(get<Valuation>(`/cases/${id(c)}/valuation`)),
  activity: (c: string) => optional(get<Activity>(`/cases/${id(c)}/activity`)),
  insights: (c: string) => optional(get<Insights>(`/cases/${id(c)}/insights`)),
  myDay: () => optional(get<MyDay>('/my-day')),
  letters: (c: string) => optional(get<Talk>(`/cases/${id(c)}/letters`)),
  notices: () => optional(get<Notices>('/notifications')),
  noticesRead: (ids: string[]) => post<Notices>('/notifications/read', { ids }),
  nextStep: (c: string) => optional(get<NextStep>(`/cases/${id(c)}/next`)),
  beforeSend: (p: string) => optional(post<BeforeSend>(`/proposals/${id(p)}/before-send`, {})),
  checkLetter: (p: string, text: string) => optional(post<LetterCheck>(`/proposals/${id(p)}/letter-check`, { text })),
  tryAgain: (c: string, proposal_id: string, how: 'agent' | 'plain') => post<object>(`/cases/${id(c)}/try-again`, { proposal_id, how }),
  papers: (c: string) => optional(get<PaperCheck>(`/cases/${id(c)}/papers`)),
  scores: () => optional(all<CaseScore>('/insights')),
  addDetails: (c: string, body: ClaimDetails) => optional(post<object>(`/cases/${id(c)}/details`, body)),
  extras: (c: string) => optional(get<Extras>(`/cases/${id(c)}/extras`)),
  chooseOffer: (c: string, offer: string, reason: string) => post<object>(`/cases/${id(c)}/offers/${id(offer)}/choose`, { reason }),
  refuseOffer: (c: string, offer: string, reason: string) => post<object>(`/cases/${id(c)}/offers/${id(offer)}/refuse`, { reason }),
  addInjury: (c: string, paid_minor: number) => post<Extras>(`/cases/${id(c)}/injury`, { paid_minor }),
  decideInjury: (c: string, decision: 'follow_up' | 'leave_out', reason: string) => post<Extras>(`/cases/${id(c)}/injury/decision`, { decision, reason }),
  court: (c: string) => optional(get<CourtState>(`/cases/${id(c)}/court`)),
  askCourt: (c: string, reason: string) => post<CourtState>(`/cases/${id(c)}/court`, { reason }),
  agreement: (c: string) => optional(get<AgreementState>(`/cases/${id(c)}/agreement`)),
  sign: (p: string, body: { name: string; strokes: number[][]; agree: boolean; reason: string; changed_output: DecisionRequest['changed_output'] }) => post<AgreementState>(`/proposals/${id(p)}/sign`, body),
  decideAgreement: (c: string, decision: 'approve' | 'reject', reason: string) => post<AgreementState>(`/cases/${id(c)}/agreement/decision`, { decision, reason }),
  agreementFile: async (c: string) => (await send(`/cases/${id(c)}/agreement.pdf`)).blob(),
  changeAccess: (u: string, body: { action: 'removed' | 'back'; key: string; reason: string }) => post<AdminPerson>(`/admin/people/${id(u)}/access`, body),
  finder: () => optional(get<FinderOverview>('/finder')),
  finderClaims: (start: number, count: number) => get<FinderPage>(`/finder/claims?start=${start}&count=${count}`),
  openOldClaim: (claim: string) => post<Case>(`/finder/${id(claim)}/open`, {}),
  replay: async (c: string) => (await optional(get<{ replay: Replay | null }>(`/cases/${id(c)}/replay`)))?.replay ?? null,
  whatIf: async (c: string, chance?: number) => (await optional(get<{ what_if: WhatIf | null }>(`/cases/${id(c)}/what-if${chance === undefined ? '' : `?chance_pct=${chance}`}`)))?.what_if ?? null,
  checkHistory: () => optional(get<HistoryCheck>('/history/check')),
  cheatTarget: () => optional(get<CheatTarget>('/cheat')),
  cheat: (trick: Trick, body: CheatTry) => post<CheatResult>(`/cheat/${trick}`, body),
  /** `removed`: people without access, who are not shown on the sign-in page. */
  loginMode: async () => { const m = await optional(get<{ mode: 'password' | 'choose' | 'code' | 'microsoft'; microsoft?: boolean; removed?: string[] }>('/login')); return { mode: m?.mode ?? 'choose', microsoft: m?.microsoft ?? false, removed: m?.removed ?? [] }; },
  signIn: async (email: string, password: string) => (await post<{ token: string }>('/login', { email, password })).token,
  /** Sends a 6-digit code to the mailbox. The ticket belongs to this browser and is worth nothing without the code. */
  sendCode: (user_id: string) => post<CodeSent>('/login/code', { user_id }),
  checkCode: async (ticket: string, code: string) => (await post<{ token: string }>('/login/code/check', { ticket, code })).token,
  microsoftStart: () => post<MicrosoftStart>('/login/microsoft/start', {}),
  microsoftCheck: (ticket: string, id_token: string) => post<MicrosoftSeen>('/login/microsoft', { ticket, id_token }),
  microsoftPerson: async (proof: string, user_id: string) => (await post<{ token: string }>('/login/microsoft/person', { proof, user_id })).token,
  signOut: () => send('/logout', { method: 'POST' }),
  admin: () => optional(get<AdminOverview>('/admin/overview')),
  assistant: (c?: string) => optional(get<AssistantHello>(`/assistant${c ? `?case_id=${id(c)}` : ''}`)),
  /** `talk` is one number for the whole talk, so the API remembers which case it was about. */
  askAssistant: (question: string, case_id?: string, before?: string, talk?: string) => post<AssistantAnswer>('/assistant/ask', { question, case_id, before, talk }),
  guides: () => optional(get<{ items: GuideInfo[] }>('/guides')),
  guide: (g: string) => get<GuideText>(`/guides/${id(g)}`),
  report: async (c: string) => (await send(`/cases/${id(c)}/report`)).blob(),
};
