import { Slice } from '../createStore';


export type ExpenseSlice = {
    expenses: any[];
    setExpenses: (items: any[]) => void;
    addExpense: (item: any) => void;
    updateExpenseItem: (item: any) => void;
    removeExpense: (id: string) => void;
    clearExpenses: () => void;
};

export const createExpenseSlice: Slice<ExpenseSlice> = (set, get) => ({
    expenses: [],
    setExpenses: (items: any[]) => set({ expenses: items }),
    addExpense: (item: any) => set((state: any) => ({ expenses: [item, ...state.expenses] })),
    updateExpenseItem: (item: any) =>
        set((state: any) => ({ expenses: state.expenses.map((e: any) => (String(e.id) === String(item.id) ? item : e)) })),
    removeExpense: (id: string) =>
        set((state: any) => ({ expenses: state.expenses.filter((e: any) => String(e.id) !== String(id)) })),
    clearExpenses: () => set({ expenses: [] }),
});

export default createExpenseSlice;
