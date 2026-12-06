import { useCallback, useRef, useState } from 'react';
import { api } from '../../../api/axios';
import { useClear } from '../../../hooks/useClear';
import type {
  Transaction,
  CreateTransactionDTO,
  TransactionFilters,
} from '../../../types/transaction.types';

export const useTransactions = () => {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const lastFiltersRef = useRef<TransactionFilters | undefined>(undefined);

  const clearError = useCallback(() => setError(null), []);
  const clearSuccess = useCallback(() => setSuccess(null), []);

  useClear({ message: error, clearMessage: clearError, time: 5000 });
  useClear({ message: success, clearMessage: clearSuccess, time: 4000 });

  const fetchTransactions = useCallback(async (filters?: TransactionFilters) => {
    lastFiltersRef.current = filters;
    setLoading(true);
    try {
      const params: Record<string, any> = {};
      if (filters?.month !== undefined) params.month = filters.month;
      if (filters?.year !== undefined) params.year = filters.year;
      if (filters?.accountID) params.accountID = filters.accountID;
      if (filters?.type) params.type = filters.type;

      const response = await api.get('/transactions', { params });
      const rawList: Transaction[] = Array.isArray(response.data)
        ? response.data
        : response.data.data || [];

      setTransactions(rawList);
    } catch (err: any) {
      if (err.response?.status === 404) {
        setTransactions([]);
      } else {
        setError(err.response?.data?.message || 'Error al cargar las transacciones');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const createTransaction = async (data: CreateTransactionDTO): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post('/transactions', data);
      setSuccess('¡Transacción registrada correctamente!');
      return true;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al registrar la transacción';
      setError(msg);
      return false;
    } finally {
      setLoading(false);
    }
  };


  const deleteTransaction = async (id: string): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/transactions/${id}`);
      setSuccess('¡Transacción eliminada correctamente!');
      return true;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al eliminar la transacción';
      setError(msg);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const payInstallment = async (
    transactionId: string,
    accountID: string
  ): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post(`/transactions/${transactionId}/pay`, {
        accountID,
        accountId: accountID,
      });
      setSuccess('¡Cuota pagada exitosamente!');
      return true;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al pagar la cuota';
      setError(msg);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const unpayInstallment = async (
    id: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post(`/transactions/${id}/unpay`);
      setSuccess('¡Pago de cuota deshecho exitosamente!');
      return { ok: true };
    } catch (err: any) {
      const msg =
        err.response?.data?.message || 'Error al deshacer el pago de la cuota';
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      setLoading(false);
    }
  };

  const updateTransactionCategory = async (
    id: string,
    categoryID: string | null
  ): Promise<Transaction | null> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.patch(`/transactions/${id}/category`, { categoryID });
      const updatedTx: Transaction = res.data?.data || res.data;
      setTransactions((prev) =>
        prev.map((t) => {
          if (updatedTx.installmentGroupId && t.installmentGroupId === updatedTx.installmentGroupId) {
            return { ...t, categoryID: updatedTx.categoryID, category: updatedTx.category };
          }
          if (t.id === id) {
            return updatedTx;
          }
          return t;
        })
      );
      setSuccess('¡Categoría actualizada exitosamente!');
      return updatedTx;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al actualizar la categoría';
      setError(msg);
      return null;
    } finally {
      setLoading(false);
    }
  };

  return {
    transactions,
    loading,
    error,
    success,
    fetchTransactions,
    createTransaction,
    updateTransactionCategory,
    deleteTransaction,
    payInstallment,
    unpayInstallment,
    clearError,
    clearSuccess,
  };
};
