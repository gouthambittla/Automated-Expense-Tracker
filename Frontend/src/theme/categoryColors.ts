/**
 * One colour family per expense category, shared by the category chips (CategoryIcon)
 * and the analytics donut so a category looks the same everywhere.
 *
 * base: chart segment colour. bg: light chip background. fg: icon colour on bg (dark enough to read).
 */
export type CategoryColors = { base: string; bg: string; fg: string };

export const CATEGORY_PALETTE = {
    food: { base: '#FF6B6B', bg: '#FFE3E3', fg: '#C92A2A' },
    shopping: { base: '#50C878', bg: '#DDF6E6', fg: '#1E7B45' },
    transport: { base: '#4A90E2', bg: '#E1EDFB', fg: '#1F5FAD' },
    bills: { base: '#FFA500', bg: '#FFEFD1', fg: '#A35400' },
    entertainment: { base: '#8B5CF6', bg: '#EDE5FE', fg: '#5B2FC4' },
    health: { base: '#14B8A6', bg: '#D5F5F1', fg: '#0F766E' },
    travel: { base: '#6366F1', bg: '#E4E5FD', fg: '#3538B8' },
    gift: { base: '#EC4899', bg: '#FCE3F0', fg: '#A3195B' },
    person: { base: '#EAB308', bg: '#FDF4CF', fg: '#7A5600' },
    income: { base: '#84CC16', bg: '#EEF8DA', fg: '#4D7C0F' },
    other: { base: '#9B9B9B', bg: '#EEEEEE', fg: '#4F4F4F' },
} satisfies Record<string, CategoryColors>;

type PaletteKey = keyof typeof CATEGORY_PALETTE;

// Checked in order; the first group with a matching keyword wins.
const KEYWORDS: [PaletteKey, string[]][] = [
    ['food', ['food', 'restaurant', 'dining', 'meal', 'cafe', 'swiggy', 'zomato']],
    ['shopping', ['shopping', 'shop', 'grocery', 'grocer', 'supermarket', 'amazon', 'flipkart']],
    ['transport', ['transport', 'taxi', 'uber', 'ola', 'cab', 'train', 'metro', 'fuel', 'petrol']],
    ['bills', ['bill', 'utility', 'subscription', 'recharge', 'electricity', 'water', 'rent']],
    ['entertainment', ['entertain', 'movie', 'cinema', 'music', 'game', 'netflix', 'spotify']],
    ['health', ['health', 'pharmacy', 'medical', 'doctor', 'hospital']],
    ['travel', ['travel', 'hotel', 'flight', 'airline', 'trip']],
    ['gift', ['gift']],
    ['person', ['paid_to_person', 'paid to', 'person', 'transfer', 'friend']],
    ['income', ['salary', 'income', 'refund', 'cashback']],
];

const match = (text?: string): CategoryColors | null => {
    const t = (text || '').toLowerCase();
    if (!t) return null;
    for (const [key, words] of KEYWORDS) {
        if (words.some((w) => t.includes(w))) return CATEGORY_PALETTE[key];
    }
    return null;
};

/** Colours for an expense: tries the category first, then the entry type, then the merchant/title. */
export const categoryColorsFor = (category?: string, entryType?: string, merchant?: string): CategoryColors =>
    match(category) ?? match(entryType) ?? match(merchant) ?? CATEGORY_PALETTE.other;
