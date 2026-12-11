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
