import { smsFixtures } from '../__fixtures__/sms-fixtures';
import { isTransactional, parseTransactionSms, smsPatterns } from '../parser';

describe('parseTransactionSms', () => {
    it.each(smsFixtures.map((f) => [f.name, f] as const))('%s', (_name, fixture) => {
        const result = parseTransactionSms(fixture.msg);

        if (fixture.expected === null) {
            expect(result).toBeNull();
            expect(isTransactional(fixture.msg)).toBe(false);
        } else {
            expect(result).toMatchObject(fixture.expected);
            expect(isTransactional(fixture.msg)).toBe(true);
        }
    });

    it('sends every match from an unverified pattern to review', () => {
        for (const fixture of smsFixtures) {
            const result = parseTransactionSms(fixture.msg);
            if (!result) continue;
            const pattern = smsPatterns.find((p) => p.id === result.patternId);
            if (pattern && !pattern.verified) {
                expect(result.reviewReasons).toContain('unverified_format');
            }
        }
    });

    it('has at least one fixture for every pattern', () => {
        const covered = new Set(
            smsFixtures.map((f) => parseTransactionSms(f.msg)?.patternId).filter(Boolean),
        );
        for (const pattern of smsPatterns) {
            expect(covered).toContain(pattern.id);
        }
    });
});
