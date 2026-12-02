import { categoryFor, looksLikePerson } from '../categories';

describe('categoryFor', () => {
    it.each([
        ['SWIGGY', 'Food'],
        ['UBER', 'Transport'],
        ['UBER EATS', 'Food'],
        ['AMAZON', 'Shopping'],
        ['AMAZON PRIME', 'Entertainment'],
        ['BLINKIT', 'Shopping'],
        ['AIRTEL', 'Bills'],
        ['APOLLO PHARMACY', 'Other'],
    ])('%s → %s', (merchant, category) => {
        expect(categoryFor(merchant)).toBe(category);
    });

    it('matches whole words only (vi must not match vikram)', () => {
        expect(categoryFor('VIKRAM')).toBe('Other');
        expect(categoryFor('COLA HOUSE')).toBe('Other'); // "ola" inside "cola"
    });

    it('falls back to Other when there is no payee', () => {
        expect(categoryFor(null)).toBe('Other');
    });
});

describe('looksLikePerson', () => {
    it.each([
        ['RAHUL K', true],
        ['Priya Sharma', true],
        ['rahul.k@okaxis', true],
        ['ACME CORP', false],
        ['SWIGGY', false],
        ['zomato@hdfcbank', false],
        ['CROMA', false], // single unknown word: could be a shop, so not a person
        ['SHREE GANESH STORES', false],
    ])('%s → %s', (payee, expected) => {
        expect(looksLikePerson(payee)).toBe(expected);
    });
});
