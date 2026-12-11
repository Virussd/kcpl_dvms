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
