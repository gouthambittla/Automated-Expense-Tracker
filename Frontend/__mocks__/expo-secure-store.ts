/** In-memory stand-in for the native module. Jest uses it in every test. */
const values = new Map<string, string>();

export const AFTER_FIRST_UNLOCK = 0;
export const getItemAsync = async (key: string) => values.get(key) ?? null;
export const setItemAsync = async (key: string, value: string) => {
    values.set(key, value);
};
export const deleteItemAsync = async (key: string) => {
    values.delete(key);
};
