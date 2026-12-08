import { useCallback, useState } from 'react';
import { api } from '../../../api/axios';
import { useClear } from '../../../hooks/useClear';

export interface WhatsAppLinkStatus {
  linked: boolean;
  phoneNumber: string | null;
  displayName: string | null;
  linkedAt: string | null;
  botPhoneDisplay: string | null;
  configured: boolean;
}

export interface WhatsAppLinkCodeData {
  code: string;
  expiresAt: string;
  waLink: string | null;
  botPhoneDisplay: string | null;
}

export const useWhatsAppLink = () => {
  const [status, setStatus] = useState<WhatsAppLinkStatus | null>(null);
  const [linkCode, setLinkCode] = useState<WhatsAppLinkCodeData | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);
  const clearSuccess = useCallback(() => setSuccess(null), []);
  const resetCode = useCallback(() => setLinkCode(null), []);

  useClear({ message: error, clearMessage: clearError, time: 5000 });
  useClear({ message: success, clearMessage: clearSuccess, time: 4000 });

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get('/whatsapp/link/status');
      const data: WhatsAppLinkStatus = response.data?.data ?? response.data;
      setStatus(data);
      if (data.linked) {
        setLinkCode(null);
      }
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          'No se pudo consultar el estado de vinculación de WhatsApp'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const generateCode = useCallback(async () => {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await api.post('/whatsapp/link/code');
      const data: WhatsAppLinkCodeData = response.data?.data ?? response.data;
      setLinkCode(data);
      setSuccess('Código generado. Envialo al bot dentro de los próximos 10 minutos.');
    } catch (err: any) {
      setError(
        err.response?.data?.message || 'No se pudo generar el código de vinculación'
      );
    } finally {
      setActionLoading(false);
    }
  }, []);

  const unlink = useCallback(async () => {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.delete('/whatsapp/link');
      setLinkCode(null);
      setSuccess('WhatsApp desvinculado correctamente.');
      await fetchStatus();
    } catch (err: any) {
      setError(
        err.response?.data?.message || 'No se pudo desvincular tu WhatsApp'
      );
    } finally {
      setActionLoading(false);
    }
  }, [fetchStatus]);

  return {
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
  };
};
