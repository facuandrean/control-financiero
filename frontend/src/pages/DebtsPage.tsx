import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BsArrowClockwise, BsExclamationTriangle, BsInfoCircle } from 'react-icons/bs';
import { BodyContent, BodyHeader } from '../components/layout';
import { MainLayout } from '../components/layout/mainLayout/MainLayout';
import { ModalPost } from '../components/layout/modal/ModalPost';
import { ModalConfirm } from '../components/layout/modal/ModalConfirm';
import { Loading, Form, Input } from '../components/ui';
import { useIsMobile } from '../hooks';
import { useClear } from '../hooks/useClear';
import {
  DebtMetrics,
  DebtCard,
  DebtForm,
  MovementForm,
  DebtLedgerView,
  ModalPayDebtInstallment,
  useDebts,
  type PayDebtInstallmentTarget,
} from '../modules/debts';
import { useAccounts } from '../modules/accounts';
import { ZYKAN_DATA_UPDATED_EVENT } from '../modules/assistant';
import { useAuthStore } from '../store';
import { closeModal, openModal } from '../utils/modal.utils';
import type { Debt, DebtInstallment, DebtMovement, CreateMovementDTO } from '../types/debt.types';

import './debtsPage.css';

interface DebtsPageProps {
  section: string;
}

type FilterType = 'all' | 'Payable' | 'Receivable' | 'Settled';

export const DebtsPage = ({ section }: DebtsPageProps) => {
  const user = useAuthStore((state) => state.user);
  const isMobile = useIsMobile();

  const {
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
    clearError,
    clearSuccess,
  } = useDebts();

  const { accounts, fetchAccounts } = useAccounts();

  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDebt, setSelectedDebt] = useState<Debt | null>(null);
  const [selectedDebtForLedger, setSelectedDebtForLedger] = useState<Debt | null>(null);
  const [movementModalType, setMovementModalType] = useState<'CHARGE' | 'PAYMENT'>('CHARGE');
  const [movementToDelete, setMovementToDelete] = useState<DebtMovement | null>(null);
  const [editingInitialDebt, setEditingInitialDebt] = useState<Debt | null>(null);
  const [installmentToPay, setInstallmentToPay] = useState<PayDebtInstallmentTarget | null>(null);
  const [planToDelete, setPlanToDelete] = useState<{
    planGroupId: string;
    title: string;
    hasChargeMovement: boolean;
  } | null>(null);

  const [closingModalId, setClosingModalId] = useState<string | null>(null);
  const [unpayingInstallmentId, setUnpayingInstallmentId] = useState<string | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerSuccess, setLedgerSuccess] = useState<string | null>(null);
  const closeTimersRef = useRef<Record<string, number>>({});
  const unpayingRef = useRef(false);

  const clearLedgerError = useCallback(() => setLedgerError(null), []);
  const clearLedgerSuccess = useCallback(() => setLedgerSuccess(null), []);
  useClear({ message: ledgerError, clearMessage: clearLedgerError, time: 5000 });
  useClear({ message: ledgerSuccess, clearMessage: clearLedgerSuccess, time: 4000 });

  const clearModalTimer = useCallback((modalId: string) => {
    const timerId = closeTimersRef.current[modalId];
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      delete closeTimersRef.current[modalId];
    }
  }, []);

  const scheduleModalClose = useCallback(
    (modalId: string) => {
      clearModalTimer(modalId);
      setClosingModalId(modalId);
      closeTimersRef.current[modalId] = window.setTimeout(() => {
        delete closeTimersRef.current[modalId];
        closeModal({ idModal: modalId });
        setClosingModalId((prev) => (prev === modalId ? null : prev));
      }, 1000);
    },
    [clearModalTimer]
  );

  useEffect(() => {
    return () => {
      Object.values(closeTimersRef.current).forEach((timerId) =>
        window.clearTimeout(timerId)
      );
      closeTimersRef.current = {};
    };
  }, []);

  const editInitialDefaultValues = useMemo(
    () => ({
      initialAmount: editingInitialDebt?.initialAmount ?? 0,
      description: editingInitialDebt?.description || '',
    }),
    [editingInitialDebt]
  );

  useEffect(() => {
    fetchDebts();
    fetchAccounts();
  }, [fetchDebts, fetchAccounts]);

  useEffect(() => {
    const handleDataUpdated = () => {
      fetchDebts();
      fetchAccounts();
    };
    window.addEventListener(ZYKAN_DATA_UPDATED_EVENT, handleDataUpdated);
    return () =>
      window.removeEventListener(ZYKAN_DATA_UPDATED_EVENT, handleDataUpdated);
  }, [fetchDebts, fetchAccounts]);

  // Mantener selectedDebt y selectedDebtForLedger sincronizados cuando se actualice la lista de deudas
  useEffect(() => {
    if (selectedDebt) {
      const refreshed = debts.find((d) => d.id === selectedDebt.id);
      if (refreshed) {
        setSelectedDebt(refreshed);
      }
    }
    if (selectedDebtForLedger) {
      const refreshed = debts.find((d) => d.id === selectedDebtForLedger.id);
      if (refreshed) {
        setSelectedDebtForLedger(refreshed);
      }
    }
  }, [debts, selectedDebt, selectedDebtForLedger]);

  const currentLedgerDebt = selectedDebtForLedger
    ? debts.find((d) => d.id === selectedDebtForLedger.id) || selectedDebtForLedger
    : null;

  const filteredDebts = debts.filter((d) => {
    const matchesSearch =
      (d.entity?.name || '').toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    const isSettled = d.status === 'Settled' || (d.balance !== undefined && d.balance <= 0);

    if (activeFilter === 'all') return true;
    if (activeFilter === 'Settled') return isSettled;
    if (activeFilter === 'Payable') return d.type === 'Payable' && !isSettled;
    if (activeFilter === 'Receivable') return d.type === 'Receivable' && !isSettled;

    return true;
  });

  // UX INTELIGENTE EN NUEVA DEUDA:
  // Si ya existe una deuda abierta para esa entidad, intercepta y añade como CHARGE a su libreta
  const handleCreateSubmit = async (formData: any, existingDebtId?: string) => {
    let isOk = false;

    if (existingDebtId) {
      isOk = await addMovement(existingDebtId, {
        type: 'CHARGE',
        amount: formData.amount,
        description: formData.description || 'Nuevo cargo',
        date: formData.date,
        accountID: formData.accountID || null,
        installments: formData.installments || 1,
        firstDueDate: formData.firstDueDate,
      });
    } else {
      isOk = await createDebt({
        entityID: formData.entityID,
        type: formData.type,
        initialAmount: formData.amount,
        description: formData.description,
        installments: formData.installments || 1,
        firstDueDate: formData.firstDueDate,
      });
    }

    if (isOk) {
      await fetchAccounts();
      scheduleModalClose('debt-create-modal');
    }
  };

  const handleOpenChargeModal = (debt: Debt) => {
    setSelectedDebt(debt);
    setMovementModalType('CHARGE');
    clearError();
    clearSuccess();
    fetchAccounts();
    openModal({ idModal: 'debt-movement-modal' });
  };

  const handleOpenPaymentModal = (debt: Debt) => {
    setSelectedDebt(debt);
    setMovementModalType('PAYMENT');
    clearError();
    clearSuccess();
    fetchAccounts();
    openModal({ idModal: 'debt-movement-modal' });
  };

  const handleMovementSubmit = async (data: CreateMovementDTO) => {
    const targetDebt = selectedDebt || currentLedgerDebt;
    if (!targetDebt?.id) return;
    const isOk = await addMovement(targetDebt.id, data);
    if (isOk) {
      await fetchAccounts();
      scheduleModalClose('debt-movement-modal');
    }
  };

  const handleMovementModalHidden = () => {
    clearModalTimer('debt-movement-modal');
    setClosingModalId((prev) => (prev === 'debt-movement-modal' ? null : prev));
    clearError();
    clearSuccess();
  };

  const handleRequestDeleteMovement = (movement: DebtMovement) => {
    setMovementToDelete(movement);
    clearError();
    clearSuccess();
    openModal({ idModal: 'movement-delete-modal' });
  };

  const handleConfirmDeleteMovement = async () => {
    if (!movementToDelete?.id) return;
    const isOk = await deleteMovement(movementToDelete.id);
    if (isOk) {
      await fetchAccounts();
      scheduleModalClose('movement-delete-modal');
    }
  };

  const handleMovementDeleteModalHidden = () => {
    clearModalTimer('movement-delete-modal');
    setClosingModalId((prev) => (prev === 'movement-delete-modal' ? null : prev));
    setMovementToDelete(null);
    clearError();
    clearSuccess();
  };

  const handleDeleteConfirm = async () => {
    if (!selectedDebt?.id) return;
    const isOk = await deleteDebt(selectedDebt.id);
    if (isOk) {
      await fetchAccounts();
      scheduleModalClose('debt-delete-modal');
    }
  };

  const handleOpenEditInitialAmount = (debt: Debt) => {
    setEditingInitialDebt(debt);
    clearError();
    clearSuccess();
    openModal({ idModal: 'debt-edit-initial-modal' });
  };

  const handleUpdateInitialSubmit = async (formData: {
    initialAmount: any;
    description?: string;
  }) => {
    if (!editingInitialDebt?.id) return;
    const isOk = await updateDebt(editingInitialDebt.id, {
      initialAmount: Number(formData.initialAmount),
      description: formData.description?.trim() || null,
    });
    if (isOk) {
      scheduleModalClose('debt-edit-initial-modal');
    }
  };

  const handleOpenPayDebtInstallment = (inst: DebtInstallment, debt: Debt) => {
    setInstallmentToPay({
      id: inst.id,
      debtID: debt.id,
      debtType: debt.type,
      entityName: debt.entity?.name || 'Entidad',
      description: inst.description,
      amount: inst.amount,
      dueDate: inst.dueDate,
    });
    openModal({ idModal: 'debt-pay-installment-modal' });
  };

  const handleUnpayDebtInstallment = async (inst: DebtInstallment) => {
    if (unpayingRef.current) return;
    unpayingRef.current = true;
    setUnpayingInstallmentId(inst.id);
    clearLedgerError();
    clearLedgerSuccess();
    try {
      const res = await unpayDebtInstallment(inst.id);
      if (res.ok) {
        setLedgerSuccess('¡Registro de cuota deshecho correctamente!');
        await fetchAccounts();
      } else {
        setLedgerError(res.error || 'Error al deshacer el registro de la cuota');
      }
    } finally {
      unpayingRef.current = false;
      setUnpayingInstallmentId(null);
    }
  };

  const handleRequestDeletePlan = (
    planGroupId: string,
    title: string,
    hasChargeMovement: boolean
  ) => {
    setPlanToDelete({ planGroupId, title, hasChargeMovement });
    clearError();
    clearSuccess();
    openModal({ idModal: 'debt-delete-plan-modal' });
  };

  const handleConfirmDeletePlan = async () => {
    if (!planToDelete) return;
    const isOk = await deleteInstallmentPlan(planToDelete.planGroupId);
    if (isOk) {
      await fetchAccounts();
      scheduleModalClose('debt-delete-plan-modal');
    }
  };

  const handleEditInitialModalHidden = () => {
    clearModalTimer('debt-edit-initial-modal');
    setClosingModalId((prev) => (prev === 'debt-edit-initial-modal' ? null : prev));
    setEditingInitialDebt(null);
    clearError();
    clearSuccess();
  };

  const activeDebtForMovement = selectedDebt || currentLedgerDebt;
  const isInitialLoading = !hasLoaded && !fetchError;
  const isRefreshing = isFetching && hasLoaded;

  return (
    <MainLayout
      section={section}
      username={user?.name || 'Usuario'}
      email={user?.email || ''}
    >
      {currentLedgerDebt ? (
        <DebtLedgerView
          debt={currentLedgerDebt}
          onBack={() => setSelectedDebtForLedger(null)}
          onOpenChargeModal={handleOpenChargeModal}
          onOpenPaymentModal={handleOpenPaymentModal}
          onRequestDeleteMovement={handleRequestDeleteMovement}
          onEditInitialAmount={handleOpenEditInitialAmount}
          onPayInstallment={handleOpenPayDebtInstallment}
          onUnpayInstallment={handleUnpayDebtInstallment}
          onRequestDeletePlan={handleRequestDeletePlan}
          actionLoading={loading || Boolean(unpayingInstallmentId)}
          unpayingInstallmentId={unpayingInstallmentId}
          feedbackError={ledgerError}
          feedbackSuccess={ledgerSuccess}
        />
      ) : (
        <>
          <BodyHeader
            title="Deudas y Cobros"
            description="Gestiona tus compromisos de pago y cuentas por cobrar con un sistema de cuenta corriente y línea de tiempo."
            isMobile={isMobile}
            button={{
              label: 'Nueva deuda',
              labelLoading: 'Agregando...',
              className: 'btn-add-debt',
              onClick: () => {
                clearError();
                clearSuccess();
                fetchAccounts();
                openModal({ idModal: 'debt-create-modal' });
              },
              visible: true,
            }}
          />

          <div className="debts-page-container">
            {isRefreshing && (
              <div
                className="debts-top-progress-bar"
                role="status"
                aria-label="Actualizando deudas y cobros"
              >
                <div className="debts-top-progress-indicator" />
              </div>
            )}

            {isInitialLoading ? (
              <div
                className="debts-initial-loading-state"
                role="status"
                aria-live="polite"
              >
                <Loading />
                <p className="debts-initial-loading-text">
                  Cargando deudas y cobros...
                </p>
              </div>
            ) : !hasLoaded && fetchError ? (
              <div className="debts-fetch-error-banner" role="alert">
                <div className="debts-fetch-error-content">
                  <BsExclamationTriangle size={20} className="debts-fetch-error-icon" />
                  <div className="debts-fetch-error-text">
                    <strong>No se pudieron cargar las deudas</strong>
                    <span>{fetchError}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-retry-debts"
                  onClick={() => fetchDebts()}
                  disabled={isFetching}
                >
                  <BsArrowClockwise size={15} />
                  {isFetching ? 'Reintentando...' : 'Reintentar'}
                </button>
              </div>
            ) : (
              <>
                {/* BANNER DE ERROR AL REFRESCAR */}
                {fetchError && (
                  <div className="debts-fetch-error-banner" role="alert">
                    <div className="debts-fetch-error-content">
                      <BsExclamationTriangle size={20} className="debts-fetch-error-icon" />
                      <div className="debts-fetch-error-text">
                        <strong>No se pudieron actualizar las deudas</strong>
                        <span>{fetchError}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-retry-debts"
                      onClick={() => fetchDebts()}
                      disabled={isFetching}
                    >
                      <BsArrowClockwise size={15} />
                      {isFetching ? 'Reintentando...' : 'Reintentar'}
                    </button>
                  </div>
                )}

                {/* MÉTRICAS FINANCIERAS */}
                <div className={isRefreshing ? 'debts-section-refreshing' : undefined}>
                  <DebtMetrics debts={debts} />
                </div>

                {/* CONTROLES Y FILTROS */}
                <BodyContent className="debts-controls-box">
                  <div className="debts-filters">
                    <div className="debts-filter-buttons">
                      <button
                        type="button"
                        className={`btn-filter-tag ${activeFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setActiveFilter('all')}
                      >
                        Todas
                      </button>
                      <button
                        type="button"
                        className={`btn-filter-tag ${activeFilter === 'Payable' ? 'active' : ''}`}
                        onClick={() => setActiveFilter('Payable')}
                      >
                        Debo
                      </button>
                      <button
                        type="button"
                        className={`btn-filter-tag ${activeFilter === 'Receivable' ? 'active' : ''}`}
                        onClick={() => setActiveFilter('Receivable')}
                      >
                        Me Deben
                      </button>
                      <button
                        type="button"
                        className={`btn-filter-tag ${activeFilter === 'Settled' ? 'active' : ''}`}
                        onClick={() => setActiveFilter('Settled')}
                      >
                        Saldadas
                      </button>
                      {isRefreshing && (
                        <span
                          className="debts-updating-pill"
                          role="status"
                          aria-live="polite"
                        >
                          <span
                            className="spinner-border spinner-border-sm"
                            aria-hidden="true"
                          />
                          Actualizando...
                        </span>
                      )}
                    </div>

                    <input
                      type="text"
                      placeholder="Buscar por persona o entidad..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="debts-search-input"
                    />
                  </div>
                </BodyContent>

                {/* GRILLA DE TARJETAS */}
                {filteredDebts.length === 0 ? (
                  <div className="debts-empty-state">
                    <p>No se encontraron cuentas de deuda con los filtros seleccionados.</p>
                  </div>
                ) : (
                  <div
                    className={`debts-grid ${
                      isRefreshing ? 'debts-section-refreshing' : ''
                    }`}
                  >
                    {filteredDebts.map((debt) => (
                      <DebtCard
                        key={debt.id}
                        debt={debt}
                        onSelectDebt={(d) => setSelectedDebtForLedger(d)}
                        onEdit={handleOpenEditInitialAmount}
                        onDelete={(d) => {
                          setSelectedDebt(d);
                          clearError();
                          clearSuccess();
                          openModal({ idModal: 'debt-delete-modal' });
                        }}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* MODAL CREAR DEUDA (CON UX INTELIGENTE) */}
      <ModalPost
        title="Nueva Deuda o Cuenta por Cobrar"
        id="debt-create-modal"
        formId="debt-create-form"
        loading={loading || closingModalId === 'debt-create-modal'}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearModalTimer('debt-create-modal');
          setClosingModalId((prev) => (prev === 'debt-create-modal' ? null : prev));
          clearError();
          clearSuccess();
        }}
      >
        <DebtForm
          debts={debts}
          accounts={accounts}
          onSubmit={handleCreateSubmit}
          loading={loading}
          errorMessage={error}
          successMessage={success}
          clearError={clearError}
          clearSuccess={clearSuccess}
          modalId="debt-create-modal"
          formId="debt-create-form"
        />
      </ModalPost>

      {/* MODAL REGISTRAR MOVIMIENTO (CARGO O PAGO/COBRO) */}
      <ModalPost
        title={
          movementModalType === 'CHARGE'
            ? 'Añadir Nuevo Cargo'
            : activeDebtForMovement?.type === 'Receivable'
              ? 'Registrar Cobro'
              : 'Registrar Pago de Deuda'
        }
        id="debt-movement-modal"
        formId="debt-movement-form"
        loading={loading || closingModalId === 'debt-movement-modal'}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={handleMovementModalHidden}
        buttonSubmit={{
          label:
            movementModalType === 'CHARGE'
              ? 'Añadir Cargo'
              : activeDebtForMovement?.type === 'Receivable'
                ? 'Registrar Cobro'
                : 'Registrar Pago',
          labelLoading: 'Guardando...',
          className:
            movementModalType === 'CHARGE'
              ? 'btn-timeline-action btn-timeline-charge'
              : 'btn-timeline-action btn-timeline-payment',
          disabled: false,
          onClick: () => { },
        }}
      >
        {activeDebtForMovement && (
          <MovementForm
            key={`${activeDebtForMovement.id}-${movementModalType}`}
            debt={activeDebtForMovement}
            type={movementModalType}
            accounts={accounts}
            onSubmit={handleMovementSubmit}
            loading={loading}
            errorMessage={error}
            successMessage={success}
            clearError={clearError}
            clearSuccess={clearSuccess}
            modalId="debt-movement-modal"
            formId="debt-movement-form"
          />
        )}
      </ModalPost>

      {/* MODAL CONFIRMAR ELIMINACIÓN DE UN MOVIMIENTO */}
      <ModalConfirm
        id="movement-delete-modal"
        title="Eliminar Movimiento"
        loading={loading || closingModalId === 'movement-delete-modal'}
        isProcessing={loading}
        errorMessage={error || undefined}
        successMessage={success || undefined}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={handleMovementDeleteModalHidden}
        buttonLabel="Eliminar Movimiento"
        buttonLabelLoading="Eliminando..."
        confirmButtonClass="btn btn-danger"
        onConfirm={handleConfirmDeleteMovement}
      >
        {movementToDelete && (
          <>
            <p>
              ¿Estás seguro de que querés eliminar el movimiento{' '}
              <strong>"{movementToDelete.description}"</strong> de{' '}
              <strong>${movementToDelete.amount}</strong>?
            </p>
            <p
              className="text-muted mb-0 mt-1 d-flex align-items-center gap-2"
              style={{ fontSize: '0.85rem' }}
            >
              <BsInfoCircle size={16} className="flex-shrink-0" />
              {movementToDelete.type === 'CHARGE'
                ? 'Si este cargo tiene un plan de cuotas o afectó una cuenta bancaria, también se eliminará el plan y se revertirán sus pagos y saldos automáticamente.'
                : 'Si este movimiento afectó una cuenta bancaria o corresponde a una cuota, se revertirá el saldo y la cuota volverá a quedar pendiente.'}
            </p>
          </>
        )}
      </ModalConfirm>

      {/* MODAL CONFIRMAR ELIMINACIÓN DE CUENTA DE DEUDA COMPLETA */}
      <ModalConfirm
        id="debt-delete-modal"
        title="Eliminar Cuenta de Deuda"
        loading={loading || closingModalId === 'debt-delete-modal'}
        isProcessing={loading}
        errorMessage={error || undefined}
        successMessage={success || undefined}
        clearError={clearError}
        onHidden={() => {
          clearModalTimer('debt-delete-modal');
          setClosingModalId((prev) => (prev === 'debt-delete-modal' ? null : prev));
          if (selectedDebtForLedger?.id === selectedDebt?.id) {
            setSelectedDebtForLedger(null);
          }
          setSelectedDebt(null);
          clearError();
          clearSuccess();
        }}
        buttonLabel="Eliminar Cuenta"
        buttonLabelLoading="Eliminando..."
        confirmButtonClass="btn btn-danger"
        onConfirm={handleDeleteConfirm}
      >
        {selectedDebt && (
          <>
            <p>
              ¿Estás seguro de que querés eliminar la cuenta vinculada a{' '}
              <strong>{selectedDebt.entity?.name || 'la entidad'}</strong>?
            </p>
            <p
              className="text-muted mb-0 mt-1"
              style={{ fontSize: '0.9rem' }}
            >
              <BsInfoCircle size={14} /> Esta acción eliminará la cuenta y toda su línea de tiempo de movimientos, revirtiendo las transacciones bancarias asociadas.
            </p>
          </>
        )}
      </ModalConfirm>

      {/* MODAL EDITAR MONTO INICIAL Y DESCRIPCIÓN DE DEUDA */}
      <ModalPost
        title="Editar Registro Inicial de Deuda"
        id="debt-edit-initial-modal"
        formId="debt-edit-initial-form"
        loading={loading || closingModalId === 'debt-edit-initial-modal'}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={handleEditInitialModalHidden}
        buttonSubmit={{
          label: 'Guardar Cambios',
          labelLoading: 'Guardando...',
          className: 'btn-submit-post',
          disabled: false,
          onClick: () => { },
        }}
      >
        {editingInitialDebt && (
          <Form
            key={editingInitialDebt.id}
            formId="debt-edit-initial-form"
            onSubmit={handleUpdateInitialSubmit}
            loading={loading}
            errorMessage={error || undefined}
            successMessage={success || undefined}
            clearError={clearError}
            clearSuccess={clearSuccess}
            modalId="debt-edit-initial-modal"
            defaultValues={editInitialDefaultValues}
          >
            {({ control, errors }) => (
              <>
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
                    <strong className="text-dark">
                      {editingInitialDebt.entity?.name || 'Entidad'}
                    </strong>
                  </div>
                  <div className="d-flex justify-content-between">
                    <span className="text-muted">Tipo de libreta:</span>
                    <span
                      className="fw-semibold"
                      style={{
                        color:
                          editingInitialDebt.type === 'Payable'
                            ? '#c46262'
                            : '#4c9767',
                      }}
                    >
                      {editingInitialDebt.type === 'Payable'
                        ? 'YO LE DEBO'
                        : 'ME DEBE'}
                    </span>
                  </div>
                </div>

                <Input
                  formID="debt-edit-initial-form"
                  name="initialAmount"
                  label="Monto Inicial de la Deuda"
                  placeholder="Ej: 50000"
                  type="number"
                  control={control}
                  rules={{
                    required: 'El monto es obligatorio',
                    min: { value: 0, message: 'El monto debe ser 0 o mayor' },
                    valueAsNumber: true,
                  }}
                  errors={errors}
                />

                <Input
                  formID="debt-edit-initial-form"
                  name="description"
                  label="Descripción / Motivo Inicial"
                  placeholder="Ej: Compra en cuotas con tarjeta de mamá..."
                  type="text"
                  control={control}
                  rules={{
                    maxLength: { value: 255, message: 'Máximo 255 caracteres' },
                  }}
                  errors={errors}
                />

                <p
                  className="text-muted mt-2 d-flex align-items-center gap-2"
                  style={{ fontSize: '0.85rem' }}
                >
                  <BsInfoCircle size={15} className="flex-shrink-0" />
                  Al actualizar el monto inicial, el saldo restante y el estado de la deuda se recalcularán automáticamente con todos sus movimientos existentes.
                </p>
              </>
            )}
          </Form>
        )}
      </ModalPost>

      {/* MODAL PAGAR / COBRAR CUOTA DE DEUDA */}
      <ModalPayDebtInstallment
        id="debt-pay-installment-modal"
        formId="debt-pay-installment-form"
        installment={installmentToPay}
        accounts={accounts}
        onSuccess={async () => {
          await fetchDebts();
          await fetchAccounts();
        }}
        onHidden={() => setInstallmentToPay(null)}
      />

      {/* MODAL CONFIRMAR ELIMINACIÓN DE PLAN DE CUOTAS */}
      <ModalConfirm
        id="debt-delete-plan-modal"
        title="Eliminar Plan de Cuotas"
        loading={loading || closingModalId === 'debt-delete-plan-modal'}
        isProcessing={loading}
        errorMessage={error || undefined}
        successMessage={success || undefined}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearModalTimer('debt-delete-plan-modal');
          setClosingModalId((prev) => (prev === 'debt-delete-plan-modal' ? null : prev));
          setPlanToDelete(null);
          clearError();
          clearSuccess();
        }}
        buttonLabel="Eliminar Plan"
        buttonLabelLoading="Eliminando..."
        confirmButtonClass="btn btn-danger"
        onConfirm={handleConfirmDeletePlan}
      >
        {planToDelete && (
          <>
            <p>
              ¿Estás seguro de que querés eliminar el plan de cuotas{' '}
              <strong>"{planToDelete.title}"</strong>?
            </p>
            <p
              className="text-muted mb-0 mt-1 d-flex align-items-center gap-2"
              style={{ fontSize: '0.85rem' }}
            >
              <BsInfoCircle size={16} className="flex-shrink-0" />
              {planToDelete.hasChargeMovement
                ? 'Se cancelará el cargo completo, se eliminarán todas sus cuotas y se reembolsarán automáticamente las cuotas ya pagadas o cobradas.'
                : 'Se eliminará el cronograma de cuotas y se revertirán las cuotas ya pagadas o cobradas. El monto inicial de la libreta se conservará (podés editarlo desde el lápiz si lo necesitás).'}
            </p>
          </>
        )}
      </ModalConfirm>
    </MainLayout>
  );
};