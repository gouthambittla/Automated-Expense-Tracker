/** Categories the app already offers in AddExpense. */
export type AppCategory = 'Food' | 'Transport' | 'Shopping' | 'Bills' | 'Entertainment' | 'Other';

// Ported from Backend/src/services/expenseNormalizer.js and mapped onto the app's categories
// (Travel → Transport, Utilities → Bills, Groceries → Shopping, Health → Other).
// Longer phrases come first so "amazon prime" wins over "amazon".
const MERCHANT_KEYWORDS: [string, AppCategory][] = [
    ['uber eats', 'Food'],
    ['amazon prime', 'Entertainment'],
    ['pizza hut', 'Food'],
    ['water board', 'Bills'],
    ['more supermarket', 'Shopping'],
    ['swiggy', 'Food'],
    ['zomato', 'Food'],
    ['dominos', 'Food'],
    ['mcdonalds', 'Food'],
    ['kfc', 'Food'],
    ['amazon', 'Shopping'],
    ['flipkart', 'Shopping'],
    ['myntra', 'Shopping'],
    ['meesho', 'Shopping'],
    ['nykaa', 'Shopping'],
    ['snapdeal', 'Shopping'],
    ['bigbasket', 'Shopping'],
    ['blinkit', 'Shopping'],
    ['zepto', 'Shopping'],
    ['grofers', 'Shopping'],
    ['d-mart', 'Shopping'],
    ['dmart', 'Shopping'],
    ['reliance', 'Shopping'],
    ['uber', 'Transport'],
    ['ola', 'Transport'],
    ['rapido', 'Transport'],
    ['irctc', 'Transport'],
    ['makemytrip', 'Transport'],
    ['goibibo', 'Transport'],
    ['redbus', 'Transport'],
    ['netflix', 'Entertainment'],
    ['hotstar', 'Entertainment'],
    ['spotify', 'Entertainment'],
    ['youtube', 'Entertainment'],
    ['airtel', 'Bills'],
    ['jio', 'Bills'],
    ['vodafone', 'Bills'],
    ['bsnl', 'Bills'],
    ['vi', 'Bills'],
    ['electricity', 'Bills'],
    ['gas', 'Bills'],
];

const BUSINESS_WORDS =
    /\b(pvt|private|ltd|limited|corp|corporation|inc|llp|co|company|store|stores|mart|enterprises?|services?|technologies|tech|india|pay|payments|bank|shop|traders?|hotel|restaurant|cafe|fuel|petrol|pharmacy|hospital|clinic|agency|solutions)\b/i;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const WHOLE_WORD = MERCHANT_KEYWORDS.map(([keyword, category]) => [
    new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(keyword)}(?:$|[^a-z0-9])`, 'i'),
    category,
] as const);

/** Category for a payee name, matching whole words only ("vi" does not match "vikram"). */
export const categoryFor = (counterparty: string | null): AppCategory => {
    if (!counterparty) return 'Other';
    for (const [pattern, category] of WHOLE_WORD) {
        if (pattern.test(counterparty)) return category;
    }
    return 'Other';
};

/**
 * True for a personal UPI ID (name@bank whose name isn't a known merchant), or a
 * 2–3 word alphabetic name with no business word. A single unknown word (e.g. "CROMA")
 * is treated as a business, because it could just as well be a shop.
 */
export const looksLikePerson = (counterparty: string): boolean => {
    const value = counterparty.trim();
    if (value.includes('@')) {
        const handle = value.split('@')[0].replace(/[._\d-]+/g, ' ');
        return categoryFor(handle) === 'Other' && !BUSINESS_WORDS.test(handle);
    }
    const words = value.split(/\s+/).filter(Boolean);
    if (words.length < 2 || words.length > 3) return false;
    if (!words.every((w) => /^[a-z]+\.?$/i.test(w))) return false;
    return !BUSINESS_WORDS.test(value) && categoryFor(value) === 'Other';
};
