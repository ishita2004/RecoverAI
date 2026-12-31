/** Sign in with Microsoft (Entra ID). The person types the password on Microsoft's own page and comes back with a code in the address.
 *  This browser changes the code for a signed token (PKCE: only the browser that started can do it), and our API checks the token. */
import { api } from './api/client';
import type { MicrosoftSeen } from './api/types';

const KEY = 'recoverai_microsoft';
interface Started { ticket: string; state: string; verifier: string; client_id: string; address: string; back_to: string }
interface Back { code: string | null; error: string | null; state: string }
const Failed = (text: string) => new Error(text);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));

let back: Back | null = null;

/** Once, before the first picture of the page: takes Microsoft's answer out of the address, so it is not in the history and F5 does not send it again. */
export function readAddress() {
  const said = new URLSearchParams(window.location.search), state = said.get('state');
  if (!state || !(said.has('code') || said.has('error'))) return;
  back = { code: said.get('code'), error: said.get('error'), state };
  window.history.replaceState(null, '', `${window.location.pathname}#/sign-in`);
}

/** Opens Microsoft's page. */
export async function toMicrosoft(open: (address: string) => void = (a) => window.location.assign(a)) {
  const s = await api.microsoftStart();
  if (s.back_to !== window.location.origin) { open(`${s.back_to}/#/sign-in`); throw Failed(`Sign in with Microsoft works only at ${s.back_to}. That page opens now, please press the button there again.`); } // Microsoft knows only this address, and the other one has its own memory.
  const verifier = random(), state = random(), challenge = base64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  sessionStorage.setItem(KEY, JSON.stringify({ ticket: s.ticket, state, verifier, client_id: s.client_id, address: s.address, back_to: s.back_to } satisfies Started));
  open(`${s.address}/authorize?${new URLSearchParams({ client_id: s.client_id, response_type: 'code', response_mode: 'query', redirect_uri: s.back_to, scope: 'openid profile email', nonce: s.nonce, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' })}`);
}

/** Null when nobody comes back from Microsoft. Otherwise the checked account and who can be chosen. Works once. */
export function fromMicrosoft(): Promise<MicrosoftSeen> | null {
  if (!back) return null;
  const { code, error, state } = back, saved = sessionStorage.getItem(KEY); back = null; sessionStorage.removeItem(KEY);
  return (async () => {
    const s = saved ? JSON.parse(saved) as Started : null;
    if (!s || s.state !== state) throw Failed('This sign-in was not started here. Press the button again.');
    if (error || !code) throw Failed(error === 'access_denied' ? 'You stopped the sign-in, or your directory did not allow it.' : error === 'consent_required' ? 'The admin of your Microsoft directory must allow RecoverAI first.' : 'Microsoft did not finish the sign-in. Try again.');
    const answer = await fetch(`${s.address}/token`, { method: 'POST', body: new URLSearchParams({ client_id: s.client_id, grant_type: 'authorization_code', code, redirect_uri: s.back_to, code_verifier: s.verifier, scope: 'openid profile email' }) }).catch(() => null);
    const token = answer?.ok ? ((await answer.json()) as { id_token?: string }).id_token : undefined;
    if (!token) throw Failed(answer ? 'Microsoft did not finish the sign-in. Try again.' : 'Microsoft does not answer. Check the internet connection and try again.');
    return api.microsoftCheck(s.ticket, token);
  })();
}
