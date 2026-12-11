-- Run once on an existing database after taking a database backup.
-- Confirm locations does not already contain a separate Bhilarewadi row first;
-- location IDs and user assignments are preserved by renaming the existing row.
START TRANSACTION;

UPDATE locations
SET location_name = 'Bhilarewadi', updated_at = NOW()
WHERE LOWER(TRIM(location_name)) = 'bhilarwadi';

UPDATE vehicles
SET sales_location = 'Bhilarewadi'
WHERE LOWER(TRIM(sales_location)) = 'bhilarwadi';

UPDATE vehicles
SET delivery_location = 'Bhilarewadi'
WHERE LOWER(TRIM(delivery_location)) = 'bhilarwadi';

UPDATE deliveries
SET delivery_location = 'Bhilarewadi'
WHERE LOWER(TRIM(delivery_location)) = 'bhilarwadi';

UPDATE gate_movements
SET gate_name = 'Bhilarewadi'
WHERE LOWER(TRIM(gate_name)) = 'bhilarwadi';

UPDATE gate_movements
SET location_name = 'Bhilarewadi'
WHERE LOWER(TRIM(location_name)) = 'bhilarwadi';

UPDATE vehicle_timeline
SET location_name = 'Bhilarewadi'
WHERE LOWER(TRIM(location_name)) = 'bhilarwadi';

UPDATE permissions
SET name = CASE code
      WHEN 'page.bhilarwadi' THEN 'Bhilarewadi Vehicle In'
      WHEN 'page.bhilarwadi-bulk' THEN 'Bhilarewadi Vehicle In — Bulk'
      WHEN 'page.bhilarwadi-documents' THEN 'Bhilarewadi Documents'
    END,
    description = CASE code
      WHEN 'page.bhilarwadi' THEN 'Allow access to Bhilarewadi vehicle IN'
      WHEN 'page.bhilarwadi-bulk' THEN 'Allow access to bulk Bhilarewadi vehicle IN'
      WHEN 'page.bhilarwadi-documents' THEN 'Allow access to Bhilarewadi Documents'
    END
WHERE code IN ('page.bhilarwadi','page.bhilarwadi-bulk','page.bhilarwadi-documents');

COMMIT;
