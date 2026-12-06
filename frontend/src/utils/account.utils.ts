// import { 
//   BsCashStack, 
//   BsPhone, 
//   BsPiggyBank, 
//   BsCreditCard, 
//   BsBank 
// } from "react-icons/bs";

// const getAccountIcon = (tag: string) => {
//   switch (tag) {
//     case 'efectivo':
//       return <BsCashStack />;
//     case 'billetera':
//       return <BsPhone />;
//     case 'ahorro':
//       return <BsPiggyBank />;
//     case 'corriente':
//       return <FaMoneyCheck />;
//     case 'crédito':
//       return <BsCreditCard />;
//     default:
//       return <BsBank />; // Icono por defecto por si falla algo
//   }
// };

/**
 * Unified color palette for account tags.
 * - `solid`: used for icons and the list item's border-left.
 * - `pastel`: used for badges background and the selected list item background.
 * Must stay in sync with the `.badge-*` classes in `accountDetails.css`.
 */
export interface AccountTagColors {
  solid: string;
  pastel: string;
}

const ACCOUNT_TAG_COLORS: Record<string, AccountTagColors> = {
  efectivo: { solid: '#4c9767', pastel: '#dcfce7' },
  billetera: { solid: '#7c3aed', pastel: '#ede9fe' },
  corriente: { solid: '#2563eb', pastel: '#dbeafe' },
  ahorro: { solid: '#4ad6c4ff', pastel: '#a4ebe1ff' },
  crédito: { solid: '#d97706', pastel: '#fef3c7' },
};

const DEFAULT_ACCOUNT_TAG_COLORS: AccountTagColors = { solid: '#64748b', pastel: '#f1f5f9' };

/**
 * Returns the solid and pastel colors associated with an account tag.
 * @param {string | undefined} tag - The account tag (e.g. "efectivo", "crédito").
 * @returns {AccountTagColors} The color pair for that tag.
 */
export const getAccountTagColors = (tag?: string): AccountTagColors =>
  (tag && ACCOUNT_TAG_COLORS[tag]) || DEFAULT_ACCOUNT_TAG_COLORS;