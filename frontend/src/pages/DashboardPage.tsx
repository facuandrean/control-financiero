import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BsArrowDownLeft,
  BsArrowUpRight,
  BsArrowLeftRight,
  BsReceiptCutoff,
  BsCreditCard,
  BsChevronLeft,
  BsChevronRight,
  BsWallet2,
  BsPiggyBank,
  BsPieChart,
  BsClockHistory,
  BsArrowRightShort,
} from 'react-icons/bs';

import { MainLayout } from '../components/layout/mainLayout/MainLayout';
import { BodyHeader, BodyContent } from '../components/layout';
import { ModalPost } from '../components/layout/modal/ModalPost';
import { Loading, MessageError, MessageSuccess } from '../components/ui';
import { useIsMobile } from '../hooks';
import { useAuthStore } from '../store';
import { openModal, closeModal } from '../utils/modal.utils';
import { api } from '../api/axios';

import { useDashboard } from '../modules/dashboard';
import { useAccounts } from '../modules/accounts';
import {
  TransactionForm,
  ModalTransactionDetails,
  useTransactions,
  type TransactionDetailData,
} from '../modules/transactions';
import { DebtForm, useDebts } from '../modules/debts';
import type { CreateTransactionDTO } from '../types/transaction.types';
import type { PendingInstallmentItem } from '../types/dashboard.types';
import { cleanDateString } from '../utils/date.utils';

import './dashboardPage.css';

interface DashboardPageProps {
  section: string;
}

const CATEGORY_COLORS = [
  '#7a96b4',
  '#f97316',
  '#3b82f6',
  '#8b5cf6',
  '#10b981',
];

export const DashboardPage = ({ section }: DashboardPageProps) => {
  const user = useAuthStore((state) => state.user);
  const isMobile = useIsMobile();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<string>(
    (now.getMonth() + 1).toString()
  );
  const [selectedYear, setSelectedYear] = useState<string>(
    now.getFullYear().toString()
  );

  const { summary, loading: summaryLoading, fetchSummary } = useDashboard();

  // Transactions module integration
  const {
    loading: txLoading,
    error: txError,
    success: txSuccess,
    createTransaction,
    clearError: clearTxError,
    clearSuccess: clearTxSuccess,
  } = useTransactions();

  // Debts module integration
  const {
    debts,
    loading: debtLoading,
    error: debtError,
    success: debtSuccess,
    createDebt,
    addMovement,
    clearError: clearDebtError,
    clearSuccess: clearDebtSuccess,
  } = useDebts();

  // Accounts module integration
  const { accounts, fetchAccounts } = useAccounts();

  const [selectedTxDetails, setSelectedTxDetails] =
    useState<TransactionDetailData | null>(null);
  const [isTxSuccessClosing, setIsTxSuccessClosing] = useState(false);
  const [isDebtSuccessClosing, setIsDebtSuccessClosing] = useState(false);

  // Installment payment state
  const [selectedInstallmentToPay, setSelectedInstallmentToPay] =
    useState<PendingInstallmentItem | null>(null);
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [paySuccess, setPaySuccess] = useState<string | null>(null);
  const [isPaySuccessClosing, setIsPaySuccessClosing] = useState(false);

  const clearPayError = () => setPayError(null);
  const clearPaySuccess = () => setPaySuccess(null);

  const loadData = useCallback(() => {
    fetchSummary(selectedMonth, selectedYear);
    fetchAccounts();
  }, [fetchSummary, fetchAccounts, selectedMonth, selectedYear]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Currency & Date formatters
  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val);

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    const parts = cleanDateString(dateStr).split('-');
    if (parts.length === 3) {
      const [year, month, day] = parts;
      return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
    }
    return dateStr;
  };

  // Month navigation handlers
  const handlePrevMonth = () => {
    let m = Number(selectedMonth) - 1;
    let y = Number(selectedYear);
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    setSelectedMonth(m.toString());
    setSelectedYear(y.toString());
  };

  const handleNextMonth = () => {
    let m = Number(selectedMonth) + 1;
    let y = Number(selectedYear);
    if (m > 12) {
      m = 1;
      y += 1;
    }
    setSelectedMonth(m.toString());
    setSelectedYear(y.toString());
  };

  const handleMonthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.value) return;
    const [yearStr, monthStr] = e.target.value.split('-');
    setSelectedYear(yearStr);
    setSelectedMonth(Number(monthStr).toString());
  };

  const handleResetToCurrentMonth = () => {
    const today = new Date();
    setSelectedMonth((today.getMonth() + 1).toString());
    setSelectedYear(today.getFullYear().toString());
  };

  const isCurrentMonth =
    Number(selectedMonth) === now.getMonth() + 1 &&
    Number(selectedYear) === now.getFullYear();

  // Quick action modal openers
  const handleOpenIncomeModal = () => {
    clearTxError();
    clearTxSuccess();
    openModal({ idModal: 'dashboard-income-modal' });
  };

  const handleOpenExpenseModal = () => {
    clearTxError();
    clearTxSuccess();
    openModal({ idModal: 'dashboard-expense-modal' });
  };

  const handleOpenCardModal = () => {
    clearTxError();
    clearTxSuccess();
    openModal({ idModal: 'dashboard-card-modal' });
  };

  const handleOpenTransferModal = () => {
    clearTxError();
    clearTxSuccess();
    openModal({ idModal: 'dashboard-transfer-modal' });
  };

  const handleOpenDebtModal = () => {
    clearDebtError();
    clearDebtSuccess();
    openModal({ idModal: 'dashboard-debt-modal' });
  };

  // Submission handlers with 1-second auto-close and real-time dashboard refresh
  const handleTransactionSubmit = async (
    formData: CreateTransactionDTO,
    modalId: string
  ) => {
    const isOk = await createTransaction(formData);
    if (isOk) {
      setIsTxSuccessClosing(true);
      await fetchSummary(selectedMonth, selectedYear);
      await fetchAccounts();
      setTimeout(() => {
        closeModal({ idModal: modalId });
        setIsTxSuccessClosing(false);
      }, 1000);
    }
  };

  const handleDebtSubmit = async (formData: any, existingDebtId?: string) => {
    let isOk = false;
    if (existingDebtId) {
      isOk = await addMovement(existingDebtId, {
        type: 'CHARGE',
        amount: formData.amount,
        description: formData.description || 'Nuevo cargo',
        date: formData.date,
        accountID: formData.accountID || null,
      });
    } else {
      isOk = await createDebt({
        entityID: formData.entityID,
        type: formData.type,
        initialAmount: formData.amount,
        description: formData.description,
      });
    }

    if (isOk) {
      setIsDebtSuccessClosing(true);
      await fetchSummary(selectedMonth, selectedYear);
      setTimeout(() => {
        closeModal({ idModal: 'dashboard-debt-modal' });
        setIsDebtSuccessClosing(false);
      }, 1000);
    }
  };

  const handleOpenPayModal = (installment: PendingInstallmentItem) => {
    setSelectedInstallmentToPay(installment);
    clearPayError();
    clearPaySuccess();
    const eligible = accounts.filter(
      (acc) => acc.status === 'Active' && acc.id !== installment.accountID
    );
    setPayAccountId(eligible.length > 0 ? eligible[0].id : '');
    openModal({ idModal: 'pay-installment-modal' });
  };

  const handlePayInstallmentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInstallmentToPay || !payAccountId) {
      setPayError('Por favor selecciona una cuenta para realizar el pago');
      return;
    }

    setPayLoading(true);
    setPayError(null);
    setPaySuccess(null);
    try {
      await api.post(`/transactions/${selectedInstallmentToPay.id}/pay`, {
        accountID: payAccountId,
        accountId: payAccountId,
      });
      setPaySuccess('¡Cuota pagada correctamente!');
      setIsPaySuccessClosing(true);
      await fetchSummary(selectedMonth, selectedYear);
      await fetchAccounts();
      setTimeout(() => {
        closeModal({ idModal: 'pay-installment-modal' });
        setIsPaySuccessClosing(false);
      }, 1000);
    } catch (err: any) {
      const msg =
        err.response?.data?.message || 'Error al procesar el pago de la cuota';
      setPayError(msg);
    } finally {
      setPayLoading(false);
    }
  };

  const monthlyBalance = summary?.monthlyBalance ?? 0;

  // Agrupar cuotas por tarjeta (accountID)
  const groupedInstallmentsByCard = useMemo(() => {
    if (!summary?.pendingInstallments || summary.pendingInstallments.length === 0) return [];

    const groupsMap = new Map<
      string,
      {
        accountID: string;
        cardName: string;
        bankName: string;
        closingDay: number | null;
        dueDate: number | null;
        totalCardDebt: number;
        totalMonthAmount: number;
        installments: PendingInstallmentItem[];
      }
    >();

    for (const inst of summary.pendingInstallments) {
      const key = inst.accountID || 'unknown';
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          accountID: inst.accountID,
          cardName: inst.cardName,
          bankName: inst.bankName || '',
          closingDay: inst.closingDay ?? null,
          dueDate: inst.dueDate ?? null,
          totalCardDebt: inst.totalCardDebt ?? 0,
          totalMonthAmount: 0,
          installments: [],
        });
      }
      const group = groupsMap.get(key)!;
      group.totalMonthAmount += inst.amount;
      group.installments.push(inst);
    }

    return Array.from(groupsMap.values());
  }, [summary?.pendingInstallments]);

  return (
    <MainLayout
      section={section}
      username={user?.name || 'Usuario'}
      email={user?.email || ''}
    >
      <BodyHeader
        title={`¡Hola, ${user?.name || 'Usuario'}!`}
        description="Resumen financiero mensual y panel de operaciones rápidas."
        isMobile={isMobile}
        button={{
          label: '',
          labelLoading: '',
          className: '',
          onClick: () => { },
          visible: false,
        }}
      />

      <div className="dashboard-page-container">

        {/* SECCIÓN CONDICIONAL: CUOTAS PENDIENTES ESTE MES AGRUPADAS POR TARJETA */}
        {groupedInstallmentsByCard.length > 0 && (
          <div className="dashboard-pending-installments-section">
            <div className="dashboard-pending-header">
              <div className="dashboard-pending-title-wrapper">
                <div>
                  <h2 className="dashboard-pending-title">Cuotas pendientes este mes</h2>
                </div>
              </div>
              <span className="dashboard-pending-count-badge">
                {summary?.pendingInstallments?.length ?? 0}{' '}
                {(summary?.pendingInstallments?.length ?? 0) === 1 ? 'cuota' : 'cuotas'}
              </span>
            </div>

            <div className="dashboard-pending-cards-container">
              {groupedInstallmentsByCard.map((cardGroup) => (
                <div key={cardGroup.accountID} className="dashboard-card-installments-group">
                  <div className="dashboard-card-installments-header">
                    <div className="dashboard-card-info-main">
                      <div className="dashboard-card-title-line">
                        <BsCreditCard className="dashboard-card-header-icon" />
                        <h3 className="dashboard-card-name">
                          {cardGroup.bankName
                            ? `${cardGroup.bankName} - ${cardGroup.cardName}`
                            : cardGroup.cardName}
                        </h3>
                      </div>
                      {(cardGroup.closingDay || cardGroup.dueDate) && (
                        <div className="dashboard-card-cycle-dates">
                          {[
                            cardGroup.closingDay ? `Cierra el día ${cardGroup.closingDay}` : null,
                            cardGroup.dueDate ? `Vence el día ${cardGroup.dueDate}` : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      )}
                    </div>

                    <div className="dashboard-card-summary-total">
                      <span className="dashboard-card-summary-label">
                        Total del mes ({cardGroup.installments.length}{' '}
                        {cardGroup.installments.length === 1 ? 'cuota' : 'cuotas'}):
                      </span>
                      <strong className="dashboard-card-summary-amount">
                        {formatCurrency(cardGroup.totalMonthAmount)}
                      </strong>
                    </div>
                  </div>

                  <div className="dashboard-pending-grid">
                    {cardGroup.installments.map((inst) => (
                      <div key={inst.id} className="pending-installment-card">
                        <div className="pending-installment-main">
                          <div className="pending-installment-icon-box">
                            <BsCreditCard />
                          </div>
                          <div className="pending-installment-details">
                            <h4
                              className="pending-installment-desc"
                              title={inst.description}
                            >
                              {inst.description}
                            </h4>
                            <div className="pending-installment-meta">
                              <span className="pending-installment-card-name">
                                {inst.cardName}
                              </span>
                              <span className="pending-installment-separator">•</span>
                              <span className="pending-installment-date">
                                Vence: {formatDate(inst.date)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="pending-installment-right">
                          <div className="pending-installment-amount-box">
                            <span className="pending-installment-amount-label">
                              Monto cuota
                            </span>
                            <span className="pending-installment-amount">
                              {formatCurrency(inst.amount)}
                            </span>
                          </div>

                          <button
                            type="button"
                            className="btn-pay-installment"
                            onClick={() => handleOpenPayModal(inst)}
                          >
                            Pagar cuota
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* A. ATAJOS RÁPIDOS */}
        <div className="dashboard-quick-actions">
          <button
            type="button"
            className="quick-action-btn quick-action-income"
            onClick={handleOpenIncomeModal}
            aria-label="Registrar Nuevo Ingreso"
          >
            <div className="quick-action-icon-wrapper">
              <BsArrowDownLeft />
            </div>
            <div className="quick-action-text">
              <span className="quick-action-title">Nuevo Ingreso</span>
              <span className="quick-action-subtitle">Entrada de dinero</span>
            </div>
          </button>

          <button
            type="button"
            className="quick-action-btn quick-action-expense"
            onClick={handleOpenExpenseModal}
            aria-label="Registrar Nuevo Egreso"
          >
            <div className="quick-action-icon-wrapper">
              <BsArrowUpRight />
            </div>
            <div className="quick-action-text">
              <span className="quick-action-title">Nuevo Egreso</span>
              <span className="quick-action-subtitle">Gasto o pago diario</span>
            </div>
          </button>

          <button
            type="button"
            className="quick-action-btn quick-action-credit-card"
            onClick={handleOpenCardModal}
            aria-label="Registrar Pago con Tarjeta"
          >
            <div className="quick-action-icon-wrapper">
              <BsCreditCard />
            </div>
            <div className="quick-action-text">
              <span className="quick-action-title">Pago con Tarjeta</span>
              <span className="quick-action-subtitle">Compras y cuotas</span>
            </div>
          </button>

          <button
            type="button"
            className="quick-action-btn quick-action-transfer"
            onClick={handleOpenTransferModal}
            aria-label="Realizar Transferencia"
          >
            <div className="quick-action-icon-wrapper">
              <BsArrowLeftRight />
            </div>
            <div className="quick-action-text">
              <span className="quick-action-title">Transferencia</span>
              <span className="quick-action-subtitle">Entre mis cuentas</span>
            </div>
          </button>

          <button
            type="button"
            className="quick-action-btn quick-action-debt"
            onClick={handleOpenDebtModal}
            aria-label="Registrar Nueva Deuda"
          >
            <div className="quick-action-icon-wrapper">
              <BsReceiptCutoff />
            </div>
            <div className="quick-action-text">
              <span className="quick-action-title">Nueva Deuda</span>
              <span className="quick-action-subtitle">Cobro o pago diferido</span>
            </div>
          </button>
        </div>

        {/* B. FILTRO GLOBAL TEMPORAL */}
        <div className="dashboard-filter-bar">
          <div className="dashboard-month-selector">
            <button
              type="button"
              className="dashboard-month-nav-btn"
              onClick={handlePrevMonth}
              title="Mes anterior"
              aria-label="Mes anterior"
            >
              <BsChevronLeft />
            </button>
            <input
              type="month"
              className="dashboard-month-input"
              value={`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
              onChange={handleMonthChange}
              aria-label="Seleccionar mes y año"
            />
            <button
              type="button"
              className="dashboard-month-nav-btn"
              onClick={handleNextMonth}
              title="Mes siguiente"
              aria-label="Mes siguiente"
            >
              <BsChevronRight />
            </button>
          </div>
          {!isCurrentMonth && (
            <button
              type="button"
              className="dashboard-reset-month-btn"
              onClick={handleResetToCurrentMonth}
            >
              Mes actual
            </button>
          )}
        </div>

        {/* C. TARJETAS DE MÉTRICAS (BODYCONTENT CON 4 CARDS) */}
        <BodyContent className="dashboard-metrics-wrapper">
          {/* Card 1: Ingresos del Mes */}
          <div className="dashboard-metric-card metric-income">
            <div className="dashboard-metric-header">
              <span className="dashboard-metric-title">Ingresos del Mes</span>
              <div className="dashboard-metric-icon">
                <BsArrowDownLeft />
              </div>
            </div>
            <p className="dashboard-metric-amount metric-income-text">
              {formatCurrency(summary?.monthlyIncome ?? 0)}
            </p>
            <span className="dashboard-metric-subtitle">
              Total percibido en el mes
            </span>
          </div>

          {/* Card 2: Egresos del Mes */}
          <div className="dashboard-metric-card metric-expense">
            <div className="dashboard-metric-header">
              <span className="dashboard-metric-title">Egresos del Mes</span>
              <div className="dashboard-metric-icon">
                <BsArrowUpRight />
              </div>
            </div>
            <p className="dashboard-metric-amount metric-expense-text">
              {formatCurrency(summary?.monthlyExpense ?? 0)}
            </p>
            <span className="dashboard-metric-subtitle">
              Total gastado en el mes
            </span>
          </div>

          {/* Card 3: Flujo / Balance */}
          <div className="dashboard-metric-card metric-balance">
            <div className="dashboard-metric-header">
              <span className="dashboard-metric-title">Flujo / Balance</span>
              <div className="dashboard-metric-icon">
                <BsWallet2 />
              </div>
            </div>
            <p
              className={`dashboard-metric-amount ${monthlyBalance > 0
                ? 'metric-income-text'
                : monthlyBalance < 0
                  ? 'metric-expense-text'
                  : 'metric-neutral-text'
                }`}
            >
              {formatCurrency(monthlyBalance)}
            </p>
            <span className="dashboard-metric-subtitle">
              {monthlyBalance >= 0 ? 'Superávit neto' : 'Déficit neto'}
            </span>
          </div>

          {/* Card 4: Patrimonio Neto */}
          <div className="dashboard-metric-card metric-networth">
            <div className="dashboard-metric-header">
              <span className="dashboard-metric-title">Patrimonio Neto</span>
              <div className="dashboard-metric-icon">
                <BsPiggyBank />
              </div>
            </div>
            <p className="dashboard-metric-amount metric-dark-text">
              {formatCurrency(summary?.netWorth ?? 0)}
            </p>
            <span className="dashboard-metric-subtitle">
              Balance activo menos deudas
            </span>
          </div>
        </BodyContent>

        {/* D. INSIGHTS (PARTE INFERIOR - 2 COLUMNAS) */}
        <div className="dashboard-insights-grid">
          {/* Izquierda: Gastos por Categoría */}
          <div className="dashboard-insight-card">
            <div className="dashboard-insight-header">
              <h2 className="dashboard-insight-title">
                <BsPieChart className="dashboard-insight-icon" />
                Gastos por Categoría
              </h2>
              <span className="text-muted" style={{ fontSize: '0.8rem' }}>
                Total del período
              </span>
            </div>

            {summaryLoading && !summary ? (
              <div className="dashboard-empty-state">
                <Loading />
              </div>
            ) : summary?.topCategories && summary.topCategories.length > 0 ? (
              <div className="category-insights-list">
                {summary.topCategories.map((cat, index) => (
                  <div className="category-insight-item" key={cat.id || index}>
                    <div className="category-insight-row">
                      <span className="category-insight-name">{cat.name}</span>
                      <div className="category-insight-right">
                        <span className="category-insight-amount">
                          {formatCurrency(cat.totalAmount)}
                        </span>
                        <span className="category-percentage-badge">
                          {cat.percentage}%
                        </span>
                      </div>
                    </div>
                    <div className="category-progress-track">
                      <div
                        className="category-progress-fill"
                        style={{
                          width: `${Math.min(100, Math.max(cat.percentage, 4))}%`,
                          backgroundColor:
                            CATEGORY_COLORS[index % CATEGORY_COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="dashboard-empty-state">
                <BsPieChart size={36} />
                <p>No hay gastos registrados en este mes</p>
              </div>
            )}
          </div>

          {/* Derecha: Últimos Movimientos */}
          <div className="dashboard-insight-card">
            <div className="dashboard-insight-header">
              <h2 className="dashboard-insight-title">
                <BsClockHistory className="dashboard-insight-icon" />
                Últimos Movimientos
              </h2>
              <Link to="/transactions" className="dashboard-view-all-link">
                Ver todas <BsArrowRightShort size={20} />
              </Link>
            </div>

            {summaryLoading && !summary ? (
              <div className="dashboard-empty-state">
                <Loading />
              </div>
            ) : summary?.recentTransactions &&
              summary.recentTransactions.length > 0 ? (
              <div className="recent-transactions-list">
                {summary.recentTransactions.map((tx) => (
                  <div
                    className="recent-tx-item"
                    key={tx.id}
                    onClick={() => {
                      setSelectedTxDetails(tx);
                      openModal({ idModal: 'dashboard-tx-details-modal' });
                    }}
                  >
                    <div className="recent-tx-left">
                      <div
                        className={`recent-tx-icon ${tx.type === 'Income'
                          ? 'income'
                          : tx.type === 'Expense'
                            ? 'expense'
                            : 'transfer'
                          }`}
                      >
                        {tx.type === 'Income' ? (
                          <BsArrowDownLeft />
                        ) : tx.type === 'Expense' ? (
                          <BsArrowUpRight />
                        ) : (
                          <BsArrowLeftRight />
                        )}
                      </div>
                      <div className="recent-tx-info">
                        <span
                          className="recent-tx-description"
                          title={
                            tx.description ||
                            (tx.type === 'Transfer'
                              ? 'Transferencia'
                              : 'Sin descripción')
                          }
                        >
                          {tx.description ||
                            (tx.type === 'Transfer'
                              ? 'Transferencia'
                              : 'Sin descripción')}
                        </span>
                        <div className="recent-tx-meta">
                          <span>{formatDate(tx.date)}</span>
                          {tx.type === 'Transfer' ? (
                            <span
                              className="recent-tx-badge"
                              title={`${tx.accountName || 'Origen'} ➔ ${tx.toAccountName || 'Destino'}`}
                            >
                              {tx.accountName || 'Origen'} ➔ {tx.toAccountName || 'Destino'}
                            </span>
                          ) : (
                            <>
                              {tx.accountName && (
                                <span
                                  className="recent-tx-badge"
                                  title={tx.accountName}
                                >
                                  {tx.accountName}
                                </span>
                              )}
                              {tx.categoryName && (
                                <span
                                  className="recent-tx-badge"
                                  title={tx.categoryName}
                                >
                                  {tx.categoryName}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`recent-tx-amount ${tx.type === 'Income'
                        ? 'income'
                        : tx.type === 'Expense'
                          ? 'expense'
                          : 'transfer'
                        }`}
                    >
                      {tx.type === 'Income'
                        ? `+${formatCurrency(tx.amount)}`
                        : tx.type === 'Expense'
                          ? `-${formatCurrency(tx.amount)}`
                          : formatCurrency(tx.amount)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="dashboard-empty-state">
                <BsClockHistory size={36} />
                <p>No hay movimientos registrados recientemente</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1. MODAL NUEVO INGRESO */}
      <ModalPost
        title="Nuevo Ingreso"
        id="dashboard-income-modal"
        formId="dashboard-income-form"
        loading={txLoading || isTxSuccessClosing}
        onHidden={() => {
          clearTxError();
          clearTxSuccess();
        }}
      >
        <TransactionForm
          onSubmit={(data) =>
            handleTransactionSubmit(data, 'dashboard-income-modal')
          }
          loading={txLoading}
          errorMessage={txError}
          successMessage={txSuccess}
          clearError={clearTxError}
          clearSuccess={clearTxSuccess}
          defaultValues={{ type: 'Income' }}
          modalId="dashboard-income-modal"
          formId="dashboard-income-form"
        />
      </ModalPost>

      {/* 2. MODAL NUEVO EGRESO */}
      <ModalPost
        title="Nuevo Egreso"
        id="dashboard-expense-modal"
        formId="dashboard-expense-form"
        loading={txLoading || isTxSuccessClosing}
        onHidden={() => {
          clearTxError();
          clearTxSuccess();
        }}
      >
        <TransactionForm
          onSubmit={(data) =>
            handleTransactionSubmit(data, 'dashboard-expense-modal')
          }
          loading={txLoading}
          errorMessage={txError}
          successMessage={txSuccess}
          clearError={clearTxError}
          clearSuccess={clearTxSuccess}
          defaultValues={{ type: 'Expense' }}
          modalId="dashboard-expense-modal"
          formId="dashboard-expense-form"
        />
      </ModalPost>

      {/* 3. MODAL PAGO CON TARJETA */}
      <ModalPost
        title="Pago con Tarjeta"
        id="dashboard-card-modal"
        formId="dashboard-card-form"
        loading={txLoading || isTxSuccessClosing}
        onHidden={() => {
          clearTxError();
          clearTxSuccess();
        }}
      >
        <TransactionForm
          onSubmit={(data) =>
            handleTransactionSubmit(data, 'dashboard-card-modal')
          }
          loading={txLoading}
          errorMessage={txError}
          successMessage={txSuccess}
          clearError={clearTxError}
          clearSuccess={clearTxSuccess}
          defaultValues={{ type: 'Expense' }}
          modalId="dashboard-card-modal"
          formId="dashboard-card-form"
          creditCardMode={true}
        />
      </ModalPost>

      {/* 4. MODAL NUEVA TRANSFERENCIA */}
      <ModalPost
        title="Nueva Transferencia"
        id="dashboard-transfer-modal"
        formId="dashboard-transfer-form"
        loading={txLoading || isTxSuccessClosing}
        onHidden={() => {
          clearTxError();
          clearTxSuccess();
        }}
      >
        <TransactionForm
          onSubmit={(data) =>
            handleTransactionSubmit(data, 'dashboard-transfer-modal')
          }
          loading={txLoading}
          errorMessage={txError}
          successMessage={txSuccess}
          clearError={clearTxError}
          clearSuccess={clearTxSuccess}
          defaultValues={{ type: 'Transfer' }}
          modalId="dashboard-transfer-modal"
          formId="dashboard-transfer-form"
        />
      </ModalPost>

      {/* MODAL DEUDA */}
      <ModalPost
        title="Nueva Deuda"
        id="dashboard-debt-modal"
        formId="dashboard-debt-form"
        loading={debtLoading || isDebtSuccessClosing}
        onHidden={() => {
          clearDebtError();
          clearDebtSuccess();
        }}
      >
        <DebtForm
          debts={debts}
          onSubmit={handleDebtSubmit}
          loading={debtLoading}
          errorMessage={debtError}
          successMessage={debtSuccess}
          clearError={clearDebtError}
          clearSuccess={clearDebtSuccess}
          modalId="dashboard-debt-modal"
          formId="dashboard-debt-form"
        />
      </ModalPost>

      {/* MODAL PAGO DE CUOTA */}
      <ModalPost
        title="Pagar Cuota"
        id="pay-installment-modal"
        formId="pay-installment-form"
        loading={payLoading || isPaySuccessClosing}
        clearError={clearPayError}
        clearSuccess={clearPaySuccess}
        onHidden={() => {
          setSelectedInstallmentToPay(null);
          setPayAccountId('');
          clearPayError();
          clearPaySuccess();
        }}
        buttonSubmit={{
          label: 'Confirmar pago',
          labelLoading: 'Pagando...',
          className: 'btn-submit-post',
          disabled: !payAccountId || payLoading || isPaySuccessClosing,
          onClick: () => { },
        }}
      >
        {selectedInstallmentToPay && (
          <form id="pay-installment-form" onSubmit={handlePayInstallmentSubmit}>
            <div className="pay-installment-summary-card">
              <div className="pay-summary-row">
                <span className="pay-summary-label">Concepto</span>
                <span className="pay-summary-value text-dark fw-bold">
                  {selectedInstallmentToPay.description}
                </span>
              </div>
              <div className="pay-summary-row">
                <span className="pay-summary-label">Tarjeta a pagar</span>
                <span className="pay-summary-value">
                  {selectedInstallmentToPay.cardName}
                </span>
              </div>
              <div className="pay-summary-row">
                <span className="pay-summary-label">Fecha de vencimiento</span>
                <span className="pay-summary-value">
                  {formatDate(selectedInstallmentToPay.date)}
                </span>
              </div>
              <div className="pay-summary-row pay-summary-total">
                <span className="pay-summary-label">Monto de la cuota</span>
                <span className="pay-summary-amount">
                  {formatCurrency(selectedInstallmentToPay.amount)}
                </span>
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor="pay-account-select"
                className="form-label fw-bold"
                style={{ fontSize: '0.875rem' }}
              >
                Cuenta de origen (desde dónde se paga)
              </label>
              <select
                id="pay-account-select"
                className="form-select"
                value={payAccountId}
                onChange={(e) => {
                  setPayAccountId(e.target.value);
                  clearPayError();
                }}
                disabled={payLoading || isPaySuccessClosing}
                required
              >
                <option value="">Selecciona una cuenta...</option>
                {accounts
                  .filter(
                    (acc) =>
                      acc.status === 'Active' &&
                      acc.id !== selectedInstallmentToPay.accountID
                  )
                  .sort((a, b) =>
                    (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })
                  )
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.bank || acc.type}) - Saldo: {formatCurrency(acc.amount ?? 0)}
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

      {/* MODAL DETALLES DE TRANSACCIÓN */}
      <ModalTransactionDetails
        id="dashboard-tx-details-modal"
        transaction={selectedTxDetails}
        onClose={() => setSelectedTxDetails(null)}
        onUnpay={async (tx) => {
          await api.post(`/transactions/${tx.id}/unpay`);
          await fetchSummary(selectedMonth, selectedYear);
          await fetchAccounts();
        }}
      />
    </MainLayout>
  );
};
