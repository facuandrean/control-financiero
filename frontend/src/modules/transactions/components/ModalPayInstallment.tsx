import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPost } from '../../../components/layout/modal/ModalPost';
import { Loading, MessageError, MessageSuccess } from '../../../components/ui';
import { useClear } from '../../../hooks/useClear';
import { api } from '../../../api/axios';
import { cleanDateString } from '../../../utils/date.utils';
import { closeModal } from '../../../utils/modal.utils';
import type { Account } from '../../../types/account.types';
import './modalPayInstallment.css';

export interface PayInstallmentTarget {
  id: string;
  description: string;
  cardName: string;
  date: string;
  amount: number;
  accountID?: string;
}

interface ModalPayInstallmentProps {
  id: string;
  formId?: string;
  installment: PayInstallmentTarget | null;
  accounts: Account[];
  onSuccess: () => Promise<void> | void;
  onHidden?: () => void;
}

const isCreditCardAccount = (acc: Account): boolean => {
  const typeLower = (acc.type || '').toLowerCase();
  const tagLower = (acc.tag || '').toLowerCase();
  return (
    acc.type === 'Credit Card' ||
    typeLower.includes('crédit') ||
    typeLower.includes('credit') ||
    tagLower.includes('crédit') ||
    tagLower.includes('credit')
  );
};

const formatCurrency = (val: number) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);

const formatDate = (dateStr?: string) => {
  if (!dateStr) return '-';
  const parts = cleanDateString(dateStr).split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
  }
  return dateStr;
};

export const ModalPayInstallment = ({
  id,
  formId = `${id}-form`,
  installment,
  accounts,
  onSuccess,
  onHidden,
}: ModalPayInstallmentProps) => {
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paySuccess, setPaySuccess] = useState<string | null>(null);
  const [isSuccessClosing, setIsSuccessClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearPayError = useCallback(() => setPayError(null), []);
  const clearPaySuccess = useCallback(() => setPaySuccess(null), []);

  useClear({ message: payError, clearMessage: clearPayError, time: 5000 });
  useClear({ message: paySuccess, clearMessage: clearPaySuccess, time: 4000 });

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  // Only non-credit-card active accounts can pay a credit card obligation
  const eligibleAccounts = useMemo(() => {
    if (!installment) return [];
    return accounts
      .filter((acc) => {
        if (acc.status !== 'Active') return false;
        if (isCreditCardAccount(acc)) return false;
        if (installment.accountID) {
          return acc.id !== installment.accountID;
        }
        return acc.name !== installment.cardName;
      })
      .sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
      );
  }, [accounts, installment]);

  // Reset transient feedback only when opening a different installment
  const installmentId = installment?.id ?? null;
  useEffect(() => {
    if (installmentId) {
      clearCloseTimer();
      setPayError(null);
      setPaySuccess(null);
      setIsSuccessClosing(false);
    }
  }, [installmentId, clearCloseTimer]);

  // Keep selected paying account valid without resetting success/closing state
  useEffect(() => {
    if (!installmentId) return;
    setPayAccountId((prev) => {
      if (prev && eligibleAccounts.some((acc) => acc.id === prev)) {
        return prev;
      }
      return eligibleAccounts.length > 0 ? eligibleAccounts[0].id : '';
    });
  }, [installmentId, eligibleAccounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payLoading || isSuccessClosing) return;
    if (!installment || !payAccountId) {
      setPayError('Por favor selecciona una cuenta para realizar el pago');
      return;
    }

    setPayLoading(true);
    setPayError(null);
    setPaySuccess(null);
    try {
      await api.post(`/transactions/${installment.id}/pay`, {
        accountID: payAccountId,
        accountId: payAccountId,
      });
      setPaySuccess('¡Cuota pagada correctamente!');
      setIsSuccessClosing(true);
      await onSuccess();
      clearCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        closeModal({ idModal: id });
      }, 1000);
    } catch (err: any) {
      const msg =
        err.response?.data?.message || 'Error al procesar el pago de la cuota';
      setPayError(msg);
      setIsSuccessClosing(false);
    } finally {
      setPayLoading(false);
    }
  };

  return (
    <ModalPost
      title="Pagar Cuota"
      id={id}
      formId={formId}
      loading={payLoading || isSuccessClosing}
      clearError={clearPayError}
      clearSuccess={clearPaySuccess}
      onHidden={() => {
        clearCloseTimer();
        setPayAccountId('');
        setIsSuccessClosing(false);
        clearPayError();
        clearPaySuccess();
        onHidden?.();
      }}
      buttonSubmit={{
        label: 'Confirmar pago',
        labelLoading: 'Pagando...',
        className: 'btn-submit-post',
        disabled: !payAccountId || payLoading || isSuccessClosing,
        onClick: () => {},
      }}
    >
      {installment && (
        <form id={formId} onSubmit={handleSubmit}>
          <div className="pay-installment-summary-card">
            <div className="pay-summary-row">
              <span className="pay-summary-label">Concepto</span>
              <span
                className="pay-summary-value text-dark fw-bold"
                title={installment.description}
              >
                {installment.description}
              </span>
            </div>
            <div className="pay-summary-row">
              <span className="pay-summary-label">Tarjeta a pagar</span>
              <span className="pay-summary-value">{installment.cardName}</span>
            </div>
            <div className="pay-summary-row">
              <span className="pay-summary-label">Fecha de vencimiento</span>
              <span className="pay-summary-value">
                {formatDate(installment.date)}
              </span>
            </div>
            <div className="pay-summary-row pay-summary-total">
              <span className="pay-summary-label">Monto de la cuota</span>
              <span className="pay-summary-amount">
                {formatCurrency(installment.amount)}
              </span>
            </div>
          </div>

          <div className="mt-3">
            <label
              htmlFor={`${id}-account-select`}
              className="form-label fw-bold"
              style={{ fontSize: '0.875rem' }}
            >
              Cuenta de origen (desde dónde se paga)
            </label>
            <select
              id={`${id}-account-select`}
              className="form-select"
              value={payAccountId}
              onChange={(e) => {
                setPayAccountId(e.target.value);
                clearPayError();
              }}
              disabled={payLoading || isSuccessClosing || eligibleAccounts.length === 0}
              required
            >
              <option value="">
                {eligibleAccounts.length === 0
                  ? 'No hay cuentas bancarias o billeteras activas'
                  : 'Selecciona una cuenta...'}
              </option>
              {eligibleAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.bank || acc.type}) - Saldo:{' '}
                  {formatCurrency(acc.amount ?? 0)}
                </option>
              ))}
            </select>
          </div>

          {payLoading && (
            <div className="d-flex justify-content-center mt-3">
              <Loading />
            </div>
          )}

          {paySuccess && !payLoading && (
            <MessageSuccess message={paySuccess} className="mt-3" />
          )}

          {payError && !payLoading && (
            <MessageError message={payError} className="mt-3" />
          )}
        </form>
      )}
    </ModalPost>
  );
};
