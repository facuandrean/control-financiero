import { create } from 'zustand';
import { api } from '../api/axios';
import type { Account } from '../types/account.types';

interface AccountsStoreState {
  accounts: Account[];
  setAccounts: (accounts: Account[]) => void;
  clearAccounts: () => void;
  fetchAccountsFromApi: () => Promise<Account[]>;
}

let latestFetchSeq = 0;

export const useAccountsStore = create<AccountsStoreState>()((set) => ({
  accounts: [],

  setAccounts: (accounts) => set({ accounts }),

  clearAccounts: () => {
    latestFetchSeq += 1;
    set({ accounts: [] });
  },

  fetchAccountsFromApi: async () => {
    const seq = ++latestFetchSeq;
    const response = await api.get('/accounts');
    const data: Account[] = response.data.data || [];
    // Guard against out-of-order responses overwriting newer balances
    if (seq === latestFetchSeq) {
      set({ accounts: data });
    }
    return data;
  },
}));
