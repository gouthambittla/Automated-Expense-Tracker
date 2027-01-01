/** Converts raw fetch / API / runtime errors into concise, user-friendly copy. */
export function friendlyErrorMessage(
    error: unknown,
    fallback = 'Something went wrong. Please try again.',
): string {
    const raw =
        typeof error === 'string'
            ? error
            : error instanceof Error
                ? error.message
                : (error as any)?.message;

    const msg = typeof raw === 'string' ? raw.trim() : '';
    if (!msg) return fallback;

    const lower = msg.toLowerCase();
    if (
        lower.includes('network request failed') ||
        lower.includes('failed to fetch') ||
        lower.includes('network error') ||
        lower.includes('econnrefused') ||
        lower.includes('timed out') ||
        lower.includes('abort')
    ) {
        return "Can't reach the server. Check your internet or Wi-Fi connection.";
    }

    if (lower.includes('unauthorized') || lower.includes('invalid token') || lower.includes('invalid or expired token') || lower.includes('jwt')) {
        return 'Your session expired. Please log in again.';
    }

    return msg;
}
