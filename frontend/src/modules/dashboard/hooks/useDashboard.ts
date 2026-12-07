import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../api/axios';
import type { DashboardSummary } from '../../../types/dashboard.types';

export const useDashboard = () => {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const fetchSummary = useCallback(
    async (month?: string | number, year?: string | number) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const requestId = ++requestSeqRef.current;

      setLoading(true);
      setError(null);
      try {
        const params: Record<string, string | number> = {};
        if (month !== undefined) params.month = month;
        if (year !== undefined) params.year = year;

        const response = await api.get('/dashboard/summary', {
          params,
          signal: controller.signal,
        });
        if (requestId !== requestSeqRef.current) return;

        const data: DashboardSummary = response.data?.data || response.data;
        setSummary(data);
      } catch (err: any) {
        if (
          controller.signal.aborted ||
          err?.code === 'ERR_CANCELED' ||
          err?.name === 'CanceledError'
        ) {
          return;
        }
        if (requestId !== requestSeqRef.current) return;
        setError(
          err.response?.data?.message || 'Error al cargar el resumen financiero'
        );
      } finally {
        if (requestId === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  return {
    summary,
    loading,
    error,
    clearError,
    fetchSummary,
  };
};
