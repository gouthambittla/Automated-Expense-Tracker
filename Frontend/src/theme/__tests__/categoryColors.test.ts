import { CATEGORY_PALETTE, categoryColorsFor } from '@/src/theme/categoryColors';

describe('categoryColorsFor', () => {
    it('gives each main category its own colour', () => {
        const names = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Health', 'Travel', 'Gift'];
        const bgs = names.map((n) => categoryColorsFor(n).bg);
        expect(new Set(bgs).size).toBe(names.length);
    });

    it('gives every palette entry a distinct background and icon colour', () => {
        const entries = Object.values(CATEGORY_PALETTE);
        expect(new Set(entries.map((e) => e.bg)).size).toBe(entries.length);
        expect(new Set(entries.map((e) => e.fg)).size).toBe(entries.length);
    });

    it('matches by keyword, ignoring case', () => {
        expect(categoryColorsFor('restaurant')).toBe(CATEGORY_PALETTE.food);
        expect(categoryColorsFor('Uber ride')).toBe(CATEGORY_PALETTE.transport);
        expect(categoryColorsFor('GROCERY')).toBe(CATEGORY_PALETTE.shopping);
    });

    it('prefers the category over the merchant name', () => {
        // "Paid to Goutham" with category Gift is a gift, not a person transfer.
        expect(categoryColorsFor('Gift', undefined, 'Paid to Goutham')).toBe(CATEGORY_PALETTE.gift);
    });

    it('falls back to entry type, then merchant, when the category is empty', () => {
        expect(categoryColorsFor('', 'paid_to_person', 'Paid to Tanvi')).toBe(CATEGORY_PALETTE.person);
        expect(categoryColorsFor(undefined, undefined, 'Paid to Tanvi')).toBe(CATEGORY_PALETTE.person);
    });

    it('uses the neutral colour for unknown or missing categories', () => {
        expect(categoryColorsFor('Uncategorized')).toBe(CATEGORY_PALETTE.other);
        expect(categoryColorsFor('Other')).toBe(CATEGORY_PALETTE.other);
        expect(categoryColorsFor()).toBe(CATEGORY_PALETTE.other);
    });
});
