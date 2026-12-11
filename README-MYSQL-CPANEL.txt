# Kothari Hyundai Vehicle Inventory - cPanel PHP + MySQL

## What changed
- Frontend `index.html`, CSS, screens and existing JavaScript are retained.
- MySQL backend and MySQL Edge Functions were removed.
- Added `api.php` as the PHP/MySQL backend.
- Added `sql/mysql.sql` for phpMyAdmin/MySQL 8.
- Added `js/mysql-client.js` compatibility layer so existing application screens keep their current database calls.
- PWA files remain relative-path safe for `/` or `/website/` deployment.

## cPanel setup
1. Create a MySQL database in cPanel.
2. Create a MySQL database user and assign it ALL PRIVILEGES to that database.
3. Open phpMyAdmin and import `sql/mysql.sql`.
4. Open `api.php` and change:
   - `your cPanel MySQL username` to your MySQL username
   - `your cPanel MySQL password` to your MySQL password
   - `kothari_kcpl_dvms` is the database used in this package
5. Upload the whole ZIP contents to `public_html/` or `public_html/website/`.
6. Open the website URL (for example `https://your-domain/website/`). Do not open `index.html` directly from your computer; the MySQL API requires PHP on a web server.
7. Default first login:
   Username: `admin`
   Password: `Kcpl@123`
8. Change the admin password from the Profile/Change Password screen immediately.

## Important
Do not put MySQL username/password in JavaScript. They must stay in `api.php`.
For better security, move the DB constants to a file outside `public_html` if your hosting supports it.

## PWA
The existing manifest/service worker use relative paths. If deployed under `/website/`, install the app from:
`https://your-domain/website/`
and not from a direct `/index.html` URL.

## Dashboard refresh
Dashboard data refreshes automatically when its five-minute cache expires while the dashboard is open. The refresh icon spins during an update; click it to refresh manually at any time.

Existing database already imported? Do NOT re-import `sql/mysql.sql` if it contains live data. Instead run `sql/update_admin.sql` once in phpMyAdmin to change admin2 to admin with the requested password.


## Upgrade existing live database for this version
- Do NOT re-import `sql/mysql.sql` into a live database because it drops existing tables.
- Back up the database, then run `sql/RENAME_BHILARWADI_TO_BHILAREWADI.sql` once to rename the existing location and historical location text without changing location IDs. If a separate Bhilarewadi location row already exists, merge the two locations before running the migration.
- Import `sql/upgrade_user_permissions.sql` in phpMyAdmin with `kothari_kcpl_dvms` selected. This adds user-wise permission overrides, individual page permissions for every menu option, and ensures permission codes exist. Use the Permissions page → User-wise Permissions to select options for each user. Import pages are limited to Admin and individually permitted users.
- Import `sql/upgrade_role_permissions.sql` once to enable page-by-page role permissions with explicit allow/deny settings. The Permissions page then shows general permissions and all available page options; import page permissions remain user-specific and user-wise settings override role access.
- Import `sql/MANUAL_PURCHASE_TRACKING.sql` in phpMyAdmin with `kothari_kcpl_dvms` selected. This adds the Manual Purchase marker and tags existing manually entered vehicles from audit history.
- `sql/DELIVERY_REPORT_IMPORT_TRACKING.sql` adds the Delivery Report import tracking column when needed.
- Run `sql/PENDING_ORDER_CANCELLED_FILTER.sql` in phpMyAdmin to update the live dashboard Pending Order count and Pending Order report so cancelled orders are excluded.
- Run `sql/DASHBOARD_REFRESH_INDEXES.sql` in phpMyAdmin to speed up dashboard refreshes on existing databases.
- `sql/ADD_BOPODI_LOCATION.sql` adds and activates Bopodi in an existing live database so it appears in location lists and the dashboard.
- Upload/replace the updated files from this ZIP, then hard-refresh the website (Ctrl+F5).
- Assign Bhilarewadi as the Location when creating a user who should see “Bhilarewadi Vehicle In”.

## Vehicle status flow
- Active Order Report rows are set to Pending Order, including rows marked Invoiced. Cancelled rows are retained with Cancelled status and excluded from Pending Order lists and stock counts; importing them as active again restores Pending Order status.
- Purchase Report matches Order No first (VIN is the fallback), updates the existing order, and moves Pending Order to In Transit.
- Bhilarewadi IN moves eligible vehicles to Free Stock (stored as `In Stock`). Sales Report moves purchased vehicles to Tally Done, and Delivery moves Tally Done vehicles to Delivered.
- Gate IN keeps Tally Done, Delivered, and Cancelled statuses unchanged.

## Bhilarewadi documents
- New Bhilarewadi Vehicle In photo/PDF uploads use documents.php and are stored under private_bhilarewadi_docs/<CHASSIS>/. Do not expose the private folder publicly.
- Photos and PDFs remain available from the DVMS to authorized users. Automatic PC/NAS synchronization and server-side expiry cleanup are not included.
