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
