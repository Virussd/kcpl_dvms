"use strict";

const BACKUP_FORMAT = "KH_VEHICLE_INVENTORY_BACKUP";
const BACKUP_VERSION = 2;
const BACKUP_NULL = "__KH_NULL__";
const BACKUP_JSON = "__KH_JSON__";
const BACKUP_STRING = "__KH_STRING__";
const BACKUP_ENCRYPTED = "__KH_AES256GCM__";
const BACKUP_KDF = "PBKDF2-SHA256/AES-256-GCM/310000";
const BACKUP_PASSWORDS_OMITTED = "NOT_INCLUDED";
const BACKUP_KDF_ITERATIONS = 310000;
const BACKUP_BATCH_SIZE = 200;
const BACKUP_TABLES = [
  {name:"locations", key:["id"]},
  {name:"roles", key:["id"]},
  {name:"permissions", key:["id"]},
  {name:"role_permissions", key:["role_id","permission_id"]},
  {name:"user_permissions", key:["user_id","permission_id"]},
  {name:"company_settings", key:["id"]},
  {name:"system_settings", key:["setting_key"]},
  {name:"import_configuration", key:["import_type"]},
  {name:"vehicles", key:["id"]},
  {name:"deliveries", key:["id"]},
  {name:"gate_movements", key:["id"]},
  {name:"vehicle_timeline", key:["id"]},
  {name:"import_batches", key:["id"]},
  {name:"audit_logs", key:["id"]},
  {name:"user_profiles", key:["id"]}
];
let RESTORE_PREVIEW = null;

function renderBackupRestore(){
  if(!state.isAdmin){ renderDenied(); return; }
  $("content").innerHTML = `<div class="panel backup-panel">
    <div class="panel-head"><h3>Backup & Restore</h3></div>
    <p class="form-help">सर्व उपलब्ध application records, user profiles, roles आणि settings backup मध्ये घेतले जातील. Login passwords, photos, PDFs आणि gate-pass files backup/restore होत नाहीत. User accounts restore करण्यासाठी त्यांचे MySQL Auth accounts आधीपासून अस्तित्वात असणे आवश्यक आहे.</p>
    <section class="backup-section">
      <h4>Excel Backup & Restore</h4>
      <p class="form-help">Excel backup मध्ये user profiles चे display-password field passphrase ने encrypt केले जाते. हा passphrase सुरक्षित ठेवा; त्याशिवाय अशा workbook चे restore होणार नाही.</p>
      <label class="backup-label" for="backupExportPass">Excel backup passphrase (minimum 12 characters)</label><input id="backupExportPass" type="password" autocomplete="new-password">
      <label class="backup-label" for="backupExportConfirm">Confirm passphrase</label><input id="backupExportConfirm" type="password" autocomplete="new-password">
      <div class="backup-actions"><button class="primary-btn" type="button" id="backupDownload">⬇ Download Excel Backup</button></div>
      <div id="backupExcelMessage" class="message" aria-live="polite"></div>
      <label for="backupFile">Restore from Excel workbook (.xlsx)</label><input id="backupFile" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">
      <label class="backup-label" for="backupRestorePass">Excel backup passphrase (if requested)</label><input id="backupRestorePass" type="password" autocomplete="current-password">
      <div class="backup-actions"><button class="secondary-btn" type="button" id="backupPreviewButton">Validate Excel Backup</button><button class="primary-btn" type="button" id="backupRestore" disabled>Restore Excel Backup</button></div>
      <div id="backupMessage" class="message" aria-live="polite"></div><div id="backupPreview"></div>
    </section>
    </div>`;
  $("backupDownload").addEventListener("click", createDataBackup);
  $("backupPreviewButton").addEventListener("click", previewDataBackup);
  $("backupRestore").addEventListener("click", restoreDataBackup);
  $("backupFile").addEventListener("change", () => {
    RESTORE_PREVIEW = null;
    $("backupRestore").disabled = true;
    $("backupRestorePass").value = "";
    $("backupPreview").innerHTML = "";
    $("backupMessage").textContent = "";
    $("backupMessage").className = "message";
  });
  $("backupRestorePass").addEventListener("input", () => {
    RESTORE_PREVIEW = null;
    $("backupRestore").disabled = true;
    $("backupPreview").replaceChildren();
  });
  $("backupExportPass").addEventListener("input", () => { $("backupExcelMessage").textContent = ""; });
  $("backupExportConfirm").addEventListener("input", () => { $("backupExcelMessage").textContent = ""; });
}
function backupExcelStatus(message, type = ""){
  const el = $("backupExcelMessage");
  if(!el) return;
  el.textContent = message;
  el.className = "message" + (type ? " " + type : "");
}
function backupStatus(message, type = ""){
  const el = $("backupMessage");
  if(!el) return;
  el.textContent = message;
  el.className = "message" + (type ? " " + type : "");
}
function backupCrypto(){
  if(!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) throw new Error("Secure encryption is unavailable in this browser. Open the app over HTTPS and try again.");
  return globalThis.crypto;
}
function backupBase64(bytes){
  let binary = "";
  for(let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function backupUnbase64(value){
  const binary = atob(value);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}
function backupRandom(length){
  const bytes = new Uint8Array(length);
  backupCrypto().getRandomValues(bytes);
  return bytes;
}
async function deriveBackupKey(passphrase, salt){
  if(typeof passphrase !== "string" || passphrase.length < 12) throw new Error("Use a backup passphrase of at least 12 characters.");
  const cryptoApi = backupCrypto(), material = await cryptoApi.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return cryptoApi.subtle.deriveKey({name:"PBKDF2", salt, iterations:BACKUP_KDF_ITERATIONS, hash:"SHA-256"}, material, {name:"AES-GCM", length:256}, false, ["encrypt","decrypt"]);
}
async function encryptProfilePassword(value, profileId, key){
  if(value === null || value === undefined || value === "") return BACKUP_NULL;
  const cryptoApi = backupCrypto(), iv = backupRandom(12), additionalData = new TextEncoder().encode(`user_profiles:${profileId}:password_display`);
  const ciphertext = new Uint8Array(await cryptoApi.subtle.encrypt({name:"AES-GCM", iv, additionalData}, key, new TextEncoder().encode(String(value))));
  const packed = new Uint8Array(iv.length + ciphertext.length); packed.set(iv); packed.set(ciphertext, iv.length);
  return BACKUP_ENCRYPTED + backupBase64(packed);
}
async function decryptProfilePassword(value, profileId, key){
  if(value === BACKUP_NULL) return null;
  if(typeof value !== "string" || !value.startsWith(BACKUP_ENCRYPTED)) throw new Error(`User profile ${profileId} contains an unencrypted password field. Create a new backup with this version.`);
  const packed = backupUnbase64(value.slice(BACKUP_ENCRYPTED.length));
  if(packed.length <= 28) throw new Error(`User profile ${profileId} has an invalid encrypted password field.`);
  const cryptoApi = backupCrypto(), iv = packed.slice(0,12), ciphertext = packed.slice(12);
  const additionalData = new TextEncoder().encode(`user_profiles:${profileId}:password_display`);
  try {
    const clear = await cryptoApi.subtle.decrypt({name:"AES-GCM", iv, additionalData}, key, ciphertext);
    return new TextDecoder("utf-8", {fatal:true}).decode(clear);
  } catch { throw new Error("Could not decrypt profile password fields. Check the passphrase and make sure the workbook was not modified."); }
}
function backupSafeRow(table, row){
  const omit = new Set(table.omit || []);
  return Object.fromEntries(Object.entries(row).filter(([key]) => !omit.has(key)));
}
function backupEncode(value){
  if(value === null || value === undefined) return BACKUP_NULL;
  if(typeof value === "string" && value.startsWith("__KH_")) return BACKUP_STRING + value;
  if(typeof value === "object") return BACKUP_JSON + JSON.stringify(value);
  return value;
}
function backupDecode(value){
  if(value === BACKUP_NULL) return null;
  if(typeof value !== "string") return value;
  if(value.startsWith(BACKUP_STRING)) return value.slice(BACKUP_STRING.length);
  if(value.startsWith(BACKUP_JSON)){
    try { return JSON.parse(value.slice(BACKUP_JSON.length)); }
    catch { throw new Error("Backup contains invalid JSON data."); }
  }
  return value;
}
async function fetchBackupTable(table){
  const rows = [];
  for(let from = 0; ; from += 1000){
    const {data, error} = await state.db.from(table.name).select("*").order(table.key[0]).range(from, from + 999);
    if(error) throw new Error(`${table.name}: ${error.message}`);
    const batch = data || [];
    rows.push(...batch.map(row => backupSafeRow(table, row)));
    if(batch.length < 1000) return rows;
    if(rows.length >= 1048575) throw new Error(`${table.name} exceeds Excel's per-sheet row limit.`);
  }
}
async function collectBackupContents(btn, encryptionKey, salt){
  const contents = [];
  const manifest = [
    ["Kothari Hyundai Backup", BACKUP_FORMAT],
    ["Version", BACKUP_VERSION],
    ["Created at", new Date().toISOString()],
    ["Table", "Record count"],
    ["Password field encryption", BACKUP_KDF],
    ["Encryption salt", backupBase64(salt)]
  ];
  for(let i = 0; i < BACKUP_TABLES.length; i++){
    const table = BACKUP_TABLES[i];
    btn.textContent = `Reading ${i + 1}/${BACKUP_TABLES.length}: ${table.name}…`;
    const rows = await fetchBackupTable(table);
    manifest.push([table.name, rows.length]);
    contents.push({table, rows});
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(manifest), "Backup Info");
  for(const {table, rows} of contents){
    const sheetRows = [];
    for(const row of rows){
      const output = {};
      for(const [key,value] of Object.entries(row)){
        output[key] = table.name === "user_profiles" && key === "password_display"
          ? encryptionKey ? await encryptProfilePassword(value, row.id, encryptionKey) : backupEncode(value)
          : backupEncode(value);
      }
      sheetRows.push(output);
    }
    const ws = sheetRows.length ? XLSX.utils.json_to_sheet(sheetRows) : XLSX.utils.aoa_to_sheet([["No records"]]);
    XLSX.utils.book_append_sheet(wb, ws, table.name);
  }
  return {wb, contents};
}
async function createDataBackup(){
  const btn = $("backupDownload");
  if(!state.isAdmin) return toast("Only Admin can create backups.","error");
  const passphrase = $("backupExportPass").value, confirmation = $("backupExportConfirm").value;
  if(passphrase.length < 12) return backupExcelStatus("Enter a backup passphrase of at least 12 characters.", "error");
  if(passphrase !== confirmation) return backupExcelStatus("Backup passphrases do not match.", "error");
  btn.disabled = true;
  backupExcelStatus("Collecting all application data, users and settings…");
  try {
    await ensureVendorLibrary("xlsx");
    const salt = backupRandom(16), encryptionKey = await deriveBackupKey(passphrase, salt);
    const {wb, contents} = await collectBackupContents(btn, encryptionKey, salt);
    const fileName = `kothari-hyundai-backup-${todayLocal()}.xlsx`;
    XLSX.writeFile(wb, fileName);
    logAudit("CREATE_BACKUP","administration","backup",null,{tables:contents.length, records:contents.reduce((n,x) => n + x.rows.length,0)});
    backupExcelStatus(`Excel backup downloaded: ${fileName}.`, "success");
    toast("Excel backup downloaded.","success");
  } catch(err){
    backupExcelStatus("Backup failed: " + (err.message || err), "error");
    toast("Backup failed: " + (err.message || err),"error");
  } finally {
    btn.disabled = false;
    btn.textContent = "⬇ Download Excel Backup";
    $("backupExportPass").value = "";
    $("backupExportConfirm").value = "";
  }
}
function readBackupManifest(wb){
  const ws = wb.Sheets["Backup Info"];
  if(!ws) throw new Error("Backup Info sheet is missing.");
  const rows = XLSX.utils.sheet_to_json(ws, {header:1, defval:""});
  if(rows[0]?.[1] !== BACKUP_FORMAT || Number(rows[1]?.[1]) !== BACKUP_VERSION) throw new Error("This is not a supported Kothari Hyundai backup workbook.");
  const manifest = new Map(), metadata = new Map(rows.slice(4).filter(row => ["Password field encryption","Encryption salt"].includes(String(row[0] || ""))).map(row => [String(row[0]), String(row[1] || "")]));
  const passwordEncryption = metadata.get("Password field encryption");
  if(![BACKUP_KDF,BACKUP_PASSWORDS_OMITTED].includes(passwordEncryption)) throw new Error("Backup password encryption metadata is missing or unsupported.");
  let salt = null;
  if(passwordEncryption === BACKUP_KDF){
    if(!metadata.get("Encryption salt")) throw new Error("Backup encryption salt is missing.");
    try { salt = backupUnbase64(metadata.get("Encryption salt")); }
    catch { throw new Error("Backup encryption salt is invalid."); }
    if(salt.length !== 16) throw new Error("Backup encryption salt is invalid.");
  }
  for(const row of rows.slice(4)){
    const name = String(row[0] || "");
    if(!name || metadata.has(name)) continue;
    const count = Number(row[1]);
    if(!Number.isSafeInteger(count) || count < 0 || manifest.has(name)) throw new Error("Backup table list is invalid.");
    manifest.set(name, count);
  }
  if(manifest.size !== BACKUP_TABLES.length || BACKUP_TABLES.some(t => !manifest.has(t.name))) throw new Error("Backup is incomplete or has an unsupported table list.");
  return {manifest,salt,passwordEncryption};
}
async function readBackupTable(wb, table, expectedCount, encryptionKey, passwordEncryption){
  const ws = wb.Sheets[table.name];
  if(!ws) throw new Error(`Backup sheet ${table.name} is missing.`);
  if(Object.keys(ws).some(key => !key.startsWith("!") && ws[key]?.f)) throw new Error(`${table.name} contains Excel formulas; use an unchanged backup workbook.`);
  if(expectedCount === 0) return [];
  const rows = XLSX.utils.sheet_to_json(ws, {defval:BACKUP_NULL, raw:true});
  if(rows.length !== expectedCount) throw new Error(`${table.name} row count does not match Backup Info.`);
  const decoded = [];
  for(let index = 0; index < rows.length; index++){
    const row = rows[index];
    const out = Object.fromEntries(Object.entries(row).map(([key,value]) => [key,backupDecode(value)]));
    if(table.name === "user_profiles" && Object.hasOwn(out, "password_display")){
      if(passwordEncryption === BACKUP_PASSWORDS_OMITTED) throw new Error("This passphrase-free backup must not contain profile display-password values.");
      if(typeof out.password_display === "string" && out.password_display.startsWith(BACKUP_ENCRYPTED)) out.password_display = await decryptProfilePassword(out.password_display, out.id, encryptionKey);
    }
    if(table.key.some(key => out[key] === null || out[key] === undefined || out[key] === "")) throw new Error(`${table.name} row ${index + 2} is missing key field ${table.key.join(", ")}.`);
    decoded.push(out);
  }
  return decoded;
}
async function parseBackupWorkbook(file, passphrase){
  await ensureVendorLibrary("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), {type:"array", cellDates:false, dense:false});
  const {manifest,salt,passwordEncryption} = readBackupManifest(wb);
  if(passwordEncryption === BACKUP_KDF && passphrase.length < 12) throw new Error("Enter the backup passphrase (at least 12 characters).");
  const encryptionKey = passwordEncryption === BACKUP_KDF ? await deriveBackupKey(passphrase, salt) : null, data = [];
  for(const table of BACKUP_TABLES) data.push({table, rows:await readBackupTable(wb, table, manifest.get(table.name), encryptionKey, passwordEncryption)});
  return data;
}
async function previewDataBackup(){
  const sourceFile = $("backupFile").files?.[0];
  const btn = $("backupPreviewButton");
  RESTORE_PREVIEW = null; $("backupRestore").disabled = true; $("backupPreview").innerHTML = "";
  if(!sourceFile) return backupStatus("Select an Excel workbook first.", "error");
  btn.disabled = true; backupStatus("Opening and validating backup…");
  try {
    await ensureVendorLibrary("xlsx");
    const data = await parseBackupWorkbook(sourceFile, $("backupRestorePass").value);
    RESTORE_PREVIEW = {file:sourceFile, sourceFile, counts:data.map(x => [x.table.name, x.rows.length])};
    const total = data.reduce((n,x) => n + x.rows.length, 0);
    $("backupPreview").innerHTML = `<div class="table-wrap">${table(["Table","Rows to add/update"],RESTORE_PREVIEW.counts)}</div><p class="form-help">${total.toLocaleString("en-IN")} rows validated. Current records not present in this workbook will remain unchanged.</p>`;
    backupStatus(`Backup validated: ${total.toLocaleString("en-IN")} rows ready.`, "success");
    $("backupRestore").disabled = false;
  } catch(err){ backupStatus("Backup validation failed: " + (err.message || err), "error"); }
  finally { btn.disabled = false; }
}
async function restoreDataBackup(){
  return restoreBackupSource();
}
async function restoreBackupSource(){
  if(!state.isAdmin) return toast("Only Admin can restore backups.","error");
  const preview = RESTORE_PREVIEW;
  const sourceFile = $("backupFile").files?.[0];
  const status = backupStatus;
  const button = $("backupRestore");
  const passphrase = $("backupRestorePass").value;
  if(!preview || preview.sourceFile !== sourceFile) return status("Validate the selected Excel backup before restoring.", "error");
  try {
    const data = await parseBackupWorkbook(preview.file, passphrase);
    await restoreBackupRows(data, button, status, $("backupPreview"), "Excel");
  } catch(err){
    status("Excel backup restore failed: " + (err.message || err), "error");
    toast("Excel backup restore failed: " + (err.message || err),"error");
  }
}
async function restoreBackupRows(data, button, status, previewElement, source){
  const total = data.reduce((n,item) => n + item.rows.length, 0);
  if(!confirm(`Restore ${total.toLocaleString("en-IN")} rows from this ${source} backup? Matching rows will be updated; existing extra rows will not be deleted. Attachments and Login passwords are not restored.`)) return;
  button.disabled = true;
  let completed = 0;
  try {
    for(const {table:meta, rows} of data){
      for(let from = 0; from < rows.length; from += BACKUP_BATCH_SIZE){
        const part = rows.slice(from, from + BACKUP_BATCH_SIZE);
        status(`Restoring ${meta.name}: ${Math.min(from + part.length, rows.length)}/${rows.length}…`);
        const {error} = await state.db.from(meta.name).upsert(part);
        if(error) throw new Error(`${meta.name}: ${error.message}`);
        completed += part.length;
      }
    }
    const vehicles = data.find(item => item.table.name === "vehicles")?.rows || [];
    for(let from = 0; from < vehicles.length; from += BACKUP_BATCH_SIZE){
      const part = vehicles.slice(from, from + BACKUP_BATCH_SIZE);
      status(`Restoring vehicle stock state: ${Math.min(from + part.length, vehicles.length)}/${vehicles.length}…`);
      const {error} = await state.db.from("vehicles").upsert(part);
      if(error) throw new Error(`vehicles: ${error.message}`);
    }
    logAudit("RESTORE_BACKUP","administration","backup",null,{records:completed,source});
    state.locations = null; invalidateVehicleCache(); invalidateGateMovementCache();
    status(`Restore completed: ${completed.toLocaleString("en-IN")} rows added or updated. No existing rows were deleted.`, "success");
    toast(`${source} backup restore completed.`,"success");
    previewElement.innerHTML += `<p class="message success">Restore completed. Refreshing application data…</p>`;
    if(source === "Excel") $("backupRestorePass").value = "";
    RESTORE_PREVIEW = null;
    setTimeout(() => window.location.reload(), 1800);
  } catch(err){
    status(`Restore stopped after ${completed.toLocaleString("en-IN")} rows: ${err.message || err}. You can safely retry this workbook; rows are upserted.`, "error");
    toast("Restore failed: " + (err.message || err),"error");
    button.disabled = false;
  }
}
