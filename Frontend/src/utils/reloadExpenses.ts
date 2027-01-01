import { getExpensesRequest } from '@/src/services/expenseAPI';
import type { ExpenseSlice } from '@/src/store/slices/expenseSlice';
import useStore from '@/src/store/useStore';
import { mapExpenseToStoreItem } from '@/src/utils/mapExpense';

/** Reloads the expense list from the server into the store. Works outside React too. */
export const reloadExpenses = async (): Promise<void> => {
    const data = await getExpensesRequest();
    const state = useStore.getState() as ExpenseSlice;
    state.setExpenses((data.expenses || []).map((e: any, idx: number) => mapExpenseToStoreItem(e, idx)));
};
