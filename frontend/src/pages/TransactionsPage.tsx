import { useCallback, useEffect, useState } from 'react';
import {
  BsArrowClockwise,
  BsExclamationTriangle,
  BsInfoCircle,
} from 'react-icons/bs';
import { BodyContent, BodyHeader } from '../components/layout';
import { MainLayout } from '../components/layout/mainLayout/MainLayout';
import { ModalPost } from '../components/layout/modal/ModalPost';
import { ModalConfirm } from '../components/layout/modal/ModalConfirm';
import { Loading } from '../components/ui';
import { useIsMobile } from '../hooks';
import {
  TransactionMetrics,
  TransactionList,
  TransactionForm,
  ModalTransactionDetails,
  ModalPayInstallment,
  useTransactions,
  type PayInstallmentTarget,
} from '../modules/transactions';
import { useAccounts } from '../modules/accounts';
import { ZYKAN_DATA_UPDATED_EVENT } from '../modules/assistant';
import { useAuthStore } from '../store';
import { closeModal, openModal } from '../utils/modal.utils';
import type {
  Transaction,
  CreateTransactionDTO,
} from '../types/transaction.types';

import './transactionsPage.css';

interface TransactionsPageProps {
  section: string;
}

const MONTHS = [
  { value: 'all', label: 'Todos los meses' },
  { value: '1', label: 'Enero' },
  { value: '2', label: 'Febrero' },
  { value: '3', label: 'Marzo' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Mayo' },
  { value: '6', label: 'Junio' },
  { value: '7', label: 'Julio' },
  { value: '8', label: 'Agosto' },
  { value: '9', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
];

const YEARS = ['2024', '2025', '2026', '2027'];

export const TransactionsPage = ({ section }: TransactionsPageProps) => {
  const user = useAuthStore((state) => state.user);
  const isMobile = useIsMobile();

  const {
    transactions,
    loading,
    isFetching,
    hasLoaded,
    fetchError,
    error,
    success,
    fetchTransactions,
    createTransaction,
    deleteTransaction,
    unpayInstallment,
    clearError,
    clearSuccess,
  } = useTransactions();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<string>(
    (now.getMonth() + 1).toString()
  );
  const [selectedYear, setSelectedYear] = useState<string>(
    now.getFullYear().toString()
  );
  const [activeTypeFilter, setActiveTypeFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedTransaction, setSelectedTransaction] =
    useState<Transaction | null>(null);
  const [detailTransaction, setDetailTransaction] =
    useState<Transaction | null>(null);
  const [installmentToPay, setInstallmentToPay] =
    useState<PayInstallmentTarget | null>(null);
  const [isSuccessClosing, setIsSuccessClosing] = useState(false);
  const { accounts, fetchAccounts } = useAccounts();

  const loadData = useCallback(async () => {
    await Promise.all([
      fetchAccounts(),
      fetchTransactions({
        month: selectedMonth === 'all' ? undefined : selectedMonth,
        year: selectedYear ? selectedYear : undefined,
      }),
    ]);
  }, [fetchAccounts, fetchTransactions, selectedMonth, selectedYear]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleDataUpdated = () => {
      loadData();
    };
    window.addEventListener(ZYKAN_DATA_UPDATED_EVENT, handleDataUpdated);
    return () =>
      window.removeEventListener(ZYKAN_DATA_UPDATED_EVENT, handleDataUpdated);
  }, [loadData]);

  const isInitialLoading = !hasLoaded && !fetchError;
  const isRefreshing = isFetching && hasLoaded;

  // Filtrado en memoria por tipo y búsqueda
  const filteredTransactions = transactions.filter((t) => {
    if (activeTypeFilter !== 'all' && t.type !== activeTypeFilter) {
      return false;
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const entityMatch = Boolean(t.entity?.name?.toLowerCase()?.includes(term));
      const categoryMatch = Boolean(t.category?.name?.toLowerCase()?.includes(term));
      const accountMatch = Boolean(t.account?.name?.toLowerCase()?.includes(term));
      const toAccountMatch = Boolean(t.toAccount?.name?.toLowerCase()?.includes(term));
      const descMatch = Boolean(t.description?.toLowerCase()?.includes(term));

      return (
        entityMatch ||
        categoryMatch ||
        accountMatch ||
        toAccountMatch ||
        descMatch
      );
    }

    return true;
  });

  const handleCreateSubmit = async (formData: CreateTransactionDTO) => {
    const isOk = await createTransaction(formData);
    if (isOk) {
      setIsSuccessClosing(true);
      await loadData();
      setTimeout(() => {
        closeModal({ idModal: 'transaction-create-modal' });
        setIsSuccessClosing(false);
      }, 1000);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!selectedTransaction?.id) return;
    const isOk = await deleteTransaction(selectedTransaction.id);
    if (isOk) {
      setIsSuccessClosing(true);
      await loadData();
      setTimeout(() => {
        closeModal({ idModal: 'transaction-delete-modal' });
        setIsSuccessClosing(false);
      }, 1000);
    }
  };

  return (
    <MainLayout
      section={section}
      username={user?.name || 'Usuario'}
      email={user?.email || ''}
    >
      <BodyHeader
        title="Transacciones"
        description="Registra y visualiza tus ingresos, egresos y transferencias entre cuentas."
        isMobile={isMobile}
        button={{
          label: 'Nueva transacción',
          labelLoading: 'Agregando...',
          className: 'btn-add-transaction',
          onClick: () => {
            clearError();
            clearSuccess();
            openModal({ idModal: 'transaction-create-modal' });
          },
          visible: true,
        }}
      />

      <div className="transactions-page-container">
        {isRefreshing && (
          <div
            className="transactions-top-progress-bar"
            role="status"
            aria-label="Actualizando transacciones"
          >
            <div className="transactions-top-progress-indicator" />
          </div>
        )}

        {isInitialLoading ? (
          <div
            className="transactions-initial-loading-state"
            role="status"
            aria-live="polite"
          >
            <Loading />
            <p className="transactions-initial-loading-text">
              Cargando transacciones...
            </p>
          </div>
        ) : !hasLoaded && fetchError ? (
          <div className="transactions-fetch-error-state" role="alert">
            <div className="transactions-fetch-error-content">
              <BsExclamationTriangle
                size={20}
                className="transactions-fetch-error-icon"
              />
              <div className="transactions-fetch-error-text">
                <strong>No se pudieron cargar las transacciones</strong>
                <span>{fetchError}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn-retry-transactions"
              onClick={loadData}
              disabled={isFetching}
            >
              <BsArrowClockwise size={15} />
              {isFetching ? 'Reintentando...' : 'Reintentar'}
            </button>
          </div>
        ) : (
        <>
        {/* FILTROS Y SELECTORES DE FECHA */}
        <BodyContent className="transactions-controls-box">
          <div className="transactions-date-selector-row">
            <div className="transactions-date-pickers">
              <select
                className="transactions-select-filter"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="Seleccionar Mes"
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>

              <select
                className="transactions-select-filter"
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                aria-label="Seleccionar Año"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <input
              type="text"
              placeholder="Buscar por entidad, categoría o descripción..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="transactions-search-input"
            />
          </div>

          <div className="transactions-type-pills">
            {isRefreshing && (
              <span
                className="transactions-updating-pill"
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
            <button
              type="button"
              className={`btn-tx-filter-tag ${activeTypeFilter === 'all' ? 'active' : ''
                }`}
              onClick={() => setActiveTypeFilter('all')}
            >
              Todas
            </button>
            <button
              type="button"
              className={`btn-tx-filter-tag ${activeTypeFilter === 'Income' ? 'active' : ''
                }`}
              onClick={() => setActiveTypeFilter('Income')}
            >
              Ingresos
            </button>
            <button
              type="button"
              className={`btn-tx-filter-tag ${activeTypeFilter === 'Expense' ? 'active' : ''
                }`}
              onClick={() => setActiveTypeFilter('Expense')}
            >
              Egresos
            </button>
            <button
              type="button"
              className={`btn-tx-filter-tag ${activeTypeFilter === 'Transfer' ? 'active' : ''
                }`}
              onClick={() => setActiveTypeFilter('Transfer')}
            >
              Transf.
            </button>
          </div>
        </BodyContent>

        {fetchError && (
          <div className="transactions-fetch-error-state" role="alert">
            <div className="transactions-fetch-error-content">
              <BsExclamationTriangle
                size={20}
                className="transactions-fetch-error-icon"
              />
              <div className="transactions-fetch-error-text">
                <strong>No se pudieron actualizar las transacciones</strong>
                <span>{fetchError}</span>
              </div>
            </div>
            <button
              type="button"
              className="btn-retry-transactions"
              onClick={loadData}
              disabled={isFetching}
            >
              <BsArrowClockwise size={15} />
              {isFetching ? 'Reintentando...' : 'Reintentar'}
            </button>
          </div>
        )}

        {/* MÉTRICAS FINANCIERAS */}
        <div className={isRefreshing ? 'transactions-section-refreshing' : undefined}>
          <TransactionMetrics transactions={filteredTransactions} />
        </div>

        {/* LISTA AGRUPADA DE TRANSACCIONES */}
        <BodyContent
          className={`transactions-list-container ${
            isRefreshing ? 'transactions-section-refreshing' : ''
          }`}
        >
          <TransactionList
            transactions={filteredTransactions}
            onDelete={(tx) => {
              setSelectedTransaction(tx);
              clearError();
              clearSuccess();
              openModal({ idModal: 'transaction-delete-modal' });
            }}
            onViewDetails={(tx) => {
              setDetailTransaction(tx);
              openModal({ idModal: 'transaction-details-modal' });
            }}
          />
        </BodyContent>
        </>
        )}
      </div>

      {/* MODAL CREAR TRANSACCIÓN */}
      <ModalPost
        title="Nueva Transacción"
        id="transaction-create-modal"
        formId="transaction-create-form"
        loading={loading || isSuccessClosing}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearError();
          clearSuccess();
        }}
      >
        <TransactionForm
          onSubmit={handleCreateSubmit}
          loading={loading}
          errorMessage={error}
          successMessage={success}
          clearError={clearError}
          clearSuccess={clearSuccess}
          modalId="transaction-create-modal"
          formId="transaction-create-form"
        />
      </ModalPost>


      {/* MODAL CONFIRMAR ELIMINACIÓN */}
      <ModalConfirm
        id="transaction-delete-modal"
        title="Eliminar Transacción"
        loading={loading || isSuccessClosing}
        isProcessing={loading}
        errorMessage={error || undefined}
        successMessage={success || undefined}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          setSelectedTransaction(null);
          clearError();
          clearSuccess();
        }}
        buttonLabel="Eliminar"
        buttonLabelLoading="Eliminando..."
        confirmButtonClass="btn btn-danger"
        onConfirm={handleDeleteConfirm}
      >
        {selectedTransaction && (
          <>
            <p>
              ¿Estás seguro de que querés eliminar esta transacción de{' '}
              <strong>
                ${new Intl.NumberFormat('es-AR').format(selectedTransaction.amount)}
              </strong>
              ?
            </p>
            {selectedTransaction.installmentGroupId ||
              (selectedTransaction.installments && selectedTransaction.installments > 1) ? (
              <div
                className="alert alert-warning d-flex align-items-start gap-2 mb-0 mt-2 p-2"
                style={{ fontSize: '0.875rem' }}
              >
                <span>
                  <BsInfoCircle size={16} style={{ paddingRight: '0.25rem' }} />
                  Esta cuota forma parte de una compra en cuotas. Al eliminarla, se cancelará la compra completa, se eliminarán todas las cuotas del grupo y se reembolsará cualquier pago que ya hayas realizado a tus cuentas.
                </span>
              </div>
            ) : (
              <p
                className="text-muted mb-0 mt-1"
                style={{ fontSize: '0.9rem' }}
              >
                <BsInfoCircle size={14} /> Esta acción revertirá automáticamente el saldo de las cuentas involucradas.
              </p>
            )}
          </>
        )}
      </ModalConfirm>

      {/* MODAL DETALLES DE TRANSACCIÓN */}
      <ModalTransactionDetails
        id="transaction-details-modal"
        transaction={detailTransaction}
        onClose={() => setDetailTransaction(null)}
        onCategoryUpdated={async (updatedTx) => {
          if (updatedTx) {
            setDetailTransaction(updatedTx);
          }
          await loadData();
        }}
        onPay={(tx) => {
          const fullTx = tx as Transaction;
          setInstallmentToPay({
            id: fullTx.id,
            description: fullTx.description || 'Cuota pendiente',
            cardName: fullTx.account?.name || 'Tarjeta de Crédito',
            date: fullTx.date,
            amount: fullTx.amount,
            accountID: fullTx.accountID,
          });
          openModal({ idModal: 'transaction-pay-installment-modal' });
        }}
        onUnpay={async (tx) => {
          const result = await unpayInstallment(tx.id);
          if (result.ok) {
            await loadData();
          } else {
            throw new Error(result.error || 'Error al deshacer el pago');
          }
        }}
        onDelete={(tx) => {
          setSelectedTransaction(tx as Transaction);
          clearError();
          clearSuccess();
          openModal({ idModal: 'transaction-delete-modal' });
        }}
      />

      {/* MODAL PAGAR CUOTA */}
      <ModalPayInstallment
        id="transaction-pay-installment-modal"
        formId="transaction-pay-installment-form"
        installment={installmentToPay}
        accounts={accounts}
        onSuccess={async () => {
          await loadData();
        }}
        onHidden={() => setInstallmentToPay(null)}
      />
    </MainLayout>
  );
};