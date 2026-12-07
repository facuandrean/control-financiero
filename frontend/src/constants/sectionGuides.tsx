import React from 'react';
import {
  BsWallet2,
  BsCalendarEvent,
  BsArchive,
  BsTags,
  BsArrowLeftRight,
  BsPencil,
  BsBuilding,
  BsPersonCheck,
  BsSearch,
  BsCashCoin,
  BsReceiptCutoff,
  BsJournalText,
  BsCheckCircle,
  BsCalendarCheck,
} from 'react-icons/bs';

export interface SectionGuide {
  modalId: string;
  modalTitle: string;
  content: React.ReactNode;
}

const cardStyle: React.CSSProperties = {
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '0.75rem',
  padding: '0.875rem 1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.35rem',
  marginBottom: '0.75rem',
};

const cardTitleStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.45rem',
  fontSize: '0.925rem',
  fontWeight: 700,
  color: '#1e293b',
  margin: 0,
};

const textStyle: React.CSSProperties = {
  fontSize: '0.85rem',
  color: '#475569',
  lineHeight: 1.45,
  margin: 0,
};

export const SECTION_GUIDES: Record<string, SectionGuide> = {
  Cuentas: {
    modalId: 'guide-modal-cuentas',
    modalTitle: 'Guía de Uso: Cuentas y Tarjetas',
    content: (
      <div className="d-flex flex-column">
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsWallet2 color="#7a96b4" size={16} />
            <span>Cuentas de Activo vs. Tarjetas de Crédito</span>
          </div>
          <p style={textStyle}>
            En <strong>Efectivo</strong>, <strong>Billetera Virtual</strong>,{' '}
            <strong>Caja de Ahorro</strong> y <strong>Cuenta Corriente</strong> el
            saldo es tu dinero disponible (y podés ajustarlo manualmente si lo
            necesitás). En <strong>Tarjetas de Crédito</strong>, el saldo
            comienza en $0 y representa únicamente la{' '}
            <strong>deuda acumulada actual</strong> generada por tus compras
            pendientes de pago.
          </p>
        </div>

        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsCalendarEvent color="#7a96b4" size={16} />
            <span>Cierre y Vencimiento de Tarjetas</span>
          </div>
          <p style={textStyle}>
            Configurar el día de cierre y vencimiento de tus tarjetas permite que
            la aplicación calcule automáticamente en qué mes vence la 1° cuota
            (este mes, el siguiente o en 2 meses) y te muestre los vencimientos
            agrupados en el Inicio.
          </p>
        </div>

        <div style={{ ...cardStyle, marginBottom: '0' }}>
          <div style={cardTitleStyle}>
            <BsArchive color="#7a96b4" size={16} />
            <span>Baja y Reactivación</span>
          </div>
          <p style={textStyle}>
            Para proteger tu historial contable, las cuentas no se eliminan
            físicamente: podés darlas de baja (dejan de aparecer al crear
            transacciones) y reactivarlas cuando quieras cambiando el filtro de
            la vista a &quot;Inactivas&quot;.
          </p>
        </div>
      </div>
    ),
  },

  Categorías: {
    modalId: 'guide-modal-categorias',
    modalTitle: 'Guía de Uso: Categorías',
    content: (
      <div className="d-flex flex-column">
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsTags color="#7a96b4" size={16} />
            <span>¿Para qué sirven las Categorías?</span>
          </div>
          <p style={textStyle}>
            Clasifican tus Ingresos y Egresos para alimentar las estadísticas y el
            gráfico de <strong>Gastos por Categoría</strong> en la pantalla de
            Inicio, permitiéndote identificar en qué rubros se concentra tu
            dinero cada mes.
          </p>
        </div>

        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsArrowLeftRight color="#7a96b4" size={16} />
            <span>Transferencias sin Categoría</span>
          </div>
          <p style={textStyle}>
            Las transferencias entre tus propias cuentas no llevan categoría
            porque solo mueven dinero de una cuenta a otra sin representar un
            gasto ni un ingreso nuevo para tu economía.
          </p>
        </div>

        <div style={{ ...cardStyle, marginBottom: '0' }}>
          <div style={cardTitleStyle}>
            <BsPencil color="#7a96b4" size={16} />
            <span>Edición Rápida de Categoría</span>
          </div>
          <p style={textStyle}>
            Si registraste un gasto rápido con una categoría provisoria o sin
            categoría, podés cambiarla en cualquier momento entrando al detalle de
            la transacción y tocando el ícono de edición junto a la
            categoría. En compras en cuotas, el cambio se aplica a todas las
            cuotas de esa compra.
          </p>
        </div>
      </div>
    ),
  },

  Entidades: {
    modalId: 'guide-modal-entidades',
    modalTitle: 'Guía de Uso: Entidades y Comercios',
    content: (
      <div className="d-flex flex-column">
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsBuilding color="#7a96b4" size={16} />
            <span>¿Qué son las Entidades?</span>
          </div>
          <p style={textStyle}>
            Personas, comercios, bancos o empresas con las que realizás
            operaciones (por ejemplo, <em>Supermercado</em>, <em>Tomi</em>,{' '}
            <em>Naranja X</em>, <em>Alquiler</em>).
          </p>
        </div>

        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsPersonCheck color="#7a96b4" size={16} />
            <span>Uso Obligatorio en Deudas y Cobros</span>
          </div>
          <p style={textStyle}>
            Antes de crear una libreta de deuda o cobro con una persona, debés
            registrarla aquí como Entidad activa para que el sistema pueda
            vincular los registros.
          </p>
        </div>

        <div style={{ ...cardStyle, marginBottom: '0' }}>
          <div style={cardTitleStyle}>
            <BsSearch color="#7a96b4" size={16} />
            <span>Uso Opcional en Transacciones</span>
          </div>
          <p style={textStyle}>
            Asociar una entidad a tus compras o cobros te permite filtrar
            rápidamente cuánto gastaste o cobraste de esa entidad desde el
            buscador de Transacciones.
          </p>
        </div>
      </div>
    ),
  },

  Transacciones: {
    modalId: 'guide-modal-transacciones',
    modalTitle: 'Guía de Uso: Transacciones y Cuotas',
    content: (
      <div className="d-flex flex-column">
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsCashCoin color="#7a96b4" size={16} />
            <span>Tipos de Movimiento y su Impacto</span>
          </div>
          <ul style={{ ...textStyle, paddingLeft: '1.2rem', marginTop: '0.25rem' }}>
            <li>
              <strong>Ingreso:</strong> Suma dinero a la cuenta seleccionada.
            </li>
            <li>
              <strong>Egreso (efectivo, banco o billetera):</strong> Resta
              dinero de tu cuenta inmediatamente validando saldo disponible.
            </li>
            <li>
              <strong>Compra con Tarjeta de Crédito (1 pago o cuotas):</strong>{' '}
              Suma el monto total a la deuda de la tarjeta y genera los pagos
              mensuales pendientes en su mes de vencimiento. Al pagar cada cuota
              (desde el Inicio o desde el detalle en Transacciones), se
              descuenta el dinero de tu cuenta bancaria, billetera o efectivo y
              se libera el saldo de la tarjeta sin duplicar el gasto.
            </li>
            <li>
              <strong>Transferencia:</strong> Pasa saldo de una cuenta origen a
              una cuenta destino sin alterar tus métricas de ingresos/egresos del
              mes.
            </li>
          </ul>
        </div>

        <div style={{ ...cardStyle, marginBottom: '0' }}>
          <div style={cardTitleStyle}>
            <BsJournalText color="#7a96b4" size={16} />
            <span>Gestión desde el Detalle</span>
          </div>
          <p style={textStyle}>
            Tocando cualquier fila podés ver la fecha y hora exacta de registro,{' '}
            <strong>cambiar su categoría</strong> en tiempo real,{' '}
            <strong>pagar una cuota pendiente</strong>,{' '}
            <strong>deshacer un pago</strong> o{' '}
            <strong>eliminar</strong> la operación (si eliminás una compra en
            cuotas, se cancela la compra completa y se reembolsan
            automáticamente las cuotas ya abonadas a tus cuentas).
          </p>
        </div>
      </div>
    ),
  },

  'Deudas y Cobros': {
    modalId: 'guide-modal-deudas',
    modalTitle: 'Guía de Uso: Deudas y Cobros',
    content: (
      <div className="d-flex flex-column">
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsReceiptCutoff color="#7a96b4" size={16} />
            <span>Deudas por Pagar vs. Cuentas por Cobrar</span>
          </div>
          <p style={textStyle}>
            <strong>&quot;Por Pagar&quot;</strong> es dinero que debés (resta en
            tu Patrimonio Neto); <strong>&quot;Por Cobrar&quot;</strong> es dinero
            que te deben a vos (suma en tu Patrimonio Neto).
          </p>
        </div>

        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsJournalText color="#7a96b4" size={16} />
            <span>Libreta Detallada y Saldo Inicial</span>
          </div>
          <p style={textStyle}>
            Al tocar una tarjeta ingresás a su <strong>Libreta detallada</strong>,
            donde ves el historial completo de cargos y pagos con esa persona. El
            registro <strong>Inicio</strong> muestra el motivo y monto inicial de
            la deuda (editable desde el ícono de lápiz).
          </p>
        </div>

        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <BsCalendarCheck color="#7a96b4" size={16} />
            <span>Planes de Cuotas en Deudas y Cobros</span>
          </div>
          <p style={textStyle}>
            Podés financiar en <strong>cuotas mensuales</strong> (hasta 72) tanto
            una deuda inicial como cualquier cargo nuevo, ya sea que{' '}
            <strong>debas pagar</strong> o <strong>tengas que cobrar</strong>:
            <br />• La deuda total impacta al instante en el saldo y en tu
            Patrimonio Neto (sin duplicarse), y cada cuota aparece mes a mes en el{' '}
            <strong>Inicio</strong> (<em>Cuotas pendientes este mes</em>) y en la
            sección <strong>Planes de cuotas</strong> de la libreta.
            <br />• Al <strong>Pagar</strong> o <strong>Cobrar</strong> una cuota
            podés vincular una cuenta de activo (efectivo, billetera o banco) o
            registrarla solo en la libreta.
            <br />• También podés <strong>Deshacer</strong> una cuota ya
            registrada o <strong>eliminar el plan completo</strong> (si el plan
            pertenece a un cargo, cancela el cargo y revierte automáticamente los
            saldos de las cuotas abonadas).
          </p>
        </div>

        <div style={{ ...cardStyle, marginBottom: '0' }}>
          <div style={cardTitleStyle}>
            <BsCheckCircle color="#7a96b4" size={16} />
            <span>Añadir Cargo y Registrar Pago (Vinculación con Cuentas)</span>
          </div>
          <p style={textStyle}>
            • Si al registrar un cargo o un pago{' '}
            <strong>seleccionás una cuenta bancaria o billetera</strong>, el
            sistema impactará automáticamente el saldo de esa cuenta y creará el
            movimiento en Transacciones.
            <br />
            • Si elegís{' '}
            <strong>&quot;Ninguna (solo registro en libreta)&quot;</strong>, el
            movimiento solo actualizará el saldo de la deuda sin tocar el dinero
            de tus cuentas. Cuando el saldo pendiente llega a $0, la deuda pasa
            automáticamente a estado <strong>Saldada</strong>.
          </p>
        </div>
      </div>
    ),
  },
};
