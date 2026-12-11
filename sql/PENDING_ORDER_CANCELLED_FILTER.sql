USE `kothari_kcpl_dvms`;

CREATE OR REPLACE VIEW dashboard_stock_summary AS
SELECT COUNT(*) total_count,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%' THEN 1 ELSE 0 END) pending_order,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%transit%' OR (COALESCE(manual_purchase_entry,0)=1 AND LOWER(COALESCE(status,'')) NOT LIKE '%stock%' AND LOWER(COALESCE(status,'')) NOT LIKE '%deliver%' AND LOWER(COALESCE(status,'')) NOT LIKE '%cancel%') THEN 1 ELSE 0 END) in_transit,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%stock%' THEN 1 ELSE 0 END) available_stock,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%not%deliver%' OR LOWER(COALESCE(status,'')) LIKE '%bill%' THEN 1 ELSE 0 END) sales_not_delivered,
SUM(CASE WHEN LOWER(COALESCE(status,'')) LIKE '%deliver%' THEN 1 ELSE 0 END) delivered,
COALESCE(SUM(stock_value),0) stock_value FROM vehicles;

CREATE OR REPLACE VIEW pending_order_report AS
SELECT * FROM vehicles
WHERE LOWER(COALESCE(status,'')) LIKE '%pending%'
  AND LOWER(COALESCE(order_status,'')) NOT LIKE '%cancel%';