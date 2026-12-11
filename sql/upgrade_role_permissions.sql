-- Run once on an existing database after upgrade_user_permissions.sql.
-- This supports role-level per-page allow/deny overrides.
ALTER TABLE role_permissions
  ADD COLUMN allowed TINYINT(1) NOT NULL DEFAULT 1;
