import { API_BASE_URL } from '../config/api';
import { expireSession, getSession, saveSession, type Session } from './session';

type AuthRequest = { method: string; body?: string };

const send = (path: string, request: AuthRequest, accessToken: string): Promise<Response> =>
    fetch(`${API_BASE_URL}${path}`, {
        ...request,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    });

const isSameSession = (a: Session | null, b: Session): a is Session => a !== null && a.refreshToken === b.refreshToken;

/** New access token, or null when the session is over. Throws when the server can't be reached. */
const refresh = async (session: Session): Promise<string | null> => {
    if (session.refreshToken !== null) {
        const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: session.refreshToken }),
        });
        if (response.ok) {
            const { token } = await response.json();
            // Logged out while waiting: don't bring the old session back.
            if (!isSameSession(await getSession(), session)) return null;
            await saveSession({ ...session, accessToken: token });
            return token;
        }
        // Only a 401 ends the session. A server hiccup must not log the user out.
        if (response.status !== 401) throw new Error('Network request failed');
    }

    const current = await getSession();
    if (isSameSession(current, session) && current.accessToken === session.accessToken) await expireSession();
    return null;
};

let inFlight: { refreshToken: string | null; result: Promise<string | null> } | null = null;

/** Requests that fail together share one refresh. */
const refreshOnce = (session: Session): Promise<string | null> => {
    if (inFlight?.refreshToken !== session.refreshToken || !inFlight) {
        const entry = { refreshToken: session.refreshToken, result: refresh(session) };
        inFlight = entry;
        const done = () => {
            if (inFlight === entry) inFlight = null;
        };
        entry.result.then(done, done);
    }
    return inFlight.result;
};

/**
 * fetch for endpoints that need a login. On a 401 it renews the access token and retries
 * once. If the session is over it returns the 401 and the app goes to the login screen.
 */
export const authFetch = async (path: string, request: AuthRequest): Promise<Response> => {
    const session = await getSession();
    if (!session) throw new Error('Unauthorized');

    const response = await send(path, request, session.accessToken);
    if (response.status !== 401) return response;

    const current = await getSession();
    // Logged out, or another account logged in meanwhile: never resend this under that account.
    if (!isSameSession(current, session)) return response;

    const renewed = current.accessToken !== session.accessToken ? current.accessToken : await refreshOnce(current);
    return renewed === null ? response : send(path, request, renewed);
};
