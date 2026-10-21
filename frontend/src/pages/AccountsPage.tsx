import { BodyContent, BodyHeader, SelectionMenu } from '../components/layout';
import { BsInfoCircle } from 'react-icons/bs';
import { MainLayout } from '../components/layout/mainLayout/MainLayout';
import { ModalPost } from '../components/layout/modal/ModalPost';
import { ModalConfirm } from '../components/layout/modal/ModalConfirm';
import { useIsMobile } from '../hooks';
import { AccountDetails, AccountForm, AccountListItem } from '../modules/accounts';
import { useAuthStore } from '../store';
import { closeModal, openModal } from '../utils/modal.utils';
import { useAccounts } from '../modules/accounts/hooks/useAccounts';
import { useEffect, useMemo, useRef, useState } from 'react';

import "./accountsPage.css"

interface AccountsPageProps {
  section: string;
}

/**
 * AccountsPage Component
 * 
 * Main page for the Accounts section. Displays a master-detail layout where the user can 
 * view their list of accounts on the left, filter them, search them, and see detailed 
 * information on the right. Also allows opening a modal to create new accounts.
 * 
 * @param {AccountsPageProps} props - Component properties containing the active section name.
 * @returns {JSX.Element} The rendered Accounts page.
 */
export const AccountsPage = ({ section }: AccountsPageProps) => {
  const user = useAuthStore((state) => state.user);
  const isMobile = useIsMobile();

  const {
    accounts,
    fetchAccounts,
    createAccount,
    updateAccount,
    deactivateAccount,
    reactivateAccount,
    loading,
    error,
    clearError,
    success,
    clearSuccess
  } = useAccounts();



  const [selectedAccountID, setSelectedAccountID] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<'Active' | 'Inactive'>('Active');
  // Se activa solo tras dar de baja / reactivar con éxito para mover la selección
  const [shouldReselectAccount, setShouldReselectAccount] = useState(false);
  const hasAutoSelectedRef = useRef(false);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  /**
   * Filter and search the accounts list based on the active/inactive status 
   * and the search term entered by the user. Sorted alphabetically by name.
   */
  const filteredAccounts = useMemo(
    () =>
      accounts
        .filter(acc => {
          const nameMatches = (acc.name?.toLowerCase() || '').includes(searchTerm.toLowerCase());
          const bankMatches = (acc.bank?.toLowerCase() || '').includes(searchTerm.toLowerCase());
          const matchesSearch = nameMatches || bankMatches;
          const matchesStatus = acc.status === filterStatus;
          return matchesSearch && matchesStatus;
        })
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' })),
    [accounts, searchTerm, filterStatus]
  );

  // Autoseleccionar la primer cuenta (del listado visible y ordenado) solo en la carga inicial
  useEffect(() => {
    if (hasAutoSelectedRef.current || filteredAccounts.length === 0) return;
    hasAutoSelectedRef.current = true;
    setSelectedAccountID((prev) => prev ?? filteredAccounts[0].id);
  }, [filteredAccounts]);

  // Tras confirmar una baja/reactivación, seleccionar la primer cuenta disponible del estado actual
  useEffect(() => {
    if (!shouldReselectAccount) return;
    setSelectedAccountID(filteredAccounts[0]?.id ?? null);
    setShouldReselectAccount(false);
  }, [shouldReselectAccount, filteredAccounts]);

  const [isSuccessClosing, setIsSuccessClosing] = useState(false);

  /**
   * Maps an account type string to its corresponding tag.
   */
  const getTag = (accountType: string) => {
    switch (accountType) {
      case "Efectivo": return "efectivo";
      case "Billetera virtual": return "billetera";
      case "Caja de ahorro": return "ahorro";
      case "Cuenta corriente": return "corriente";
      case "Tarjeta de Crédito": return "crédito";
      default: return "billetera"; // Fallback por defecto
    }
  };

  /**
   * Handles the submission of the account creation form.
   * @param {any} formData - The data submitted from the account form.
   */
  const handleSubmitAccount = async (formData: any) => {
    // Asignar el tag correspondiente según el tipo elegido
    const finalData = { ...formData, tag: getTag(formData.type) };

    const isOk = await createAccount(finalData);
    if (isOk) {
      setIsSuccessClosing(true);
      setTimeout(() => {
        closeModal({ idModal: 'account-modal' });
        setIsSuccessClosing(false);
      }, 1000);
    }
  };

  /**
   * Handles the submission of the account update form.
   * @param {any} formData - The data submitted from the account form.
   */
  const handleUpdateAccount = async (formData: any) => {
    if (!selectedAccountID) return;
    const finalData = { ...formData, tag: getTag(formData.type) };

    const isOk = await updateAccount(selectedAccountID, finalData);
    if (isOk) {
      setIsSuccessClosing(true);
      setTimeout(() => {
        closeModal({ idModal: 'account-update-modal' });
        setIsSuccessClosing(false);
      }, 1000);
    }
  };

  const selectedAccount = accounts.find((acc) => acc.id === selectedAccountID);

  return (
    <MainLayout
      section={section}
      username={user?.name || 'hola'}
      email={user?.email || ''}
    >
      <BodyHeader
        title="Cuentas"
        description="Gestiona las distintas cuentas que vas a utilizar para asignar en tus transacciones."
        isMobile={isMobile}
        button={{
          label: 'Nueva cuenta',
          labelLoading: 'Agregando cuenta...',
          className: 'btn-add-account',
          onClick: () => {
            clearError();
            clearSuccess();
            openModal({ idModal: 'account-modal' });
          },
          visible: true,
        }}
      />

      <BodyContent className="accounts-body-content">
        <div className="master-detail-container">
          <div className="master-list-container">
            <div className="master-list-controls">
              <input
                type="text"
                placeholder="Buscar cuenta..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="account-search-input"
              />
              <select
                className="account-filter-select"
                value={filterStatus}
                onChange={(e) => {
                  const nextStatus = e.target.value as 'Active' | 'Inactive';
                  setFilterStatus(nextStatus);
                  const nextList = accounts
                    .filter((a) => a.status === nextStatus)
                    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' }));
                  setSelectedAccountID(nextList[0]?.id ?? null);
                }}
              >
                <option value="Active">Activas</option>
                <option value="Inactive">Inactivas</option>
              </select>
            </div>
            {accounts.length === 0 && !loading ? (
              <div className="empty-accounts-message">
                <p>No tenés cuentas creadas.</p>
                <button className="link-btn" onClick={() => openModal({ idModal: 'account-modal' })}>
                  Crear una nueva cuenta
                </button>
              </div>
            ) : (
              <SelectionMenu
                className="master-list"
                items={filteredAccounts}
                isLoading={loading}
                emptyMessage="No se encontraron cuentas."
                keyExtractor={(acc) => acc.id!} // El ! es por si el id es opcional en la carga
                renderItem={(acc) => (
                  <AccountListItem
                    account={acc}
                    isSelected={acc.id === selectedAccountID}
                    onClick={() => setSelectedAccountID(acc.id!)}
                  />
                )}
              />
            )}
          </div>

          {/* COLUMNA DERECHA: Detalles */}
          <div className="detail-panel">
            {selectedAccount ? (
              <AccountDetails
                account={selectedAccount}
                onDeactivate={() => {
                  clearError();
                  clearSuccess();
                  openModal({ idModal: 'confirm-deactivate-modal' });
                }}
                onReactivate={() => {
                  clearError();
                  clearSuccess();
                  openModal({ idModal: 'confirm-reactivate-modal' });
                }}
                onEdit={() => {
                  clearError();
                  clearSuccess();
                  openModal({ idModal: 'account-update-modal' });
                }}
              />
            ) : (
              <div className="empty-detail">
                <p>Seleccioná una cuenta para ver sus detalles</p>
              </div>
            )}
          </div>

        </div>
      </BodyContent>

      {/* MODAL CREAR CUENTA */}
      <ModalPost
        title="Nueva Cuenta"
        id="account-modal"
        formId="account-form"
        loading={loading || isSuccessClosing}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearError();
          clearSuccess();
        }}
      >
        <AccountForm
          onSubmit={handleSubmitAccount}
          loading={loading}
          errorMessage={error}
          successMessage={success}
          clearError={clearError}
          clearSuccess={clearSuccess}
          defaultValues={{
            bank: '',
            name: '',
            type: '',
            amount: 0,
            description: '',
            lastDigits: undefined,
            creditLimit: undefined,
            closingDay: undefined,
            dueDate: undefined
          }}
          modalId="account-modal"
          formId="account-form"
        />
      </ModalPost>

      {/* MODAL ACTUALIZAR CUENTA */}
      <ModalPost
        title="Editar Cuenta"
        id="account-update-modal"
        formId="account-update-form"
        loading={loading || isSuccessClosing}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearError();
          clearSuccess();
        }}
        buttonSubmit={{
          label: "Actualizar",
          labelLoading: "Actualizando...",
          className: "btn-submit-post",
          disabled: false,
          onClick: () => { },
        }}
      >
        {selectedAccount && (
          <AccountForm
            key={selectedAccount.id} // Re-monta si cambia la cuenta para actualizar defaultValues
            onSubmit={handleUpdateAccount}
            loading={loading}
            errorMessage={error}
            successMessage={success}
            clearError={clearError}
            clearSuccess={clearSuccess}
            isEditing={true}
            defaultValues={{
              bank: selectedAccount.bank,
              name: selectedAccount.name,
              type: selectedAccount.type,
              amount: selectedAccount.amount ?? 0,
              description: selectedAccount.description || '',
              lastDigits: selectedAccount.lastDigits || '',
              creditLimit: selectedAccount.creditLimit || '',
              closingDay: selectedAccount.closingDay || '',
              dueDate: selectedAccount.dueDate || ''
            }}
            modalId="account-update-modal"
            formId="account-update-form"
          />
        )}
      </ModalPost>

      {/* MODALES DE CONFIRMACIÓN */}
      <ModalConfirm
        id="confirm-deactivate-modal"
        title="Dar de baja cuenta"
        loading={loading || isSuccessClosing}
        isProcessing={loading}
        errorMessage={error}
        successMessage={success}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearError();
          clearSuccess();
        }}
        buttonLabel="Dar de baja"
        buttonLabelLoading="Procesando..."
        confirmButtonClass="btn btn-danger"
        onConfirm={async () => {
          if (!selectedAccount?.id) return;
          const ok = await deactivateAccount(selectedAccount.id);
          if (ok) {
            setIsSuccessClosing(true);
            setTimeout(() => {
              closeModal({ idModal: 'confirm-deactivate-modal' });
              setIsSuccessClosing(false);
              setShouldReselectAccount(true);
            }, 1000);
          }
        }}
      >
        {selectedAccount && (
          <>
            <p>¿Estás seguro de que querés dar de baja la cuenta <strong>{selectedAccount.name}</strong>?</p>
            <p className="text-muted mb-0 mt-1" style={{ fontSize: '0.9rem' }}>
              <BsInfoCircle size={14} /> No podrás usarla en nuevas transacciones, pero mantendrá su historial.
            </p>
          </>
        )}
      </ModalConfirm>

      <ModalConfirm
        id="confirm-reactivate-modal"
        title="Reactivar cuenta"
        loading={loading || isSuccessClosing}
        isProcessing={loading}
        errorMessage={error}
        successMessage={success}
        clearError={clearError}
        clearSuccess={clearSuccess}
        onHidden={() => {
          clearError();
          clearSuccess();
        }}
        buttonLabel="Reactivar"
        buttonLabelLoading="Procesando..."
        confirmButtonClass="btn btn-success"
        onConfirm={async () => {
          if (!selectedAccount?.id) return;
          const ok = await reactivateAccount(selectedAccount.id);
          if (ok) {
            setIsSuccessClosing(true);
            setTimeout(() => {
              closeModal({ idModal: 'confirm-reactivate-modal' });
              setIsSuccessClosing(false);
              setShouldReselectAccount(true);
            }, 1000);
          }
        }}
      >
        {selectedAccount && (
          <p>¿Querés volver a activar la cuenta <strong>{selectedAccount.name}</strong> para usarla nuevamente en tus transacciones?</p>
        )}
      </ModalConfirm>
    </MainLayout>
  );
};