import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormSetValue,
} from 'react-hook-form';
import { Form, Input, Select } from '../../../components/ui';
import { useAccounts } from '../../accounts';
import { useCategories } from '../../categories';
import { useEntities } from '../../entities';
import {
  addMonthsToDateString,
  cleanDateString,
  formatDisplayDate,
  getLocalDateString,
} from '../../../utils/date.utils';
import type { Account } from '../../../types/account.types';
import type {
  CreateTransactionDTO,
  TransactionType,
} from '../../../types/transaction.types';
import './transactionForm.css';

/**
 * Month offset from the selected purchase date when the first installment is paid/due:
 * - '0': same month as the purchase date (e.g. catch-up / already billed statement)
 * - '1': next month (standard purchase before closing day when due next month)
 * - '2': two months later (purchase after closing day when due next month)
 */
type FirstInstallmentOffset = '0' | '1' | '2';

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

/** Formats the month and year for a date shifted by `offsetMonths`. */
const formatOffsetMonthYear = (baseDateStr: string, offsetMonths: number): string => {
  const shifted = addMonthsToDateString(baseDateStr, offsetMonths);
  const parts = cleanDateString(shifted).split('-');
  if (parts.length !== 3) return '';
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  if (Number.isNaN(monthIdx) || monthIdx < 0 || monthIdx > 11) return '';
  return `${SPANISH_MONTHS[monthIdx]} ${year}`;
};

/**
 * Builds the start date for the 1st installment by shifting the base date by `offsetMonths`
 * and clamping the day to the card's `dueDay` when configured.
 */
const buildInstallmentStartDate = (
  baseDateStr: string,
  offsetMonths: number,
  dueDay?: number | null
): string => {
  const shifted = addMonthsToDateString(baseDateStr, offsetMonths);
  if (!dueDay || dueDay < 1 || dueDay > 31) return shifted;

  const parts = cleanDateString(shifted).split('-');
  if (parts.length !== 3) return shifted;
  const year = parseInt(parts[0], 10);
  const monthIndex = parseInt(parts[1], 10) - 1;
  if (Number.isNaN(year) || Number.isNaN(monthIndex)) return shifted;

  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const clampedDay = Math.min(dueDay, lastDay);
  return getLocalDateString(new Date(year, monthIndex, clampedDay));
};

/** Builds explicit month/year select options relative to the chosen purchase date. */
const buildFirstInstallmentOptions = (
  baseDateStr?: string
): { value: FirstInstallmentOffset; label: string }[] => {
  const refDate = baseDateStr && cleanDateString(baseDateStr) ? baseDateStr : getLocalDateString();
  const m0 = formatOffsetMonthYear(refDate, 0);
  const m1 = formatOffsetMonthYear(refDate, 1);
  const m2 = formatOffsetMonthYear(refDate, 2);

  return [
    { value: '0', label: m0 ? `${m0} (Mes de la fecha elegida)` : 'Este mes (Mes de la fecha elegida)' },
    { value: '1', label: m1 ? `${m1} (Mes siguiente)` : 'Mes siguiente' },
    { value: '2', label: m2 ? `${m2} (En 2 meses)` : 'En 2 meses' },
  ];
};

/** Sorts select options alphabetically by label (Spanish locale, case/accent insensitive). */
const sortOptionsByLabel = <T extends { label: string }>(options: T[]): T[] =>
  [...options].sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }));

/** Extracts the day of month from a 'YYYY-MM-DD' (or ISO) date string. */
const getDayFromDateString = (dateStr?: string): number | null => {
  if (!dateStr) return null;
  const parts = cleanDateString(dateStr).split('-');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[2], 10);
  return Number.isNaN(day) ? null : day;
};

/**
 * Autodetects in which month the 1st installment is paid/due based on the card's
 * closing day and due day:
 * - Typical card (dueDay < closingDay, e.g. closes 27, due 10 next month):
 *   buy on 05/12 (<= 27) -> closes 27/12 -> due 10/01 ('1')
 *   buy on 28/12 (> 27)  -> closes 27/01 -> due 10/02 ('2')
 * - Same-month due card (dueDay >= closingDay, e.g. closes 10, due 25):
 *   buy on 05/12 (<= 10) -> closes 10/12 -> due 25/12 ('0')
 *   buy on 15/12 (> 10)  -> closes 10/01 -> due 25/01 ('1')
 */
const detectFirstInstallmentOffset = (
  closingDay?: number | null,
  dueDay?: number | null,
  dateStr?: string
): FirstInstallmentOffset => {
  const day = getDayFromDateString(dateStr);
  if (closingDay && day !== null) {
    const isDueNextMonth = dueDay !== null && dueDay !== undefined ? dueDay < closingDay : true;
    const baseOffset = isDueNextMonth ? 1 : 0;
    const afterClosing = day > closingDay ? 1 : 0;
    return String(baseOffset + afterClosing) as FirstInstallmentOffset;
  }
  return '1';
};

/** Returns true when the account is a credit card (supports legacy type/tag values). */
const isCreditCardAccount = (acc?: Account): boolean =>
  Boolean(
    acc &&
    (acc.type === 'Credit Card' ||
      acc.type === 'Tarjeta de Crédito' ||
      acc.tag === 'crédito' ||
      acc.tag === 'T. Créd.' ||
      acc.type?.toLowerCase().includes('crédit') ||
      acc.type?.toLowerCase().includes('credit'))
  );

interface FirstInstallmentTimingSelectProps {
  formId: string;
  control: Control<any>;
  errors: FieldErrors<any>;
  setValue: UseFormSetValue<any>;
  closingDay?: number | null;
  dueDay?: number | null;
  accountID?: string;
  selectedDate?: string;
}

/**
 * Selector "¿En qué mes vence la 1° cuota?". Autodetects the billing month from
 * the card's closing/due cycle while allowing manual override (e.g. already billed statements).
 */
const FirstInstallmentTimingSelect = ({
  formId,
  control,
  errors,
  setValue,
  closingDay,
  dueDay,
  accountID,
  selectedDate,
}: FirstInstallmentTimingSelectProps) => {
  const selectedTiming = (useWatch({ control, name: 'firstInstallmentTiming' }) ||
    '1') as FirstInstallmentOffset;
  const lastDetectedRef = useRef<FirstInstallmentOffset | null>(null);
  const lastAccountRef = useRef<string | undefined>(accountID);

  useEffect(() => {
    const detected = detectFirstInstallmentOffset(closingDay, dueDay, selectedDate);
    const accountChanged = lastAccountRef.current !== accountID;
    // Only overwrite when the card changed or the computed billing offset actually shifted
    if (accountChanged || lastDetectedRef.current !== detected) {
      lastAccountRef.current = accountID;
      lastDetectedRef.current = detected;
      setValue('firstInstallmentTiming', detected);
    }
  }, [accountID, closingDay, dueDay, selectedDate, setValue]);

  const options = buildFirstInstallmentOptions(selectedDate);
  const offsetNum = Number(selectedTiming) || 0;
  const previewDueDate = selectedDate
    ? formatDisplayDate(buildInstallmentStartDate(selectedDate, offsetNum, dueDay))
    : null;

  return (
    <div className="first-installment-timing-wrapper">
      <Select
        formID={formId}
        name="firstInstallmentTiming"
        label="¿En qué mes vence la 1° cuota?"
        control={control}
        errors={errors}
        options={options}
      />
      {previewDueDate && (
        <p className="first-installment-hint">
          El pago quedará registrado con vencimiento el{' '}
          <strong>{previewDueDate}</strong>.
        </p>
      )}
    </div>
  );
};

interface TransactionFormProps {
  onSubmit: (data: CreateTransactionDTO) => Promise<void>;
  loading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  clearError: () => void;
  clearSuccess: () => void;
  defaultValues?: any;
  modalId: string;
  formId: string;
  creditCardMode?: boolean;
}

export const TransactionForm = ({
  onSubmit,
  loading,
  errorMessage,
  successMessage,
  clearError,
  clearSuccess,
  defaultValues,
  modalId,
  formId,
  creditCardMode = false,
}: TransactionFormProps) => {
  const [currentType, setCurrentType] = useState<TransactionType>(
    creditCardMode ? 'Expense' : defaultValues?.type || 'Expense'
  );

  const { accounts, fetchAccounts } = useAccounts();
  const { categories, fetchCategories } = useCategories();
  const { entities, fetchEntities } = useEntities();

  useEffect(() => {
    fetchAccounts();
    fetchCategories();
    fetchEntities();
  }, [fetchAccounts, fetchCategories, fetchEntities]);

  useEffect(() => {
    if (creditCardMode) {
      setCurrentType('Expense');
    }
  }, [creditCardMode]);

  const today = getLocalDateString();

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
    }).format(val);

  const isAccountCreditCard = (accId?: string) => {
    const acc = accounts.find((a) => a.id === accId);
    return isCreditCardAccount(acc);
  };

  const accountOptions = sortOptionsByLabel(
    accounts
      .filter((a) => a.status === 'Active' || a.id === defaultValues?.accountID)
      .filter((a) => {
        if (!creditCardMode) return true;
        return isAccountCreditCard(a.id);
      })
      .map((a) => ({
        value: a.id,
        label: `${a.bank} - ${a.name} (${formatCurrency(a.amount ?? 0)})`,
      }))
  );

  const categoryOptions = sortOptionsByLabel(
    categories
      .filter((c) => c.status === 'Active' || c.id === defaultValues?.categoryID)
      .map((c) => ({
        value: c.id || '',
        label: c.name,
      }))
  );

  const entityOptions = sortOptionsByLabel(
    entities
      .filter((e) => e.status === 'Active' || e.id === defaultValues?.entityID)
      .map((e) => ({
        value: e.id || '',
        label: e.name,
      }))
  );

  /**
   * All credit card expenses (both 1-payment and multi-installment) are billed on a
   * statement and created as pending obligations for their due month.
   */
  const shouldShowTimingSelector = (isCreditCard: boolean) =>
    currentType === 'Expense' && isCreditCard;

  const formDefaultValues = useMemo(
    () => ({
      accountID: defaultValues?.accountID || '',
      toAccountID: defaultValues?.toAccountID || '',
      categoryID: defaultValues?.categoryID || '',
      entityID: defaultValues?.entityID || '',
      amount: defaultValues?.amount || '',
      installments: defaultValues?.installments || 1,
      date: defaultValues?.date ? cleanDateString(defaultValues.date) : today,
      description: defaultValues?.description || '',
      firstInstallmentTiming: '1' as FirstInstallmentOffset,
    }),
    [defaultValues, today]
  );

  const handleTabChange = (newType: TransactionType) => {
    if (creditCardMode) return;
    setCurrentType(newType);
    clearError();
    clearSuccess();
  };

  const handleFormSubmit = async (data: any) => {
    const selectedAccount = accounts.find((a) => a.id === data.accountID);
    const isCreditCard = creditCardMode || isCreditCardAccount(selectedAccount);
    const installments =
      currentType === 'Expense' && isCreditCard && data.installments
        ? Number(data.installments)
        : 1;

    // Shift start date to the selected billing month and align day to card dueDate when set
    const usesTimingSelector = shouldShowTimingSelector(isCreditCard);
    const offsetMonths = usesTimingSelector ? Number(data.firstInstallmentTiming) || 0 : 0;
    const finalDate = usesTimingSelector
      ? buildInstallmentStartDate(data.date, offsetMonths, selectedAccount?.dueDate ?? null)
      : data.date;

    await onSubmit({
      type: currentType,
      amount: Number(data.amount),
      accountID: data.accountID,
      toAccountID: currentType === 'Transfer' ? data.toAccountID : null,
      categoryID: currentType === 'Transfer' ? null : data.categoryID || null,
      entityID: currentType === 'Transfer' ? null : data.entityID || null,
      date: finalDate,
      description: data.description,
      installments,
    });
  };

  return (
    <div>
      {/* Pestañas de tipo */}
      {!creditCardMode ? (
        <div className="transaction-tabs-nav">
          <button
            type="button"
            className={`transaction-tab-btn tab-expense ${currentType === 'Expense' ? 'active' : ''
              }`}
            onClick={() => handleTabChange('Expense')}
          >
            Egreso
          </button>
          <button
            type="button"
            className={`transaction-tab-btn tab-income ${currentType === 'Income' ? 'active' : ''
              }`}
            onClick={() => handleTabChange('Income')}
          >
            Ingreso
          </button>
          <button
            type="button"
            className={`transaction-tab-btn tab-transfer ${currentType === 'Transfer' ? 'active' : ''
              }`}
            onClick={() => handleTabChange('Transfer')}
          >
            Transferencia
          </button>
        </div>
      ) : (
        <div className="transaction-tabs-nav">
          <button
            type="button"
            className="transaction-tab-btn tab-expense active"
            style={{ width: '100%', cursor: 'default' }}
            disabled
          >
            Egreso
          </button>
        </div>
      )}

      <Form
        key={`${formId}-${currentType}`}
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
        {({ control, errors, setValue }) => {
          const selectedAccountID = useWatch({ control, name: 'accountID' });
          const selectedDate = useWatch({ control, name: 'date' });
          const selectedAccount = accounts.find((a) => a.id === selectedAccountID);
          const isCreditCard = isAccountCreditCard(selectedAccountID);
          const isCardExpense = currentType === 'Expense' && isCreditCard;
          const closingDay = selectedAccount?.closingDay ?? null;
          const dueDay = selectedAccount?.dueDate ?? null;

          return (
            <>
              {/* Cuenta Origen */}
              <Select
                formID={formId}
                name="accountID"
                label={currentType === 'Transfer' ? 'Cuenta Origen' : creditCardMode ? 'Tarjeta de Crédito' : 'Cuenta'}
                placeholder={creditCardMode ? 'Seleccionar tarjeta...' : 'Seleccionar cuenta...'}
                control={control}
                rules={{ required: creditCardMode ? 'Debes seleccionar una tarjeta' : 'Debes seleccionar una cuenta' }}
                errors={errors}
                options={accountOptions}
              />

              {/* Info de ciclo de la tarjeta (cierre / vencimiento) */}
              {isCardExpense && (closingDay || dueDay) && (
                <div className="transaction-card-cycle-info">
                  <span>
                    {[
                      closingDay ? `Cierre: día ${closingDay} de cada mes` : null,
                      dueDay
                        ? closingDay && dueDay >= closingDay
                          ? `Vencimiento: día ${dueDay} del mismo mes`
                          : `Vencimiento: día ${dueDay} del mes siguiente`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
              )}

              {/* Cuenta Destino (solo para Transferencias) */}
              {currentType === 'Transfer' && (
                <Select
                  formID={formId}
                  name="toAccountID"
                  label="Cuenta Destino"
                  placeholder="Seleccionar cuenta de destino..."
                  control={control}
                  rules={{ required: 'Debes seleccionar la cuenta destino' }}
                  errors={errors}
                  options={accountOptions}
                />
              )}

              {/* Monto */}
              <Input
                formID={formId}
                name="amount"
                label="Monto"
                placeholder="Ej: 5000"
                type="number"
                control={control}
                rules={{
                  required: 'El monto es obligatorio',
                  min: { value: 1, message: 'El monto debe ser mayor a 0' },
                }}
                errors={errors}
              />

              {(creditCardMode || (currentType === 'Expense' && isCreditCard)) && (
                <p className="first-installment-hint">
                  Ingresá solo el <strong>monto final de la compra</strong> (sin mantenimiento ni impuestos del resumen; esos se calculan automáticamente al pagar la tarjeta).
                </p>
              )}

              {/* Cantidad de Cuotas (visible desde el primer momento en modo tarjeta o si la cuenta seleccionada es TC) */}
              {(creditCardMode || (currentType === 'Expense' && isCreditCard)) && (
                <Input
                  formID={formId}
                  name="installments"
                  label="Cantidad de Cuotas"
                  placeholder="1"
                  type="number"
                  control={control}
                  rules={{
                    min: { value: 1, message: 'Mínimo 1 cuota' },
                    max: { value: 72, message: 'Máximo 72 cuotas' },
                  }}
                  errors={errors}
                />
              )}

              {/* Fecha */}
              <Input
                formID={formId}
                name="date"
                label={isCardExpense ? 'Fecha de compra' : 'Fecha'}
                type="date"
                control={control}
                rules={{ required: 'La fecha es obligatoria' }}
                errors={errors}
              />

              {/* Mes de vencimiento de la 1° cuota / pago (todos los egresos con tarjeta) */}
              {shouldShowTimingSelector(isCreditCard) && (
                <FirstInstallmentTimingSelect
                  formId={formId}
                  control={control}
                  errors={errors}
                  setValue={setValue}
                  closingDay={closingDay}
                  dueDay={dueDay}
                  accountID={selectedAccountID}
                  selectedDate={selectedDate}
                />
              )}

              {/* Categoría (solo para Ingresos y Egresos) */}
              {currentType !== 'Transfer' && (
                <Select
                  formID={formId}
                  name="categoryID"
                  label="Categoría (Opcional)"
                  placeholder="Seleccionar categoría..."
                  control={control}
                  errors={errors}
                  options={categoryOptions}
                />
              )}

              {/* Entidad (solo para Ingresos y Egresos) */}
              {currentType !== 'Transfer' && (
                <Select
                  formID={formId}
                  name="entityID"
                  label="Entidad / Comercio (Opcional)"
                  placeholder="Seleccionar entidad..."
                  control={control}
                  errors={errors}
                  options={entityOptions}
                />
              )}

              {/* Descripción */}
              <Input
                formID={formId}
                name="description"
                label="Descripción"
                placeholder="Ej: Compra supermercado, Pago sueldo, etc."
                type="text"
                control={control}
                rules={{
                  required: 'La descripción es obligatoria',
                  minLength: {
                    value: 3,
                    message: 'Debe tener al menos 3 caracteres',
                  },
                }}
                errors={errors}
              />
            </>
          );
        }}
      </Form>
    </div>
  );
};
