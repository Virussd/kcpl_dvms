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
