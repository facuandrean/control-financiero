import type { Account } from '../../../types/account.types';
import { BsCash, BsBank, BsCreditCard, BsWallet2, BsPiggyBank, BsPencil, BsArrowDown, BsArrowUp } from "react-icons/bs";
import { getAccountTagColors } from '../../../utils/account.utils';
import './accountDetails.css';

/**
 * Props for the AccountDetails component.
 * @property {Account} account - The account data to display.
 * @property {() => void} [onEdit] - Optional callback function to edit the account.
 * @property {() => void} [onDeactivate] - Optional callback function to deactivate/delete the account.
 */
interface Props {
  account: Account;
  onEdit?: () => void;
  onDeactivate?: () => void;
  onReactivate?: () => void;
}

/**
 * AccountDetails Component
 * 
 * Displays detailed information about a selected account in a minimalist layout.
 * It shows balances, credit limits (if applicable), and allows editing or deactivating the account.
 * 
 * @param {Props} props - The component props.
 * @returns {JSX.Element} The rendered component.
 */
export const AccountDetails = ({ account, onEdit, onDeactivate, onReactivate }: Props) => {
  const isCredit = account.type === 'Tarjeta de Crédito';

  /**
   * Formats a number into an Argentine Peso currency string.
   * @param {number} amount - The amount to format.
   * @returns {string} The formatted currency string.
   */
  const formatMoney = (amount: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(amount);

  /**
   * Returns the appropriate icon based on the account type.
   * @returns {JSX.Element} The React Icon component.
   */
  const getIcon = () => {
    switch (account.type) {
      case 'Efectivo': return <BsCash />;
      case 'Tarjeta de Crédito': return <BsCreditCard />;
      case 'Billetera virtual': return <BsWallet2 />;
      case 'Caja de ahorro': return <BsPiggyBank />;
      default: return <BsBank />;
    }
  };

  /**
   * Returns a solid pastel color for borders or icons based on the account tag.
   */
  const getSolidPastelColor = () => getAccountTagColors(account.tag).solid;

  return (
    <div className="account-details-card">

      {/* CABECERA */}
      <div className="account-detail-header">
        <div className="account-detail-icon-box" style={{ color: getSolidPastelColor() }}>
          {getIcon()}
        </div>
        <div className="account-detail-title">
          <h2>{account.name}</h2>
          <p>{account.bank}</p>
          <span className={`account-badge badge-${account.tag}`}>{account.type}</span>
        </div>
      </div>

      {/* SALDO PRINCIPAL */}
      <div className="account-detail-balance">
        <p>{isCredit ? 'DEUDA ACTUAL' : 'SALDO DISPONIBLE'}</p>
        <h1>{formatMoney(account.amount || 0)}</h1>
      </div>

      {/* LISTA DE ATRIBUTOS (Se adapta) */}
      <div className="account-detail-attributes">
        <div className="account-detail-row">
          <span className="account-detail-label">Banco</span>
          <span className="account-detail-value">{account.bank}</span>
        </div>
        <div className="account-detail-row">
          <span className="account-detail-label">Tipo de cuenta</span>
          <span className="account-detail-value">{account.type}</span>
        </div>
        <div className="account-detail-row">
          <span className="account-detail-label">Estado</span>
          <span className="account-detail-value">{account.status === 'Active' ? 'Activa' : 'Inactiva'}</span>
        </div>
        {account.lastDigits && (
          <div className="account-detail-row">
            <span className="account-detail-label">Terminación</span>
            <span className="account-detail-value">**** {account.lastDigits}</span>
          </div>
        )}

        {isCredit && (
          <>
            <div className="account-detail-row">
              <span className="account-detail-label">Límite de crédito</span>
              <span className="account-detail-value">{formatMoney(account.creditLimit || 0)}</span>
            </div>
            {account.closingDay && (
              <div className="account-detail-row">
                <span className="account-detail-label">Día de cierre</span>
                <span className="account-detail-value">{account.closingDay} del mes</span>
              </div>
            )}
            {account.dueDate && (
              <div className="account-detail-row">
                <span className="account-detail-label">Día de vencimiento</span>
                <span className="account-detail-value">{account.dueDate} del mes</span>
              </div>
            )}
          </>
        )}

        {account.description && (
          <div className="account-detail-row description-row">
            <span className="account-detail-label">Descripción</span>
            <span className="account-detail-value">{account.description}</span>
          </div>
        )}
      </div>

      {/* BOTONERA ACCIONES */}
      <div className="account-detail-actions">
        {onEdit && account.status === 'Active' && (
          <button className="btn-edit-account" onClick={onEdit}>
            <BsPencil /> Editar
          </button>
        )}
        {onDeactivate && account.status === 'Active' && (
          <button className="btn-delete-account" onClick={onDeactivate} title="Dar de baja">
            <BsArrowDown /> Dar de baja
          </button>
        )}
        {onReactivate && account.status === 'Inactive' && (
          <button className="btn-reactivate-account" onClick={onReactivate} title="Reactivar">
            <BsArrowUp /> Reactivar
          </button>
        )}
      </div>

    </div>
  );
};