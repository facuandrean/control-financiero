import { useEffect, useMemo } from 'react';
import { Form, Input, Select, MessageInfo } from '../../../components/ui';
import { useEntities } from '../../entities';
import { useAccounts } from '../../accounts';
import { formatDisplayDate, getLocalDateString } from '../../../utils/date.utils';
import { sortOptionsByLabel } from '../../../utils/sort.utils';
import type { Account } from '../../../types/account.types';
import type { Debt } from '../../../types/debt.types';
import './debtInstallmentToggle.css';

interface DebtFormProps {
  debts?: Debt[];
  accounts?: Account[];
  onSubmit: (data: any, existingDebtId?: string) => Promise<void>;
  loading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  clearError: () => void;
  clearSuccess: () => void;
  defaultValues?: any;
  modalId: string;
  formId: string;
}

export const DebtForm = ({
  debts = [],
  accounts: externalAccounts,
  onSubmit,
  loading,
  errorMessage,
  successMessage,
  clearError,
  clearSuccess,
  defaultValues,
  modalId,
  formId,
}: DebtFormProps) => {
  const { entities, fetchEntities } = useEntities();
  const { accounts: internalAccounts, fetchAccounts } = useAccounts();

  useEffect(() => {
    fetchEntities();
    if (externalAccounts === undefined) {
      fetchAccounts();
    }

    const modalEl = document.getElementById(modalId);
    if (!modalEl) return;
    const handleShow = () => {
      fetchEntities();
      if (externalAccounts === undefined) {
        fetchAccounts();
      }
    };
    modalEl.addEventListener('show.bs.modal', handleShow);
    return () => modalEl.removeEventListener('show.bs.modal', handleShow);
  }, [externalAccounts, fetchEntities, fetchAccounts, modalId]);

  const accounts = externalAccounts !== undefined ? externalAccounts : internalAccounts;

  const entityOptions = sortOptionsByLabel(
    entities
      .filter((e) => e.status === 'Active' || e.id === defaultValues?.entityID)
      .map((e) => ({
        value: e.id || '',
        label: e.name,
      }))
  );

  const typeOptions = [
    { value: 'Payable', label: 'Debo (Tengo que pagar)' },
    { value: 'Receivable', label: 'Me deben (Tengo que cobrar)' },
  ];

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
    () =>
      defaultValues || {
        entityID: '',
        type: 'Payable',
        amount: '',
        paymentMode: 'single',
        installments: 2,
        description: '',
        date: today,
        accountID: '',
      },
    [defaultValues, today]
  );

  const handleFormSubmit = async (data: any) => {
    // Verificar si existe una deuda abierta del mismo tipo para esta entidad
    const existingDebt = debts.find(
      (d) =>
        d.entityID === data.entityID &&
        d.type === data.type &&
        d.status !== 'Settled'
    );

    const isInstallments = data.paymentMode === 'installments';
    const installmentsCount = isInstallments
      ? Math.max(2, Number(data.installments) || 2)
      : 1;
    const selectedDate = data.date || today;

    await onSubmit(
      {
        entityID: data.entityID,
        type: data.type,
        amount: Number(data.amount || data.totalAmount || 0),
        initialAmount: Number(data.amount || data.totalAmount || 0),
        description: data.description || 'Cargo inicial',
        date: selectedDate,
        installments: installmentsCount,
        firstDueDate: installmentsCount > 1 ? selectedDate : undefined,
        // Una deuda nueva no se ata a una cuenta bancaria: los pagos se asocian luego desde la libreta
        accountID: existingDebt && data.accountID ? data.accountID : null,
      },
      existingDebt?.id
    );
  };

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
      {({ control, errors, watch, setValue }) => {
        const selectedEntityID = watch('entityID');
        const selectedType = watch('type');
        const watchedAmount = Number(watch('amount')) || 0;
        const paymentMode = watch('paymentMode') === 'installments' ? 'installments' : 'single';
        const watchedInstallments = Number(watch('installments')) || 2;
        const watchedDate = watch('date') || today;

        const existingDebt = debts.find(
          (d) =>
            d.entityID === selectedEntityID &&
            d.type === selectedType &&
            d.status !== 'Settled'
        );

        const isInstallmentPlan = paymentMode === 'installments';
        const perInstallmentPreview =
          isInstallmentPlan && watchedAmount > 0 && watchedInstallments >= 2
            ? Math.floor(watchedAmount / watchedInstallments)
            : null;
        const firstInstallmentRemainder =
          isInstallmentPlan && watchedAmount > 0 && watchedInstallments >= 2
            ? watchedAmount % watchedInstallments
            : 0;

        return (
          <>
            {existingDebt && (
              <MessageInfo
                message="Ya existe una cuenta abierta de este tipo con esta persona. Este registro se añadirá como un nuevo cargo a su libreta"
                className="mb-3"
              />
            )}

            <Select
              formID={formId}
              name="entityID"
              label="Entidad / Persona"
              placeholder="Selecciona una entidad..."
              control={control}
              rules={{ required: 'Debes seleccionar una entidad' }}
              errors={errors}
              options={entityOptions}
            />

            <Select
              formID={formId}
              name="type"
              label="Tipo de Deuda"
              placeholder="Selecciona el tipo..."
              control={control}
              rules={{ required: 'Debes seleccionar el tipo de deuda' }}
              errors={errors}
              options={typeOptions}
            />

            <Input
              formID={formId}
              name="amount"
              label={
                existingDebt
                  ? 'Monto Total del Cargo'
                  : 'Monto Total Inicial de la Deuda'
              }
              placeholder="Ej: 280000"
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

            <div className="debt-payment-mode-field">
              <span className="debt-payment-mode-label">
                {selectedType === 'Receivable'
                  ? '¿Es en un solo cobro o en cuotas?'
                  : '¿Es en un solo pago o en cuotas?'}
              </span>
              <div
                className="debt-payment-mode-toggle"
                role="group"
                aria-label="Modalidad de cuotas"
              >
                <button
                  type="button"
                  className={`debt-payment-mode-btn ${!isInstallmentPlan ? 'active' : ''}`}
                  aria-pressed={!isInstallmentPlan}
                  onClick={() => setValue('paymentMode', 'single')}
                >
                  {selectedType === 'Receivable' ? 'Un solo cobro' : 'Un solo pago'}
                </button>
                <button
                  type="button"
                  className={`debt-payment-mode-btn ${isInstallmentPlan ? 'active' : ''}`}
                  aria-pressed={isInstallmentPlan}
                  onClick={() => {
                    setValue('paymentMode', 'installments');
                    if ((Number(watch('installments')) || 0) < 2) {
                      setValue('installments', 2);
                    }
                  }}
                >
                  En cuotas
                </button>
              </div>
            </div>

            {isInstallmentPlan && (
              <>
                <Input
                  formID={formId}
                  name="installments"
                  label="Cantidad de Cuotas"
                  placeholder="Ej: 3"
                  type="number"
                  control={control}
                  rules={{
                    required: 'Indicá la cantidad de cuotas',
                    min: { value: 2, message: 'Mínimo 2 cuotas' },
                    max: { value: 72, message: 'Máximo 72 cuotas' },
                    validate: (val) =>
                      Number.isInteger(Number(val)) || 'La cantidad de cuotas debe ser entera',
                  }}
                  errors={errors}
                />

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
                      a partir del <strong>{formatDisplayDate(watchedDate)}</strong> y aparecerán mes
                      a mes en el Inicio.
                    </>
                  ) : (
                    <>
                      Se planificarán <strong>{watchedInstallments} cuotas</strong> mensuales que
                      aparecerán en el Inicio para registrar cada{' '}
                      {selectedType === 'Receivable' ? 'cobro' : 'pago'}.
                    </>
                  )}
                </p>
              </>
            )}

            <Input
              formID={formId}
              name="description"
              label="Descripción o Motivo"
              placeholder="Ej: Compra con tarjeta de mamá, Préstamo personal..."
              type="text"
              control={control}
              rules={{
                required: 'La descripción es obligatoria',
                minLength: { value: 3, message: 'Debe tener al menos 3 caracteres' },
              }}
              errors={errors}
            />

            {(existingDebt || isInstallmentPlan) && (
              <Input
                formID={formId}
                name="date"
                label={isInstallmentPlan ? 'Fecha de la 1° cuota' : 'Fecha'}
                type="date"
                control={control}
                rules={{ required: 'La fecha es obligatoria' }}
                errors={errors}
              />
            )}

            {existingDebt && (
              <Select
                formID={formId}
                name="accountID"
                label="Cuenta bancaria vinculada (Opcional)"
                placeholder="Ninguna (no afectar cuenta bancaria)"
                control={control}
                errors={errors}
                options={accountOptions}
              />
            )}
          </>
        );
      }}
    </Form>
  );
};
