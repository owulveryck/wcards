/**
 * Connexion à Google sans serveur ni secret. Le jeton reste en mémoire : il
 * disparaît à la fermeture et n'est jamais écrit sur le téléphone.
 *
 * Deux méthodes coexistent, le temps de savoir laquelle marche dans une
 * application iOS installée (SPEC §5) : redirection, ou fenêtre de Google.
 */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const STATE_KEY = 'wcards.oauth';
const STATE_TTL = 10 * 60_000;

export const configured = Boolean(CLIENT_ID);

export class AuthError extends Error {}

interface Token { value: string; expiresAt: number }
let token: Token | undefined;

export const accessToken = (now = Date.now()): string | undefined => (token && now < token.expiresAt ? token.value : undefined);
export const forget = () => void (token = undefined);

interface Saved { state: string; at: number }

/** Lit le retour de Google. undefined si l'URL n'en contient pas. */
export function parseFragment(hash: string, saved: Saved | undefined, now: number): Token | undefined {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  if (!p.has('access_token') && !p.has('error')) return undefined;
  if (!saved || now - saved.at > STATE_TTL) throw new AuthError('Retour de Google hors de l’application, ou trop tardif (state_missing)');
  if (p.get('state') !== saved.state) throw new AuthError('Retour de Google inattendu (state_mismatch)');
  if (p.has('error')) throw new AuthError(p.get('error') === 'access_denied' ? 'Accès refusé' : `Google a répondu : ${p.get('error')}`);
  return toToken(p.get('access_token') ?? '', p.get('expires_in'), p.get('scope'), now);
}

function toToken(value: string, expiresIn: unknown, scope: string | null | undefined, now: number): Token {
  // L'utilisateur peut décocher l'accès à Drive sur l'écran de Google.
  if (!scope?.split(' ').includes(SCOPE)) throw new AuthError('L’accès aux fichiers de l’application dans Drive n’a pas été accordé');
  const seconds = Number(expiresIn);
  if (!value || !(seconds > 0)) throw new AuthError('Réponse de Google incomplète');
  return { value, expiresAt: now + (seconds - 60) * 1000 };
}

/** À appeler au démarrage. Renvoie true si l'on revient d'une connexion réussie. */
export function consumeRedirect(): boolean {
  const { hash } = location;
  if (!hash) return false;
  const raw = localStorage.getItem(STATE_KEY);
  try {
    const t = parseFragment(hash, raw ? (JSON.parse(raw) as Saved) : undefined, Date.now());
    if (!t) return false;
    token = t;
    return true;
  } finally {
    localStorage.removeItem(STATE_KEY); // usage unique
    history.replaceState(null, '', location.pathname); // le jeton ne reste pas dans l'URL
  }
}

export function connectByRedirect(): void {
  if (!CLIENT_ID) throw new AuthError('Identifiant client Google absent');
  const state = crypto.randomUUID();
  localStorage.setItem(STATE_KEY, JSON.stringify({ state, at: Date.now() } satisfies Saved));
  const q = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: `${location.origin}/`, response_type: 'token', scope: SCOPE, state,
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

interface TokenResponse { access_token?: string; expires_in?: unknown; scope?: string; error?: string }
interface Gis {
  accounts: { oauth2: { initTokenClient(o: {
    client_id: string; scope: string;
    callback(r: TokenResponse): void; error_callback(e: { type: string }): void;
  }): { requestAccessToken(): void } } };
}

/** Charge le script de Google à la demande. À faire avant le geste, sinon iOS bloque la fenêtre. */
let gis: Promise<Gis> | undefined;
export function loadPopup(): Promise<Gis> {
  return (gis ??= new Promise<Gis>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve((window as unknown as { google: Gis }).google);
    s.onerror = () => {
      gis = undefined;
      s.remove();
      reject(new AuthError('Script de Google injoignable'));
    };
    document.head.append(s);
  }));
}

export async function connectByPopup(): Promise<void> {
  if (!CLIENT_ID) throw new AuthError('Identifiant client Google absent');
  const { accounts } = await loadPopup();
  token = await new Promise<Token>((resolve, reject) => {
    accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        try {
          if (r.error) throw new AuthError(`Google a répondu : ${r.error}`);
          resolve(toToken(r.access_token ?? '', r.expires_in, r.scope, Date.now()));
        } catch (e) {
          reject(e);
        }
      },
      error_callback: (e) => reject(new AuthError(`Fenêtre de Google : ${e.type}`)),
    }).requestAccessToken();
  });
}
