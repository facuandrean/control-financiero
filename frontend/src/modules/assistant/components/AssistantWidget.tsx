import { useEffect, useRef, useState } from 'react';
import {
  BsArrowCounterclockwise,
  BsCheck2Circle,
  BsExclamationTriangle,
  BsInfoCircle,
  BsMicFill,
  BsSendFill,
  BsStars,
  BsTrash,
  BsX,
} from 'react-icons/bs';
import { MessageError } from '../../../components/ui';
import { useAssistant } from '../hooks/useAssistant';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import './assistantWidget.css';

const EXAMPLE_PROMPTS = [
  'Gasté 15000 en el súper con efectivo',
  'Compré ropa de 60000 en 3 cuotas con tarjeta',
  'Le presté 20000 a Tomi',
];

const formatTimer = (secs: number): string => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const AssistantWidget = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const hasCheckedStatusRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const {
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
  } = useAssistant();

  const {
    isSupported: isVoiceSupported,
    isRecording,
    durationSec,
    recorderError,
    startRecording,
    stopAndGetAudio,
    cancelRecording,
  } = useVoiceRecorder();

  useEffect(() => {
    if (isOpen && !hasCheckedStatusRef.current) {
      hasCheckedStatusRef.current = true;
      checkStatus();
    }
  }, [isOpen, checkStatus]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages, pendingActions, isInterpreting, isConfirming]);

  const isBusy = isInterpreting || isConfirming;

  const handleSubmitText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || isRecording || !inputText.trim()) return;
    const textToSend = inputText;
    setInputText('');
    const ok = await sendText(textToSend);
    if (!ok) {
      setInputText((prev) => prev || textToSend);
    }
  };

  const handleSendRecordedAudio = async () => {
    if (isBusy) return;
    const recorded = await stopAndGetAudio();
    if (recorded) {
      await sendAudio(recorded.blob, recorded.mimeType, recorded.durationSec);
    }
  };

  const handleToggleOpen = () => {
    if (isOpen && isRecording) {
      cancelRecording();
    }
    setIsOpen((prev) => !prev);
  };

  const newEntitiesToCreate = Array.from(
    new Set(
      pendingActions
        .map((a) => a.createEntityName?.trim())
        .filter((name): name is string => Boolean(name))
    )
  );

  return (
    <>
      {isOpen && (
        <section
          className="assistant-drawer"
          aria-label="Asistente IA de Control Financiero"
        >
          <header className="assistant-drawer-header">
            <div className="assistant-header-left">
              <span className="assistant-header-avatar">
                <BsStars size={16} />
              </span>
              <div className="assistant-header-titles">
                <strong>Asistente IA</strong>
                <span>Texto y notas de voz</span>
              </div>
            </div>
            <div className="assistant-header-actions">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="assistant-icon-btn"
                  onClick={resetChat}
                  disabled={isBusy || isRecording}
                  title="Limpiar conversación"
                  aria-label="Limpiar conversación"
                >
                  <BsArrowCounterclockwise size={15} />
                </button>
              )}
              <button
                type="button"
                className="assistant-icon-btn"
                onClick={handleToggleOpen}
                title="Cerrar asistente"
                aria-label="Cerrar asistente"
              >
                <BsX size={20} />
              </button>
            </div>
          </header>

          {configured === false && (
            <div className="assistant-config-warning">
              <BsInfoCircle size={14} />
              <span>
                Falta configurar <code>GEMINI_API_KEY</code> en el servidor para activar las respuestas.
              </span>
            </div>
          )}

          <div className="assistant-messages-body">
            {messages.length === 0 ? (
              <div className="assistant-welcome">
                <p className="assistant-welcome-title">
                  Decime o escribime qué querés registrar
                </p>
                <p className="assistant-welcome-sub">
                  Puedo cargar ingresos, egresos, transferencias, compras en cuotas con tarjeta y cargos o pagos de deudas. Siempre te pido confirmación antes de guardar.
                </p>
                <div className="assistant-example-chips">
                  {EXAMPLE_PROMPTS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      className="assistant-chip"
                      onClick={() => setInputText(example)}
                      disabled={isBusy || isRecording}
                    >
                      &ldquo;{example}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`assistant-msg-row ${msg.role === 'user' ? 'is-user' : 'is-bot'}`}
                >
                  <div className={`assistant-bubble ${msg.role === 'user' ? 'is-user' : 'is-bot'}`}>
                    {msg.isAudio && (
                      <span className="assistant-audio-tag">
                        <BsMicFill size={12} /> {msg.text}
                      </span>
                    )}

                    {msg.transcript && (
                      <div className="assistant-transcript">
                        <BsMicFill size={11} />
                        <span>Escuché: &ldquo;{msg.transcript}&rdquo;</span>
                      </div>
                    )}

                    {!msg.isAudio && (
                      <p className="assistant-bubble-text">{msg.text}</p>
                    )}

                    {msg.succeededItems && msg.succeededItems.length > 0 && (
                      <ul className="assistant-result-list is-success">
                        {msg.succeededItems.map((item, idx) => (
                          <li key={idx}>
                            <BsCheck2Circle size={13} />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {msg.failedItems && msg.failedItems.length > 0 && (
                      <ul className="assistant-result-list is-error">
                        {msg.failedItems.map((item, idx) => (
                          <li key={idx}>
                            <BsExclamationTriangle size={13} />
                            <span>
                              <strong>{item.summary}</strong> — {item.reason}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ))
            )}

            {isInterpreting && (
              <div className="assistant-msg-row is-bot">
                <div className="assistant-bubble is-bot assistant-thinking">
                  <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                  <span>Interpretando tu mensaje...</span>
                </div>
              </div>
            )}

            {canConfirm && pendingActions.length > 0 && !isInterpreting && (
              <div className="assistant-confirm-card">
                <div className="assistant-confirm-title">
                  {pendingActions.length === 1
                    ? 'Confirmar operación'
                    : `Confirmar ${pendingActions.length} operaciones`}
                </div>
                <ol className="assistant-confirm-list">
                  {pendingActions.map((act) => (
                    <li key={act.id}>{act.summary}</li>
                  ))}
                </ol>

                {newEntitiesToCreate.length > 0 && (
                  <div className="assistant-new-entities">
                    {newEntitiesToCreate.map((name) => (
                      <span key={name} className="assistant-new-entity-pill">
                        Se creará la entidad nueva: <strong>{name}</strong>
                      </span>
                    ))}
                  </div>
                )}

                <p className="assistant-confirm-hint">
                  Podés confirmar o enviarme otro mensaje/audio para corregir antes de guardar.
                </p>

                <div className="assistant-confirm-actions">
                  <button
                    type="button"
                    className="btn-assistant-cancel"
                    onClick={cancelPending}
                    disabled={isBusy}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn-assistant-confirm"
                    onClick={confirmPending}
                    disabled={isBusy}
                  >
                    {isConfirming ? (
                      <>
                        <span
                          className="spinner-border spinner-border-sm"
                          role="status"
                          aria-hidden="true"
                        />
                        Guardando...
                      </>
                    ) : (
                      'Confirmar'
                    )}
                  </button>
                </div>
              </div>
            )}

            {(error || recorderError) && (
              <MessageError message={error || recorderError} />
            )}

            <div ref={messagesEndRef} />
          </div>

          <footer className="assistant-composer">
            {isRecording ? (
              <div className="assistant-recording-bar">
                <div className="assistant-recording-status">
                  <span className="assistant-rec-dot" />
                  <span>Grabando {formatTimer(durationSec)}</span>
                </div>
                <div className="assistant-recording-actions">
                  <button
                    type="button"
                    className="assistant-rec-cancel"
                    onClick={cancelRecording}
                    title="Descartar audio"
                    aria-label="Descartar audio"
                  >
                    <BsTrash size={15} />
                  </button>
                  <button
                    type="button"
                    className="assistant-send-btn"
                    onClick={handleSendRecordedAudio}
                    disabled={isBusy}
                    title="Enviar audio"
                    aria-label="Enviar audio"
                  >
                    <BsSendFill size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <form className="assistant-input-form" onSubmit={handleSubmitText}>
                <input
                  type="text"
                  className="assistant-text-input"
                  placeholder="Escribí un movimiento o grabá un audio..."
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={isBusy}
                  maxLength={1000}
                />
                {isVoiceSupported && (
                  <button
                    type="button"
                    className="assistant-mic-btn"
                    onClick={startRecording}
                    disabled={isBusy}
                    title="Grabar nota de voz"
                    aria-label="Grabar nota de voz"
                  >
                    <BsMicFill size={15} />
                  </button>
                )}
                <button
                  type="submit"
                  className="assistant-send-btn"
                  disabled={isBusy || !inputText.trim()}
                  title="Enviar mensaje"
                  aria-label="Enviar mensaje"
                >
                  <BsSendFill size={14} />
                </button>
              </form>
            )}
          </footer>
        </section>
      )}

      <button
        type="button"
        className={`assistant-fab ${isOpen ? 'is-open' : ''}`}
        onClick={handleToggleOpen}
        aria-label={isOpen ? 'Cerrar Asistente IA' : 'Abrir Asistente IA'}
        title="Asistente IA (texto y voz)"
      >
        {isOpen ? <BsX size={24} /> : <BsStars size={20} />}
        {!isOpen && <span className="assistant-fab-label">Asistente</span>}
      </button>
    </>
  );
};
