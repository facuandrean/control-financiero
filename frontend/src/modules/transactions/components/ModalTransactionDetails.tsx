import { useCallback, useEffect, useRef, useState } from 'react';
import { BsPencil, BsCheckLg, BsXLg } from 'react-icons/bs';
import { Loading, MessageError, MessageSuccess } from '../../../components/ui';
import { useClear } from '../../../hooks/useClear';
import { api } from '../../../api/axios';
import type { Transaction } from '../../../types/transaction.types';
import type { RecentTransactionItem } from '../../../types/dashboard.types';
import { closeModal, closeModalAndThen, onModalHidden } from '../../../utils/modal.utils';
import { cleanDateString } from '../../../utils/date.utils';
import { useCategories } from '../../categories';
import './modalTransactionDetails.css';

export type TransactionDetailData = Transaction | RecentTransactionItem;

interface ModalTransactionDetailsProps {
  id?: string;
  transaction: TransactionDetailData | null;
  onDelete?: (tx: TransactionDetailData) => void;
  onPay?: (tx: TransactionDetailData) => void;
  onUnpay?: (tx: TransactionDetailData) => Promise<boolean | void> | void;
  onCategoryUpdated?: (updatedTx?: Transaction) => Promise<void> | void;
  onClose?: () => void;
}

export const ModalTransactionDetails = ({
  id = 'modal-transaction-details',
  transaction,
  onDelete,
  onPay,
  onUnpay,
  onCategoryUpdated,
  onClose,
}: ModalTransactionDetailsProps) => {
  const { categories, fetchCategories } = useCategories();
  const [unpayLoading, setUnpayLoading] = useState(false);
  const [unpaySuccess, setUnpaySuccess] = useState<string | null>(null);
  const [unpayError, setUnpayError] = useState<string | null>(null);
  const [isUnpayClosing, setIsUnpayClosing] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const unpayCloseTimerRef = useRef<number | null>(null);

  const clearUnpayTimer = useCallback(() => {
    if (unpayCloseTimerRef.current !== null) {
      window.clearTimeout(unpayCloseTimerRef.current);
      unpayCloseTimerRef.current = null;
    }
  }, []);

  // Category quick-edit state
  const [isEditingCategory, setIsEditingCategory] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [catLoading, setCatLoading] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSuccess, setCatSuccess] = useState<string | null>(null);

  const clearCatSuccess = useCallback(() => setCatSuccess(null), []);
  const clearCatError = useCallback(() => setCatError(null), []);
  const clearUnpayError = useCallback(() => setUnpayError(null), []);

  useClear({ message: catSuccess, clearMessage: clearCatSuccess, time: 1000 });
  useClear({ message: catError, clearMessage: clearCatError, time: 3000 });
  useClear({ message: unpayError, clearMessage: clearUnpayError, time: 5000 });

  // Mantenemos los datos en caché para que durante la animación de cierre (fade-out de 300ms)
  // el modal conserve todo su cuerpo visible y no se desmonte antes de tiempo.
  const [cachedTransaction, setCachedTransaction] = useState<TransactionDetailData | null>(transaction);

  useEffect(() => {
    if (transaction) {
      setCachedTransaction(transaction);
    }
  }, [transaction]);

  const activeTransaction = transaction || cachedTransaction;

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    return () => clearUnpayTimer();
  }, [clearUnpayTimer]);

  useEffect(() => {
    return onModalHidden(id, () => {
      clearUnpayTimer();
      setUnpayError(null);
      setUnpaySuccess(null);
      setUnpayLoading(false);
      setIsUnpayClosing(false);
      setIsTransitioning(false);
      setIsEditingCategory(false);
      setCatError(null);
      setCatSuccess(null);
      setCatLoading(false);
      setCachedTransaction(null);
      onCloseRef.current?.();
    });
  }, [id, clearUnpayTimer]);

  const isIncome = activeTransaction?.type === 'Income';
  const isExpense = activeTransaction?.type === 'Expense';
  const isTransfer = activeTransaction?.type === 'Transfer';

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val);

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const clean = cleanDateString(dateStr);
      const parts = clean.split('-');
      if (parts.length === 3) {
        const [year, month, day] = parts;
        return `${day}/${month}/${year}`;
      }
      return clean;
    } catch {
      return dateStr;
    }
  };

  const formatTime = (timeStr?: string) => {
    if (!timeStr) return null;
    try {
      const timePart = timeStr.includes(' ')
        ? timeStr.split(' ')[1]
        : timeStr.includes('T')
          ? timeStr.split('T')[1]
          : null;

      if (!timePart) return null;
      const [hours, minutes] = timePart.split(':');
      if (hours !== undefined && minutes !== undefined) {
        return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')} hs`;
      }
      return null;
    } catch {
      return null;
    }
  };

  type ExtendedTransactionDetails = Partial<RecentTransactionItem> &
    Partial<Transaction> & {
      accountName?: string | null;
      categoryName?: string | null;
      entityName?: string | null;
      toAccountName?: string | null;
      installments?: number;
      createdAt?: string;
    };

  const txRecord = (activeTransaction || {}) as ExtendedTransactionDetails;

  const recordTime = (() => {
    const rawCreated = txRecord.createdAt;
    const timeStr = rawCreated ? formatTime(rawCreated) : null;
    if (!timeStr) {
      if (activeTransaction?.date && activeTransaction.date.includes('T')) {
        const timePart = activeTransaction.date.split('T')[1];
        if (timePart && !timePart.startsWith('00:00:00')) {
          return formatTime(activeTransaction.date);
        }
      }
      return null;
    }

    const createdDateClean = cleanDateString(rawCreated);
    const txDateClean = cleanDateString(activeTransaction?.date);

    if (createdDateClean && txDateClean && createdDateClean !== txDateClean) {
      return `${formatDate(rawCreated)} - ${timeStr}`;
    }
    return timeStr;
  })();
  const accountName =
    txRecord.account?.name ||
    txRecord.accountName ||
    (isTransfer ? 'Cuenta origen' : 'Cuenta no especificada');

  const toAccountName = txRecord.toAccount?.name || txRecord.toAccountName || null;
  const categoryName = txRecord.category?.name || txRecord.categoryName || null;
  const entityName = txRecord.entity?.name || txRecord.entityName || null;
  const installments = txRecord.installments || null;

  // Both 1-payment and multi-installment credit card expenses use 'pending' / 'paid' status
  const canPay = Boolean(onPay && txRecord.status === 'pending');
  const canUnpay = txRecord.status === 'paid';
  const isBusy = unpayLoading || isUnpayClosing || catLoading || isTransitioning;

  const activeCategories = categories
    .filter((c) => c.status === 'Active')
    .sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
    );

  const currentCategoryId = txRecord.categoryID || txRecord.category?.id || '';
  const isSelectedCategoryInactive =
    categories.length > 0 &&
    Boolean(selectedCategoryId) &&
    !activeCategories.some((c) => c.id === selectedCategoryId);
  const isCategoryUnchanged = selectedCategoryId === currentCategoryId;

  const handleStartEditCategory = () => {
    if (isBusy) return;
    fetchCategories();
    setSelectedCategoryId(currentCategoryId);
    setCatError(null);
    setCatSuccess(null);
    setIsEditingCategory(true);
  };

  const handleCancelEditCategory = () => {
    setIsEditingCategory(false);
    setCatError(null);
  };

  const handleCategoryConfirm = async () => {
    if (!activeTransaction) return;
    setCatLoading(true);
    setCatError(null);
    setCatSuccess(null);
    try {
      const res = await api.patch(`/transactions/${activeTransaction.id}/category`, {
        categoryID: selectedCategoryId || null,
      });
      const updatedTx: Transaction = res.data?.data || res.data;
      setCachedTransaction((prev) =>
        prev
          ? {
              ...prev,
              ...updatedTx,
              categoryID: updatedTx.categoryID,
              category: updatedTx.category,
              categoryName: updatedTx.category?.name || null,
            }
          : null
      );
      setIsEditingCategory(false);
      setCatSuccess('Categoría actualizada correctamente');
      await onCategoryUpdated?.(updatedTx);
    } catch (err: any) {
      setCatError(err.response?.data?.message || 'Error al actualizar categoría');
    } finally {
      setCatLoading(false);
    }
  };

  const handleUnpayClick = async () => {
    if (!activeTransaction || isBusy) return;
    setUnpayLoading(true);
    setUnpayError(null);
    setUnpaySuccess(null);
    try {
      if (onUnpay) {
        await onUnpay(activeTransaction);
      } else {
        await api.post(`/transactions/${activeTransaction.id}/unpay`);
      }
      setUnpaySuccess('Pago deshecho correctamente');
      setIsUnpayClosing(true);
      clearUnpayTimer();
      unpayCloseTimerRef.current = window.setTimeout(() => {
        unpayCloseTimerRef.current = null;
        closeModal({ idModal: id });
      }, 1000);
    } catch (err: any) {
      setUnpayError(
        err.response?.data?.message || err.message || 'Error al deshacer el pago'
      );
      setIsUnpayClosing(false);
    } finally {
      setUnpayLoading(false);
    }
  };

  const handlePayClick = () => {
    if (!onPay || !activeTransaction || isBusy || isEditingCategory) return;
    setIsTransitioning(true);
    const txSnapshot = activeTransaction;
    closeModalAndThen(id, () => {
      setIsTransitioning(false);
      onPay(txSnapshot);
    });
  };

  const handleDeleteClick = () => {
    if (!onDelete || !activeTransaction || isBusy || isEditingCategory) return;
    setIsTransitioning(true);
    const txSnapshot = activeTransaction;
    closeModalAndThen(id, () => {
      setIsTransitioning(false);
      onDelete(txSnapshot);
    });
  };

  const typeLabel = isIncome ? 'Ingreso' : isExpense ? 'Egreso' : 'Transferencia';

  return (
    <div
      className="modal fade modal-tx-details"
      id={id}
      aria-hidden="true"
      aria-labelledby={`${id}Label`}
      tabIndex={-1}
    >
      <div className="modal-dialog modal-dialog-centered">
        <div className="modal-content">
          <div className="modal-header">
            <div className="d-flex align-items-center gap-2">
              <h5 className="modal-title" id={`${id}Label`}>
                Detalle de {typeLabel}
              </h5>
            </div>
            <button
              type="button"
              className="btn-close"
              data-bs-dismiss="modal"
              aria-label="Cerrar"
              disabled={isBusy}
            />
          </div>

          {activeTransaction ? (
            <>
              <div className="modal-body">
                {/* Monto principal */}
                <div className="text-center py-2 mb-3 border-bottom">
                  <span className="text-muted d-block mb-1" style={{ fontSize: '0.85rem' }}>
                    Monto
                  </span>
                  <h2
                    className="mb-0 fw-bold"
                    style={{
                      fontSize: '2rem',
                      color: isIncome ? '#4c9767' : isExpense ? '#c46262' : '#7a96b4',
                    }}
                  >
                    {isIncome ? '+' : isExpense ? '-' : ''}
                    {formatCurrency(activeTransaction.amount)}
                  </h2>
                </div>

                {/* Lista de atributos de la transacción */}
                <div className="d-flex flex-column gap-2 mb-3" style={{ fontSize: '0.9rem' }}>
                  <div className="d-flex justify-content-between py-1 border-bottom">
                    <span className="text-muted">Fecha:</span>
                    <strong className="text-dark">{formatDate(activeTransaction.date)}</strong>
                  </div>

                  {recordTime && (
                    <div className="d-flex justify-content-between py-1 border-bottom">
                      <span className="text-muted">Hora de registro:</span>
                      <strong className="text-dark">{recordTime}</strong>
                    </div>
                  )}

                  <div className="d-flex justify-content-between py-1 border-bottom">
                    <span className="text-muted">{isTransfer ? 'Cuentas' : 'Cuenta'}:</span>
                    <strong className="text-dark text-end">
                      {isTransfer && toAccountName ? `${accountName} ➔ ${toAccountName}` : accountName}
                    </strong>
                  </div>

                  {!isTransfer && (
                    <div className="d-flex justify-content-between py-1 border-bottom align-items-center">
                      <span className="text-muted">Categoría:</span>
                      {isEditingCategory ? (
                        <div className="d-flex align-items-center gap-1">
                          <select
                            className="form-select form-select-sm"
                            style={{ minWidth: '150px', fontSize: '0.85rem' }}
                            value={selectedCategoryId}
                            onChange={(e) => setSelectedCategoryId(e.target.value)}
                            disabled={catLoading}
                          >
                            <option value="">Sin categoría</option>
                            {categories.length === 0 && currentCategoryId && categoryName && (
                              <option value={currentCategoryId} disabled>
                                {categoryName}
                              </option>
                            )}
                            {isSelectedCategoryInactive && currentCategoryId && (
                              <option value={currentCategoryId} disabled>
                                {categoryName || 'Categoría actual'} (Inactiva)
                              </option>
                            )}
                            {activeCategories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-sm btn-success d-flex align-items-center p-1"
                            onClick={handleCategoryConfirm}
                            disabled={catLoading || isSelectedCategoryInactive || isCategoryUnchanged}
                            title="Guardar categoría"
                          >
                            <BsCheckLg size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary d-flex align-items-center p-1"
                            onClick={handleCancelEditCategory}
                            disabled={catLoading}
                            title="Cancelar edición"
                          >
                            <BsXLg size={13} />
                          </button>
                        </div>
                      ) : (
                        <div className="d-flex align-items-center gap-2">
                          <strong className="text-dark">
                            {categoryName || 'Sin categoría'}
                          </strong>
                          <button
                            type="button"
                            className="btn btn-sm btn-link text-muted p-0 d-flex align-items-center"
                            onClick={handleStartEditCategory}
                            disabled={isBusy}
                            title="Editar categoría"
                            style={{ textDecoration: 'none' }}
                          >
                            <BsPencil size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {catLoading && (
                    <div className="d-flex justify-content-center py-1">
                      <Loading />
                    </div>
                  )}
                  {catSuccess && !catLoading && (
                    <MessageSuccess message={catSuccess} className="py-1 my-1" />
                  )}
                  {catError && !catLoading && (
                    <MessageError message={catError} className="py-1 my-1" />
                  )}

                  {entityName && (
                    <div className="d-flex justify-content-between py-1 border-bottom">
                      <span className="text-muted">Entidad / Comercio:</span>
                      <strong className="text-dark">{entityName}</strong>
                    </div>
                  )}

                  {installments && installments > 1 && (
                    <div className="d-flex justify-content-between py-1 border-bottom">
                      <span className="text-muted">Plan de Pago:</span>
                      <span className="badge bg-light text-dark border">{installments} Cuotas</span>
                    </div>
                  )}

                  {txRecord.status && (
                    <div className="d-flex justify-content-between py-1 border-bottom align-items-center">
                      <span className="text-muted">Estado:</span>
                      <span className={`badge ${txRecord.status === 'pending' ? 'badge-pending' : 'badge-settled'}`} style={{ fontSize: '.8rem' }}>
                        {txRecord.status === 'pending' ? 'Pendiente de pago' : txRecord.status === 'paid' ? 'Pagada' : 'Completada'}
                      </span>
                    </div>
                  )}

                  <div className="pt-2">
                    <span className="text-muted d-block mb-1" style={{ fontSize: '0.85rem' }}>
                      Descripción Completa:
                    </span>
                    <p
                      className="p-2 rounded bg-light border text-dark mb-0"
                      style={{
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap',
                        fontSize: '0.875rem',
                        minHeight: '40px',
                      }}
                    >
                      {activeTransaction.description && activeTransaction.description.trim() !== ''
                        ? activeTransaction.description
                        : 'Sin descripción registrada'}
                    </p>
                  </div>

                  {unpayLoading && (
                    <div className="d-flex justify-content-center mt-3">
                      <Loading />
                    </div>
                  )}

                  {unpaySuccess && !unpayLoading && (
                    <MessageSuccess message={unpaySuccess} className="mt-3" />
                  )}

                  {unpayError && !unpayLoading && (
                    <MessageError message={unpayError} className="mt-3" />
                  )}
                </div>
              </div>

              {(canPay || canUnpay || onDelete) && (
                <div className="modal-footer d-flex justify-content-end gap-2">
                  {canPay && (
                    <button
                      type="button"
                      className="btn-modal-pay-installment"
                      onClick={handlePayClick}
                      disabled={isBusy || isEditingCategory}
                    >
                      Pagar cuota
                    </button>
                  )}

                  {canUnpay && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleUnpayClick}
                      disabled={isBusy || isEditingCategory}
                    >
                      Deshacer Pago
                    </button>
                  )}

                  {onDelete && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={handleDeleteClick}
                      disabled={isBusy || isEditingCategory}
                    >
                      Eliminar transacción
                    </button>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
