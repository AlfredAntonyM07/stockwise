# StockWise API (Phase 4)

Node.js/Express REST API for StockWise. Backend records are persisted in MySQL with JWT bearer authentication, bcrypt password hashing, Zod validation, and Admin/Manager/Staff authorization. The frontend remains a separate application.

## Database setup

Requires Node.js 20+ and MySQL 8.0.16+ (InnoDB with enforced `CHECK` constraints). Start with a database created from the approved Phase 3 files, then apply the additive backend migration:

1. Run `database/schema.sql`.
2. Run `database/seed.sql`.
3. Run `backend/migrations/001_phase4_settings_and_order_compatibility.sql`.

The migration adds user and singleton business settings, warehouse manager display-name compatibility, and persisted purchase-order summary values. It is intentionally outside `database/`; do not run it before the Phase 3 schema and seed. Apply it once to each database.

For example, from the repository root in an environment with the MySQL client:

```powershell
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
mysql -u root -p < backend/migrations/001_phase4_settings_and_order_compatibility.sql
```

In MySQL Workbench, open and execute those same files in order if the CLI is unavailable.

## Configure and run

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

Set all database values in `.env`: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_CONNECTION_LIMIT`. Also configure a unique `JWT_SECRET` of at least 32 characters, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` of at least 12 characters. No database or in-memory fallback is used: a missing/unavailable database or incomplete schema prevents startup.

At startup the API checks the connection and creates the configured Admin account only if the database has no Admin role user. The password is bcrypt-hashed. Existing administrators are never overwritten; the seeded `Admin` role must be present.

```powershell
npm run dev
```

The API listens on `http://localhost:4000`; check `GET /api/v1/health`. Add frontend origins to `CORS_ORIGIN` as a comma-separated list. `GET /api/v1/openapi.json` serves the API specification.

## Routes

All routes are prefixed with `/api/v1`. Except for health, OpenAPI, and login, routes require `Authorization: Bearer <accessToken>`.

| Module | Endpoints |
| --- | --- |
| Authentication | `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password` |
| Users | `GET/POST /users`, `GET/PATCH/DELETE /users/:id` (Admin) |
| Products | `GET/POST /products`, `GET/PATCH/DELETE /products/:id` |
| Inventory | `GET /inventory`, `GET /inventory/low-stock`, `GET /inventory/movements`, `GET /inventory/movements/:id`, `POST /inventory/adjustments`, `POST /inventory/reorder-alerts/:productId` |
| Suppliers | `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/:id` |
| Purchase orders | `GET/POST /purchase-orders`, `GET/PATCH/DELETE /purchase-orders/:id`, `PATCH /purchase-orders/:id/status` |
| Warehouses | `GET/POST /warehouses`, `GET/PATCH/DELETE /warehouses/:id`, `GET /warehouses/:id/allocations` |
| Sales orders | `GET/POST /sales-orders`, `GET /sales-orders/:id`, `PATCH /sales-orders/:id/status`, `DELETE /sales-orders/:id` |
| Reports | `GET /reports/dashboard`, `/reports/inventory-valuation`, `/reports/stock-movement`, `/reports/product-performance`, `/reports/supplier-performance`, `/reports/sales-trends` |
| Notifications | `GET /notifications`, `PATCH /notifications/read-all`, `PATCH /notifications/:id/read` |
| Settings | `GET/PATCH /settings` |

Settings responses are stable: `{ "data": { "settings": { "profile": {}, "preferences": {}, "business": {} } } }`. Users can update their own `fullName`, `email`, default warehouse, language, timezone, date format, and notification preferences (`lowStock`, `orderUpdates`, `deliveryDelays`, `weeklyDigest`). Admins and Managers may also update singleton business identity fields (`name`, `industry`, `email`, `country`, `currency`). Profile edits do not increment the token version, so the active JWT remains valid. Supplier `products` is derived from `supplier_products`; the request field is optional for compatibility and ignored.

List endpoints support `search`, `page`, `limit` (maximum 100), `sortBy`, and `sortOrder` where applicable. Report date ranges use `from` and `to` in `YYYY-MM-DD` format. Request/response shapes are described in [openapi.json](./openapi.json).

## Persistence and inventory consistency

Sales order creation reserves stock and writes its stock movements in one transaction. Cancelling a Processing order releases those reservations and records movement rows transactionally. Stock adjustments lock the affected inventory row and atomically update inventory, movement history, and any threshold notification. Purchase orders accept `lineItems` containing `productId`, `warehouseId`, `quantity`, and `unitCost`; response summary `items` and `total` are derived from those lines. The legacy summary-only create shape remains accepted and is persisted as a summary without line details. Transitioning a detailed purchase order to `Received` updates inventory, received quantities, and `Purchase receipt` movements transactionally, once.

Product quantity exposed by the REST API is available stock (`quantity_on_hand - quantity_reserved`). Seed and operational records persist in MySQL; seeded data remains illustrative.

Cancelled sales orders remain visible in order lists and their status counts, but are excluded from dashboard sales revenue/top-product data, sales-trend `totalRevenue` and `orderCount`, and product-performance units/revenue. The dashboard's `pendingPurchaseOrders` KPI continues to count Draft and Pending orders.

## Roles and tests

- **Admin:** User administration and destructive operations, plus management access.
- **Manager:** Product, supplier, purchase order, warehouse, and business-settings management.
- **Staff:** Read business records, adjust inventory, create/update sales orders, and update personal settings.

The last active Admin cannot be deactivated, demoted, or deleted. Purchase and sales order transitions are validated. Login is rate-limited, and errors use a consistent JSON envelope and request ID.

Run focused, dependency-free pool-injection tests with:

```powershell
npm test
npm audit
```

The repository environment used for this implementation has no MySQL CLI or Docker, so live schema, migration, query, and transaction integration tests could not be run here. The automated tests verify the injected-pool transaction/bootstrap and API query behavior without connecting to any database server.
