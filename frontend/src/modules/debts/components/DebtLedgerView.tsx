import React, { useEffect, useMemo, useState } from 'react';
import {
  BsArrowLeft,
  BsTrash,
  BsPencil,
  BsCalendarCheck,
  BsArrowCounterclockwise,
  BsChevronDown,
} from 'react-icons/bs';
import { BodyContent } from '../../../components/layout';
import { MessageError, MessageSuccess } from '../../../components/ui';
import type { Debt, DebtInstallment, DebtMovement } from '../../../types/debt.types';
import { cleanDateString } from '../../../utils/date.utils';
import './debtLedgerView.css';

interface DebtLedgerViewProps {
  debt: Debt;
  onBack: () => void;
  onOpenChargeModal: (debt: Debt) => void;
  onOpenPaymentModal: (debt: Debt) => void;
  onRequestDeleteMovement: (movement: DebtMovement) => void;
  onEditInitialAmount?: (debt: Debt) => void;
  onPayInstallment?: (installment: DebtInstallment, debt: Debt) => void;
  onUnpayInstallment?: (installment: DebtInstallment) => void;
  onRequestDeletePlan?: (planGroupId: string, planTitle: string, hasChargeMovement: boolean) => void;
  actionLoading?: boolean;
  unpayingInstallmentId?: string | null;
  feedbackError?: string | null;
  feedbackSuccess?: string | null;
}

export const DebtLedgerView: React.FC<DebtLedgerViewProps> = ({
  debt,
  onBack,
  onOpenChargeModal,
  onOpenPaymentModal,
  onRequestDeleteMovement,
  onEditInitialAmount,
  onPayInstallment,
  onUnpayInstallment,
  onRequestDeletePlan,
  actionLoading = false,
  unpayingInstallmentId = null,
  feedbackError = null,
  feedbackSuccess = null,
}) => {
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const pageContainer = document.querySelector('.page-container');
    pageContainer?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [debt.id]);

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(val);

  const formatDate = (dateString?: string | null) => {
    if (!dateString) return '-';
    try {
      const clean = cleanDateString(dateString);
      const parts = clean.split('-');
      if (parts.length === 3) {
        const [year, month, day] = parts;
        return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
      }
      return dateString;
    } catch {
      return dateString;
    }
  };

  const movements = debt.movements || [];

  // Ordenar movimientos por fecha más reciente arriba
  const sortedMovements = [...movements].sort((a, b) => {
    const timeA = new Date(a.date).getTime() || 0;
    const timeB = new Date(b.date).getTime() || 0;
    if (timeA !== timeB) return timeB - timeA;
    const createA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return createB - createA;
  });

  const totalCharges =
    debt.totalCharges ??
    movements
      .filter((m) => m.type === 'CHARGE')
      .reduce((sum, m) => sum + m.amount, 0);

  const totalPayments =
    debt.totalPayments ??
    movements
      .filter((m) => m.type === 'PAYMENT')
      .reduce((sum, m) => sum + m.amount, 0);

  const initialAmount = debt.initialAmount ?? 0;
  const balance =
    debt.balance !== undefined
      ? debt.balance
      : initialAmount + totalCharges - totalPayments;

  const isSettled = debt.status === 'Settled' || balance <= 0;
  const isReceivable = debt.type === 'Receivable';

  const withInstallmentsSuffix = (text: string, hasPlan: boolean) => {
    if (!hasPlan) return text;
    if (/\(en cuotas\)/i.test(text)) return text;
    return `${text} (en cuotas)`;
  };

  const hasInitialInstallmentPlan = useMemo(
    () => (debt.installments || []).some((inst) => !inst.chargeMovementID),
    [debt.installments]
  );

  const chargeIdsWithInstallments = useMemo(() => {
    const ids = new Set<string>();
    for (const inst of debt.installments || []) {
      if (inst.chargeMovementID) {
        ids.add(inst.chargeMovementID);
      }
    }
    return ids;
  }, [debt.installments]);

  const initialDescriptionBase =
    debt.description?.trim() ||
    (debt.type === 'Receivable'
      ? 'Creación de la cuenta a cobrar'
      : 'Creación de la cuenta a pagar');
  const initialDescriptionDisplay = withInstallmentsSuffix(
    initialDescriptionBase,
    hasInitialInstallmentPlan
  );

  const installmentPlans = useMemo(() => {
    const raw = debt.installments || [];
    if (raw.length === 0) return [];

    const groups = new Map<
      string,
      {
        planGroupId: string;
        title: string;
        hasChargeMovement: boolean;
        totalInstallments: number;
        paidCount: number;
        remainingAmount: number;
        items: DebtInstallment[];
      }
    >();

    for (const inst of raw) {
      if (!groups.has(inst.planGroupId)) {
        const cleanTitle = inst.description.replace(/\s*\(Cuota \d+\/\d+\)\s*$/i, '').trim() || inst.description;
        groups.set(inst.planGroupId, {
          planGroupId: inst.planGroupId,
          title: cleanTitle,
          hasChargeMovement: Boolean(inst.chargeMovementID),
          totalInstallments: inst.totalInstallments,
          paidCount: 0,
          remainingAmount: 0,
          items: [],
        });
      }
      const g = groups.get(inst.planGroupId)!;
      if (inst.status === 'paid') {
        g.paidCount += 1;
      } else {
        g.remainingAmount += inst.amount;
      }
      g.items.push(inst);
    }

    return Array.from(groups.values()).map((g) => ({
      ...g,
      items: [...g.items].sort((a, b) => a.installmentNumber - b.installmentNumber),
    }));
  }, [debt.installments]);

  const [plansFilter, setPlansFilter] = useState<'pending' | 'settled'>('pending');
  const [expandedPlans, setExpandedPlans] = useState<Record<string, boolean>>({});

  const pendingPlans = useMemo(
    () =>
      installmentPlans.filter(
        (plan) => plan.remainingAmount > 0 && plan.paidCount < plan.totalInstallments
      ),
    [installmentPlans]
  );

  const settledPlans = useMemo(
    () =>
      installmentPlans.filter(
        (plan) => plan.remainingAmount <= 0 || plan.paidCount >= plan.totalInstallments
      ),
    [installmentPlans]
  );

  const visiblePlans = plansFilter === 'pending' ? pendingPlans : settledPlans;

  const isPlanExpanded = (planGroupId: string, index: number) => {
    const key = `${debt.id}:${plansFilter}:${planGroupId}`;
    if (key in expandedPlans) {
      return expandedPlans[key];
    }
    if (plansFilter === 'settled') return false;
    return visiblePlans.length <= 2 ? true : index === 0;
  };

  const togglePlanExpanded = (planGroupId: string, index: number) => {
    const key = `${debt.id}:${plansFilter}:${planGroupId}`;
    const currentlyExpanded = isPlanExpanded(planGroupId, index);
    setExpandedPlans((prev) => ({
      ...prev,
      [key]: !currentlyExpanded,
    }));
  };

  return (
    <div className="debt-ledger-view">
      {/* 1. ENCABEZADO Y NAVEGACIÓN */}
      <BodyContent className="debt-ledger-header-box">
        <div className="debt-ledger-header">
          <div className="debt-ledger-header-info">
            <button
              type="button"
              className="btn btn-link text-decoration-none p-0 btn-back-to-debts"
              onClick={onBack}
            >
              <BsArrowLeft className="me-1" /> Volver a Deudas y Cobros
            </button>
            <div className="debt-ledger-title-group">
              <h1 className="debt-ledger-title">Cuenta de {debt.entity?.name || 'Sin entidad'}</h1>
              <div className="debt-ledger-badges-group">
                <span
                  className={`debt-type-pill ${debt.type === 'Receivable' ? 'pill-receivable' : 'pill-payable'
                    }`}
                >
                  {debt.type === 'Receivable' ? 'ME DEBE' : 'YO LE DEBO'}
                </span>
                <span
                  className={`debt-status-badge ${isSettled ? 'badge-settled' : 'badge-pending'
                    }`}
                >
                  {isSettled ? 'Saldada' : 'Pendiente'}
                </span>
              </div>
            </div>
          </div>

          <div className="debt-ledger-header-actions">
            <button
              type="button"
              className="btn btn-ledger-action btn-timeline-charge"
              onClick={() => onOpenChargeModal(debt)}
            >
              Añadir cargo
            </button>
            <button
              type="button"
              className="btn btn-ledger-action btn-timeline-payment"
              onClick={() => onOpenPaymentModal(debt)}
            >
              {isReceivable ? 'Registrar cobro' : 'Registrar pago'}
            </button>
          </div>
        </div>
      </BodyContent>

      {feedbackSuccess && <MessageSuccess message={feedbackSuccess} />}
      {feedbackError && <MessageError message={feedbackError} />}

      {/* 2. TARJETA DE BALANCE RESUMEN */}
      <BodyContent className="debt-ledger-summary-box">
        <div className="debt-ledger-summary-grid">
          {/* Deuda Inicial */}
          <div className="summary-tile">
            <div className="summary-tile-header">
              <span className="summary-tile-label">Deuda Inicial</span>
              {onEditInitialAmount && (
                <button
                  type="button"
                  className="btn-edit-initial-amount"
                  onClick={() => onEditInitialAmount(debt)}
                  title="Editar monto inicial"
                >
                  <BsPencil size={12} />
                </button>
              )}
            </div>
            <span className="summary-tile-value">
              {formatCurrency(initialAmount)}
            </span>
          </div>

          {/* Total Cargos */}
          <div className="summary-tile">
            <div className="summary-tile-header">
              <span className="summary-tile-label">Total Cargos</span>
            </div>
            <span className="summary-tile-value text-danger">
              +{formatCurrency(totalCharges)}
            </span>
          </div>

          {/* Total Pagos */}
          <div className="summary-tile">
            <div className="summary-tile-header">
              <span className="summary-tile-label">Total Pagos</span>
            </div>
            <span className="summary-tile-value text-success">
              -{formatCurrency(totalPayments)}
            </span>
          </div>

          {/* Saldo Pendiente */}
          <div className="summary-tile summary-tile-highlight">
            <div className="summary-tile-header">
              <span className="summary-tile-label">Saldo Pendiente</span>
            </div>
            <span
              className={`summary-tile-value summary-tile-value-large ${isSettled
                ? 'text-success'
                : debt.type === 'Payable'
                  ? 'text-danger'
                  : 'text-success'
                }`}
            >
              {formatCurrency(Math.max(0, balance))}
            </span>
          </div>
        </div>
      </BodyContent>

      {/* 2b. PLANES DE CUOTAS (SI EXISTEN) */}
      {installmentPlans.length > 0 && (
        <BodyContent className="debt-ledger-plans-box">
          <div className="debt-plans-section-header">
            <h2 className="debt-plans-section-title">
              <BsCalendarCheck size={17} />
              <span>Planes de cuotas ({installmentPlans.length})</span>
            </h2>

            <div className="debt-plans-filter-group" role="tablist" aria-label="Filtrar planes de cuotas">
              <button
                type="button"
                role="tab"
                aria-selected={plansFilter === 'pending'}
                className={`btn-plan-filter ${plansFilter === 'pending' ? 'active' : ''}`}
                onClick={() => setPlansFilter('pending')}
              >
                Pendientes ({pendingPlans.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={plansFilter === 'settled'}
                className={`btn-plan-filter ${plansFilter === 'settled' ? 'active' : ''}`}
                onClick={() => setPlansFilter('settled')}
              >
                Saldados ({settledPlans.length})
              </button>
            </div>
          </div>

          {visiblePlans.length === 0 ? (
            <div className="debt-plans-empty-state">
              <span>
                {plansFilter === 'pending'
                  ? 'No hay planes de cuotas pendientes.'
                  : 'Todavía no hay planes de cuotas saldados.'}
              </span>
              {plansFilter === 'pending' && settledPlans.length > 0 && (
                <button
                  type="button"
                  className="btn-plans-switch-link"
                  onClick={() => setPlansFilter('settled')}
                >
                  Ver saldados ({settledPlans.length})
                </button>
              )}
            </div>
          ) : (
            <div className="debt-plans-list">
              {visiblePlans.map((plan, index) => {
                const progressPct =
                  plan.totalInstallments > 0
                    ? Math.round((plan.paidCount / plan.totalInstallments) * 100)
                    : 0;
                const expanded = isPlanExpanded(plan.planGroupId, index);
                return (
                  <div
                    key={plan.planGroupId}
                    className={`debt-plan-card ${expanded ? 'is-expanded' : 'is-collapsed'}`}
                  >
                    <div className="debt-plan-header">
                      <button
                        type="button"
                        className="debt-plan-header-toggle"
                        onClick={() => togglePlanExpanded(plan.planGroupId, index)}
                        aria-expanded={expanded}
                      >
                        <div className="debt-plan-title-wrap">
                          <BsChevronDown
                            size={14}
                            className={`debt-plan-chevron ${expanded ? 'is-open' : ''}`}
                          />
                          <h3 className="debt-plan-title">
                            {withInstallmentsSuffix(plan.title, true)}
                          </h3>
                          <span className="debt-plan-progress-badge">
                            {plan.paidCount}/{plan.totalInstallments}{' '}
                            {isReceivable ? 'cobradas' : 'pagadas'}
                          </span>
                        </div>
                        <span className="debt-plan-remaining">
                          Restante: <strong>{formatCurrency(plan.remainingAmount)}</strong>
                        </span>
                      </button>

                      {onRequestDeletePlan && (
                        <button
                          type="button"
                          className="btn-delete-movement-action"
                          onClick={() =>
                            onRequestDeletePlan(
                              plan.planGroupId,
                              plan.title,
                              plan.hasChargeMovement
                            )
                          }
                          disabled={actionLoading}
                          title="Eliminar plan de cuotas"
                        >
                          <BsTrash size={15} />
                        </button>
                      )}
                    </div>

                    <div
                      className="debt-plan-progress-track"
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="debt-plan-progress-fill"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    {expanded && (
                      <div className="debt-plan-installments-grid">
                        {plan.items.map((inst) => {
                          const isPaid = inst.status === 'paid';
                          const isUnpayingThis = unpayingInstallmentId === inst.id;
                          const isActionBusy = actionLoading || Boolean(unpayingInstallmentId);
                          return (
                            <div
                              key={inst.id}
                              className={`debt-plan-installment-item ${isPaid ? 'is-paid' : 'is-pending'} ${isReceivable ? 'is-receivable' : 'is-payable'}`}
                            >
                              <div className="debt-plan-inst-info">
                                <span className="debt-plan-inst-num">
                                  Cuota {inst.installmentNumber}/{inst.totalInstallments}
                                </span>
                                <span className="debt-plan-inst-date">
                                  {formatDate(inst.dueDate)}
                                </span>
                              </div>
                              <div className="debt-plan-inst-right">
                                <strong className="debt-plan-inst-amount">
                                  {formatCurrency(inst.amount)}
                                </strong>
                                {isPaid ? (
                                  <div className="debt-plan-inst-paid-actions">
                                    <span className="debt-plan-pill-paid">
                                      {isReceivable ? 'Cobrada' : 'Pagada'}
                                    </span>
                                    {onUnpayInstallment && (
                                      <button
                                        type="button"
                                        className={`btn-debt-inst-unpay ${isUnpayingThis ? 'is-loading' : ''}`}
                                        onClick={() => onUnpayInstallment(inst)}
                                        disabled={isActionBusy}
                                        aria-busy={isUnpayingThis}
                                        aria-label={
                                          isUnpayingThis
                                            ? 'Deshaciendo registro de cuota'
                                            : 'Deshacer registro de esta cuota'
                                        }
                                        title={
                                          isUnpayingThis
                                            ? 'Deshaciendo registro...'
                                            : 'Deshacer registro de esta cuota'
                                        }
                                      >
                                        {isUnpayingThis ? (
                                          <span
                                            className="spinner-border spinner-border-sm"
                                            role="status"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <BsArrowCounterclockwise size={13} />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  onPayInstallment && (
                                    <button
                                      type="button"
                                      className={`btn-debt-inst-pay ${isReceivable ? 'is-receivable' : 'is-payable'}`}
                                      onClick={() => onPayInstallment(inst, debt)}
                                      disabled={isActionBusy}
                                    >
                                      {isReceivable ? 'Cobrar' : 'Pagar'}
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </BodyContent>
      )}

      {/* 3. TABLA DE MOVIMIENTOS */}
      <BodyContent className="debt-ledger-table-box">
        <div className="table-responsive">
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ width: '15%' }}>Fecha</th>
                <th style={{ width: '10%' }}>Tipo</th>
                <th style={{ width: '40%' }}>Concepto / Descripción</th>
                <th style={{ width: '17%' }}>Cuenta</th>
                <th style={{ width: '13%' }}>Monto</th>
                <th style={{ width: '5%', textAlign: 'center' }}></th>
              </tr>
            </thead>
            <tbody>
              {sortedMovements.map((movement) => {
                const isCharge = movement.type === 'CHARGE';
                const hasChargeInstallments =
                  isCharge && chargeIdsWithInstallments.has(movement.id);
                const movementDescDisplay = movement.description
                  ? withInstallmentsSuffix(movement.description, hasChargeInstallments)
                  : '-';
                return (
                  <tr key={movement.id}>
                    {/* 1. Fecha */}
                    <td>{formatDate(movement.date)}</td>

                    {/* 2. Tipo */}
                    <td>
                      <span
                        className={
                          isCharge ? 'pill-expense' : 'pill-income'
                        }
                      >
                        {isCharge ? 'Cargo' : 'Pago'}
                      </span>
                    </td>

                    {/* 3. Concepto / Descripción */}
                    <td>
                      <div
                        className="ledger-concept-text"
                        title={movementDescDisplay}
                      >
                        {movementDescDisplay}
                      </div>
                    </td>

                    {/* 4. Cuenta */}
                    <td>
                      <span className="ledger-account-text">
                        {movement.accountName || '-'}
                      </span>
                    </td>

                    {/* 5. Monto */}
                    <td style={{ paddingRight: "0" }}>
                      <span
                        className='fw-bold'
                        style={{ color: isCharge ? '#c46262' : '#4c9767' }}
                      >
                        {formatCurrency(movement.amount)}
                      </span>
                    </td>

                    {/* 6. Acción */}
                    <td style={{ textAlign: 'center', padding: "0" }}>
                      <button
                        type="button"
                        className="btn-delete-movement-action"
                        onClick={() => onRequestDeleteMovement(movement)}
                        title="Eliminar movimiento"
                      >
                        <BsTrash size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {/* Fila fija: Registro inicial de la deuda */}
              <tr>
                {/* 1. Fecha */}
                <td>{formatDate(debt.createdAt)}</td>

                {/* 2. Tipo */}
                <td>
                  <span className="pill-initial">Inicio</span>
                </td>

                {/* 3. Concepto / Descripción */}
                <td>
                  <div
                    className="ledger-concept-text"
                    title={initialDescriptionDisplay}
                  >
                    {initialDescriptionDisplay}
                  </div>
                </td>

                {/* 4. Cuenta */}
                <td>
                  <span className="ledger-account-text">-</span>
                </td>

                {/* 5. Monto */}
                <td style={{ paddingRight: "0" }}>
                  <span className="fw-bold" style={{ color: '#64748b' }}>
                    {formatCurrency(initialAmount)}
                  </span>
                </td>

                {/* 6. Acción */}
                <td style={{ textAlign: 'center', padding: "0" }}>
                  <button
                    type="button"
                    className="btn-edit-movement-action"
                    onClick={() => onEditInitialAmount?.(debt)}
                    title="Editar deuda inicial"
                  >
                    <BsPencil size={15} />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </BodyContent>
    </div>
  );
};
