ALTER TABLE `kothari_kcpl_dvms`.`user_profiles`
  ADD COLUMN location_ids JSON NULL;

UPDATE `kothari_kcpl_dvms`.`user_profiles`
SET location_ids = JSON_ARRAY(location_id)
WHERE location_id IS NOT NULL;
