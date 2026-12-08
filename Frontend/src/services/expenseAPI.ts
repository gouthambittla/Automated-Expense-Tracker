import { API_BASE_URL } from '../config/api';

export type CreateExpensePayload = {
    entryType: string;
    sourceType?: string;
    amount: number;
    currency?: string;
    title?: string | null;
    category?: string | null;
    paidTo?: string | null;
    paymentFor?: string | null;
    paymentMethod?: string | null;
    paymentDate: string;
    notes?: string | null;
    paymentProofUrl?: string | null;
    sourceText?: string | null;
    aiConfidence?: number | null;
    aiRawJson?: Record<string, unknown> | null;
    metadata?: Record<string, unknown> | null;
    isUserVerified?: boolean;
};
export const createExpenseRequest = async (
    token: string,
    payload: CreateExpensePayload
) => {
    const response = await fetch(`${API_BASE_URL}/api/expenses`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data?.message || 'Failed to create expense');
    }

    return data;
};

export const getExpensesRequest = async (token: string) => {
    const response = await fetch(`${API_BASE_URL}/api/expenses`, {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data?.message || 'Failed to fetch expenses');
    }

    return data;
};

const authHeaders = (token: string) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
});

const readJson = async (response: Response) => {
    try {
        return await response.json();
    } catch {
        return null;
    }
};

/**
 * POST for an SMS-captured expense. Returns the status instead of throwing on an HTTP
 * error, so the caller can tell 401 from 400 from 5xx. Throws only on a network error.
 */
export const postCapturedExpenseRequest = async (
    token: string,
    payload: CreateExpensePayload & { sourceRef: string }
): Promise<{ status: number; data: any }> => {
    const response = await fetch(`${API_BASE_URL}/api/expenses`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(payload),
    });
    return { status: response.status, data: await readJson(response) };
};

/** What the user ended with for a captured SMS (contract: hybrid on-device AI design, "Feedback contract"). */
export type SmsFeedbackFinalValues = {
    amount: number;
    direction: 'debit' | 'credit';
    counterparty: string | null;
    /** ISO-8601 date, e.g. '2025-12-03'. */
    date: string;
    entryType: string;
    category: string | null;
};

/** Outcomes the app sends. The backend writes edited_after_save / deleted_after_save itself. */
export type SmsFeedbackOutcome = 'confirmed_unchanged' | 'edited_in_review' | 'dismissed';

/** Body of POST /api/sms/feedback. finalValues is null only for 'dismissed'. */
export type SmsFeedbackPayload = {
    sourceRef: string;
    sender: string | null;
    sourceText: string;
    parserOutput: Record<string, unknown> | null;
    modelOutput: Record<string, unknown> | null;
    finalValues: SmsFeedbackFinalValues | null;
    outcome: SmsFeedbackOutcome;
    parserVersion: string | null;
    modelVersion: string | null;
};

/**
 * POST one SMS feedback record. Like postCapturedExpenseRequest, returns the status
 * (201 created, 200 duplicate, 400 invalid, 401, 429...) and throws only on a network error.
 */
export const postSmsFeedbackRequest = async (
    token: string,
    payload: SmsFeedbackPayload
): Promise<{ status: number; data: any }> => {
    const response = await fetch(`${API_BASE_URL}/api/sms/feedback`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(payload),
    });
    return { status: response.status, data: await readJson(response) };
};

export const updateExpenseRequest = async (token: string, id: string, patch: Record<string, unknown>) => {
    const response = await fetch(`${API_BASE_URL}/api/expenses/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify(patch),
    });
    const data = await readJson(response);
    if (!response.ok) {
        throw new Error(data?.message || 'Failed to update expense');
    }
    return data;
};

export const deleteExpenseRequest = async (token: string, id: string): Promise<void> => {
    const response = await fetch(`${API_BASE_URL}/api/expenses/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(token),
    });
    if (!response.ok) {
        const data = await readJson(response);
        throw new Error(data?.message || 'Failed to delete expense');
    }
};

/** Sets `category` on the user's past expenses from the payee `key` (after "remember category"). */
export const applyCategoryRuleRequest = async (token: string, key: string, category: string): Promise<{ updated: number }> => {
    const response = await fetch(`${API_BASE_URL}/api/expenses/category-rules/apply`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ key, category }),
    });
    const data = await readJson(response);
    if (!response.ok) {
        throw new Error(data?.message || 'Failed to update past expenses');
    }
    return { updated: Number(data?.updated ?? 0) };
};
