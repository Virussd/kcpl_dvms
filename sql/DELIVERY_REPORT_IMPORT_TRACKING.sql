-- Run once in the MySQL SQL Editor to distinguish Delivery Report imports
-- from Delivery Entry form records.
ALTER TABLE deliveries
  ADD COLUMN delivery_report_imported TINYINT(1) NOT NULL DEFAULT 0;
