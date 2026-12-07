import type { Entity } from './entity.types';

export type DebtType = 'Payable' | 'Receivable';
export type DebtStatus = 'Pending' | 'Settled' | 'Partial';
export type MovementType = 'CHARGE' | 'PAYMENT';

export interface DebtMovement {
  id: string;
  debtID: string;
  type: MovementType;
  amount: number;
  description: string;
  date: string;
  transactionID?: string | null;
  accountName?: string | null;
  createdAt?: string;
}

export interface DebtInstallment {
  id: string;
  debtID: string;
  planGroupId: string;
  installmentNumber: number;
  totalInstallments: number;
  amount: number;
  description: string;
  dueDate: string;
  status: 'pending' | 'paid';
  chargeMovementID?: string | null;
  paymentMovementID?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// Alias de retrocompatibilidad
export type DebtPayment = DebtMovement;

export interface Debt {
  id: string;
  userID?: string;
  entityID: string;
  type: DebtType;
  initialAmount: number;
  status: DebtStatus;
  createdAt?: string;
  updatedAt?: string;
  entity?: Entity | null;
  balance?: number;
  remainingAmount?: number;
  totalCharges?: number;
  totalPayments?: number;
  movements?: DebtMovement[];
  installments?: DebtInstallment[];
  // Campos de compatibilidad y conveniencia
  totalAmount?: number;
  totalPaid?: number;
  paidAmount?: number;
  description?: string | null;
  dueDate?: string | null;
  payments?: DebtMovement[];
}

export interface CreateDebtDTO {
  entityID: string;
  type: DebtType;
  initialAmount?: number;
  description?: string;
  amount?: number;
  installments?: number;
  firstDueDate?: string;
}

export interface UpdateDebtDTO {
  status?: DebtStatus;
  initialAmount?: number;
  description?: string | null;
}

export interface CreateMovementDTO {
  type: MovementType;
  amount: number;
  description: string;
  date: string;
  accountID?: string | null;
  installments?: number;
  firstDueDate?: string;
}

export interface CreateDebtPaymentDTO {
  amount: number;
  accountID: string;
  date?: string;
  notes?: string | null;
}
