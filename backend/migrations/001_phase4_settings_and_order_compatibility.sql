-- Apply after database/schema.sql and database/seed.sql.
-- Adds per-user settings, singleton business identity, and fields needed to
-- retain the Phase 2 purchase-order response totals when no line detail exists.

USE stockwise;

ALTER TABLE purchase_orders
  ADD COLUMN api_item_count INT UNSIGNED NULL AFTER notes,
  ADD COLUMN api_total DECIMAL(14, 2) NULL AFTER api_item_count;

ALTER TABLE warehouses
  ADD COLUMN manager_name VARCHAR(120) NULL AFTER manager_user_id;

CREATE TABLE user_settings (
  user_id BIGINT UNSIGNED NOT NULL,
  default_warehouse_id BIGINT UNSIGNED NULL,
  language VARCHAR(16) NOT NULL DEFAULT 'en-US',
  timezone VARCHAR(64) NOT NULL DEFAULT 'America/Los_Angeles',
  date_format VARCHAR(16) NOT NULL DEFAULT 'MM/DD/YYYY',
  low_stock BOOLEAN NOT NULL DEFAULT TRUE,
  order_updates BOOLEAN NOT NULL DEFAULT TRUE,
  delivery_delays BOOLEAN NOT NULL DEFAULT TRUE,
  weekly_digest BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_settings_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_user_settings_default_warehouse
    FOREIGN KEY (default_warehouse_id) REFERENCES warehouses (id)
    ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE business_settings (
  id TINYINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL DEFAULT 'StockWise',
  industry VARCHAR(80) NOT NULL DEFAULT 'Retail & distribution',
  email VARCHAR(254) NULL,
  country VARCHAR(80) NOT NULL DEFAULT 'United States',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT chk_business_settings_singleton CHECK (id = 1)
) ENGINE=InnoDB;

INSERT IGNORE INTO business_settings (id) VALUES (1);
