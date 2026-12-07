# Handoff de Desarrollo — Control Financiero

> **Nota:** Archivo temporal de traspaso en la rama `feat/debt-installments-wip` para continuar el trabajo desde la notebook con contexto completo. Eliminar este archivo antes de mergear a `main`.

---

## 1. Estado de Git y Ramas

- **`main` (estable, sin tocar):** último commit `3c0b819` (`origin/main`).
- **`feat/debt-installments-wip` (rama actual de trabajo):** contiene el WIP de planes de cuotas en Deudas y Cobros (`Payable` y `Receivable`) + soporte real de `Debts.description` + este `HANDOFF.md`.

### Comandos para retomar en la notebook
```powershell
# Si tenés cambios locales viejos sin guardar en la notebook:
git status
git stash

# Traer la rama WIP desde GitHub:
git fetch origin
git checkout -b feat/debt-installments-wip origin/feat/debt-installments-wip

# Instalar dependencias si hiciera falta:
cd backend; npm install
cd ../frontend; npm install
```
Verificar también que `backend/.env` tenga las mismas variables (`DB_URL`, `DB_TOKEN`, etc.) de Turso.

---

## 2. Estado de la Base de Datos (Turso / SQLite)

- La tabla `Transactions` ya cuenta con `installment_group_id`, `status` y `paying_account_id`.
- La tabla `DebtInstallments` ya fue creada en Turso.
- **IMPORTANTE — Columna pendiente verificada al momento del traspaso:**
  - Al consultar Turso se verificó que los datos existentes (**30 deudas y 98 movimientos**) están intactos, pero a la tabla `Debts` le faltaba ejecutar la columna `description`.
  - Si aún no se ejecutó en Turso, correr:
    ```sql
    ALTER TABLE Debts ADD COLUMN description TEXT;
    ```
  - Sin esa columna, `GET /api/debts` devuelve HTTP 500 (`no such column: Debts.description`) y la pantalla de Deudas muestra `$ 0`.

### Referencia completa del DDL de esta feature
```sql
ALTER TABLE Debts ADD COLUMN description TEXT;

CREATE TABLE IF NOT EXISTS DebtInstallments (
  id TEXT PRIMARY KEY NOT NULL,
  id_debt TEXT NOT NULL REFERENCES Debts(id) ON DELETE CASCADE,
  plan_group_id TEXT NOT NULL,
  installment_number INTEGER NOT NULL,
  total_installments INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  id_charge_movement TEXT REFERENCES DebtMovements(id) ON DELETE CASCADE,
  id_payment_movement TEXT REFERENCES DebtMovements(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', '-3 hours'))
);

CREATE INDEX IF NOT EXISTS idx_debt_installments_debt ON DebtInstallments(id_debt);
CREATE INDEX IF NOT EXISTS idx_debt_installments_due_status ON DebtInstallments(status, due_date);
CREATE INDEX IF NOT EXISTS idx_debt_installments_plan ON DebtInstallments(plan_group_id);
```

---

## 3. Reglas de Negocio y Decisiones Arquitectónicas (NO romper)

1. **NO bloquear `creditLimit` en Tarjetas de Crédito:** decisión explícita permitir que la deuda de tarjeta supere el límite nominal (por impuestos, mantenimiento e intereses reales). No agregar Error 400 `CREDIT_LIMIT_EXCEEDED`.
2. **Montos enteros (ARS):** sin decimales/centavos. Al dividir en cuotas, se usa `Math.floor(total / n)` y el resto va en la Cuota 1.
3. **Saldos de Cuentas:**
   - Cuentas de activo (`Efectivo`, `Billetera virtual`, `Caja de ahorro`, `Cuenta corriente`): saldo editable manualmente.
   - `Tarjeta de Crédito`: siempre inicia en `$0` (en frontend y backend) y **bloquea edición manual de saldo** (pasivo puro gestionado por transacciones).
4. **Flujo de Tarjetas de Crédito (1 pago, cuotas y cargos de deuda):**
   - Todo egreso con tarjeta de crédito nace con `status: 'pending'` para aparecer en *"Cuotas pendientes este mes"* del Dashboard en su mes de vencimiento.
   - El pago (`POST /transactions/:id/pay`) actualiza el registro in-place (`status: 'paid'`, `payingAccountID`) sin crear `Transfer` duplicadas, y solo permite cuentas de activo (rechaza pagar una tarjeta con otra tarjeta).
   - Al eliminar cuotas/grupos o compras pagadas en 1 pago, se revierte atómicamente cada cuenta pagadora sin restar dos veces la deuda en la tarjeta (incluso si la cuenta pagadora ya fue eliminada y `payingAccountID` pasó a `NULL`).
5. **Selector de vencimiento en `TransactionForm`:**
   - Muestra 3 meses explícitos (`+0`, `+1`, `+2` meses desde fecha de compra), autodetectando con `closingDay` y `dueDate` (ej. cierre 27 y vencimiento 10: compra `05/12` → `Enero 2027` con fecha `10/01/2027`; compra `28/12` → `Febrero 2027` con fecha `10/02/2027`; `Diciembre 2026` disponible para cuotas ya cerradas del resumen actual).
6. **Patrimonio Neto (`netWorth`):**
   - `totalAccountsBalance (activos - deudas TC) - totalPendingPayableDebts + totalPendingReceivableDebts`.
   - `DebtInstallments` **no** se suma ni resta aparte en `netWorth` porque la deuda total ya está contabilizada en `Debts.initialAmount + SUM(CHARGE) - SUM(PAYMENT)`.
7. **Fechas y zona horaria:** `datetime('now', '-3 hours')` (Argentina UTC-3) en SQLite y limpieza universal con `cleanDateString` (`split(/[T ]/)[0]`).
8. **UI / Modales / CSS:**
   - Limpiar estado de modales Bootstrap siempre en `onHidden` (`hidden.bs.modal`), nunca en `setTimeout` antes del fade-out.
   - Encadenar modal-a-modal con `closeModalAndThen` en `frontend/src/utils/modal.utils.ts`.
   - Usar `useClear` en todos los mensajes de error/éxito.
   - Mantener clases `.account-detail-*` (evitar prefijo `.ad-*` bloqueado por ad-blockers).
   - CORS restringido a `https://zykanapp.vercel.app` y `http://localhost:5173`.

---

## 4. Qué está implementado en esta rama WIP

### Backend (`backend/src` y compilado en `backend/dist`)
- `modules/debts/debts.schema.ts`: columna `Debts.description` y tabla `DebtInstallments`.
- `modules/debts/debts.validators.ts` / `debts.types.ts` / `debts.controller.ts` / `debts.routes.ts` / `debts.service.ts`:
  - `createDebt` y `addMovement` (`CHARGE`) aceptan `installments` (`1..72`, validando `monto >= cuotas` para evitar cuotas de `$0`) y `firstDueDate`.
  - `updateDebt` permite editar `initialAmount` y `description`.
  - Endpoints nuevos:
    - `POST /api/debts/installments/:installmentId/pay` (con claim atómico `WHERE id = ? AND status = 'pending'`, soporta `Payable` y `Receivable`, cuenta opcional o solo libreta, rechaza tarjetas de crédito).
    - `POST /api/debts/installments/:installmentId/unpay` (claim atómico `WHERE id = ? AND status = 'paid'`, revierte `PAYMENT` y `Transaction` asociada).
    - `DELETE /api/debts/installment-plans/:planGroupId` (revierte pagos hechos y cancela el plan; si venía de un `CHARGE`, elimina también el `CHARGE`).
  - `deleteMovement` y `deleteDebt` limpian/revierten `DebtInstallments` explícitamente (sin depender de `PRAGMA foreign_keys`).
  - `getPendingDebtInstallments` filtra solo deudas con `status = 'Pending'`.
- `modules/transactions/transactions.service.ts`: `cleanupLinkedDebtMovement` revierte cuotas pagadas y planes vinculados si se elimina la transacción desde Transacciones.
- `modules/dashboard/dashboard.service.ts` y `dashboard.types.ts`: expone `pendingDebtInstallments` del mes en `GET /api/dashboard/summary`.

### Frontend (`frontend/src`)
- `modules/debts/components/ModalPayDebtInstallment.tsx`: modal compartido para pagar (`Payable`) o cobrar (`Receivable`) una cuota de deuda, con opción `"Ninguna (solo registrar en libreta)"` o cuenta de activo.
- `modules/debts/components/DebtForm.tsx` y `MovementForm.tsx`: inputs de `Cantidad de Cuotas`, vista previa del valor por cuota, validación entera, y refresco de cuentas en `show.bs.modal`.
- `modules/debts/components/DebtLedgerView.tsx` y `debtLedgerView.css`: muestra `debt.description` en la fila `Inicio`, agrega sección **Planes de cuotas** con progreso, botones Pagar/Cobrar, Deshacer y Eliminar plan, y feedback visual inline.
- `pages/DebtsPage.tsx` y `modules/debts/hooks/useDebts.ts`: integración completa de pagos/cobros, edición de `description` inicial, timers por modal (`closingModalId` + `closeTimersRef`) y refresco de cuentas.
- `pages/DashboardPage.tsx` y `dashboardPage.css`: unifica tarjetas + deudas en cuotas (`Payable` en violeta, `Receivable` en verde) bajo *"Cuotas pendientes este mes"* con filtro select único.
- `constants/sectionGuides.tsx`: guía `+ info` de *Deudas y Cobros* actualizada.

### Estado de compilación y auditoría previa
- `backend`: `npm run build` (`tsc`) OK (`0`), `backend/dist` sincronizado.
- `frontend`: `npx tsc --noEmit` y `npm run build` OK (`0`).
- Se corrió auditoría adversarial + correcciones + rechequeo focalizado (6/6 PASS).

---

## 5. Próximos pasos en la notebook

1. Verificar que `ALTER TABLE Debts ADD COLUMN description TEXT;` esté aplicado en Turso y confirmar que vuelven a cargarse las 30 deudas existentes.
2. Probar en el navegador todos los flujos de esta rama (`DebtForm`, `MovementForm`, `DebtLedgerView`, `DashboardPage` con cuotas `Payable` y `Receivable`, pago/cobro, deshacer y borrado).
3. Mejora recomendada pendiente: mostrar un banner de error en la vista principal de `DebtsPage.tsx` cuando falla `fetchDebts()`, para que un error del servidor nunca parezca una lista vacía en `$0`.
4. Corregir cualquier detalle detectado en pruebas, borrar `HANDOFF.md`, y hacer commits prolijos por unidad de trabajo antes de pasar a `main`.
