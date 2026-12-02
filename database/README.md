# StockWise database (Phase 3)

MySQL relational schema for the StockWise inventory and supply-chain API. The schema targets MySQL 8.0.16 or later so that `CHECK` constraints are enforced.

## Files and setup

- [schema.sql](./schema.sql) creates the `stockwise` database and its tables, keys, indexes, and constraints.
- [seed.sql](./seed.sql) adds illustrative sample records after the schema is created. It does not create user accounts or seed credentials.

Run the scripts from the `database` folder in PowerShell with a MySQL account allowed to create databases:

```powershell
Get-Content .\schema.sql | mysql --user YOUR_MYSQL_USER --password
Get-Content .\seed.sql | mysql --user YOUR_MYSQL_USER --password
```

The sample records are fictional and use reserved `.example` email domains. `INSERT IGNORE` makes the supplied fixed-ID sample rows safe to run again without inserting duplicate records.

## Entity relationship diagram

```mermaid
erDiagram
  ROLES ||--o{ USERS : assigns
  USERS o|--o{ WAREHOUSES : manages
  CATEGORIES ||--o{ PRODUCTS : classifies
  SUPPLIERS ||--o{ SUPPLIER_PRODUCTS : offers
  PRODUCTS ||--o{ SUPPLIER_PRODUCTS : sourced_as
  PRODUCTS ||--o{ INVENTORY : stocked_as
  WAREHOUSES ||--o{ INVENTORY : stores
  SUPPLIERS ||--o{ PURCHASE_ORDERS : receives
  USERS o|--o{ PURCHASE_ORDERS : creates
  PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : contains
  PRODUCTS ||--o{ PURCHASE_ORDER_ITEMS : ordered_as
  WAREHOUSES ||--o{ PURCHASE_ORDER_ITEMS : delivered_to
  USERS o|--o{ SALES_ORDERS : creates
  SALES_ORDERS ||--|{ SALES_ORDER_ITEMS : contains
  PRODUCTS ||--o{ SALES_ORDER_ITEMS : sold_as
  WAREHOUSES ||--o{ SALES_ORDER_ITEMS : fulfilled_from
  PRODUCTS ||--o{ STOCK_MOVEMENTS : changes
  WAREHOUSES ||--o{ STOCK_MOVEMENTS : records_at
  USERS o|--o{ STOCK_MOVEMENTS : performs
  USERS o|--o{ NOTIFICATIONS : receives
  NOTIFICATIONS ||--o{ NOTIFICATION_READS : read_state
  USERS ||--o{ NOTIFICATION_READS : reads
```

## Design notes

- A product belongs to one category, while its quantities are stored separately in `inventory` for each warehouse. This avoids copying product details into each stock location.
- `quantity_on_hand` and `quantity_reserved` are kept at the product/warehouse level. The database enforces that reserved units cannot exceed on-hand units; available quantity is their difference.
- `supplier_products` models the many-to-many supplier/product relationship and can hold a supplier-specific SKU, cost, and lead time.
- Purchase and sales orders have separate item tables. Item unit prices/costs are snapshots, so historical order totals are not changed when a product's current price changes. Generated `line_total` columns keep item extensions consistent.
- `stock_movements` is the audit history for inventory changes. `quantity_delta` is signed. A movement's reference pair can point to an order without a polymorphic foreign key; the order item tables remain the referentially constrained source of order detail.
- `notification_reads` separates each user's read state from the notification, supporting both user-specific and broadcast messages.
- Foreign keys generally restrict deletion of referenced business records; user ownership is set to `NULL` on deletion where retaining historical records is preferable.
- Indexes cover unique business identifiers, foreign-key lookup paths, common status/date reports, and warehouse/product stock access.
- The database does not encode order workflow transitions in triggers. The application service should validate transitions and update inventory plus stock movements in one transaction during the later integration phase.

No application database connection or API integration is included in this phase.
