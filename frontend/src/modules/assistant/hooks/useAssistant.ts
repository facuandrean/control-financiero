import { useCallback, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { api } from '../../../api/axios';
import { useClear } from '../../../hooks/useClear';

export const ZYKAN_DATA_UPDATED_EVENT = 'zykan:data-updated';

export interface ProposedAssistantAction {
  id: string;
  tool:
    | 'create_transaction'
    | 'pay_credit_card_installment'
    | 'pay_debt_installment'
    | 'create_debt_or_charge'
    | 'record_debt_payment';
  summary: string;
  params: Record<string, unknown>;
  createEntityName?: string | null;
  dueDateResolved?: boolean;
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  transcript?: string | null;
  isAudio?: boolean;
  succeededItems?: string[];
  failedItems?: Array<{ summary: string; reason: string }>;
}

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el audio grabado'));
    reader.readAsDataURL(blob);
  });

const formatDuration = (secs: number): string => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const makeMsgId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const useAssistant = () => {
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [pendingActions, setPendingActions] = useState<ProposedAssistantAction[]>([]);
  const [canConfirm, setCanConfirm] = useState(false);
  const [isInterpreting, setIsInterpreting] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const confirmingRef = useRef(false);
  const interpretingRef = useRef(false);

  const clearError = useCallback(() => setError(null), []);
  useClear({ message: error, clearMessage: clearError, time: 6000 });

  const checkStatus = useCallback(async () => {
    try {
      const res = await api.get('/assistant/status');
      const data = res.data?.data ?? res.data;
      setConfigured(Boolean(data?.configured));
    } catch {
      // Leave status unknown; interpret endpoint will surface actionable error if needed
    }
  }, []);

  const buildHistoryPayload = useCallback(
    (currentMessages: AssistantChatMessage[]) =>
      currentMessages.slice(-8).map((m) => ({
        role: m.role,
        text: m.transcript ? `[Audio]: ${m.transcript}` : m.text,
      })),
    []
  );

  const sendInterpretRequest = useCallback(
    async (
      userMessage: AssistantChatMessage,
      payload: { text?: string; audioBase64?: string; audioMimeType?: string }
    ): Promise<boolean> => {
      if (interpretingRef.current || confirmingRef.current) return false;
      interpretingRef.current = true;
      setIsInterpreting(true);
      setError(null);

      const historySnapshot = buildHistoryPayload(messages);
      setMessages((prev) => [...prev, userMessage]);

      try {
        const response = await api.post('/assistant/interpret', {
          ...payload,
          currentDraft:
            pendingActions.length > 0 ? { actions: pendingActions } : null,
          history: historySnapshot,
        });

        const data = response.data?.data ?? response.data;
        const mode: 'ask_missing' | 'confirm_batch' | 'chat_reply' =
          data?.mode || 'chat_reply';
        const actions: ProposedAssistantAction[] = Array.isArray(data?.actions)
          ? data.actions
          : [];
        const transcript: string | null = data?.transcript ?? null;
        const replyText: string =
          data?.replyText ||
          (mode === 'confirm_batch'
            ? actions.length === 1
              ? 'Revisá esta operación y confirmá si está todo bien:'
              : `Revisá estas ${actions.length} operaciones y confirmá si están bien:`
            : 'Listo, ¿en qué más te ayudo?');

        if (mode === 'confirm_batch' && actions.length > 0) {
          setPendingActions(actions);
          setCanConfirm(true);
        } else if (mode === 'ask_missing') {
          setPendingActions(actions);
          setCanConfirm(false);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: makeMsgId(),
            role: 'assistant',
            text: replyText,
            transcript,
          },
        ]);
        return true;
      } catch (err: unknown) {
        // Remove the failed optimistic user message so consecutive user turns never pollute history
        setMessages((prev) => prev.filter((m) => m.id !== userMessage.id));
        const msg =
          (isAxiosError(err) ? err.response?.data?.message : undefined) ||
          'No se pudo procesar tu solicitud con el asistente IA';
        setError(msg);
        return false;
      } finally {
        interpretingRef.current = false;
        setIsInterpreting(false);
      }
    },
    [buildHistoryPayload, messages, pendingActions]
  );

  const sendText = useCallback(
    async (rawText: string): Promise<boolean> => {
      const trimmed = rawText.trim();
      if (!trimmed) return false;
      return sendInterpretRequest(
        {
          id: makeMsgId(),
          role: 'user',
          text: trimmed,
        },
        { text: trimmed }
      );
    },
    [sendInterpretRequest]
  );

  const sendAudio = useCallback(
    async (blob: Blob, mimeType: string, durationSec: number): Promise<boolean> => {
      try {
        const audioBase64 = await blobToBase64(blob);
        return await sendInterpretRequest(
          {
            id: makeMsgId(),
            role: 'user',
            text: `Audio (${formatDuration(durationSec)})`,
            isAudio: true,
          },
          { audioBase64, audioMimeType: mimeType }
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : undefined;
        setError(msg || 'No se pudo enviar el audio');
        return false;
      }
    },
    [sendInterpretRequest]
  );

  const confirmPending = useCallback(async () => {
    if (
      confirmingRef.current ||
      interpretingRef.current ||
      pendingActions.length === 0
    ) {
      return;
    }

    confirmingRef.current = true;
    setIsConfirming(true);
    setError(null);

    try {
      const response = await api.post('/assistant/confirm', {
        actions: pendingActions,
      });
      const data = response.data?.data ?? response.data;
      const succeeded: Array<{ summary: string }> = Array.isArray(data?.succeeded)
        ? data.succeeded
        : [];
      const failed: Array<{ action: ProposedAssistantAction; message: string }> =
        Array.isArray(data?.failed) ? data.failed : [];
      const remaining: ProposedAssistantAction[] = Array.isArray(
        data?.remainingActions
      )
        ? data.remainingActions
        : [];

      if (succeeded.length > 0) {
        window.dispatchEvent(new CustomEvent(ZYKAN_DATA_UPDATED_EVENT));
      }

      if (failed.length === 0) {
        setPendingActions([]);
        setCanConfirm(false);
        setMessages((prev) => [
          ...prev,
          {
            id: makeMsgId(),
            role: 'assistant',
            text:
              succeeded.length === 1
                ? '¡Listo! Operación registrada correctamente.'
                : `¡Listo! Se registraron ${succeeded.length} operaciones correctamente.`,
            succeededItems: succeeded.map((s) => s.summary),
          },
        ]);
      } else {
        setPendingActions(remaining);
        setCanConfirm(remaining.length > 0);
        setMessages((prev) => [
          ...prev,
          {
            id: makeMsgId(),
            role: 'assistant',
            text:
              succeeded.length > 0
                ? 'Se guardaron las operaciones válidas y dejé pendiente solo lo que falló para que puedas corregirlo:'
                : 'No se pudo guardar la operación. Decime cómo querés corregirla o cancelala:',
            succeededItems: succeeded.map((s) => s.summary),
            failedItems: failed.map((f) => ({
              summary: f.action.summary,
              reason: f.message,
            })),
          },
        ]);
      }
    } catch (err: unknown) {
      setError(
        (isAxiosError(err) ? err.response?.data?.message : undefined) ||
          'Error al confirmar las operaciones'
      );
    } finally {
      confirmingRef.current = false;
      setIsConfirming(false);
    }
  }, [pendingActions]);

  const cancelPending = useCallback(() => {
    if (confirmingRef.current || interpretingRef.current) return;
    setPendingActions([]);
    setCanConfirm(false);
    setMessages((prev) => [
      ...prev,
      {
        id: makeMsgId(),
        role: 'assistant',
        text: 'Operación cancelada. No se guardó ningún registro.',
      },
    ]);
  }, []);

  const resetChat = useCallback(() => {
    if (confirmingRef.current || interpretingRef.current) return;
    setMessages([]);
    setPendingActions([]);
    setCanConfirm(false);
    setError(null);
  }, []);

  return {
    messages,
    pendingActions,
    canConfirm,
    isInterpreting,
    isConfirming,
    configured,
    error,
    checkStatus,
    sendText,
    sendAudio,
    confirmPending,
    cancelPending,
    resetChat,
    clearError,
  };
};
