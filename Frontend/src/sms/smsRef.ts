import type { SmsMessage } from './types';

const FNV_PRIME = 0x01000193;

const fnv1a32 = (text: string, offsetBasis: number): string => {
    let hash = offsetBasis >>> 0;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, FNV_PRIME) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
};

/**
 * Stable id for one received SMS: two FNV-1a 32-bit hashes with different offset
 * bases (64 bits in total), as 16 hex chars. The same message always gets the same
 * ref, so the live listener and the inbox catch-up can't both store it.
 */
export const smsRef = (msg: SmsMessage): string => {
    const key = `${msg.sender}\n${msg.body}\n${msg.timestamp}`;
    return fnv1a32(key, 0x811c9dc5) + fnv1a32(key, 0x01234567);
};
