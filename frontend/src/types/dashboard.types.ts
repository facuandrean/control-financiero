export interface TopCategoryItem {
  id: string | null;
  name: string;
  totalAmount: number;
  percentage: number;
}

export interface RecentTransactionItem {
  id: string;
  date: string;
  amount: number;
  description: string;
  type: string;
  createdAt?: string;
  status?: string;
  accountID?: string;
  categoryID?: string | null;
  installments?: number | null;
  installmentGroupId?: string | null;
  payingAccountID?: string | null;
  accountName?: string | null;
  toAccountName?: string | null;
  categoryName?: string | null;
  entityName?: string | null;
}

export interface PendingInstallmentItem {
  id: string;
  description: string;
  amount: number;
  date: string;
  cardName: string;
  bankName?: string;
  closingDay?: number | null;
  dueDate?: number | null;
  totalCardDebt?: number;
  accountID: string;
  status: string;
  installmentGroupId?: string | null;
}

export interface PendingDebtInstallmentItem {
  id: string;
  debtID: string;
  debtType: 'Payable' | 'Receivable';
  planGroupId: string;
  entityName: string;
  description: string;
  installmentNumber: number;
  totalInstallments: number;
  amount: number;
  dueDate: string;
  status: string;
}

export interface DashboardSummary {
  monthlyIncome: number;
  monthlyExpense: number;
  monthlyBalance: number;
  netWorth: number;
  topCategories: TopCategoryItem[];
  recentTransactions: RecentTransactionItem[];
  pendingInstallments?: PendingInstallmentItem[];
  pendingDebtInstallments?: PendingDebtInstallmentItem[];
}
