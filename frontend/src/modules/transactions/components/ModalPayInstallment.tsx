import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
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

export interface PayInstallmentBatchTarget {
  cardName: string;
  accountID?: string;
  installments: PayInstallmentTarget[];
  totalAmount: number;
}

interface ModalPayInstallmentProps {
  id: string;
  formId?: string;
  installment: PayInstallmentTarget | null;
  batch?: PayInstallmentBatchTarget | null;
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
  batch = null,
  accounts,
  onSuccess,
  onHidden,
}: ModalPayInstallmentProps) => {
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [statementTotalInput, setStatementTotalInput] = useState<string>('');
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

  const isBatchMode = Boolean(batch && batch.installments.length > 0);
  const hasTarget = isBatchMode || Boolean(installment);
  const baseAmount = isBatchMode && batch ? batch.totalAmount : (installment?.amount ?? 0);

  const statementCalc = useMemo(() => {
    const trimmed = statementTotalInput.trim();
    if (!trimmed) {
      return { extraFeeAmount: 0, totalToDebit: baseAmount, validationError: null as string | null };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      return {
        extraFeeAmount: 0,
        totalToDebit: baseAmount,
        validationError: 'Ingresá un monto entero sin centavos',
      };
    }
    if (parsed < baseAmount) {
      return {
        extraFeeAmount: 0,
        totalToDebit: baseAmount,
        validationError: `El total del resumen no puede ser menor al subtotal de cuotas (${formatCurrency(baseAmount)})`,
      };
    }
    return {
      extraFeeAmount: parsed - baseAmount,
      totalToDebit: parsed,
      validationError: null as string | null,
    };
  }, [statementTotalInput, baseAmount]);

  // Only non-credit-card active accounts can pay a credit card obligation
  const eligibleAccounts = useMemo(() => {
    if (!hasTarget) return [];
    const targetAccountId = isBatchMode ? batch?.accountID : installment?.accountID;
    const targetCardName = isBatchMode ? batch?.cardName : installment?.cardName;
    return accounts
      .filter((acc) => {
        if (acc.status !== 'Active') return false;
        if (isCreditCardAccount(acc)) return false;
        if (targetAccountId) {
          return acc.id !== targetAccountId;
        }
        return acc.name !== targetCardName;
      })
      .sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
      );
  }, [accounts, hasTarget, isBatchMode, batch, installment]);

  // Reset transient feedback only when opening a different installment or batch
  const targetKey = isBatchMode
    ? `batch:${batch!.installments.map((item) => item.id).join(',')}`
    : installment?.id ?? null;
  useEffect(() => {
    if (targetKey) {
      clearCloseTimer();
      setStatementTotalInput('');
      setPayError(null);
      setPaySuccess(null);
      setIsSuccessClosing(false);
    }
  }, [targetKey, clearCloseTimer]);

  // Keep selected paying account valid without resetting success/closing state
  useEffect(() => {
    if (!targetKey) return;
    setPayAccountId((prev) => {
      if (prev && eligibleAccounts.some((acc) => acc.id === prev)) {
        return prev;
      }
      return eligibleAccounts.length > 0 ? eligibleAccounts[0].id : '';
    });
  }, [targetKey, eligibleAccounts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (payLoading || isSuccessClosing) return;
    if (!hasTarget || !payAccountId) {
      setPayError('Por favor selecciona una cuenta para realizar el pago');
      return;
    }
    if (statementCalc.validationError) {
      setPayError(statementCalc.validationError);
      return;
    }

    setPayLoading(true);
    setPayError(null);
    setPaySuccess(null);
    try {
      const feePayload =
        statementCalc.extraFeeAmount > 0
          ? { extraFeeAmount: statementCalc.extraFeeAmount }
          : {};

      if (isBatchMode && batch) {
        await api.post('/transactions/pay-batch', {
          transactionIds: batch.installments.map((item) => item.id),
          accountID: payAccountId,
          accountId: payAccountId,
          ...feePayload,
        });
        setPaySuccess(
          statementCalc.extraFeeAmount > 0
            ? `¡${batch.installments.length} cuotas y mantenimiento registrados correctamente!`
            : `¡${batch.installments.length} cuotas pagadas correctamente!`
        );
      } else if (installment) {
        await api.post(`/transactions/${installment.id}/pay`, {
          accountID: payAccountId,
          accountId: payAccountId,
          ...feePayload,
        });
        setPaySuccess(
          statementCalc.extraFeeAmount > 0
            ? '¡Cuota y mantenimiento del resumen pagados correctamente!'
            : '¡Cuota pagada correctamente!'
        );
      }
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
    } catch (err: unknown) {
      const msg =
        (isAxiosError(err) ? err.response?.data?.message : undefined) ||
        (isBatchMode
          ? 'Error al procesar el pago total de las cuotas'
          : 'Error al procesar el pago de la cuota');
      setPayError(msg);
      setIsSuccessClosing(false);
    } finally {
      setPayLoading(false);
    }
  };

  return (
    <ModalPost
      title={isBatchMode ? 'Pagar Todas las Cuotas' : 'Pagar Cuota'}
      id={id}
      formId={formId}
      loading={payLoading || isSuccessClosing}
      clearError={clearPayError}
      clearSuccess={clearPaySuccess}
      onHidden={() => {
        clearCloseTimer();
        setPayAccountId('');
        setStatementTotalInput('');
        setIsSuccessClosing(false);
        clearPayError();
        clearPaySuccess();
        onHidden?.();
      }}
      buttonSubmit={{
        label: isBatchMode ? 'Confirmar pago total' : 'Confirmar pago',
        labelLoading: 'Pagando...',
        className: 'btn-submit-post',
        disabled:
          !payAccountId ||
          Boolean(statementCalc.validationError) ||
          payLoading ||
          isSuccessClosing,
        onClick: () => {},
      }}
    >
      {hasTarget && (
        <form id={formId} onSubmit={handleSubmit}>
          <div className="pay-installment-summary-card">
            {isBatchMode && batch ? (
              <>
                <div className="pay-summary-row">
                  <span className="pay-summary-label">Tarjeta a pagar</span>
                  <span className="pay-summary-value text-dark fw-bold" title={batch.cardName}>
                    {batch.cardName}
                  </span>
                </div>
                <div className="pay-summary-row">
                  <span className="pay-summary-label">Cuotas incluidas</span>
                  <span className="pay-summary-value">{batch.installments.length} cuotas</span>
                </div>
                <div className="pay-batch-items-list" aria-label="Detalle de cuotas a pagar">
                  {batch.installments.map((item) => (
                    <div key={item.id} className="pay-batch-item-row">
                      <span className="pay-batch-item-desc" title={item.description}>
                        {item.description}
                      </span>
                      <span className="pay-batch-item-amount">
                        {formatCurrency(item.amount)}
                      </span>
                    </div>
                  ))}
                </div>
                {statementCalc.extraFeeAmount > 0 && (
                  <>
                    <div className="pay-summary-row">
                      <span className="pay-summary-label">Subtotal cuotas</span>
                      <span className="pay-summary-value">{formatCurrency(baseAmount)}</span>
                    </div>
                    <div className="pay-summary-row pay-summary-extra-fee">
                      <span className="pay-summary-label">Mantenimiento / impuestos</span>
                      <span className="pay-summary-fee-value">
                        +{formatCurrency(statementCalc.extraFeeAmount)}
                      </span>
                    </div>
                  </>
                )}
                <div className="pay-summary-row pay-summary-total">
                  <span className="pay-summary-label">
                    {statementCalc.extraFeeAmount > 0 ? 'Total a debitar' : 'Total a pagar'}
                  </span>
                  <span className="pay-summary-amount">
                    {formatCurrency(statementCalc.totalToDebit)}
                  </span>
                </div>
              </>
            ) : installment ? (
              <>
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
                {statementCalc.extraFeeAmount > 0 && (
                  <>
                    <div className="pay-summary-row">
                      <span className="pay-summary-label">Subtotal cuota</span>
                      <span className="pay-summary-value">{formatCurrency(baseAmount)}</span>
                    </div>
                    <div className="pay-summary-row pay-summary-extra-fee">
                      <span className="pay-summary-label">Mantenimiento / impuestos</span>
                      <span className="pay-summary-fee-value">
                        +{formatCurrency(statementCalc.extraFeeAmount)}
                      </span>
                    </div>
                  </>
                )}
                <div className="pay-summary-row pay-summary-total">
                  <span className="pay-summary-label">
                    {statementCalc.extraFeeAmount > 0 ? 'Total a debitar' : 'Monto de la cuota'}
                  </span>
                  <span className="pay-summary-amount">
                    {formatCurrency(statementCalc.totalToDebit)}
                  </span>
                </div>
              </>
            ) : null}
          </div>

          <div className="mt-3">
            <label
              htmlFor={`${id}-statement-total`}
              className="form-label fw-bold"
              style={{ fontSize: '0.875rem' }}
            >
              Total real del resumen (opcional)
            </label>
            <input
              id={`${id}-statement-total`}
              type="number"
              inputMode="numeric"
              min={baseAmount}
              step="1"
              className={`form-control ${statementCalc.validationError ? 'is-invalid' : ''}`}
              placeholder={`Ej: ${baseAmount} (si coincide, dejalo vacío)`}
              value={statementTotalInput}
              onChange={(e) => {
                setStatementTotalInput(e.target.value);
                clearPayError();
              }}
              disabled={payLoading || isSuccessClosing}
            />
            {statementCalc.validationError ? (
              <div className="invalid-feedback d-block">
                {statementCalc.validationError}
              </div>
            ) : statementCalc.extraFeeAmount > 0 ? (
              <div className="pay-statement-fee-pill">
                Diferencia detectada: <strong>+{formatCurrency(statementCalc.extraFeeAmount)}</strong>{' '}
                (se registrará automáticamente como egreso de mantenimiento e impuestos del resumen).
              </div>
            ) : (
              <small className="text-muted d-block mt-1" style={{ fontSize: '0.78rem' }}>
                Si tu resumen incluye mantenimiento o impuestos, escribí el total que figura en tu banco y calculamos la diferencia automáticamente.
              </small>
            )}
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
