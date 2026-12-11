/* ==================================================== */
/* ADD_BOPODI_LOCATION.sql */
/* ==================================================== */
UPDATE `kothari_kcpl_dvms`.`locations`
SET location_code = 'BOP', active = 1, updated_at = NOW()
WHERE LOWER(TRIM(location_name)) = LOWER('Bopodi');

INSERT INTO `kothari_kcpl_dvms`.`locations` (id, location_name, location_code, active, created_at, updated_at)
SELECT UUID(), 'Bopodi', 'BOP', 1, NOW(), NOW()
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM `kothari_kcpl_dvms`.`locations`
  WHERE LOWER(TRIM(location_name)) = LOWER('Bopodi')
);

/* ==================================================== */
/* ADD_TALEGAON_LOCATION.sql */
/* ==================================================== */
UPDATE `kothari_kcpl_dvms`.`locations`
SET location_code = 'TAL', active = 1, updated_at = NOW()
WHERE LOWER(location_name) = LOWER('Talegaon');

SET @talegaon_exists = (
  SELECT COUNT(*) FROM `kothari_kcpl_dvms`.`locations`
  WHERE LOWER(location_name) = LOWER('Talegaon')
);

INSERT INTO `kothari_kcpl_dvms`.`locations` (id, location_name, location_code, active, created_at, updated_at)
SELECT UUID(), 'Talegaon', 'TAL', 1, NOW(), NOW()
FROM DUAL
WHERE @talegaon_exists = 0;

/* ==================================================== */
/* DASHBOARD_REFRESH_INDEXES.sql */
/* ==================================================== */
SET @dashboard_refresh_index_sql = IF(
  EXISTS(
    SELECT 1
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'gate_movements'
      AND index_name = 'idx_gm_vehicle_movement_created'
  ),
  'SELECT ''Dashboard refresh index already exists'' AS message',
  'ALTER TABLE gate_movements ADD INDEX idx_gm_vehicle_movement_created (vehicle_id, movement_type(10), created_at, id)'
);
PREPARE dashboard_refresh_index_stmt FROM @dashboard_refresh_index_sql;
EXECUTE dashboard_refresh_index_stmt;
DEALLOCATE PREPARE dashboard_refresh_index_stmt;

SET @dashboard_vehicle_history_index_sql = IF(
  EXISTS(
    SELECT 1
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'gate_movements'
      AND index_name = 'idx_gm_vehicle_created_receipt'
  ),
  'SELECT ''Dashboard vehicle history index already exists'' AS message',
  'ALTER TABLE gate_movements ADD INDEX idx_gm_vehicle_created_receipt (vehicle_id, created_at, receipt_dt, id)'
);
PREPARE dashboard_vehicle_history_index_stmt FROM @dashboard_vehicle_history_index_sql;
EXECUTE dashboard_vehicle_history_index_stmt;
DEALLOCATE PREPARE dashboard_vehicle_history_index_stmt;

/* ==================================================== */
/* DELIVERY_REPORT_IMPORT_TRACKING.sql */
/* ==================================================== */
-- Run once in the MySQL SQL Editor to distinguish Delivery Report imports
-- from Delivery Entry form records.
ALTER TABLE deliveries
  ADD COLUMN delivery_report_imported TINYINT(1) NOT NULL DEFAULT 0;

/* ==================================================== */
/* MANUAL_PURCHASE_TRACKING.sql */
/* ==================================================== */
-- Safe to run whether or not the marker column already exists.
SET @manual_purchase_column_exists = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'vehicles'
    AND column_name = 'manual_purchase_entry'
);

SET @manual_purchase_ddl = IF(
  @manual_purchase_column_exists > 0,
  'SELECT ''manual_purchase_entry column already exists''',
  'ALTER TABLE vehicles ADD COLUMN manual_purchase_entry TINYINT(1) NOT NULL DEFAULT 0'
);

PREPARE manual_purchase_stmt FROM @manual_purchase_ddl;
EXECUTE manual_purchase_stmt;
DEALLOCATE PREPARE manual_purchase_stmt;

-- Mark existing entries created through the Manual Purchase Entry form.
UPDATE vehicles v
JOIN audit_logs a
  ON a.action = 'MANUAL_PURCHASE_ENTRY'
 AND a.entity_type = 'vehicle'
 AND a.entity_id = v.vin
SET v.manual_purchase_entry = 1;

/* ==================================================== */
/* MULTI_LOCATION_ACCESS.sql */
/* ==================================================== */
ALTER TABLE `kothari_kcpl_dvms`.`user_profiles`
  ADD COLUMN location_ids JSON NULL;

UPDATE `kothari_kcpl_dvms`.`user_profiles`
SET location_ids = JSON_ARRAY(location_id)
WHERE location_id IS NOT NULL;

/* ==================================================== */
/* mysql.sql */
/* ==================================================== */
-- KOTHARI HYUNDAI Vehicle Inventory - MySQL 8 / cPanel
SET FOREIGN_KEY_CHECKS=0;
DROP VIEW IF EXISTS dashboard_stock_summary, location_stock_report, model_stock_report, finance_stock_report, dealer_code_stock_report, aging_report, in_transit_report, pending_order_report, delivery_report, gate_movement_report;
DROP TABLE IF EXISTS audit_logs, user_permissions, role_permissions, permissions, import_configuration, deliveries, gate_movements, vehicle_timeline, import_batches, vehicles, user_profiles, system_settings, company_settings, roles, locations;
SET FOREIGN_KEY_CHECKS=1;

CREATE TABLE locations (
 id CHAR(36) PRIMARY KEY, location_name VARCHAR(255) NOT NULL UNIQUE, location_code VARCHAR(100), active TINYINT(1) NOT NULL DEFAULT 1,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO locations VALUES
(UUID(),'Bhilarewadi','BHIL',1,NOW(),NOW()),(UUID(),'SSRD','SSRD',1,NOW(),NOW()),(UUID(),'Kharadi','KHAR',1,NOW(),NOW()),(UUID(),'Aundh','AUND',1,NOW(),NOW()),(UUID(),'Khedshivapur','KHED',1,NOW(),NOW()),(UUID(),'Shirur','SHIR',1,NOW(),NOW()),(UUID(),'Fatimanagar','FATI',1,NOW(),NOW()),(UUID(),'Kondhwa','KOND',1,NOW(),NOW()),(UUID(),'Bhosari','BHOS',1,NOW(),NOW()),(UUID(),'Bopodi','BOP',1,NOW(),NOW()),(UUID(),'Hadapsar','HADA',1,NOW(),NOW()),(UUID(),'Talegaon','TAL',1,NOW(),NOW());

CREATE TABLE roles (
 id CHAR(36) PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE, description TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO roles VALUES
(UUID(),'Admin','Full System, Users, Roles, Permissions, Settings',NOW()),
(UUID(),'Accounts','Vehicle Stock, Purchase Import, Order Import, Finance Reports, Inventory, Gate, Delivery, All Reports',NOW()),
(UUID(),'Gate Operator','Vehicle In/Out, Gate Pass, Inventory',NOW()),
(UUID(),'Viewer','Dashboard and Reports only',NOW());

CREATE TABLE vehicles (
 id CHAR(36) PRIMARY KEY, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 order_date DATE, order_no TEXT, pis_no TEXT, model TEXT, variant TEXT, color TEXT, order_amount DECIMAL(14,2), order_type TEXT,
 assigned_date DATE, confirm_date DATE, vin TEXT, order_status TEXT, customer_id TEXT, customer_name TEXT, tally_customer_name TEXT, allotment_customer_name TEXT, allotment_date DATE,
 main_dealer TEXT, dealer_code TEXT, hmi_invoice_date DATE, hmi_invoice_no TEXT, excise_invoice_no TEXT, fsc TEXT, variant_code TEXT, engine_no TEXT,
 finance_company TEXT, departure_date DATE, lot_number TEXT, transporter_name TEXT, transporter_vehicle_no TEXT, basic_price DECIMAL(14,2),
 freight_insurance DECIMAL(14,2), total_invoice_value DECIMAL(14,2), igst_pct DECIMAL(10,4), igst DECIMAL(14,2), cgst_pct DECIMAL(10,4),
 cgst DECIMAL(14,2), sgst_pct DECIMAL(10,4), sgst DECIMAL(14,2), comp_cess_pct DECIMAL(10,4), comp_cess DECIMAL(14,2),
 tcs_pct DECIMAL(10,4), tcs_value DECIMAL(14,2), hmi_invoice_amount DECIMAL(14,2), hsn_code TEXT, emission_type TEXT, quantity DECIMAL(14,3),
 grn_no TEXT, grn_date DATE, sale_tax DECIMAL(14,2), fob_key TEXT, chassis_no TEXT, stock_value DECIMAL(14,2), purchase_date DATE,
 status TEXT, remarks TEXT, vehicle_no TEXT, manual_purchase_entry TINYINT(1) NOT NULL DEFAULT 0, delivery_date DATE, bill_date DATE, bill_no TEXT, team_leader TEXT, executive TEXT,
 sales_location TEXT, bill_amount DECIMAL(14,2), sales_imported_at DATETIME, delivery_no TEXT, delivery_location TEXT, location_id CHAR(36),
 INDEX(vin(100)), INDEX(status(100)), INDEX(location_id), INDEX(order_no(100)),
 FOREIGN KEY(location_id) REFERENCES locations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE gate_movements (
 id CHAR(36) PRIMARY KEY, vehicle_id CHAR(36), vin TEXT, vehicle_no TEXT, location_name TEXT, engine_no TEXT, variant TEXT, color TEXT,
 finance_bank TEXT, movement_type TEXT, movement_reason TEXT, receipt_dt DATE, remarks TEXT, gate_name TEXT, driver_name TEXT, driver_mobile TEXT,
 gate_pass_file TEXT, photo_front TEXT, photo_chassis_no TEXT, photo_chassis_plate TEXT, photo_form22 TEXT, photo_cng_cert TEXT, photo_cng_kit TEXT,
 photo_ecu TEXT, photo_right_side_qr TEXT, tyre_serial_1 TEXT, tyre_serial_2 TEXT, tyre_serial_3 TEXT, tyre_serial_4 TEXT, ev_battery_no TEXT,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX(vin(100)), INDEX(vehicle_id), INDEX(created_at), INDEX idx_gm_vehicle_movement_created(vehicle_id, movement_type(10), created_at, id),
 INDEX idx_gm_vehicle_created_receipt(vehicle_id, created_at, receipt_dt, id), FOREIGN KEY(vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE deliveries (
 id CHAR(36) PRIMARY KEY, vehicle_id CHAR(36), delivery_no TEXT, delivery_date DATE, customer_name TEXT, finance_company TEXT, delivery_location TEXT,
 engine_no TEXT, model TEXT, variant TEXT, color TEXT, bill_no TEXT, team_leader TEXT, executive TEXT,
 delivery_report_imported TINYINT(1) NOT NULL DEFAULT 0,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX(vehicle_id), INDEX(delivery_date), FOREIGN KEY(vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE vehicle_timeline (
 id CHAR(36) PRIMARY KEY, vehicle_id CHAR(36), event_type TEXT, event_title TEXT, event_description TEXT, movement_type TEXT, location_name TEXT,
 status TEXT, event_date DATETIME DEFAULT CURRENT_TIMESTAMP, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, metadata JSON,
 INDEX(vehicle_id), INDEX(created_at), FOREIGN KEY(vehicle_id) REFERENCES vehicles(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE import_batches (
 id CHAR(36) PRIMARY KEY, import_type TEXT, file_name TEXT, total_rows INT, successful_rows INT, failed_rows INT, status TEXT,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE user_profiles (
 id CHAR(36) PRIMARY KEY, username VARCHAR(100) NOT NULL UNIQUE, full_name VARCHAR(255), email VARCHAR(255),
 role_id CHAR(36), location_id CHAR(36), location_ids JSON NULL, all_locations TINYINT(1) NOT NULL DEFAULT 0, active TINYINT(1) NOT NULL DEFAULT 1,
 password_hash VARCHAR(255), password_display TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX(role_id), INDEX(location_id), FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE SET NULL, FOREIGN KEY(location_id) REFERENCES locations(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE permissions (
 id CHAR(36) PRIMARY KEY, code VARCHAR(150) UNIQUE NOT NULL, name VARCHAR(255) NOT NULL, description TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE role_permissions (
 role_id CHAR(36) NOT NULL, permission_id CHAR(36) NOT NULL, allowed TINYINT(1) NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(role_id,permission_id), FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE, FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE user_permissions (
 user_id CHAR(36) NOT NULL, permission_id CHAR(36) NOT NULL, allowed TINYINT(1) NOT NULL DEFAULT 1,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,permission_id), FOREIGN KEY(user_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
 FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO permissions(id,code,name,description) VALUES
(UUID(),'dashboard.view','Dashboard','View dashboard'),
(UUID(),'vehicle.view','Vehicle View','View vehicle inventory and VIN search'),
(UUID(),'vehicle.update','Vehicle Update','Update vehicle and allotment records'),
(UUID(),'import.order','Order Import','Import order reports'),
(UUID(),'import.purchase','Purchase Import','Import purchase reports'),
(UUID(),'import.sales','Sales Import','Import sales reports'),
(UUID(),'gate.inout','Gate In-Out','Manage vehicle IN/OUT movements'),
(UUID(),'gate.pass','Gate Pass','View and manage gate passes'),
(UUID(),'delivery.manage','Delivery Management','Manage delivery records'),
(UUID(),'delivery.bulk','Bulk Delivery','Allow bulk vehicle delivery for users with this permission'),
(UUID(),'reports.view','Reports','View and export reports'),
(UUID(),'value.view','Financial Values','View stock and financial values'),
(UUID(),'users.manage','User Management','Create and manage users'),
(UUID(),'permissions.manage','Permissions Management','Manage role and user permissions'),
(UUID(),'settings.manage','Settings Management','Manage system settings'),
(UUID(),'page.dashboard','Dashboard','Allow access to the Dashboard page'),
(UUID(),'page.vehicles','Vehicle Stock','Allow access to the Vehicle Stock page'),
(UUID(),'page.search','Search by VIN No.','Allow access to VIN search'),
(UUID(),'page.timeline','View Timeline','Allow access to vehicle timelines'),
(UUID(),'page.data-import','Data Import','Allow access to Data Import'),
(UUID(),'page.manual-purchase','Manual Purchase Entry','Allow access to Manual Purchase Entry'),
(UUID(),'page.import-data','Imported Data','Allow access to Imported Data'),
(UUID(),'page.import-history','Import History','Allow access to Import History'),
(UUID(),'page.bhilarwadi','Bhilarewadi Vehicle In','Allow access to Bhilarewadi vehicle IN'),
(UUID(),'page.bhilarwadi-bulk','Bhilarewadi Vehicle In â€” Bulk','Allow access to bulk Bhilarewadi vehicle IN'),
(UUID(),'page.gate','Vehicle In/ Out','Allow access to Vehicle IN/OUT'),
(UUID(),'page.gate-bulk','Vehicle In/ Out â€” Bulk','Allow access to bulk Vehicle IN/OUT'),
(UUID(),'page.register','In-Out Register','Allow access to the In-Out Register'),
(UUID(),'page.allotment-entry','Allotment Entry','Allow access to Allotment Entry'),
(UUID(),'page.allotment-vehicles','Allotment Vehicles','Allow access to Allotment Vehicles'),
(UUID(),'page.delivery-entry','Manual Delivery','Allow access to Manual Delivery'),
(UUID(),'page.bulk-delivery','Bulk Delivery','Allow access to Bulk Delivery'),
(UUID(),'page.delivered','Delivered Vehicles','Allow access to Delivered Vehicles'),
(UUID(),'page.stock-report','Stock Report','Allow access to Stock Report'),
(UUID(),'page.location-report','Location wise Stock','Allow access to Location wise Stock'),
(UUID(),'page.model-report','Model wise Stock','Allow access to Model wise Stock'),
(UUID(),'page.finance-report','Finance wise Free Stock','Allow access to Finance wise Free Stock'),
(UUID(),'page.aging-report','Aging Report','Allow access to Aging Report'),
(UUID(),'page.delivery-report','Delivery Report','Allow access to Delivery Report'),
(UUID(),'page.pending-report','Pending Order Report','Allow access to Pending Order Report'),
(UUID(),'page.transit-report','In Transit Report','Allow access to In Transit Report'),
(UUID(),'page.arriving-report','Arriving Vehicles','Allow access to Arriving Vehicles'),
(UUID(),'page.gate-report','Gate Movement Report','Allow access to Gate Movement Report'),
(UUID(),'page.dealer-report','Dealer-wise Free Stock','Allow access to Dealer-wise Free Stock'),
(UUID(),'page.allotment-report','Allotment Report','Allow access to Allotment Report'),
(UUID(),'page.bhilarwadi-documents','Bhilarewadi Documents','Allow access to Bhilarewadi Documents'),
(UUID(),'page.users','Users & Roles','Allow access to Users & Roles'),
(UUID(),'page.permissions','Permissions','Allow access to Permissions'),
(UUID(),'page.audit','Audit Logs','Allow access to Audit Logs'),
(UUID(),'page.company','Company','Allow access to Company settings'),
(UUID(),'page.locations','Locations','Allow access to Locations settings'),
(UUID(),'page.import-config','Import Configuration','Allow access to Import Configuration'),
(UUID(),'page.system-settings','System Settings','Allow access to System Settings'),
(UUID(),'page.status','Current Status','Allow access to Current Status'),
(UUID(),'page.documents','Vehicle Documents','Allow access to vehicle documents'),
(UUID(),'page.order-import','Order Report Import','Allow access to Order Report Import'),
(UUID(),'page.purchase-import','Purchase Report Import','Allow access to Purchase Report Import'),
(UUID(),'page.sales-import','Sales Report Import','Allow access to Sales Report Import'),
(UUID(),'page.delivery-import','Delivery Report Import','Allow access to Delivery Report Import'),
(UUID(),'page.allotment-import','Allotment Report Import','Allow access to Allotment Report Import'),
(UUID(),'page.gate-pass','Gate Pass','Allow access to Gate Pass');
CREATE TABLE company_settings (
 id INT PRIMARY KEY DEFAULT 1, company_name VARCHAR(255), brand VARCHAR(255), gstin VARCHAR(100), address TEXT, phone VARCHAR(100), email VARCHAR(255), gate_pass_note TEXT,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE system_settings (
 id CHAR(36) PRIMARY KEY, setting_key VARCHAR(255) UNIQUE NOT NULL, setting_value TEXT, description TEXT,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE import_configuration (
 id CHAR(36) PRIMARY KEY, import_type VARCHAR(100) UNIQUE NOT NULL, target_table VARCHAR(100), active TINYINT(1) NOT NULL DEFAULT 1,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE audit_logs (
 id CHAR(36) PRIMARY KEY, actor_id CHAR(36), actor_username VARCHAR(100), action VARCHAR(255) NOT NULL, module VARCHAR(255), entity_type VARCHAR(255),
 entity_id TEXT, details TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX(created_at), INDEX(actor_id)
) ENGINE=InnoDB;

INSERT INTO company_settings(id,company_name,brand) VALUES(1,'Kothari Hyundai','Hyundai');

-- Default admin. Change password immediately after first login.
INSERT INTO user_profiles(id,username,full_name,email,role_id,all_locations,active,password_hash,password_display)
SELECT UUID(),'admin','Administrator','admin@kotharihyundai.com',id,1,1,
'$2y$12$cAlmIC3wzWc6MIs4AK821eQpOPYgd2MgsDad5FGJr9xH65BAvMGvi','Kcpl@123'
FROM roles WHERE name='Admin' LIMIT 1;

CREATE OR REPLACE VIEW dashboard_stock_summary AS
SELECT COUNT(*) total_count,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%' THEN 1 ELSE 0 END) pending_order,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%transit%' OR (COALESCE(manual_purchase_entry,0)=1 AND LOWER(COALESCE(status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(status,'')) NOT LIKE '%cancel%') THEN 1 ELSE 0 END) in_transit,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%stock%' THEN 1 ELSE 0 END) available_stock,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%not%deliver%' OR LOWER(COALESCE(status,'')) LIKE '%bill%' THEN 1 ELSE 0 END) sales_not_delivered,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%deliver%' THEN 1 ELSE 0 END) delivered,
COALESCE(SUM(stock_value),0) stock_value FROM vehicles;

CREATE OR REPLACE VIEW location_stock_report AS
SELECT CASE
  WHEN LOWER(COALESCE(v.status,'')) LIKE '%transit%'
    OR (COALESCE(v.manual_purchase_entry,0)=1 AND LOWER(COALESCE(v.status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%cancel%')
    THEN 'In Transit'
  ELSE COALESCE(l.location_name,v.delivery_location,v.sales_location,'Unassigned')
END location_name,
COUNT(v.id) vehicle_count,
COALESCE(SUM(v.stock_value),0) stock_value
FROM vehicles v LEFT JOIN locations l ON l.id=v.location_id
GROUP BY CASE
  WHEN LOWER(COALESCE(v.status,'')) LIKE '%transit%'
    OR (COALESCE(v.manual_purchase_entry,0)=1 AND LOWER(COALESCE(v.status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(v.status,'')) NOT LIKE '%cancel%')
    THEN 'In Transit'
  ELSE COALESCE(l.location_name,v.delivery_location,v.sales_location,'Unassigned')
END;
CREATE OR REPLACE VIEW model_stock_report AS SELECT COALESCE(NULLIF(TRIM(model),''),'Unknown') model,COUNT(*) vehicle_count,COALESCE(SUM(stock_value),0) stock_value FROM vehicles GROUP BY COALESCE(NULLIF(TRIM(model),''),'Unknown');
CREATE OR REPLACE VIEW finance_stock_report AS SELECT COALESCE(NULLIF(TRIM(finance_company),''),'Unknown') finance_company,COUNT(*) vehicle_count,COALESCE(SUM(stock_value),0) stock_value FROM vehicles GROUP BY COALESCE(NULLIF(TRIM(finance_company),''),'Unknown');
CREATE OR REPLACE VIEW dealer_code_stock_report AS SELECT COALESCE(NULLIF(TRIM(dealer_code),''),'Unknown') dealer_code,COUNT(*) vehicle_count,COALESCE(SUM(stock_value),0) stock_value FROM vehicles GROUP BY COALESCE(NULLIF(TRIM(dealer_code),''),'Unknown');
CREATE OR REPLACE VIEW aging_report AS SELECT v.*,DATEDIFF(CURDATE(),COALESCE(v.purchase_date,v.order_date,CURDATE())) aging_days FROM vehicles v WHERE LOWER(COALESCE(v.status,'')) NOT LIKE '%deliver%';
CREATE OR REPLACE VIEW in_transit_report AS
SELECT * FROM vehicles
WHERE LOWER(COALESCE(status,'')) LIKE '%transit%'
   OR (COALESCE(manual_purchase_entry,0)=1 AND LOWER(COALESCE(status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(status,'')) NOT LIKE '%cancel%');
CREATE OR REPLACE VIEW pending_order_report AS
SELECT * FROM vehicles
WHERE LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%';
CREATE OR REPLACE VIEW delivery_report AS
SELECT COALESCE(d.delivery_no,v.delivery_no,v.grn_no) delivery_no,COALESCE(d.delivery_date,v.delivery_date) delivery_date,v.id vehicle_id,v.vin,
COALESCE(d.model,v.model) model,COALESCE(v.tally_customer_name,d.customer_name) customer_name,COALESCE(d.finance_company,v.finance_company) finance_company,
COALESCE(d.delivery_location,v.delivery_location,l.location_name) location_name
FROM vehicles v LEFT JOIN deliveries d ON d.vehicle_id=v.id LEFT JOIN locations l ON l.id=v.location_id
WHERE LOWER(COALESCE(v.status,'')) LIKE '%deliver%';
CREATE OR REPLACE VIEW gate_movement_report AS
SELECT gm.*,COALESCE(gm.receipt_dt,gm.created_at) movement_time,
CASE WHEN UPPER(COALESCE(gm.movement_type,''))='OUT' THEN gm.location_name ELSE NULL END to_location,
CASE WHEN UPPER(COALESCE(gm.movement_type,''))='OUT' THEN NULL ELSE gm.location_name END from_location
FROM gate_movements gm;

/* ==================================================== */
/* PENDING_ORDER_CANCELLED_FILTER.sql */
/* ==================================================== */
USE `kothari_kcpl_dvms`;

CREATE OR REPLACE VIEW dashboard_stock_summary AS
SELECT COUNT(*) total_count,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%' THEN 1 ELSE 0 END) pending_order,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%transit%' OR (COALESCE(manual_purchase_entry,0)=1 AND LOWER(COALESCE(status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(status,'')) NOT LIKE '%cancel%') THEN 1 ELSE 0 END) in_transit,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%stock%' THEN 1 ELSE 0 END) available_stock,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%not%deliver%' OR LOWER(COALESCE(status,'')) LIKE '%bill%' THEN 1 ELSE 0 END) sales_not_delivered,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%deliver%' THEN 1 ELSE 0 END) delivered,
COALESCE(SUM(stock_value),0) stock_value FROM vehicles;

CREATE OR REPLACE VIEW pending_order_report AS
SELECT * FROM vehicles
WHERE LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%';

/* ==================================================== */
/* TALLY_CUSTOMER_NAME.sql */
/* ==================================================== */
-- Add a separate Sales/Tally customer name without changing Order customer_name.
SET @tally_customer_column_exists = (
  SELECT COUNT(*)
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'vehicles'
    AND column_name = 'tally_customer_name'
);

SET @tally_customer_ddl = IF(
  @tally_customer_column_exists > 0,
  'SELECT ''tally_customer_name column already exists''',
  'ALTER TABLE vehicles ADD COLUMN tally_customer_name TEXT NULL'
);

PREPARE tally_customer_stmt FROM @tally_customer_ddl;
EXECUTE tally_customer_stmt;
DEALLOCATE PREPARE tally_customer_stmt;

-- Preserve legacy Tally names stored in customer_name where Sales data is present.
UPDATE vehicles
SET tally_customer_name = customer_name
WHERE tally_customer_name IS NULL
  AND customer_name IS NOT NULL
  AND (bill_date IS NOT NULL OR bill_no IS NOT NULL OR sales_location IS NOT NULL OR sales_imported_at IS NOT NULL);

CREATE OR REPLACE VIEW delivery_report AS
SELECT COALESCE(d.delivery_no,v.delivery_no,v.grn_no) delivery_no,COALESCE(d.delivery_date,v.delivery_date) delivery_date,v.id vehicle_id,v.vin,
COALESCE(d.model,v.model) model,COALESCE(v.tally_customer_name,d.customer_name) customer_name,COALESCE(d.finance_company,v.finance_company) finance_company,
COALESCE(d.delivery_location,v.delivery_location,l.location_name) location_name
FROM vehicles v LEFT JOIN deliveries d ON d.vehicle_id=v.id LEFT JOIN locations l ON l.id=v.location_id
WHERE LOWER(COALESCE(v.status,'')) LIKE '%deliver%';

/* ==================================================== */
/* update_admin.sql */
/* ==================================================== */
-- Kothari Hyundai DVMS: update existing installation to the requested Admin login.
-- Run this file ONCE in phpMyAdmin while kothari_kcpl_dvms is selected.
-- It does not drop tables or delete vehicle data.

START TRANSACTION;

UPDATE user_profiles
SET password_hash='$2y$12$cAlmIC3wzWc6MIs4AK821eQpOPYgd2MgsDad5FGJr9xH65BAvMGvi',
    password_display='Kcpl@123',
    active=1
WHERE LOWER(username)='admin';

DELETE FROM user_profiles
WHERE LOWER(username)='admin2'
  AND EXISTS (SELECT 1 FROM user_profiles WHERE LOWER(username)='admin');

UPDATE user_profiles
SET username='admin',
    password_hash='$2y$12$cAlmIC3wzWc6MIs4AK821eQpOPYgd2MgsDad5FGJr9xH65BAvMGvi',
    password_display='Kcpl@123',
    active=1
WHERE LOWER(username)='admin2';

COMMIT;

/* ==================================================== */
/* upgrade_role_permissions.sql */
/* ==================================================== */
-- Run once on an existing database after upgrade_user_permissions.sql.
-- This supports role-level per-page allow/deny overrides.
ALTER TABLE role_permissions
  ADD COLUMN allowed TINYINT(1) NOT NULL DEFAULT 1;

/* ==================================================== */
/* upgrade_user_permissions.sql */
/* ==================================================== */
-- DVMS permissions upgrade for an EXISTING database. Safe to run once; does not drop live data.
USE `kothari_kcpl_dvms`;

CREATE TABLE IF NOT EXISTS user_permissions (
 user_id CHAR(36) NOT NULL, permission_id CHAR(36) NOT NULL, allowed TINYINT(1) NOT NULL DEFAULT 1,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,permission_id),
 CONSTRAINT fk_user_permissions_user FOREIGN KEY(user_id) REFERENCES user_profiles(id) ON DELETE CASCADE,
 CONSTRAINT fk_user_permissions_permission FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT IGNORE INTO permissions(id,code,name,description) VALUES
(UUID(),'dashboard.view','Dashboard','View dashboard'),
(UUID(),'vehicle.view','Vehicle View','View vehicle inventory and VIN search'),
(UUID(),'vehicle.update','Vehicle Update','Update vehicle and allotment records'),
(UUID(),'import.order','Order Import','Import order reports'),
(UUID(),'import.purchase','Purchase Import','Import purchase reports'),
(UUID(),'import.sales','Sales Import','Import sales reports'),
(UUID(),'gate.inout','Gate In-Out','Manage vehicle IN/OUT movements'),
(UUID(),'gate.pass','Gate Pass','View and manage gate passes'),
(UUID(),'delivery.manage','Delivery Management','Manage delivery records'),
(UUID(),'reports.view','Reports','View and export reports'),
(UUID(),'value.view','Financial Values','View stock and financial values'),
(UUID(),'users.manage','User Management','Create and manage users'),
(UUID(),'permissions.manage','Permissions Management','Manage role and user permissions'),
(UUID(),'settings.manage','Settings Management','Manage system settings');

INSERT IGNORE INTO permissions(id,code,name,description)
VALUES(UUID(),'delivery.bulk','Bulk Delivery','Allow bulk vehicle delivery for users with this permission');

INSERT IGNORE INTO permissions(id,code,name,description) VALUES
(UUID(),'page.dashboard','Dashboard','Allow access to the Dashboard page'),
(UUID(),'page.vehicles','Vehicle Stock','Allow access to the Vehicle Stock page'),
(UUID(),'page.search','Search by VIN No.','Allow access to VIN search'),
(UUID(),'page.timeline','View Timeline','Allow access to vehicle timelines'),
(UUID(),'page.data-import','Data Import','Allow access to Data Import'),
(UUID(),'page.manual-purchase','Manual Purchase Entry','Allow access to Manual Purchase Entry'),
(UUID(),'page.import-data','Imported Data','Allow access to Imported Data'),
(UUID(),'page.import-history','Import History','Allow access to Import History'),
(UUID(),'page.bhilarwadi','Bhilarewadi Vehicle In','Allow access to Bhilarewadi vehicle IN'),
(UUID(),'page.bhilarwadi-bulk','Bhilarewadi Vehicle In â€” Bulk','Allow access to bulk Bhilarewadi vehicle IN'),
(UUID(),'page.gate','Vehicle In/ Out','Allow access to Vehicle IN/OUT'),
(UUID(),'page.gate-bulk','Vehicle In/ Out â€” Bulk','Allow access to bulk Vehicle IN/OUT'),
(UUID(),'page.register','In-Out Register','Allow access to the In-Out Register'),
(UUID(),'page.allotment-entry','Allotment Entry','Allow access to Allotment Entry'),
(UUID(),'page.allotment-vehicles','Allotment Vehicles','Allow access to Allotment Vehicles'),
(UUID(),'page.delivery-entry','Manual Delivery','Allow access to Manual Delivery'),
(UUID(),'page.bulk-delivery','Bulk Delivery','Allow access to Bulk Delivery'),
(UUID(),'page.delivered','Delivered Vehicles','Allow access to Delivered Vehicles'),
(UUID(),'page.stock-report','Stock Report','Allow access to Stock Report'),
(UUID(),'page.location-report','Location wise Stock','Allow access to Location wise Stock'),
(UUID(),'page.model-report','Model wise Stock','Allow access to Model wise Stock'),
(UUID(),'page.finance-report','Finance wise Free Stock','Allow access to Finance wise Free Stock'),
(UUID(),'page.aging-report','Aging Report','Allow access to Aging Report'),
(UUID(),'page.delivery-report','Delivery Report','Allow access to Delivery Report'),
(UUID(),'page.pending-report','Pending Order Report','Allow access to Pending Order Report'),
(UUID(),'page.transit-report','In Transit Report','Allow access to In Transit Report'),
(UUID(),'page.arriving-report','Arriving Vehicles','Allow access to Arriving Vehicles'),
(UUID(),'page.gate-report','Gate Movement Report','Allow access to Gate Movement Report'),
(UUID(),'page.dealer-report','Dealer-wise Free Stock','Allow access to Dealer-wise Free Stock'),
(UUID(),'page.allotment-report','Allotment Report','Allow access to Allotment Report'),
(UUID(),'page.bhilarwadi-documents','Bhilarewadi Documents','Allow access to Bhilarewadi Documents'),
(UUID(),'page.users','Users & Roles','Allow access to Users & Roles'),
(UUID(),'page.permissions','Permissions','Allow access to Permissions'),
(UUID(),'page.audit','Audit Logs','Allow access to Audit Logs'),
(UUID(),'page.company','Company','Allow access to Company settings'),
(UUID(),'page.locations','Locations','Allow access to Locations settings'),
(UUID(),'page.import-config','Import Configuration','Allow access to Import Configuration'),
(UUID(),'page.system-settings','System Settings','Allow access to System Settings'),
(UUID(),'page.status','Current Status','Allow access to Current Status'),
(UUID(),'page.documents','Vehicle Documents','Allow access to vehicle documents'),
(UUID(),'page.order-import','Order Report Import','Allow access to Order Report Import'),
(UUID(),'page.purchase-import','Purchase Report Import','Allow access to Purchase Report Import'),
(UUID(),'page.sales-import','Sales Report Import','Allow access to Sales Report Import'),
(UUID(),'page.delivery-import','Delivery Report Import','Allow access to Delivery Report Import'),
(UUID(),'page.allotment-import','Allotment Report Import','Allow access to Allotment Report Import'),
(UUID(),'page.gate-pass','Gate Pass','Allow access to Gate Pass');

INSERT IGNORE INTO permissions(id,code,name,description)
SELECT UUID(),CONCAT(code,'.view'),CONCAT(name,' â€” View'),CONCAT('View access to ',name)
FROM permissions
WHERE code LIKE 'page.%' AND code NOT LIKE 'page.%.view' AND code NOT LIKE 'page.%.change';

INSERT IGNORE INTO permissions(id,code,name,description)
SELECT UUID(),CONCAT(code,'.change'),CONCAT(name,' â€” Change'),CONCAT('Change access to ',name)
FROM permissions
WHERE code LIKE 'page.%' AND code NOT LIKE 'page.%.view' AND code NOT LIKE 'page.%.change';

