import React, { useEffect, useMemo } from 'react';
import { BsArrowLeft, BsTrash, BsPencil, BsCalendarCheck, BsArrowCounterclockwise } from 'react-icons/bs';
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

  return (
    <div className="debt-ledger-view">
      {/* 1. ENCABEZADO Y NAVEGACIÓN */}
      <div className="debt-ledger-header">
        <div className="debt-ledger-header-info">
          <button
            type="button"
            className="btn btn-link text-decoration-none p-0 mb-2 btn-back-to-debts"
            onClick={onBack}
          >
            <BsArrowLeft className="me-1" /> Volver a Deudas y Cobros
          </button>
          <div className="debt-ledger-title-group">
            <h1 className="debt-ledger-title">Cuenta de {debt.entity?.name || 'Sin entidad'}</h1>
            <span
              className={`debt-type-pill ${debt.type === 'Receivable' ? 'pill-receivable' : 'pill-payable'
                }`}
            >
              {debt.type === 'Receivable' ? 'ME DEBE' : 'YO LE DEBO'}
            </span>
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

          {/* Saldo Pendiente Actual */}
          <div className="summary-tile summary-tile-highlight">
            <div className="summary-tile-header">
              <span className="summary-tile-label">Saldo Pendiente Actual</span>
              <span
                className={`debt-status-badge ${isSettled ? 'badge-settled' : 'badge-pending'
                  }`}
              >
                {isSettled ? 'Saldada' : 'Pendiente'}
              </span>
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
          </div>

          <div className="debt-plans-list">
            {installmentPlans.map((plan) => (
              <div key={plan.planGroupId} className="debt-plan-card">
                <div className="debt-plan-header">
                  <div className="debt-plan-title-wrap">
                    <h3 className="debt-plan-title">{plan.title}</h3>
                    <span className="debt-plan-progress-badge">
                      {plan.paidCount}/{plan.totalInstallments}{' '}
                      {isReceivable ? 'cobradas' : 'pagadas'}
                    </span>
                  </div>
                  <div className="debt-plan-header-right">
                    <span className="debt-plan-remaining">
                      Restante: <strong>{formatCurrency(plan.remainingAmount)}</strong>
                    </span>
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
                </div>

                <div className="debt-plan-installments-grid">
                  {plan.items.map((inst) => {
                    const isPaid = inst.status === 'paid';
                    return (
                      <div
                        key={inst.id}
                        className={`debt-plan-installment-item ${isPaid ? 'is-paid' : 'is-pending'}`}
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
                                  className="btn-debt-inst-unpay"
                                  onClick={() => onUnpayInstallment(inst)}
                                  disabled={actionLoading}
                                  title="Deshacer registro de esta cuota"
                                >
                                  <BsArrowCounterclockwise size={13} />
                                </button>
                              )}
                            </div>
                          ) : (
                            onPayInstallment && (
                              <button
                                type="button"
                                className={`btn-debt-inst-pay ${isReceivable ? 'is-receivable' : 'is-payable'}`}
                                onClick={() => onPayInstallment(inst, debt)}
                                disabled={actionLoading}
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
              </div>
            ))}
          </div>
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
                        title={movement.description}
                      >
                        {movement.description || '-'}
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
                    title={
                      debt.description?.trim() ||
                      (debt.type === 'Receivable'
                        ? 'Creación de la cuenta a cobrar'
                        : 'Creación de la cuenta a pagar')
                    }
                  >
                    {debt.description?.trim() ||
                      (debt.type === 'Receivable'
                        ? 'Creación de la cuenta a cobrar'
                        : 'Creación de la cuenta a pagar')}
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
