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
