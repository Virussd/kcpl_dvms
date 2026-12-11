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
(UUID(),'page.bhilarwadi-bulk','Bhilarewadi Vehicle In — Bulk','Allow access to bulk Bhilarewadi vehicle IN'),
(UUID(),'page.gate','Vehicle In/ Out','Allow access to Vehicle IN/OUT'),
(UUID(),'page.gate-bulk','Vehicle In/ Out — Bulk','Allow access to bulk Vehicle IN/OUT'),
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
SELECT UUID(),CONCAT(code,'.view'),CONCAT(name,' — View'),CONCAT('View access to ',name)
FROM permissions
WHERE code LIKE 'page.%' AND code NOT LIKE 'page.%.view' AND code NOT LIKE 'page.%.change';

INSERT IGNORE INTO permissions(id,code,name,description)
SELECT UUID(),CONCAT(code,'.change'),CONCAT(name,' — Change'),CONCAT('Change access to ',name)
FROM permissions
WHERE code LIKE 'page.%' AND code NOT LIKE 'page.%.view' AND code NOT LIKE 'page.%.change';
