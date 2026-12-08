import { friendlyErrorMessage } from '../errorMessage';

describe('friendlyErrorMessage', () => {
    it('maps network errors to an offline/server message', () => {
        expect(friendlyErrorMessage(new Error('Network request failed'))).toContain("Can't reach the server");
        expect(friendlyErrorMessage('Failed to fetch')).toContain("Can't reach the server");
    });

    it('maps auth errors to a session expired message', () => {
        expect(friendlyErrorMessage(new Error('Unauthorized'))).toContain('session expired');
        expect(friendlyErrorMessage(new Error('jwt expired'))).toContain('session expired');
    });

    it('preserves server validation messages and falls back when empty', () => {
        expect(friendlyErrorMessage(new Error('Email already exists'))).toBe('Email already exists');
        expect(friendlyErrorMessage(null, 'Custom fallback')).toBe('Custom fallback');
    });
});
