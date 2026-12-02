-- Illustrative StockWise sample data only. Run schema.sql first.
-- No user accounts or password hashes are seeded.

USE stockwise;

INSERT IGNORE INTO roles (id, name, description) VALUES
  (1, 'Admin', 'Business-wide configuration and user administration'),
  (2, 'Manager', 'Operational management of inventory and orders'),
  (3, 'Staff', 'Day-to-day inventory and sales operations');

INSERT IGNORE INTO categories (id, name, description) VALUES
  (1, 'Electronics', 'Devices and electronic accessories'),
  (2, 'Packaging', 'Labels and shipping materials'),
  (3, 'Safety', 'Workplace safety supplies');

INSERT IGNORE INTO suppliers (id, name, contact_name, email, phone, location, status) VALUES
  (1, 'Northstar Packaging Co.', 'Amelia Brooks', 'amelia@northstar.example', '+1 (415) 555-0182', 'San Francisco, CA', 'Active'),
  (2, 'Vertex Electronics', 'Daniel Kim', 'daniel@vertex.example', '+1 (206) 555-0137', 'Seattle, WA', 'Active');

INSERT IGNORE INTO warehouses (id, code, name, location, capacity_units) VALUES
  (1, 'WH-N01', 'North Hub', 'Portland, OR', 12000),
  (2, 'WH-C01', 'Central Depot', 'Denver, CO', 18000);

INSERT IGNORE INTO products (id, category_id, sku, name, description, unit_price, reorder_level) VALUES
  (1, 1, 'TEC-1042', 'Wireless Barcode Scanner', 'Handheld inventory scanner', 89.50, 20),
  (2, 2, 'PKG-2081', 'Thermal Label Roll (4x6)', 'Direct thermal shipping labels', 18.75, 25),
  (3, 3, 'SAF-0314', 'Industrial Safety Gloves', 'Protective work gloves', 12.20, 40);

INSERT IGNORE INTO supplier_products (supplier_id, product_id, supplier_sku, unit_cost, lead_time_days) VALUES
  (1, 2, 'NS-LABEL-46', 11.25, 7),
  (2, 1, 'VX-SCAN-1042', 62.00, 10);

INSERT IGNORE INTO inventory (product_id, warehouse_id, quantity_on_hand, quantity_reserved) VALUES
  (1, 1, 44, 2),
  (2, 2, 16, 4),
  (3, 2, 86, 0);

INSERT IGNORE INTO purchase_orders (id, order_number, supplier_id, status, order_date, expected_delivery_date, notes) VALUES
  (1, 'PO-2025-084', 1, 'Pending', '2025-06-12', '2025-06-22', 'Illustrative pending order');

INSERT IGNORE INTO purchase_order_items (id, purchase_order_id, product_id, warehouse_id, quantity_ordered, quantity_received, unit_cost) VALUES
  (1, 1, 2, 2, 80, 0, 11.25);

INSERT IGNORE INTO sales_orders (id, order_number, customer_name, status, order_date, notes) VALUES
  (1, 'SO-2025-3194', 'BrightPath Retail', 'Processing', '2025-06-14', 'Illustrative customer order');

INSERT IGNORE INTO sales_order_items (id, sales_order_id, product_id, warehouse_id, quantity, unit_price) VALUES
  (1, 1, 1, 1, 2, 89.50),
  (2, 1, 2, 2, 4, 18.75);

INSERT IGNORE INTO stock_movements (id, product_id, warehouse_id, movement_type, quantity_delta, reason, reference_type, reference_id, created_at) VALUES
  (1, 1, 1, 'Opening stock', 44, 'Initial sample stock', NULL, NULL, '2025-06-01 09:00:00'),
  (2, 2, 2, 'Reservation', 4, 'Reserved for sample sales order', 'sales_order', 1, '2025-06-14 08:00:00'),
  (3, 1, 1, 'Reservation', 2, 'Reserved for sample sales order', 'sales_order', 1, '2025-06-14 08:00:00'),
  (4, 3, 2, 'Opening stock', 86, 'Initial sample stock', NULL, NULL, '2025-06-01 09:00:00');

INSERT IGNORE INTO notifications (id, title, body, kind, resource_type, resource_id, created_at) VALUES
  (1, 'Thermal Label Roll (4x6)', '12 units remaining; reorder level is 25.', 'Low stock', 'product', 2, '2025-06-14 08:30:00'),
  (2, 'PO-2025-084 requires approval', 'Northstar Packaging Co. has a pending purchase order.', 'Pending order', 'purchase_order', 1, '2025-06-12 10:00:00');
