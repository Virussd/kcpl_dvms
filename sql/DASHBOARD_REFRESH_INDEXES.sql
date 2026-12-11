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

SET @dashboard_vehicle_status_index_sql = IF(
  EXISTS(
    SELECT 1
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'vehicles'
      AND index_name = 'idx_vehicles_dashboard_status_location'
  ),
  'SELECT ''Dashboard vehicle status index already exists'' AS message',
  'ALTER TABLE vehicles ADD INDEX idx_vehicles_dashboard_status_location (location_id,status(30),order_status(30),manual_purchase_entry)'
);
PREPARE dashboard_vehicle_status_index_stmt FROM @dashboard_vehicle_status_index_sql;
EXECUTE dashboard_vehicle_status_index_stmt;
DEALLOCATE PREPARE dashboard_vehicle_status_index_stmt;

SET @dashboard_gate_latest_index_sql = IF(
  EXISTS(
    SELECT 1
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'gate_movements'
      AND index_name = 'idx_gm_vehicle_created_movement'
  ),
  'SELECT ''Dashboard gate latest index already exists'' AS message',
  'ALTER TABLE gate_movements ADD INDEX idx_gm_vehicle_created_movement (vehicle_id, created_at, receipt_dt, movement_type(10), id)'
);
PREPARE dashboard_gate_latest_index_stmt FROM @dashboard_gate_latest_index_sql;
EXECUTE dashboard_gate_latest_index_stmt;
DEALLOCATE PREPARE dashboard_gate_latest_index_stmt;