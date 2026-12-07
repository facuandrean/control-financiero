import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPost } from '../../../components/layout/modal/ModalPost';
import { Loading, MessageError, MessageSuccess } from '../../../components/ui';
import { useClear } from '../../../hooks/useClear';
import { api } from '../../../api/axios';
import { cleanDateString, getLocalDateString } from '../../../utils/date.utils';
import { closeModal } from '../../../utils/modal.utils';
import type { Account } from '../../../types/account.types';
import type { DebtType } from '../../../types/debt.types';
import '../../transactions/components/modalPayInstallment.css';

export interface PayDebtInstallmentTarget {
  id: string;
  debtID: string;
  debtType: DebtType;
  entityName: string;
  description: string;
  amount: number;
  dueDate: string;
}

interface ModalPayDebtInstallmentProps {
  id: string;
  formId?: string;
  installment: PayDebtInstallmentTarget | null;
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

export const ModalPayDebtInstallment = ({
  id,
  formId = `${id}-form`,
  installment,
  accounts,
  onSuccess,
  onHidden,
}: ModalPayDebtInstallmentProps) => {
  const [accountId, setAccountId] = useState<string>('');
  const [payDate, setPayDate] = useState<string>(getLocalDateString());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSuccessClosing, setIsSuccessClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const clearSuccess = useCallback(() => setSuccess(null), []);

  useClear({ message: error, clearMessage: clearError, time: 5000 });
  useClear({ message: success, clearMessage: clearSuccess, time: 4000 });

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  const eligibleAccounts = useMemo(() => {
    return accounts
      .filter((acc) => acc.status === 'Active' && !isCreditCardAccount(acc))
      .sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
      );
  }, [accounts]);

  const installmentId = installment?.id ?? null;
  const userChangedAccountRef = useRef(false);

  useEffect(() => {
    if (installmentId) {
      clearCloseTimer();
      setError(null);
      setSuccess(null);
      setIsSuccessClosing(false);
      setPayDate(getLocalDateString());
      userChangedAccountRef.current = false;
      setAccountId('');
    }
  }, [installmentId, clearCloseTimer]);

  // Pre-select the first asset account even if accounts finish loading after modal opens,
  // without overriding an explicit manual choice (including "Ninguna").
  useEffect(() => {
    if (!installmentId) return;
    setAccountId((prev) => {
      if (prev && eligibleAccounts.some((acc) => acc.id === prev)) {
        return prev;
      }
      if (!userChangedAccountRef.current && eligibleAccounts.length > 0) {
        return eligibleAccounts[0].id;
      }
      if (prev && !eligibleAccounts.some((acc) => acc.id === prev)) {
        return eligibleAccounts.length > 0 ? eligibleAccounts[0].id : '';
      }
      return prev;
    });
  }, [installmentId, eligibleAccounts]);

  const isReceivable = installment?.debtType === 'Receivable';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isSuccessClosing || !installment) return;

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.post(`/debts/installments/${installment.id}/pay`, {
        accountID: accountId || null,
        date: payDate || getLocalDateString(),
      });
      setSuccess(
        isReceivable
          ? '¡Cobro de cuota registrado correctamente!'
          : '¡Cuota de deuda pagada correctamente!'
      );
      setIsSuccessClosing(true);
      try {
        await onSuccess();
      } catch {
        // Payment already committed on server; ignore background refresh failure
      }
      clearCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        closeModal({ idModal: id });
      }, 1000);
    } catch (err: any) {
      setSuccess(null);
      const msg =
        err.response?.data?.message ||
        (isReceivable
          ? 'Error al registrar el cobro de la cuota'
          : 'Error al registrar el pago de la cuota');
      setError(msg);
      setIsSuccessClosing(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalPost
      title={isReceivable ? 'Registrar Cobro de Cuota' : 'Pagar Cuota de Deuda'}
      id={id}
      formId={formId}
      loading={loading || isSuccessClosing}
      clearError={clearError}
      clearSuccess={clearSuccess}
      onHidden={() => {
        clearCloseTimer();
        userChangedAccountRef.current = false;
        setAccountId('');
        setIsSuccessClosing(false);
        clearError();
        clearSuccess();
        onHidden?.();
      }}
      buttonSubmit={{
        label: isReceivable ? 'Confirmar cobro' : 'Confirmar pago',
        labelLoading: 'Registrando...',
        className: 'btn-submit-post',
        disabled: loading || isSuccessClosing,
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
              <span className="pay-summary-label">
                {isReceivable ? 'Persona que te paga' : 'Persona a pagar'}
              </span>
              <span className="pay-summary-value">{installment.entityName}</span>
            </div>
            <div className="pay-summary-row">
              <span className="pay-summary-label">Fecha estimada</span>
              <span className="pay-summary-value">
                {formatDate(installment.dueDate)}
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
              htmlFor={`${id}-date`}
              className="form-label fw-bold"
              style={{ fontSize: '0.875rem' }}
            >
              {isReceivable ? 'Fecha del cobro' : 'Fecha del pago'}
            </label>
            <input
              id={`${id}-date`}
              type="date"
              className="form-control"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              disabled={loading || isSuccessClosing}
              required
            />
          </div>

          <div className="mt-3">
            <label
              htmlFor={`${id}-account-select`}
              className="form-label fw-bold"
              style={{ fontSize: '0.875rem' }}
            >
              {isReceivable
                ? 'Cuenta donde ingresa el dinero (Opcional)'
                : 'Cuenta de origen del pago (Opcional)'}
            </label>
            <select
              id={`${id}-account-select`}
              className="form-select"
              value={accountId}
              onChange={(e) => {
                userChangedAccountRef.current = true;
                setAccountId(e.target.value);
                clearError();
              }}
              disabled={loading || isSuccessClosing}
            >
              <option value="">Ninguna (solo registrar en libreta)</option>
              {eligibleAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.bank || acc.type}) - Saldo:{' '}
                  {formatCurrency(acc.amount ?? 0)}
                </option>
              ))}
            </select>
            <small className="text-muted d-block mt-1" style={{ fontSize: '0.78rem' }}>
              Si elegís una cuenta bancaria, billetera o efectivo, también se creará
              la transacción y se actualizará su saldo automáticamente.
            </small>
          </div>

          {loading && (
            <div className="d-flex justify-content-center mt-3">
              <Loading />
            </div>
          )}

          {success && !loading && (
            <MessageSuccess message={success} className="mt-3" />
          )}

          {error && !loading && (
            <MessageError message={error} className="mt-3" />
          )}
        </form>
      )}
    </ModalPost>
  );
};
