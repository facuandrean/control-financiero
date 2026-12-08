import { NavLink } from 'react-router-dom';
import { AiOutlineHome } from 'react-icons/ai';
import { FaUser } from 'react-icons/fa';
import { LuArrowRightLeft, LuBuilding2, LuCreditCard, LuLogOut } from 'react-icons/lu';
import { TbReportMoney } from "react-icons/tb";
import { FiTag } from 'react-icons/fi';
import { BsWhatsapp } from 'react-icons/bs';

import './sidebar.css';
import { Button } from '../../ui';
import { useLogout } from '../../../hooks';
import { openModal } from '../../../utils/modal.utils';

interface SidebarProps {
  isOpen: boolean;
  username: string;
  email: string;
}

export const Sidebar = ({ isOpen, username, email }: SidebarProps) => {
  const { handleLogout, loading } = useLogout();

  return (
    <aside className={`sidebar ${isOpen ? 'sidebar--open' : 'sidebar--closed'}`}>
      <div className="sidebar-user">
        <div className="sidebar-user__top">
          <div className="sidebar-user__icon">
            <FaUser size={20} />
          </div>
          <div className="sidebar-user__info">
            <p className="sidebar-user__name">{username}</p>
            <p className="sidebar-user__email">{email}</p>
          </div>
        </div>
        <button
          type="button"
          className="sidebar-whatsapp-btn"
          onClick={() => openModal({ idModal: 'whatsapp-link-modal' })}
        >
          <BsWhatsapp size={14} />
          <span>Vincular WhatsApp</span>
        </button>
      </div>
      <nav className="sidebar-nav">
        <NavLink to="/" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <AiOutlineHome size={20} className="sidebar-nav__icon" />
          <span className="sidebar-nav__text">Inicio</span>
        </NavLink>

        <NavLink to="/transactions" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <LuArrowRightLeft size={20} className="sidebar-nav__icon" />
          <span className="sidebar-nav__text">Transacciones</span>
        </NavLink>

        <NavLink to="/debts" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <TbReportMoney size={20} className="sidebar-nav__icon" />
          <span className="sidebar-nav__text">Deudas y Cobros</span>
        </NavLink>

        <NavLink to="/entities" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <LuBuilding2 size={20} className="sidebar-nav__icon" />

          <span className="sidebar-nav__text">Entidades</span>
        </NavLink>

        <NavLink to="/categories" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <FiTag size={20} className="sidebar-nav__icon" />
          <span className="sidebar-nav__text">Categorías</span>
        </NavLink>

        <NavLink to="/accounts" className={({ isActive }) => isActive ? 'sidebar-nav__item active' : 'sidebar-nav__item'}>
          <LuCreditCard size={20} className="sidebar-nav__icon" />
          <span className="sidebar-nav__text">Cuentas</span>
        </NavLink>
      </nav>
      <div className="sidebar-footer">
        <Button className="sidebar-footer__button" onClick={handleLogout} disabled={loading}>
          <LuLogOut size={20} className="sidebar-nav__icon" />
          <span className="sidebar-footer__text">{loading ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
        </Button>
      </div>
    </aside>
  );
};