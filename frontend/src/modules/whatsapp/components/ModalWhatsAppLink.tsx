import { useEffect, useState } from 'react';
import {
  BsArrowClockwise,
  BsCheckCircleFill,
  BsClipboard,
  BsClipboardCheck,
  BsInfoCircle,
  BsLink45Deg,
  BsWhatsapp,
} from 'react-icons/bs';
import { ModalPost } from '../../../components/layout/modal/ModalPost';
import { Loading, MessageError, MessageSuccess } from '../../../components/ui';
import { useWhatsAppLink } from '../hooks/useWhatsAppLink';
import './modalWhatsAppLink.css';

interface ModalWhatsAppLinkProps {
  id?: string;
}

export const ModalWhatsAppLink = ({
  id = 'whatsapp-link-modal',
}: ModalWhatsAppLinkProps) => {
  const {
    status,
    linkCode,
    loading,
    actionLoading,
    error,
    success,
    fetchStatus,
    generateCode,
    unlink,
    clearError,
    clearSuccess,
    resetCode,
  } = useWhatsAppLink();

  const [copied, setCopied] = useState(false);
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);

  useEffect(() => {
    const modalEl = document.getElementById(id);
    if (!modalEl) return;

    const handleShow = () => {
      fetchStatus();
    };
    modalEl.addEventListener('show.bs.modal', handleShow);
    return () => modalEl.removeEventListener('show.bs.modal', handleShow);
  }, [id, fetchStatus]);

  const handleCopyCommand = async () => {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(`VINCULAR ${linkCode.code}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure contexts
    }
  };

  const handleHidden = () => {
    setCopied(false);
    setConfirmingUnlink(false);
    resetCode();
    clearError();
    clearSuccess();
  };

  return (
    <ModalPost
      id={id}
      title="Vincular WhatsApp Bot"
      loading={actionLoading}
      clearError={clearError}
      clearSuccess={clearSuccess}
      onHidden={handleHidden}
      customFooter={
        <button
          type="button"
          className="btn btn-outline-secondary"
          data-bs-dismiss="modal"
          disabled={actionLoading}
        >
          Cerrar
        </button>
      }
    >
      <div className="wa-link-modal-body">
        <div className="wa-link-intro-card">
          <div className="wa-link-intro-icon">
            <BsWhatsapp size={22} />
          </div>
          <div className="wa-link-intro-text">
            <strong>Registrá movimientos por mensaje o audio</strong>
            <p>
              Enviá gastos, ingresos, transferencias, cuotas de tarjeta o pagos de
              deudas desde WhatsApp. La IA interpreta tu mensaje y siempre te pide
              confirmación antes de guardar.
            </p>
          </div>
        </div>

        {loading && !status ? (
          <div className="wa-link-loading">
            <Loading />
          </div>
        ) : status?.linked ? (
          <div className="wa-link-connected-card">
            <div className="wa-link-connected-header">
              <span className="wa-link-status-pill is-linked">
                <BsCheckCircleFill size={13} />
                Vinculado
              </span>
              <span className="wa-link-phone">+{status.phoneNumber}</span>
            </div>

            {status.displayName && (
              <p className="wa-link-meta">Perfil: {status.displayName}</p>
            )}

            {!confirmingUnlink ? (
              <button
                type="button"
                className="btn-wa-unlink"
                onClick={() => setConfirmingUnlink(true)}
                disabled={actionLoading}
              >
                Desvincular WhatsApp
              </button>
            ) : (
              <div className="wa-unlink-confirm-box">
                <span>¿Seguro que querés desvincular este número?</span>
                <div className="wa-unlink-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => setConfirmingUnlink(false)}
                    disabled={actionLoading}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await unlink();
                      setConfirmingUnlink(false);
                    }}
                    disabled={actionLoading}
                  >
                    {actionLoading ? 'Desvinculando...' : 'Confirmar desvinculación'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="wa-link-setup-card">
            {status && !status.configured && (
              <div className="wa-link-warning-note">
                <BsInfoCircle size={15} />
                <span>
                  El servidor aún no tiene cargadas las variables de Meta Cloud API /
                  Gemini. Igual podés generar el código cuando las tablas de Turso
                  estén listas.
                </span>
              </div>
            )}

            {!linkCode ? (
              <div className="wa-link-generate-box">
                <p className="wa-link-steps-hint">
                  Generá un código temporal de 6 dígitos (válido por 10 minutos) y
                  envialo al chat del bot para conectar tu cuenta de forma segura.
                </p>
                <button
                  type="button"
                  className="btn-wa-primary"
                  onClick={generateCode}
                  disabled={actionLoading}
                >
                  <BsLink45Deg size={18} />
                  {actionLoading
                    ? 'Generando código...'
                    : 'Generar código de vinculación'}
                </button>
              </div>
            ) : (
              <div className="wa-link-code-box">
                <span className="wa-link-code-label">
                  Enviá este mensaje al bot de WhatsApp:
                </span>
                <div className="wa-link-code-row">
                  <code className="wa-link-code-value">
                    VINCULAR {linkCode.code}
                  </code>
                  <button
                    type="button"
                    className="btn-wa-copy"
                    onClick={handleCopyCommand}
                    title="Copiar comando"
                  >
                    {copied ? (
                      <>
                        <BsClipboardCheck size={14} /> Copiado
                      </>
                    ) : (
                      <>
                        <BsClipboard size={14} /> Copiar
                      </>
                    )}
                  </button>
                </div>
                <span className="wa-link-code-expiry">
                  Código de un solo uso · vence en 10 minutos.
                </span>

                <div className="wa-link-code-actions">
                  {linkCode.waLink && (
                    <a
                      href={linkCode.waLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-wa-open-chat"
                    >
                      <BsWhatsapp size={15} />
                      Abrir en WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn-wa-secondary"
                    onClick={fetchStatus}
                    disabled={loading}
                  >
                    <BsArrowClockwise size={14} />
                    {loading ? 'Verificando...' : 'Ya lo envié, verificar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {success && <MessageSuccess message={success} />}
        {error && <MessageError message={error} />}
      </div>
    </ModalPost>
  );
};
