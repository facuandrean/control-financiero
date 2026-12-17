import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { api } from '../../../api/axios';
import { useClear } from '../../../hooks/useClear';
import { getLocalDateString } from '../../../utils/date.utils';
import type {
  Debt,
  DebtStatus,
  CreateDebtDTO,
  UpdateDebtDTO,
  CreateMovementDTO,
} from '../../../types/debt.types';

export const useDebts = () => {
  const [debts, setDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const clearError = useCallback(() => setError(null), []);
  const clearFetchError = useCallback(() => setFetchError(null), []);
  const clearSuccess = useCallback(() => setSuccess(null), []);

  useClear({ message: error, clearMessage: clearError, time: 5000 });
  useClear({ message: success, clearMessage: clearSuccess, time: 4000 });

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const fetchDebts = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = ++requestSeqRef.current;

    setIsFetching(true);
    setFetchError(null);
    try {
      const response = await api.get('/debts', { signal: controller.signal });
      if (requestId !== requestSeqRef.current) return;

      const rawList: Debt[] = Array.isArray(response.data)
        ? response.data
        : response.data.data || [];

      // Normalizar para que balance, remainingAmount y movimientos siempre existan
      const normalizedList = rawList.map((d) => {
        const initialAmount = Number(d.initialAmount) || 0;
        const mvts = d.movements || [];
        const totalCharges =
          d.totalCharges ??
          mvts.filter((m) => m.type === 'CHARGE').reduce((sum, m) => sum + m.amount, 0);
        const totalPayments =
          d.totalPayments ??
          mvts.filter((m) => m.type === 'PAYMENT').reduce((sum, m) => sum + m.amount, 0);
        const balance =
          d.balance !== undefined
            ? Number(d.balance)
            : initialAmount + totalCharges - totalPayments;
        const remaining =
          d.remainingAmount !== undefined
            ? Number(d.remainingAmount)
            : Math.max(0, balance);
        const totalAmount =
          d.totalAmount !== undefined
            ? Number(d.totalAmount)
            : initialAmount + totalCharges;
        const status: DebtStatus = balance <= 0 ? 'Settled' : 'Pending';

        return {
          ...d,
          initialAmount,
          balance,
          totalCharges,
          totalPayments,
          remainingAmount: remaining,
          totalAmount,
          totalPaid: totalPayments,
          paidAmount: totalPayments,
          status,
          movements: mvts,
          installments: d.installments || [],
          payments: mvts.filter((m) => m.type === 'PAYMENT'),
        };
      });

      setDebts(normalizedList);
      setHasLoaded(true);
      setFetchError(null);
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        (isAxiosError(err) && err.code === 'ERR_CANCELED') ||
        (err instanceof Error && err.name === 'CanceledError')
      ) {
        return;
      }
      if (requestId !== requestSeqRef.current) return;

      if (isAxiosError(err) && err.response?.status === 404) {
        setDebts([]);
        setHasLoaded(true);
        setFetchError(null);
      } else {
        const msg =
          (isAxiosError(err) ? err.response?.data?.message : undefined) ||
          'Error al cargar las deudas';
        setFetchError(msg);
      }
    } finally {
      if (requestId === requestSeqRef.current) {
        setIsFetching(false);
      }
    }
  }, []);

  const createDebt = async (data: CreateDebtDTO): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        entityID: data.entityID,
        type: data.type,
        initialAmount: Number(data.initialAmount ?? data.amount ?? 0),
        description: data.description?.trim() || null,
        installments: Number(data.installments) || 1,
        firstDueDate: data.firstDueDate || undefined,
      };
      await api.post('/debts', payload);
      setSuccess('¡Cuenta de deuda creada correctamente!');
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al crear la cuenta de deuda');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const updateDebt = async (id: string, data: UpdateDebtDTO): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.patch(`/debts/${id}`, data);
      setSuccess('¡Deuda actualizada correctamente!');
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al actualizar la deuda');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const deleteDebt = async (id: string): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/debts/${id}`);
      setSuccess('¡Deuda eliminada correctamente!');
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al eliminar la deuda');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const addMovement = async (
    debtId: string,
    data: CreateMovementDTO
  ): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post(`/debts/${debtId}/movements`, data);
      setSuccess(
        data.type === 'PAYMENT'
          ? '¡Pago registrado correctamente!'
          : '¡Cargo añadido correctamente!'
      );
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al registrar el movimiento');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const deleteMovement = async (movementId: string): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/debts/movements/${movementId}`);
      setSuccess('¡Movimiento eliminado y saldo restaurado correctamente!');
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al eliminar el movimiento');
      return false;
    } finally {
      setLoading(false);
    }
  };

  const unpayDebtInstallment = async (
    installmentId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post(`/debts/installments/${installmentId}/unpay`);
      setSuccess('¡Pago/cobro de cuota deshecho correctamente!');
      await fetchDebts();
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

  const deleteInstallmentPlan = async (planGroupId: string): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete(`/debts/installment-plans/${planGroupId}`);
      setSuccess('¡Plan de cuotas eliminado correctamente!');
      await fetchDebts();
      return true;
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al eliminar el plan de cuotas');
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Funciones de compatibilidad legada
  const addPayment = async (
    debtId: string,
    amount: number,
    accountID: string,
    date?: string,
    notes?: string
  ): Promise<boolean> => {
    return addMovement(debtId, {
      type: 'PAYMENT',
      amount,
      description: notes || 'Pago registrado',
      date: date || getLocalDateString(),
      accountID: accountID || null,
    });
  };

  const deletePayment = async (paymentId: string): Promise<boolean> => {
    return deleteMovement(paymentId);
  };

  return {
    debts,
    loading,
    isFetching,
    hasLoaded,
    error,
    fetchError,
    success,
    fetchDebts,
    createDebt,
    updateDebt,
    deleteDebt,
    addMovement,
    deleteMovement,
    unpayDebtInstallment,
    deleteInstallmentPlan,
    addPayment,
    deletePayment,
    clearError,
    clearFetchError,
    clearSuccess,
  };
};
