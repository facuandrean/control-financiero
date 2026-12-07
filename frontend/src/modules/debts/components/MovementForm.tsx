import { useEffect, useMemo } from 'react';
import { Form, Input, Select } from '../../../components/ui';
import { useAccounts } from '../../accounts';
import { formatDisplayDate, getLocalDateString } from '../../../utils/date.utils';
import { sortOptionsByLabel } from '../../../utils/sort.utils';
import type { Account } from '../../../types/account.types';
import type { Debt, CreateMovementDTO } from '../../../types/debt.types';

interface MovementFormProps {
  debt: Debt | null;
  type: 'CHARGE' | 'PAYMENT';
  accounts?: Account[];
  onSubmit: (data: CreateMovementDTO) => Promise<void>;
  loading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  clearError: () => void;
  clearSuccess: () => void;
  modalId: string;
  formId: string;
}

export const MovementForm = ({
  debt,
  type,
  accounts: externalAccounts,
  onSubmit,
  loading,
  errorMessage,
  successMessage,
  clearError,
  clearSuccess,
  modalId,
  formId,
}: MovementFormProps) => {
  const { accounts: internalAccounts, fetchAccounts } = useAccounts();

  useEffect(() => {
    if (externalAccounts !== undefined) return;
    fetchAccounts();

    const modalEl = document.getElementById(modalId);
    if (!modalEl) return;
    const handleShow = () => {
      fetchAccounts();
    };
    modalEl.addEventListener('show.bs.modal', handleShow);
    return () => modalEl.removeEventListener('show.bs.modal', handleShow);
  }, [externalAccounts, fetchAccounts, modalId]);

  const accounts = externalAccounts !== undefined ? externalAccounts : internalAccounts;

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
    }).format(val);

  const accountOptions = sortOptionsByLabel(
    accounts
      .filter((a) => a.status === 'Active')
      .map((a) => ({
        value: a.id,
        label: `${a.bank} - ${a.name} (${formatCurrency(a.amount ?? 0)})`,
      }))
  );

  const today = getLocalDateString();

  const formDefaultValues = useMemo(
    () => ({
      amount: '',
      installments: 1,
      description: '',
      date: today,
      accountID: '',
    }),
    [today]
  );

  const handleFormSubmit = async (data: any) => {
    const installmentsCount =
      type === 'CHARGE' ? Math.max(1, Number(data.installments) || 1) : 1;
    const selectedDate = data.date || today;

    const payload: CreateMovementDTO = {
      type: type,
      amount: Number(data.amount),
      description: data.description,
      date: selectedDate,
      accountID: data.accountID ? data.accountID : null,
      installments: installmentsCount,
      firstDueDate: installmentsCount > 1 ? selectedDate : undefined,
    };
    await onSubmit(payload);
  };

  const getAccountLabel = () => {
    if (!debt) return 'Cuenta bancaria vinculada (Opcional)';
    if (type === 'CHARGE') {
      return debt.type === 'Payable'
        ? 'Cuenta donde ingresó el dinero prestado (Opcional)'
        : 'Cuenta desde donde prestaste el dinero (Opcional)';
    } else {
      return debt.type === 'Payable'
        ? 'Cuenta de origen del pago (Opcional)'
        : 'Cuenta de destino del cobro (Opcional)';
    }
  };

  const balance = debt?.balance ?? (debt?.initialAmount ?? 0);

  return (
    <Form
      formId={formId}
      onSubmit={handleFormSubmit}
      loading={loading}
      errorMessage={errorMessage || undefined}
      successMessage={successMessage || undefined}
      clearError={clearError}
      clearSuccess={clearSuccess}
      modalId={modalId}
      defaultValues={formDefaultValues}
    >
      {({ control, errors, watch }) => {
        const watchedAmount = Number(watch('amount')) || 0;
        const watchedInstallments = type === 'CHARGE' ? Number(watch('installments')) || 1 : 1;
        const watchedDate = watch('date') || today;
        const isInstallmentPlan = type === 'CHARGE' && watchedInstallments > 1;
        const perInstallmentPreview =
          isInstallmentPlan && watchedAmount > 0
            ? Math.floor(watchedAmount / watchedInstallments)
            : null;
        const firstInstallmentRemainder =
          isInstallmentPlan && watchedAmount > 0
            ? watchedAmount % watchedInstallments
            : 0;

        return (
          <>
            {debt && (
              <div
                className="mb-3 p-3 rounded"
                style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: '0.875rem',
                }}
              >
                <div className="d-flex justify-content-between mb-1">
                  <span className="text-muted">Entidad / Persona:</span>
                  <strong className="text-dark">{debt.entity?.name || 'Entidad'}</strong>
                </div>
                <div className="d-flex justify-content-between mb-1">
                  <span className="text-muted">Operación:</span>
                  <span
                    className="fw-bold"
                    style={{
                      color: type === 'CHARGE' ? '#c46262' : '#4c9767',
                    }}
                  >
                    {type === 'CHARGE'
                      ? 'Añadir cargo'
                      : debt.type === 'Receivable'
                        ? 'Registrar cobro'
                        : 'Registrar pago'}
                  </span>
                </div>
                <div className="d-flex justify-content-between pt-1 border-top">
                  <span className="fw-semibold">Saldo Pendiente Actual:</span>
                  <strong>
                    {formatCurrency(Math.max(0, balance))}
                  </strong>
                </div>
              </div>
            )}

            <Input
              formID={formId}
              name="amount"
              label={
                type === 'CHARGE'
                  ? 'Monto Total del Cargo'
                  : debt?.type === 'Receivable'
                    ? 'Monto del Cobro'
                    : 'Monto del Pago'
              }
              placeholder="Ej: 15000"
              type="number"
              control={control}
              rules={{
                required: 'El monto es obligatorio',
                min: { value: 1, message: 'El monto debe ser mayor a 0' },
                validate: (val) =>
                  Number.isInteger(Number(val)) || 'El monto debe ser un número entero',
              }}
              errors={errors}
            />

            {type === 'CHARGE' && (
              <>
                <Input
                  formID={formId}
                  name="installments"
                  label="Cantidad de Cuotas (1 = sin cuotas)"
                  placeholder="1"
                  type="number"
                  control={control}
                  rules={{
                    min: { value: 1, message: 'Mínimo 1 cuota' },
                    max: { value: 72, message: 'Máximo 72 cuotas' },
                    validate: (val) =>
                      Number.isInteger(Number(val)) || 'La cantidad de cuotas debe ser entera',
                  }}
                  errors={errors}
                />

                {isInstallmentPlan && (
                  <p
                    className="text-muted"
                    style={{ fontSize: '0.8rem', marginTop: '-0.5rem', marginBottom: '0.85rem' }}
                  >
                    {perInstallmentPreview !== null ? (
                      <>
                        Se planificarán <strong>{watchedInstallments} cuotas</strong> mensuales de{' '}
                        <strong>{formatCurrency(perInstallmentPreview)}</strong>
                        {firstInstallmentRemainder > 0 && (
                          <>
                            {' '}
                            (1° cuota de{' '}
                            <strong>
                              {formatCurrency(perInstallmentPreview + firstInstallmentRemainder)}
                            </strong>
                            )
                          </>
                        )}{' '}
                        a partir del <strong>{formatDisplayDate(watchedDate)}</strong> y aparecerán
                        mes a mes en el Inicio.
                      </>
                    ) : (
                      <>
                        Se planificarán <strong>{watchedInstallments} cuotas</strong> mensuales que
                        aparecerán en el Inicio para registrar cada{' '}
                        {debt?.type === 'Receivable' ? 'cobro' : 'pago'}.
                      </>
                    )}
                  </p>
                )}
              </>
            )}

            <Input
              formID={formId}
              name="description"
              label="Descripción o Motivo"
              placeholder={
                type === 'CHARGE'
                  ? 'Ej: Compra en cuotas con tarjeta de mamá, cena...'
                  : 'Ej: Transferencia bancaria, efectivo, abono...'
              }
              type="text"
              control={control}
              rules={{
                required: 'La descripción es obligatoria',
                minLength: { value: 2, message: 'Debe tener al menos 2 caracteres' },
              }}
              errors={errors}
            />

            <Input
              formID={formId}
              name="date"
              label={isInstallmentPlan ? 'Fecha de la 1° cuota' : 'Fecha del Movimiento'}
              type="date"
              control={control}
              rules={{ required: 'La fecha es obligatoria' }}
              errors={errors}
            />

            <Select
              formID={formId}
              name="accountID"
              label={getAccountLabel()}
              placeholder="Ninguna (no registrar transacción bancaria)"
              control={control}
              errors={errors}
              options={accountOptions}
            />

            <p
              className="text-muted mt-1 mb-0"
              style={{ fontSize: '0.78rem' }}
            >
              Si seleccionás una cuenta bancaria, se creará automáticamente la
              transacción y se sincronizará su saldo.
            </p>
          </>
        );
      }}
    </Form>
  );
};
