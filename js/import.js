"use strict";
/* =====================================================================
   IMPORT: Order report -> Pending Order | Purchase report -> In Transit
           Allotment report -> Allotment | Sales report -> Tally Done
   Column mapping comes from EXCEL_FIELDS (js/fields.js) = Excel headings.
   ===================================================================== */
const IMPORT_TYPES = {
  "order-import":    {key:"ORDER",    status:"Pending Order", title:"Order Report Import"},
  "purchase-import": {key:"PURCHASE", status:"In Transit",    title:"Purchase Report Import"},
  "allotment-import":{key:"ALLOTMENT",status:"Allotment", title:"Allotment Report Import"},
  "sales-import":    {key:"SALES",    status:"Tally Done", title:"Sales Report Import"},
  "delivery-import": {key:"DELIVERY", status:"Delivered", title:"Delivery Report Import"}
};
const IMPORT_FORMAT_NAMES = {
  ORDER:"Order Report Format",
  PURCHASE:"Purchase Report Format",
  ALLOTMENT:"Allotment Report Format",
  SALES:"Sales Report Format",
  DELIVERY:"Delivery Report Format"
};
const importFormatFileName = key => `kothari-hyundai-${String(IMPORT_FORMAT_NAMES[key] || "Import Report Format").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}.xlsx`;
const PURCHASE_IMPORT_COLUMNS = ["main_dealer","dealer_code","hmi_invoice_date","hmi_invoice_no","excise_invoice_no","order_date","order_no","model","variant","color","vin","fsc","variant_code","engine_no","finance_company","departure_date","lot_number","transporter_name","transporter_vehicle_no","basic_price","freight_insurance","total_invoice_value","igst_pct","igst","cgst_pct","cgst","sgst_pct","sgst","comp_cess_pct","comp_cess","tcs_pct","tcs_value","hmi_invoice_amount","hsn_code","emission_type","quantity","grn_no","grn_date","sale_tax","fob_key"];
const IMPORT_COLUMNS = {
  ORDER:["order_date","order_no","pis_no","model","variant","color","order_amount","order_type","assigned_date","confirm_date","vin","order_status","customer_id","customer_name"],
  PURCHASE:PURCHASE_IMPORT_COLUMNS,
  ALLOTMENT:[...PURCHASE_IMPORT_COLUMNS,"allotment_customer_name","allotment_date"],
  SALES:["bill_date","vin","engine_no","tally_customer_name","bill_no","sales_location","model","variant","color","total_invoice_value"],
  DELIVERY:["main_dealer","dealer_code","excise_invoice_no","hmi_invoice_no","order_date","order_no","hmi_invoice_date","hmi_invoice_amount","bhilarwadi_in_date","model","variant","color","vin","basic_price","freight_insurance","total_invoice_value","gst","comp_cess","engine_no","finance_company","delivery_date","delivery_location","bill_date","bill_no","tally_customer_name"]
};
const SALES_REQUIRED_COLUMNS = ["bill_date","vin","tally_customer_name","bill_no","sales_location"];
const IMPORT_REQUIRED_COLUMNS = {
  ORDER: IMPORT_COLUMNS.ORDER,
  PURCHASE: IMPORT_COLUMNS.PURCHASE,
  ALLOTMENT: ["vin","allotment_customer_name","allotment_date"],
  SALES: SALES_REQUIRED_COLUMNS,
  DELIVERY: ["vin","delivery_date","delivery_location"]
};
const IMPORT_SOURCE_COLUMNS = {
  ORDER: IMPORT_COLUMNS.ORDER,
  PURCHASE: IMPORT_COLUMNS.PURCHASE,
  ALLOTMENT: IMPORT_COLUMNS.ALLOTMENT,
  SALES: IMPORT_COLUMNS.SALES,
  DELIVERY: IMPORT_COLUMNS.DELIVERY
};
const DELIVERY_COLUMN_LABELS = Object.fromEntries(IMPORT_COLUMNS.DELIVERY.map(k => [k,
  k === "bhilarwadi_in_date" ? "Bhilarewadi Vehicle IN Date" : k === "gst" ? "GST (IGST + CGST + SGST)" : k === "delivery_location" ? "Delivery Location" : FIELD_HEADING[k]
]));
const SALES_COLUMN_LABELS = {tally_customer_name:"Tally Customer Name"};
const IMPORT_CANONICAL_LABELS = {
  bill_no:"Tally Invoice No",
  customer_id:"Customer ID",
  dealer_code:"Dealer Code",
  engine_no:"Engine No.",
  excise_invoice_no:"Excise Invoice No",
  grn_no:"GRN No",
  hmi_invoice_no:"HMI Invoice No",
  order_no:"Order No",
  pis_no:"PIS No",
  transporter_vehicle_no:"Transporter Vehicle No.",
  vin:"VIN No."
};
const IMPORT_HEADING_ACRONYMS = new Set(["fob","fsc","gst","hmi","hsn","id","igst","cgst","sgst","pis","tcs","vin","grn"]);
function properImportHeading(value){
  return String(value || "").trim().replace(/\s+/g," ").replace(/[A-Za-z]+/g,word =>
    IMPORT_HEADING_ACRONYMS.has(word.toLowerCase())
      ? word.toUpperCase()
      : word[0].toUpperCase() + word.slice(1).toLowerCase()
  );
}
const importColumnLabel = (key, column) => properImportHeading(
  IMPORT_CANONICAL_LABELS[column] ||
  (key === "DELIVERY" ? DELIVERY_COLUMN_LABELS[column] : key === "SALES" ? SALES_COLUMN_LABELS[column] : null) ||
  FIELD_HEADING[column] || column
);
const importSourceHeading = (key, column) => importColumnLabel(key, column);
const importIsSerialHeader = (key, header) => key === "PURCHASE" && String(header).trim() === "Vin No";
async function downloadImportTemplate(key = null){
  try {
    await ensureVendorLibrary("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheets = key
      ? BULK_IMPORT_SHEETS.filter(([sheetKey]) => sheetKey === key)
      : bulkImportSheetList();
    if(!sheets.length) return toast("No import template is available for this import.","error");
    sheets.forEach(([sheetKey,sheetName]) => {
      const columns = IMPORT_SOURCE_COLUMNS[sheetKey];
      const headings = columns.map(column => importSourceHeading(sheetKey,column));
      const sheet = workbook.addWorksheet(sheetName);
      sheet.addRow(headings);
      sheet.views = [{state:"frozen",ySplit:1}];
      sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:headings.length}};
      sheet.getRow(1).height = 22;
      sheet.getRow(1).eachCell(cell => {
        cell.font = {name:"Arial",size:10,bold:true,color:{argb:"FF1F1F1F"}};
        cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FFD9D9D9"}};
        cell.alignment = {vertical:"middle",wrapText:true};
        cell.border = {bottom:{style:"thin",color:{argb:"FF808080"}}};
      });
      sheet.columns = columns.map((column,index) => ({
        key:column,
        width:Math.min(30,Math.max(12,headings[index].length + 3)),
        style:{
          font:{name:"Arial",size:10,color:{argb:"FF1F1F1F"}},
          ...(FIELD_TYPE[column] === "date" ? {numFmt:"dd/mm/yyyy"} : {})
        }
      }));
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = key ? importFormatFileName(key) : "kothari-hyundai-all-import-report-formats.xlsx";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch(error){
    console.error("Could not download formatted import template.",error);
    toast("Could not download import format: " + (error.message || error),"error");
  }
}
const BULK_IMPORT_SHEETS = [["ORDER","Order"],["PURCHASE","Purchase"],["ALLOTMENT","Allotment"],["SALES","Sales"],["DELIVERY","Delivery"]];
const bulkImportSheetList = () => BULK_IMPORT_SHEETS.filter(([key]) => key !== "ALLOTMENT" || can("allotment-import"));
let bulkImportRows = null, bulkImportFileName = "";
let importHubPage = "";
const STATUS_MOVABLE = ["", "pending order", "in transit"];   // purchase import never pulls later stages back
const SQL_HINT = "Database columns are missing. Run sql/IMPORT_COLUMNS_FIX.sql and sql/TALLY_CUSTOMER_NAME.sql in MySQL SQL Editor, then import again.";
let importRows = [];
let importSourceFiles = [];
const importDropped = new Set();                              // columns the database does not have (skipped safely)

function updateImportProgress(id, done, total, label){
  const box = $(id);
  if(!box) return;
  const percent = total ? Math.min(100, Math.round(done / total * 100)) : 100;
  box.hidden = false;
  box.querySelector("[data-progress-label]").textContent = `${label} — ${done.toLocaleString("en-IN")} / ${total.toLocaleString("en-IN")} rows`;
  box.querySelector("[data-progress-percent]").textContent = `${percent}%`;
  box.querySelector("progress").value = percent;
}
function importProgressMarkup(id){
  return `<div class="import-progress" id="${id}" hidden><div class="import-progress-head"><span data-progress-label></span><strong data-progress-percent>0%</strong><button type="button" class="secondary-btn danger" data-import-cancel>Cancel Import</button></div><progress max="100" value="0" aria-label="Import progress"></progress></div>`;
}
function bindImportCancel(id, control){
  const button = $(id)?.querySelector("[data-import-cancel]");
  if(!button) return;
  button.hidden = false;
  button.disabled = false;
  button.textContent = "Cancel Import";
  button.onclick = () => {
    control.cancelled = true;
    button.disabled = true;
    button.textContent = "Stopping…";
  };
}
function finishImportCancel(id){
  const button = $(id)?.querySelector("[data-import-cancel]");
  if(button) button.hidden = true;
}
function importFilePickerMarkup(id, accept, multiple = false){
  return `<div class="import-file-picker"><input class="import-file-input" id="${id}" type="file" accept="${accept}"${multiple ? ' multiple' : ''} aria-label="Choose import file${multiple ? 's' : ''}"><button class="secondary-btn" type="button" data-file-picker="${id}">Choose File${multiple ? 's' : ''}</button><span id="${id}Name">No file selected</span></div>`;
}
function bindImportFilePicker(id, onFileSelected){
  const input = $(id);
  document.querySelector(`[data-file-picker="${id}"]`).addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const files = [...(input.files || [])];
    $(`${id}Name`).textContent = files.length
      ? (files.length === 1 ? files[0].name : `${files.length} files selected: ${files.map(file => file.name).join(", ")}`)
      : "No file selected";
    if(files.length) onFileSelected?.();
  });
}

function importNorm(h){ return String(h ?? "").toLowerCase().replace(/%/g," pct ").replace(/[^a-z0-9]+/g," ").trim(); }
const IMPORT_HEADER_MAP = (() => {                            // normalised Excel header -> [db column, type]
  const m = new Map();
  [...EXCEL_FIELDS, ...DERIVED_FIELDS].forEach(([k, heading, type, extra = []]) => [heading, ...extra].forEach(a => { if(!m.has(importNorm(a))) m.set(importNorm(a), [k, type]); }));
  m.set(importNorm("GST"), ["gst", "money"]);
  m.set(importNorm("GST (IGST + CGST + SGST)"), ["gst", "money"]);
  m.set(importNorm("Bhilarewadi Vehicle IN Date"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("Bhilarewadi Vehicle Receipt Date"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("bhilarwadi vehicle Receipt Dt"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("Bhilarwadi Vehicle IN Date"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("Bhilarwadi Vehicle Receipt Date"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("BHILARWADI VEHICLE IN DT"), ["bhilarwadi_in_date", "date"]);
  m.set(importNorm("HMI INV. DATE"), ["hmi_invoice_date", "date"]);
  m.set(importNorm("HMI INV AMOUNT"), ["hmi_invoice_amount", "money"]);
  m.set(importNorm("Customer's Name"), ["customer_name", "text"]);
  m.set(importNorm("Tally Customer Name"), ["tally_customer_name", "text"]);
  return m;
})();
function importHeaderHit(key, header){
  if(importIsSerialHeader(key,header)) return null;
  if(["SALES","DELIVERY"].includes(key) && ["customer name","customer s name"].includes(importNorm(header))) return ["tally_customer_name","text"];
  return IMPORT_HEADER_MAP.get(importNorm(header));
}
function importPreviewColumnLabel(key,column,headers){
  const sourceHeading = headers.find(header => importHeaderHit(key,header)?.[0] === column);
  return sourceHeading || importColumnLabel(key,column);
}
function importReadSheet(sheet,key){
  const matrix = XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:true,blankrows:true});
  let bestIndex = 0, bestCount = 0, bestHasKey = false;
  const keyFields = key === "ORDER" || key === "PURCHASE" ? ["order_no","vin"] : ["vin"];
  matrix.slice(0,20).forEach((row,index) => {
    const mapped = new Set();
    row.forEach(header => {
      if(isBlank(header)) return;
      const hit = importHeaderHit(key,header);
      if(hit) mapped.add(hit[0]);
    });
    const hasKey = keyFields.some(field => mapped.has(field));
    if(mapped.size > bestCount || (mapped.size === bestCount && hasKey && !bestHasKey)){
      bestIndex = index;
      bestCount = mapped.size;
      bestHasKey = hasKey;
    }
  });
  const headerRowIndex = bestCount >= 2 || bestHasKey ? bestIndex : 0;
  const headerValues = matrix[headerRowIndex] || [];
  const headers = headerValues.map(value => String(value ?? "").trim());
  const rows = XLSX.utils.sheet_to_json(sheet,{range:headerRowIndex,defval:"",cellDates:true});
  return {headers,rows,headerRow:headerRowIndex + 1,recognizedHeaderCount:bestCount};
}
function importHeaderDiagnostics(key,headers,rows,headerRows = []){
  const actualHeaders = [...new Set(headers.filter(header => !importIsSerialHeader(key,header)))];
  const matchedColumns = new Set();
  const entries = actualHeaders.map(header => {
    const hit = importHeaderHit(key,header);
    if(hit) matchedColumns.add(hit[0]);
    const valuesFound = rows.reduce((count,row) =>
      count + (isBlank(row[header]) ? 0 : 1),0);
    return {
      input:header || "(blank heading)",
      target:hit ? importColumnLabel(key,hit[0]) : "-",
      values:`${valuesFound}/${rows.length}`,
      result:!hit ? "Heading not recognized — column skipped" : valuesFound ? "Mapped" : "Heading matched, but no values found"
    };
  });
  const missing = IMPORT_SOURCE_COLUMNS[key].filter(column => !matchedColumns.has(column));
  const missingRequired = IMPORT_REQUIRED_COLUMNS[key].filter(column => missing.includes(column));
  missing.forEach(column => entries.push({
    input:"-",
    target:importColumnLabel(key,column),
    values:"-",
    result:"Expected heading not found in file"
  }));
  const unmapped = actualHeaders.filter(header => !importHeaderHit(key,header));
  const emptyMapped = entries.filter(entry => entry.result === "Heading matched, but no values found");
  return {
    entries:entries.map(entry => [entry.input,entry.target,entry.values,entry.result]),
    mappedCount:matchedColumns.size,
    missing,
    missingRequired,
    unmapped,
    emptyMapped,
    headerRows
  };
}
function importHeaderDiagnosticsMarkup(label,diagnostics){
  if(!diagnostics) return "";
  const {entries,mappedCount,missing,missingRequired,unmapped,emptyMapped,headerRows} = diagnostics;
  const issues = missingRequired.length + unmapped.length + emptyMapped.length;
  const rowInfo = headerRows.length
    ? `Heading row detected: ${headerRows.map(item => `${item.file} — row ${item.row}`).join("; ")}.`
    : "Heading row could not be confidently identified; the first row was used.";
  const missingText = missingRequired.length
    ? `${missingRequired.length} required heading(s) missing`
    : `${missing.length} optional heading(s) not in file`;
  return `<details class="import-header-diagnostics" ${issues ? "open" : ""}>
    <summary>${esc(label)} heading check: ${mappedCount} mapped, ${missingText}, ${unmapped.length} unrecognized, ${emptyMapped.length} mapped with no values</summary>
    <p class="form-help">${esc(rowInfo)}</p>
    <div class="table-wrap">${table(["File Heading","Mapped To","Values Found","Result"],entries)}</div>
  </details>`;
}
function importDate(v){
  if(v instanceof Date) return isNaN(v) ? null : `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,"0")}-${String(v.getDate()).padStart(2,"0")}`;
  const s = String(v ?? "").trim();
  let m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(s);           // portal exports use dd/mm/yyyy
  if(m){ const [d, mo, y] = [+m[1], +m[2], +m[3]]; return (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) ? null : `${y}-${String(mo).padStart(2,"0")}-${String(d).padStart(2,"0")}`; }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
function importNum(v){ const n = Number(String(v ?? "").replace(/[^\d.\-]/g,"")); return isFinite(n) ? n : 0; }
function importValuesEqual(column, left, right){
  if(left == null || left === "") return right == null || right === "";
  if(right == null || right === "") return false;
  const type = FIELD_TYPE[column] || "text";
  if(type === "date") return String(left).slice(0,10) === String(right).slice(0,10);
  if(type === "money" || type === "num") return Number(left) === Number(right);
  return String(left).trim() === String(right).trim();
}
function importChangedFields(patch, current){
  return Object.fromEntries(Object.entries(patch).filter(([column,value]) => !importValuesEqual(column,current?.[column],value)));
}

/** One Excel row -> record keyed by database column names (typed, blanks removed). */
function importMap(raw, key){
  const r = {};
  for(const [header, value] of Object.entries(raw)){
    const hit = importHeaderHit(key,header); if(!hit) continue;
    const [k, type] = hit;
    if(value instanceof Date ? isNaN(value) : isBlank(String(value).trim())) continue;
    if(k in r) continue;                                       // first matching header wins
    if(type === "date"){ const d = importDate(value); if(d) r[k] = d; }
    else if(type === "money" || type === "num") r[k] = importNum(value);
    else r[k] = String(value).trim();
  }
  if(r.model && MODEL_ALIASES[r.model.toLowerCase()]) r.model = MODEL_ALIASES[r.model.toLowerCase()];
  if(r.vin) r.vin = r.vin.replace(/\s+/g,"").toUpperCase();
  if(r.engine_no) r.engine_no = r.engine_no.replace(/\s+/g,"").toUpperCase();
  if(r.order_no && /^\d+$/.test(r.order_no) && r.order_no.length < 10) r.order_no = r.order_no.padStart(10,"0");
  if(!r.dealer_code && r.pis_no) r.dealer_code = r.pis_no.slice(0,5).toUpperCase();   // PIS No W2203FH591 -> dealer W2203
  return r;
}
/** Record -> database payload. kind: ORDER | PURCHASE */
function importPayload(r, kind, status){
  const p = {};
  const columns = kind === "PURCHASE" ? IMPORT_COLUMNS.PURCHASE : IMPORT_COLUMNS.ORDER;
  for(const k of columns) if(r[k] !== undefined && r[k] !== null && r[k] !== "") p[k] = r[k];
  if(p.vin) p.chassis_no = p.vin;
  if(kind === "PURCHASE"){
    if(r.hmi_invoice_amount !== undefined) p.stock_value = r.hmi_invoice_amount;
    if(r.hmi_invoice_date) p.purchase_date = r.hmi_invoice_date;
    if(Number(r.manual_purchase_entry) === 1) p.manual_purchase_entry = 1;
  } else if(r.order_amount !== undefined) p.stock_value = r.order_amount;
  if(status) p.status = status;
  if(!state.isAdmin && (state.profile?.location_id || profileLocationIds()[0])) p.location_id = state.profile?.location_id || profileLocationIds()[0];
  return p;
}
const importChunks = (arr, n) => { const out = []; for(let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
async function importForEachConcurrent(items, concurrency, callback, control = null){
  let next = 0, failure = null;
  await Promise.all(Array.from({length:Math.min(concurrency,items.length)},async () => {
    while(!control?.cancelled && !failure){
      const index = next++;
      if(index >= items.length) return;
      try { await callback(items[index],index); }
      catch(err){ failure ||= err; return; }
    }
  }));
  if(failure) throw failure;
}
const SALES_KEEP = SALES_REQUIRED_COLUMNS; // the only Sales report columns that are imported
const importSalesOnly = r => Object.fromEntries(Object.entries(r).filter(([k]) => SALES_KEEP.includes(k)));
const deliveryTallyCustomerName = (vehicle, row) => vehicle?.tally_customer_name || row?.tally_customer_name || "";
const SALES_PURCHASE_FIELDS = ["engine_no","model","variant","color","total_invoice_value"];
function importSalesValue(row, column, purchase){
  if(SALES_PURCHASE_FIELDS.includes(column)){
    if(column === "total_invoice_value") return purchase?.total_invoice_value ?? purchase?.hmi_invoice_amount ?? "";
    return purchase?.[column] ?? "";
  }
  return row[column] ?? "";
}
const importHasPurchase = v => !!v && (!isBlank(v.hmi_invoice_no) || !isBlank(v.hmi_invoice_date) || !isBlank(v.purchase_date));   // VIN is in the Purchase report
const importSalesStageEligible = v => !/allot/i.test(String(v?.status || "")) && ["stock","bill","delivered"].includes(vStage(v));
let importIgnored = [];
const importIsCancelled = r => /cancel/i.test(String(r.order_status || ""));
function importDedupe(rows, keyOf){ const m = new Map(); rows.forEach((r, i) => m.set(keyOf(r) || "row" + i, r)); return [...m.values()]; }
const importRowKey = (key, r) => key === "ORDER" ? r.order_no : key === "PURCHASE" ? (r.vin || r.order_no) : r.vin;

/* ---- Safe writes: a column the database lacks is skipped (and reported), never a hard error ---- */
const importStrip = p => Object.fromEntries(Object.entries(p).filter(([k]) => !importDropped.has(k)));
function importMissingColumn(err){
  const msg = String(err?.message || "");
  if(!/unknown column|does not exist|schema cache|could not find/i.test(msg)) return null;
  const m = /unknown column ['"]?([a-z0-9_]+)/i.exec(msg) || /the '([a-z0-9_]+)' column/i.exec(msg) || /column "?(?:vehicles\.)?([a-z0-9_]+)"?/i.exec(msg);
  return m ? m[1] : null;
}
async function importWrite(run, payload){
  for(let i = 0; i < 80; i++){
    const r = await run(Array.isArray(payload) ? payload.map(importStrip) : importStrip(payload));
    if(!r.error) return r;
    const c = importMissingColumn(r.error);
    if(!c || importDropped.has(c) || ["vin","order_no","status","tally_customer_name","allotment_customer_name","allotment_date","manual_purchase_entry"].includes(c)) return r;
    importDropped.add(c);
  }
  return {error:{message:"Too many missing columns. " + SQL_HINT}};
}

async function importFetchExisting(rows, includeAllFields = false){
  const sb = state.db, byOrder = new Map(), byVin = new Map();
  const load = async (col, values) => {
    const parts = importChunks([...new Set(values)], 80);
    await importForEachConcurrent(parts,4,async part => {
      const select = includeAllFields ? "*" : "id,vin,chassis_no,order_no,status,main_dealer,dealer_code,excise_invoice_no,order_date,engine_no,model,variant,color,customer_name,tally_customer_name,hmi_invoice_no,hmi_invoice_date,purchase_date,basic_price,freight_insurance,total_invoice_value,hmi_invoice_amount,igst,cgst,sgst,comp_cess,finance_company,bill_date,bill_no,sales_location,order_amount,order_type,assigned_date,confirm_date,pis_no,order_status,customer_id,fsc,variant_code,departure_date,lot_number,transporter_name,transporter_vehicle_no,igst_pct,cgst_pct,sgst_pct,comp_cess_pct,tcs_pct,tcs_value,hsn_code,emission_type,quantity,grn_no,grn_date,sale_tax,fob_key,stock_value,location_id";
      const {data, error} = await sb.from("vehicles").select(select).in(col, part);
      if(error){
        if(importMissingColumn(error) === "tally_customer_name") throw new Error("The Tally customer field is missing. Run sql/TALLY_CUSTOMER_NAME.sql in MySQL SQL Editor, then retry.");
        throw error;
      }
      (data || []).forEach(v => { if(v.order_no) byOrder.set(v.order_no, v); if(v.vin) byVin.set(v.vin, v); });
    });
  };
  await Promise.all([
    load("order_no", rows.map(r => r.order_no).filter(Boolean)),
    load("vin", rows.map(r => r.vin).filter(Boolean))
  ]);
  return {byOrder, byVin};
}
async function importFetchBhilarewadiInDates(rows){
  const dates = new Map(), vehiclesById = new Map(), vehiclesByVin = new Map();
  rows.forEach(vehicle => {
    if(vehicle.id !== null && vehicle.id !== undefined) vehiclesById.set(String(vehicle.id),vehicle);
    const vin = String(vehicle.vin || "").trim().toUpperCase().replace(/\s+/g,"");
    if(vin) vehiclesByVin.set(vin,vehicle);
  });
  const save = movement => {
    const vehicle = vehiclesById.get(String(movement.vehicle_id ?? "")) ||
      vehiclesByVin.get(String(movement.vin || "").trim().toUpperCase().replace(/\s+/g,""));
    if(!vehicle) return;
    const date = movement.receipt_dt || movement.created_at || "";
    const vin = String(vehicle.vin || "").trim().toUpperCase().replace(/\s+/g,"");
    const keys = [
      ...(vehicle.id !== null && vehicle.id !== undefined ? [`id:${vehicle.id}`] : []),
      ...(vin ? [`vin:${vin}`] : [])
    ];
    keys.forEach(key => {
      const previous = dates.get(key);
      if(!previous || (Date.parse(date) || 0) > (Date.parse(previous) || 0)) dates.set(key,date);
    });
  };
  const fetchParts = async (column, values) => {
    await importForEachConcurrent(importChunks(values,80),4,async part => {
      const result = await state.db.from("gate_movements").select("vehicle_id,vin,receipt_dt,created_at")
        .in("gate_name",["Bhilarewadi","Bhilarwadi"]).eq("movement_type","IN").in(column,part).order("created_at",{ascending:false});
      if(result.error) throw result.error;
      (result.data || []).forEach(save);
    });
  };
  const ids = [...vehiclesById.keys()], vins = [...new Set(rows.map(row => row.vin).filter(Boolean))];
  await Promise.all([
    fetchParts("vehicle_id",ids),
    fetchParts("vin",vins)
  ]);
  return dates;
}
function importBhilarewadiInDate(dates,vehicle){
  const vin = String(vehicle?.vin || "").trim().toUpperCase().replace(/\s+/g,"");
  const idDate = vehicle?.id !== null && vehicle?.id !== undefined ? dates.get(`id:${vehicle.id}`) : "";
  return idDate || (vin ? dates.get(`vin:${vin}`) : "") || "";
}
const importFind = (ex, r, key = "ORDER") => key === "PURCHASE"
  ? (r.order_no && ex.byOrder.get(r.order_no)) || (r.vin && ex.byVin.get(r.vin)) || null
  : (r.order_no && ex.byOrder.get(r.order_no)) || (r.vin && ex.byVin.get(r.vin)) || null;
async function renderImport(page){
  if(!can(page)){ renderDenied(); return; }
  if(page === "import-history") return renderImportHistory();
  if(page === "import-data") return renderImportedData();
  if(page === "data-import"){
    const available = Object.entries(IMPORT_TYPES).filter(([id]) => can(id));
    if(!available.length) return renderDenied();
    const active = available.some(([id]) => id === importHubPage) ? importHubPage : available[0][0];
    importHubPage = active;
    $("content").innerHTML = `<div class="import-hub"><div class="tabs" id="importTypeTabs">${available.map(([id,t]) => `<button type="button" class="tab-btn${id === active ? " active" : ""}" data-import-type="${id}">${esc(t.title)}</button>`).join("")}</div><div id="importTypeContent"></div></div>`;
    $("importTypeTabs").querySelectorAll("[data-import-type]").forEach(button => button.addEventListener("click", async () => {
      importHubPage = button.dataset.importType;
      $("importTypeTabs").querySelectorAll(".tab-btn").forEach(tab => tab.classList.toggle("active", tab === button));
      await renderImportForm(importHubPage, $("importTypeContent"));
    }));
    return renderImportForm(active, $("importTypeContent"));
  }
  if(page === "manual-purchase") return renderManualPurchaseEntry($("content"));
  return renderImportForm(page, $("content"));
}
function renderBulkImportForm(target){
  if(!state.isAdmin || !["order-import","purchase-import","sales-import","delivery-import"].every(can)){ renderDenied(); return; }
  bulkImportRows = null;
  const sheets = bulkImportSheetList();
  const sequence = sheets.map(([,name]) => name).join(" → ");
  target.innerHTML = `<div class="panel import-panel"><div class="panel-head"><h3>Bulk Import — ${sheets.map(([,name]) => esc(name)).join(", ")}</h3></div>
    <p class="form-help">Upload the ${sheets.length}-sheet import template. Sheets are processed in ${sequence} sequence. Every sheet is required. The Delivery sheet needs VIN, Delivery Date and Delivery Location; Purchase/Sales and Bhilarewadi IN details are fetched automatically.</p>
    <div class="dropzone">${importFilePickerMarkup("bulkImportFile",".xlsx,.xls")}<div><button class="secondary-btn" id="bulkImportPreview" type="button">Preview Sheets</button> <button class="primary-btn" id="bulkImportGo" type="button" disabled>Import All Sheets</button></div></div>
    <div id="bulkImportMsg" class="message"></div>${importProgressMarkup("bulkImportProgress")}<div id="bulkImportPreviewBox" class="table-wrap"></div></div>`;
  bindImportFilePicker("bulkImportFile", previewBulkImport);
  $("bulkImportPreview").addEventListener("click", previewBulkImport);
  $("bulkImportGo").addEventListener("click", runBulkImport);
}
async function previewBulkImport(){
  if(!state.isAdmin) return renderDenied();
  const file = $("bulkImportFile").files[0], msg = $("bulkImportMsg"), preview = $("bulkImportPreviewBox");
  const sheets = bulkImportSheetList();
  $("bulkImportGo").disabled = true;
  bulkImportRows = null;
  preview.innerHTML = "";
  if(!file){ msg.textContent = `Select the ${sheets.length}-sheet Excel workbook first.`; msg.className = "message error"; return; }
  let workbook;
  try {
    await ensureVendorLibrary("xlsx");
    workbook = XLSX.read(await file.arrayBuffer(), {type:"array", cellDates:true});
  }
  catch(err){ msg.textContent = "Could not read workbook: " + (err.message || err); msg.className = "message error"; return; }
  const sheetByKey = new Map();
  for(const sheetName of workbook.SheetNames){
    const normalized = importNorm(sheetName);
    const match = BULK_IMPORT_SHEETS.find(([key,name]) => normalized === importNorm(name) || normalized === importNorm(IMPORT_TYPES[`${name.toLowerCase()}-import`]?.title));
    if(!match) continue;
    if(!sheets.some(([key]) => key === match[0])){
      msg.textContent = "Allotment import is disabled in System Settings.";
      msg.className = "message error";
      return;
    }
    if(sheetByKey.has(match[0])){ msg.textContent = `Workbook has more than one ${match[1]} sheet.`; msg.className = "message error"; return; }
    sheetByKey.set(match[0], workbook.Sheets[sheetName]);
  }
  const missing = sheets.filter(([key]) => !sheetByKey.has(key)).map(([,name]) => name);
  if(missing.length){ msg.textContent = `Missing required sheet${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.`; msg.className = "message error"; return; }

  bulkImportRows = sheets.map(([key,name]) => {
    const parsed = importReadSheet(sheetByKey.get(key),key);
    const raw = parsed.rows;
    const mappedRows = raw.map(row => key === "SALES" ? importSalesOnly(importMap(row,key)) : importMap(row,key));
    const rows = importDedupe(mappedRows.filter(row => importRowKey(key,row)), row => importRowKey(key,row));
    const keyField = key === "ORDER" ? "order_no" : key === "PURCHASE" ? "order_no" : "vin";
    const requiredHeaders = IMPORT_REQUIRED_COLUMNS[key];
    const headers = parsed.headers.filter(header => !importIsSerialHeader(key,header));
    const presentHeaders = new Set(headers.map(header => importHeaderHit(key,header)?.[0]).filter(Boolean));
    const missingHeaders = requiredHeaders.filter(column => !presentHeaders.has(column));
    const headerDiagnostics = importHeaderDiagnostics(key,headers,raw,[{file:name,row:parsed.headerRow}]);
    const errors = [];
    if(missingHeaders.length) errors.push(`Required columns missing: ${missingHeaders.map(column => importColumnLabel(key,column)).join(", ")}.`);
    const hasKeyHeader = headers.some(header => {
      const column = importHeaderHit(key,header)?.[0];
      return key === "PURCHASE" ? column === "order_no" || column === "vin" : column === keyField;
    });
    if(!hasKeyHeader && !missingHeaders.length) errors.push(`Required ${keyField === "order_no" ? "Order No" : "VIN"} column heading is missing.`);
    const unmapped = headerDiagnostics.unmapped.filter(header => importNorm(header) !== "s no" && importNorm(header) !== "no");
    if(state.settings?.imp?.[key] === false && rows.length) errors.push("This import is turned off in Import Configuration.");
    return {key,name,rows,rawCount:raw.length,missingKey:mappedRows.filter(row => !importRowKey(key,row)).length,missingHeaders,unmapped,errors,headerDiagnostics};
  });
  const errors = bulkImportRows.flatMap(sheet => sheet.errors.map(error => `${sheet.name}: ${error}`));
  const bulkStatusBadge = sheet => {
    if(!sheet.errors.length) return `<span class="badge ok">Ready</span>`;
    const missingKey = sheet.missingHeaders?.length || sheet.errors.some(error => /required .*column.*(heading|columns).*missing/i.test(error));
    const hasUnmapped = !!sheet.unmapped.length;
    if(missingKey && hasUnmapped) return `<span class="badge warn">Missing Key</span>`;
    if(missingKey) return `<span class="badge warn">Missing Key</span>`;
    if(hasUnmapped) return `<span class="badge info">Unmapped</span>`;
    return `<span class="badge neutral">Blocked</span>`;
  };
  preview.innerHTML = table(["Sheet","Rows in sheet","Importable rows","Missing key rows","Unmapped headings","Status"], bulkImportRows.map(sheet => [
    sheet.name,sheet.rawCount,sheet.rows.length,sheet.missingKey,sheet.unmapped.join(", ") || "-",
    bulkStatusBadge(sheet)
  ])) + bulkImportRows.map(sheet => importHeaderDiagnosticsMarkup(sheet.name,sheet.headerDiagnostics)).join("");
  msg.textContent = errors.length ? errors.join(" ") : `All ${sheets.length} sheets are ready from ${file.name}. Import will run in ${sheets.map(([,name]) => name).join(" → ")} sequence.`;
  msg.className = errors.length ? "message error" : "message success";
  if(!errors.length) bulkImportFileName = file.name;
  $("bulkImportGo").disabled = errors.length > 0;
}
async function runBulkImport(){
  if(!state.isAdmin) return renderDenied();
  const button = $("bulkImportGo"), msg = $("bulkImportMsg"), results = [];
  if(!bulkImportRows || !bulkImportFileName) return;
  const control = {cancelled:false};
  button.disabled = true;
  $("bulkImportPreview").disabled = true;
  $("bulkImportFile").disabled = true;
  document.querySelector('[data-file-picker="bulkImportFile"]').disabled = true;
  msg.textContent = "Bulk import is running…";
  msg.className = "message";
  importIgnored = [];
  const totalRows = bulkImportRows.reduce((sum, sheet) => sum + sheet.rows.length, 0);
  let completedRows = 0;
  updateImportProgress("bulkImportProgress",0,totalRows,"Starting bulk import");
  bindImportCancel("bulkImportProgress",control);
  try {
    for(const sheet of bulkImportRows){
      if(control.cancelled) break;
      if(sheet.errors.length) throw new Error(`${sheet.name}: ${sheet.errors.join(" ")}`);
      if(state.settings?.imp?.[sheet.key] === false && sheet.rows.length)
        throw new Error(`${sheet.name}: Import is turned off in Import Configuration.`);
      importDropped.clear();
      let sheetCompleted = 0;
      const result = await importRunRows(sheet.key, sheet.rows, done => {
        sheetCompleted = done;
        updateImportProgress("bulkImportProgress",completedRows + done,totalRows,`${sheet.name} import`);
      },control);
      completedRows += sheetCompleted;
      results.push({sheet,result});
      try {
        await importWrite(payload => state.db.from("import_batches").insert(payload), {
          import_type:sheet.key,file_name:`${bulkImportFileName} — ${sheet.name}`,total_rows:sheet.rawCount,
          successful_rows:result.added + result.updated + result.skipped,failed_rows:result.failed,status:result.stopped ? "Cancelled" : result.failed ? "Partial" : "Completed"
        });
      } catch(err){ console.warn(`Could not save ${sheet.name} import history:`, err); }
      logAudit("IMPORT","import",sheet.key,null,result);
      if((result.added || result.updated) && typeof invalidateVehicleCache === "function") invalidateVehicleCache();
      if(result.stopped) break;
    }
  } catch(err){
    $("bulkImportProgress").querySelector("[data-progress-label]").textContent = "Import stopped";
    msg.textContent = `Bulk import stopped: ${err.message || err}`;
    msg.className = "message error";
    $("bulkImportPreviewBox").insertAdjacentHTML("beforeend", table(["Sheet","Added","Updated","Unchanged skipped","Failed","Ignored","First error"], results.map(({sheet,result}) => [
      sheet.name,result.added,result.updated,result.skipped,result.failed,result.ignored,result.firstError || "-"
    ])));
    $("bulkImportPreview").disabled = false;
    $("bulkImportFile").disabled = false;
    document.querySelector('[data-file-picker="bulkImportFile"]').disabled = false;
    finishImportCancel("bulkImportProgress");
    return;
  }
  $("bulkImportPreviewBox").innerHTML = table(["Sheet","Added","Updated","Unchanged skipped","Failed","Ignored","First error"], results.map(({sheet,result}) => [
    sheet.name,result.added,result.updated,result.skipped,result.failed,result.ignored,result.firstError || "-"
  ]));
  const failed = results.reduce((sum,item) => sum + item.result.failed,0);
  const ok = results.reduce((sum,item) => sum + item.result.added + item.result.updated,0);
  const skipped = results.reduce((sum,item) => sum + item.result.skipped,0);
  const wasCancelled = control.cancelled || results.some(item => item.result.stopped);
  msg.textContent = `${wasCancelled ? "Bulk import cancelled" : "All sheets processed"}: ${ok} added/updated, ${skipped} unchanged skipped, ${failed} failed. Check each sheet's result above.${wasCancelled ? " Any database request already in progress was allowed to finish; no further rows were started." : ""}`;
  msg.className = `message ${failed || wasCancelled ? "error" : "success"}`;
  updateImportProgress("bulkImportProgress",wasCancelled ? completedRows : totalRows,totalRows,wasCancelled ? "Bulk import cancelled" : "Bulk import complete");
  finishImportCancel("bulkImportProgress");
  toast(`Bulk import ${wasCancelled ? "cancelled" : "completed"}: ${ok} added/updated, ${skipped} unchanged skipped, ${failed} failed.`,failed || wasCancelled ? "error" : "success");
  $("bulkImportPreview").disabled = false;
  $("bulkImportFile").disabled = false;
  document.querySelector('[data-file-picker="bulkImportFile"]').disabled = false;
}
function manualPurchaseAmounts(baseValue, igstRate, cgstRate, sgstRate, compCessValue, tcsValue){
  const amount = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const percentOf = rate => Math.round((amount(baseValue) * amount(rate) / 100 + Number.EPSILON) * 100) / 100;
  const igst = percentOf(igstRate), cgst = percentOf(cgstRate), sgst = percentOf(sgstRate);
  const total = Math.round((amount(baseValue) + igst + cgst + sgst + amount(compCessValue) + amount(tcsValue) + Number.EPSILON) * 100) / 100;
  return {igst,cgst,sgst,total};
}
function updateManualPurchaseAmounts(form){
  if(!form) return;
  const value = key => form.elements.namedItem(key)?.value || "";
  const amounts = manualPurchaseAmounts(value("total_invoice_value"),value("igst_pct"),value("cgst_pct"),value("sgst_pct"),value("comp_cess"),value("tcs_value"));
  ["igst","cgst","sgst"].forEach(key => { form.elements.namedItem(key).value = amounts[key].toFixed(2); });
  form.elements.namedItem("hmi_invoice_amount").value = amounts.total.toFixed(2);
}
function renderManualPurchaseEntry(target){
  if(!can("manual-purchase")){ renderDenied(); return; }
  const calculatedFields = new Set(["igst","cgst","sgst","hmi_invoice_amount"]);
  const fields = IMPORT_COLUMNS.PURCHASE.map(key => {
    const type = FIELD_TYPE[key] || "text", inputType = type === "date" ? "date" : ["money","num"].includes(type) ? "number" : "text";
    const calculated = calculatedFields.has(key);
    return `<div><label for="mp_${key}">${esc(importColumnLabel("PURCHASE",key))}</label><input id="mp_${key}" name="${key}" type="${inputType}" ${inputType === "number" ? 'step="any"' : ""} ${calculated ? "readonly" : ""} ${key === "vin" ? "required" : ""}></div>`;
  });
  const blocked = state.settings?.imp?.PURCHASE === false;
  target.innerHTML = `<div class="panel import-panel"><div class="panel-head"><h3>Manual Purchase Entry — Other Dealer</h3></div>
    <p class="form-help">Enter Total Invoice Value before GST and tax percentages. IGST / CGST / SGST and Total Invoice Amount are calculated automatically; Comp Cess and TCS values are added to the total. The vehicle is saved as In Transit; matching Pending Orders follow the existing Purchase Import rules.</p>
    ${blocked ? `<p class="message error">Purchase import is turned off in Settings → Import Configuration.</p>` : ""}
    <form id="manualPurchaseForm" class="form-grid">${fields.join("")}
      <div id="manualPurchaseMessage" class="message full"></div><div class="full form-actions"><button class="primary-btn" type="submit" ${blocked ? "disabled" : ""}>Save Purchase Entry</button></div></form></div>`;
  if(blocked) target.querySelectorAll("#manualPurchaseForm input").forEach(input => { input.disabled = true; });
  const form = $("manualPurchaseForm");
  form.addEventListener("input", () => updateManualPurchaseAmounts(form));
  form.addEventListener("submit", saveManualPurchaseEntry);
}
async function saveManualPurchaseEntry(event){
  event.preventDefault();
  if(!state.db) return toast("Connect MySQL first.","error");
  const form = event.currentTarget, message = $("manualPurchaseMessage"), button = form.querySelector("button[type=submit]"), row = {};
  updateManualPurchaseAmounts(form);
  for(const key of IMPORT_COLUMNS.PURCHASE){
    const value = String(new FormData(form).get(key) || "").trim(); if(!value) continue;
    const type = FIELD_TYPE[key] || "text";
    row[key] = type === "date" ? importDate(value) : ["money","num"].includes(type) ? importNum(value) : value;
  }
  if(!row.vin) return toast("VIN No. is required.","error");
  row.vin = String(row.vin).replace(/\s+/g,"").toUpperCase();
  row.manual_purchase_entry = 1;
  button.disabled = true; button.textContent = "Saving…"; message.textContent = "Saving Purchase Entry…"; message.className = "message full";
  importDropped.clear();
  try {
    const result = await importRunRows("PURCHASE",[row]);
    invalidateVehicleCache();
    const markerMissing = importMissingColumn({message:result.firstError}) === "manual_purchase_entry";
    const text = `${result.added} vehicle added as In Transit, ${result.updated} existing vehicle updated, ${result.failed} failed.` +
      (result.firstError ? ` ${markerMissing ? "Run sql/MANUAL_PURCHASE_TRACKING.sql in phpMyAdmin before saving Manual Purchase entries." : result.firstError}` : "");
    message.textContent = text; message.className = `message full ${result.failed ? "error" : "success"}`;
    if(result.added || result.updated || result.skipped){
      try { await importWrite(b => state.db.from("import_batches").insert(b), {import_type:"PURCHASE",file_name:"Manual Purchase Entry",total_rows:1,successful_rows:result.added + result.updated + result.skipped,failed_rows:result.failed,status:result.failed ? "Partial" : "Completed"}); } catch {}
      logAudit("MANUAL_PURCHASE_ENTRY","import","vehicle",row.vin,{vin:row.vin,added:result.added,updated:result.updated});
      toast(result.skipped ? "This Purchase Entry already matches the vehicle data; skipped." : "Manual purchase entry saved.",result.failed ? "error" : "success"); form.reset();
    } else toast(result.firstError || "Purchase entry was not saved.","error");
  } catch(err){ message.textContent = importMissingColumn(err) === "manual_purchase_entry" ? "Run sql/MANUAL_PURCHASE_TRACKING.sql in phpMyAdmin before saving Manual Purchase entries." : importMissingColumn(err) ? SQL_HINT : err.message || "Manual purchase entry failed."; message.className = "message full error"; }
  finally { button.disabled = false; button.textContent = "Save Purchase Entry"; }
}
async function renderImportForm(page, target){
  if(!can(page)){ renderDenied(); return; }
  const t = IMPORT_TYPES[page]; importRows = []; importSourceFiles = [];
  if(["SALES","DELIVERY"].includes(t.key)) await getLocations();
  const columns = IMPORT_SOURCE_COLUMNS[t.key].map(column => importSourceHeading(t.key,column)).join(", ");
  target.innerHTML = `<div class="panel import-panel"><div class="panel-head"><h3>${esc(t.title)}</h3></div>
    <p class="form-help"><b>Columns:</b> ${esc(columns)}</p>
    <div class="form-actions"><button type="button" class="secondary-btn" id="downloadSingleImportTemplate">⤓ Download ${esc(IMPORT_FORMAT_NAMES[t.key] || "Import Report Format")}</button></div>
    <div class="dropzone">${importFilePickerMarkup("fileInput",".csv,.xlsx,.xls",true)}<div><button class="secondary-btn" id="importPreview" type="button">Preview</button> <button class="primary-btn" id="importGo" type="button" disabled>Import</button></div></div>
    <div id="importMsg" class="message"></div><div id="importHeaderDiagnostics"></div>${importProgressMarkup("importProgress")}<div id="importPreviewBox" class="table-wrap"></div></div>`;
  $("importPreview").addEventListener("click", () => importPreviewFile(page));
  $("importGo").addEventListener("click", () => importRun(page));
  bindImportFilePicker("fileInput", () => importPreviewFile(page));
  $("downloadSingleImportTemplate").addEventListener("click", () => downloadImportTemplate(t.key));
  if(state.settings?.imp?.[t.key] === false){ $("importPreview").disabled = true; $("fileInput").disabled = true; document.querySelector('[data-file-picker="fileInput"]').disabled = true; $("importMsg").textContent = "This import is turned off in Settings → Import Configuration."; $("importMsg").className = "message error"; }
}
async function importPreviewFile(page){
  if(!can(page)) return renderDenied();
  const files = [...($("fileInput").files || [])], t = IMPORT_TYPES[page], msg = $("importMsg");
  if(!files.length) return toast("Select at least one file.","error");
  importSourceFiles = files;
  let raw = [], headers = [], headerRows = [];
  try {
    await ensureVendorLibrary("xlsx");
    for(const file of files){
      const wb = XLSX.read(await file.arrayBuffer(), {type:"array", cellDates:true});
      const parsed = importReadSheet(wb.Sheets[wb.SheetNames[0]],t.key);
      raw.push(...parsed.rows);
      headerRows.push({file:file.name,row:parsed.headerRow});
      for(const header of parsed.headers) if(!headers.includes(header)) headers.push(header);
    }
  }
  catch(err) { importRows = []; $("importGo").disabled = true; msg.textContent = "Could not load the spreadsheet library or read the selected files: " + (err.message || err); msg.className = "message error"; return; }
  if(["SALES","DELIVERY"].includes(t.key)) await getLocations();
  const mappedRows = raw.map(x => t.key === "SALES" ? importSalesOnly(importMap(x,t.key)) : importMap(x,t.key));
  const validMappedRows = mappedRows.filter(r => importRowKey(t.key,r));
  const duplicateRows = validMappedRows.length - importDedupe(validMappedRows, r => importRowKey(t.key,r)).length;
  importRows = importDedupe(validMappedRows, r => importRowKey(t.key,r));
  const locationField = t.key === "SALES" ? "sales_location" : t.key === "DELIVERY" ? "delivery_location" : "";
  const invalidLocations = [];
  if(locationField) importRows.forEach(row => {
    const location = matchLocationName(row[locationField]);
    if(location) row[locationField] = location;
    else invalidLocations.push(`${row.vin || "VIN unavailable"}: ${row[locationField] || "location missing"}`);
  });
  headers = headers.filter(header => !importIsSerialHeader(t.key,header));
  const headerDiagnostics = importHeaderDiagnostics(t.key,headers,raw,headerRows);
  const presentHeaders = new Set(headers.map(header => importHeaderHit(t.key,header)?.[0]).filter(Boolean));
  const missingHeaders = IMPORT_REQUIRED_COLUMNS[t.key].filter(column => !presentHeaders.has(column));
  const unmapped = headerDiagnostics.unmapped.filter(h => importNorm(h) !== "s no" && importNorm(h) !== "no");
  const bad = mappedRows.filter(r => !importRowKey(t.key,r)).length;
  let info = `${importRows.length} rows read from ${files.length} file${files.length === 1 ? "" : "s"}${duplicateRows ? `; ${duplicateRows} duplicate row${duplicateRows === 1 ? "" : "s"} removed` : ""}.`;
  if(t.key === "ORDER"){
    const cancelled = importRows.filter(importIsCancelled).length;
    info += ` ${importRows.length - cancelled} Pending Order, ${cancelled} Cancelled (excluded from Pending Order and stock counts).`;
  }
  let ex = null, deliveryInDates = new Map();
  try {
    ex = await importFetchExisting(importRows, ["ALLOTMENT","DELIVERY"].includes(t.key)); const hit = importRows.filter(r => importFind(ex, r, t.key)).length;
    if(t.key === "DELIVERY") deliveryInDates = await importFetchBhilarewadiInDates(importRows);
    if(t.key === "ALLOTMENT"){
      const ready = importRows.filter(r => { const v = ex.byVin.get(r.vin); return !!v && vStage(v) === "stock" && !isAllotmentVehicle(v); }).length;
      info += ` ${ready} VINs are ready to be allotted; ${importRows.length - ready} are missing from Vehicle Stock or are not Free Stock.`;
    }
    if(t.key === "SALES"){ const ok = importRows.filter(r => { const v = ex.byVin.get(r.vin); return importHasPurchase(v) && importSalesStageEligible(v); }).length; info += ` ${ok} VINs are ready (Free Stock / already Tally Done / Delivered) → Sales details will update. ${importRows.length - ok} VINs are not ready and will not move to Tally Done.`; }
    else if(t.key === "DELIVERY"){ const matched = importRows.filter(r => ex.byVin.has(r.vin)).length; info += ` ${matched} VINs found in Vehicle Stock; ${importRows.length - matched} unmatched VINs will be ignored.`; }
    else if(t.key === "PURCHASE") info += ` ${hit} matched by VIN / Order No; all non-empty Purchase report columns will update, ${importRows.length - hit} new.`;
    else if(t.key === "ORDER") info += ` ${hit} already in system.`;
  } catch(err){ info += " " + (importMissingColumn(err) ? SQL_HINT : "(Could not check existing stock: " + (err.message || err) + ")"); }
  if(bad) info += ` ${bad} rows have no ${t.key === "ORDER" ? "Order No" : t.key === "PURCHASE" ? "Order No or VIN" : "VIN"} and will be skipped.`;
  if(invalidLocations.length) info += ` ${invalidLocations.length} rows have a location not found in Locations settings. Add/select a master location first. ${invalidLocations.slice(0,3).join("; ")}${invalidLocations.length > 3 ? "; ..." : ""}`;
  if(missingHeaders.length) info += ` Required columns missing: ${missingHeaders.map(column => importColumnLabel(t.key,column)).join(", ")}.`;
  if(unmapped.length) info += ` Ignored columns: ${unmapped.join(", ")}.`;
  if(headerDiagnostics.emptyMapped.length) info += ` ${headerDiagnostics.emptyMapped.length} mapped column(s) have no values; see the heading check below.`;
  msg.textContent = info; msg.className = "message" + (bad || missingHeaders.length || invalidLocations.length || unmapped.length || headerDiagnostics.emptyMapped.length ? " error" : " success");
  $("importHeaderDiagnostics").innerHTML = importHeaderDiagnosticsMarkup("Import file",headerDiagnostics);
  const orderCols = IMPORT_COLUMNS.ORDER, purchaseCols = IMPORT_COLUMNS.PURCHASE, salesCols = IMPORT_COLUMNS.SALES;
  const shown = IMPORT_COLUMNS[t.key];
  const matchHead = ["ALLOTMENT","SALES","DELIVERY"].includes(t.key) ? [t.key === "SALES" ? "Purchase match" : "Vehicle match","After import"] : [];
  $("importPreviewBox").innerHTML = table([...shown.map(column => importPreviewColumnLabel(t.key,column,headers)), ...matchHead], importRows.slice(0, t.key === "SALES" ? 50 : 15).map(r => [...shown.map(c => {
    if(t.key === "DELIVERY"){
      const vehicle = ex?.byVin.get(r.vin);
      if(c === "bhilarwadi_in_date") return fmtD(importBhilarewadiInDate(deliveryInDates,r));
      if(c === "delivery_date") return fmtD(r.delivery_date);
      if(c === "delivery_location") return fmtCell("text",r.delivery_location);
      if(c === "bill_date") return fmtD(vehicle?.bill_date || r.bill_date);
      if(c === "gst") return money(vehicle ? Number(vehicle.igst || 0) + Number(vehicle.cgst || 0) + Number(vehicle.sgst || 0) : 0);
      if(c === "tally_customer_name") return fmtCell("text", deliveryTallyCustomerName(vehicle,r));
      if(vehicle && c !== "vin" && c !== "delivery_date" && c !== "delivery_location") return fmtCell(FIELD_TYPE[c] || "text", vehicle[c] ?? r[c]);
      return fmtCell(FIELD_TYPE[c] || "text", r[c]);
    }
    if(t.key === "ALLOTMENT"){
      const vehicle = ex?.byVin.get(r.vin);
      return fmtCell(FIELD_TYPE[c] || "text", c === "vin" || c.startsWith("allotment_") ? r[c] : vehicle?.[c] ?? r[c]);
    }
    if(c === "stock_value") return r.hmi_invoice_amount ?? r.order_amount;
    if(t.key === "SALES") return fmtCell(FIELD_TYPE[c] || "text", importSalesValue(r,c,ex?.byVin.get(r.vin)));
    return r[c];
    }), ...(t.key === "ALLOTMENT" ? (() => { const v = ex?.byVin.get(r.vin), found = !!v, eligible = found && vStage(v) === "stock" && !isAllotmentVehicle(v);
      return [!found ? "✗ VIN not found" : eligible ? "✓ Free Stock" : `✗ ${v.status || "Not Free Stock"}`, !found ? "Ignored" : eligible ? "Will mark Allotment" : "Not eligible"]; })()
      : t.key === "SALES" ? (() => { const p = ex?.byVin.get(r.vin), found = importHasPurchase(p), eligible = found && importSalesStageEligible(p);
      return [!found ? "✗ Not in Purchase report" : !eligible ? `✗ ${p.status || "Not Free Stock"}` : "✓ Ready", !found ? "Ignored" : !eligible ? "Wait for Free Stock" : vStage(p) === "delivered" ? "Delivered (status kept)" : "Tally Done"]; })()
      : t.key === "DELIVERY" ? (() => { const vehicle = ex?.byVin.get(r.vin), found = !!vehicle, eligible = found && vStage(vehicle) === "bill", complete = !!r.delivery_date && !!r.delivery_location; return [!found ? "✗ VIN not found" : !eligible ? `✗ Tally incomplete (${vehicle.status || "Unknown"})` : "✓ Tally Done", !found ? "Ignored" : !eligible ? "Complete Sales/Tally first" : !complete ? "Enter Delivery Date and Location" : "Will mark Delivered"]; })() : [])]));
  if(t.key === "SALES" && ex){
    const matched = importRows.filter(r => importHasPurchase(ex.byVin.get(r.vin)));
    if(matched.length){
      const download = document.createElement("button");
      download.type = "button";
      download.className = "secondary-btn";
      download.style.margin = "10px 0";
      download.textContent = "⤓ Download Sales Report with Purchase Data";
      download.addEventListener("click", () => exportSheet(
        "sales-report-with-purchase-data",
        IMPORT_COLUMNS.SALES.map(column => importColumnLabel("SALES",column)),
        importRows.map(r => {
          const purchase = ex.byVin.get(r.vin);
          return IMPORT_COLUMNS.SALES.map(column => importSalesValue(r,column,purchase));
        })
      ));
      $("importPreviewBox").prepend(download);
    }
  }
  $("importGo").disabled = !importRows.length || !!missingHeaders.length || !!invalidLocations.length;
}
async function importInsertRows(rows, res, onRowComplete, control){
  const sb = state.db;
  for(const part of importChunks(rows, 50)){
    if(control?.cancelled){ res.stopped = true; break; }
    const r = await importWrite(b => sb.from("vehicles").insert(b), part);
    if(!r.error){
      res.added += part.length;
      part.forEach(() => onRowComplete?.());
      if(control?.cancelled){ res.stopped = true; break; }
      continue;
    }
    for(const one of part){                                    // isolate the bad row(s)
      if(control?.cancelled){ res.stopped = true; break; }
      const x = await importWrite(b => sb.from("vehicles").insert(b), one);
      if(x.error){ res.failed++; res.firstError ||= x.error.message; } else res.added++;
      onRowComplete?.();
    }
    if(res.stopped || control?.cancelled){ res.stopped = true; break; }
  }
}
async function importRunRows(key, rows, onProgress, control = null){
  const sb = state.db, res = {added:0, updated:0, moved:0, skipped:0, deliveredUpdated:0, cancelled:0, failed:0, ignored:0, firstError:""};
  let completed = 0;
  const rowComplete = () => onProgress?.(++completed, rows.length);
  if(key === "ALLOTMENT"){
    const ex = await importFetchExisting(rows, true);
    if(control?.cancelled) return {...res,stopped:true};
    await importForEachConcurrent(rows,8,async r => {
      try {
        if(!r.vin){ res.failed++; res.firstError ||= "VIN missing"; return; }
        if(!r.allotment_customer_name){ res.failed++; res.firstError ||= `Allotment Customer Name missing for ${r.vin}`; return; }
        if(!r.allotment_date){ res.failed++; res.firstError ||= `Allotment Date missing for ${r.vin}`; return; }
        const vehicle = ex.byVin.get(r.vin);
        if(!vehicle){ res.ignored++; importIgnored.push(r.vin); return; }
        if(vStage(vehicle) !== "stock"){
          res.failed++;
          res.firstError ||= `${r.vin}: Allotment blocked — only Free Stock vehicles can be allotted (current status: ${vehicle.status || "Unknown"}).`;
          return;
        }
        const patch = importChangedFields({status:IMPORT_TYPES["allotment-import"].status, allotment_customer_name:r.allotment_customer_name, allotment_date:r.allotment_date},vehicle);
        if(!Object.keys(patch).length){ res.skipped++; return; }
        const saved = await importWrite(b => {
          let query = sb.from("vehicles").update(b).eq("id",vehicle.id);
          query = vehicle.status == null ? query.is("status",null) : query.eq("status",vehicle.status);
          return query.select("id");
        }, patch);
        if(saved.error){ res.failed++; res.firstError ||= saved.error.message; }
        else if(!saved.data?.length){ res.failed++; res.firstError ||= `${r.vin}: Allotment was not saved; status changed or you do not have permission.`; }
        else res.updated++;
      } finally { rowComplete(); }
    },control);
    if(control?.cancelled) res.stopped = true;
    return res;
  }
  if(key === "DELIVERY"){
    await getLocations();
    if(control?.cancelled) return {...res,stopped:true};
    const tracking = await sb.from("deliveries").select("delivery_report_imported").limit(1);
    if(tracking.error) throw new Error(`Delivery Report tracking column is missing. Run sql/DELIVERY_REPORT_IMPORT_TRACKING.sql in MySQL SQL Editor, then import again. ${tracking.error.message}`);
    const ex = await importFetchExisting(rows, true), deliveryFields = ["delivery_date","finance_company","delivery_location","engine_no","model","variant","color","bill_no"];
    if(control?.cancelled) return {...res,stopped:true};
    const vehicleIds = [...new Set(rows.map(r => ex.byVin.get(r.vin)?.id).filter(Boolean))], existingDeliveries = new Map();
    await importForEachConcurrent(importChunks(vehicleIds,80),4,async part => {
      const found = await sb.from("deliveries").select("vehicle_id,delivery_no,delivery_date,customer_name,finance_company,delivery_location,engine_no,model,variant,color,bill_no,delivery_report_imported").in("vehicle_id", part);
      if(found.error) throw found.error;
      (found.data || []).forEach(row => existingDeliveries.set(String(row.vehicle_id),row));
    },control);
    if(control?.cancelled) return {...res,stopped:true};
    await importForEachConcurrent(rows,6,async r => {
      try {
      if(!r.vin){ res.failed++; res.firstError ||= "VIN missing"; return; }
      const vehicle = ex.byVin.get(r.vin);
      if(!vehicle){ res.ignored++; importIgnored.push(r.vin); return; }
      const deliveryLocation = matchLocationName(r.delivery_location);
      if(!deliveryLocation){ res.failed++; res.firstError ||= `Delivery Location for ${r.vin} is not in Locations settings: ${r.delivery_location || "missing"}`; return; }
      if(isBhilarewadiLocationName(deliveryLocation)){ res.failed++; res.firstError ||= `${r.vin}: Delivery cannot be recorded at the Bhilarewadi stockyard.`; return; }
      r.delivery_location = deliveryLocation;
      if(!r.delivery_date){ res.failed++; res.firstError ||= `Delivery Date missing for ${r.vin}`; return; }
      const existingDelivery = existingDeliveries.get(String(vehicle.id)), hadDelivery = !!existingDelivery;
      const record = {vehicle_id:vehicle.id,delivery_report_imported:1};
      if(r.delivery_no) record.delivery_no = r.delivery_no;
      const deliveryValues = {
        delivery_date:r.delivery_date,
        delivery_location:r.delivery_location,
        customer_name:deliveryTallyCustomerName(vehicle,r),
        tally_customer_name:deliveryTallyCustomerName(vehicle,r),
        bill_no:vehicle.bill_no || "",
        finance_company:vehicle.finance_company || "",
        engine_no:vehicle.engine_no || "",
        model:vehicle.model || "",
        variant:vehicle.variant || "",
        color:vehicle.color || ""
      };
      deliveryFields.forEach(k => { if(deliveryValues[k] !== "") record[k] = deliveryValues[k]; });
      const vehiclePatch = {status:window.APP_CONFIG?.deliveredStatus || "Delivered"};
      deliveryFields.forEach(k => { if(deliveryValues[k] !== "") vehiclePatch[k] = deliveryValues[k]; });
      if(deliveryValues.tally_customer_name !== "") vehiclePatch.tally_customer_name = deliveryValues.tally_customer_name;
      const deliveryPatch = hadDelivery ? importChangedFields(record,existingDelivery) : record;
      const vehicleChanges = importChangedFields(vehiclePatch,vehicle);
      if(vStage(vehicle) === "delivered" && hadDelivery && !Object.keys(deliveryPatch).length && !Object.keys(vehicleChanges).length){
        res.skipped++;
        return;
      }
      if(vStage(vehicle) !== "bill"){
        res.failed++;
        res.firstError ||= `${r.vin}: Delivery blocked — Tally Done is incomplete (current status: ${vehicle.status || "Unknown"}). Complete/import the Sales (Tally) entry first.`;
        return;
      }
      let autoOut;
      try { autoOut = await delPendingAutoOut(vehicle); }
      catch(err){ res.failed++; res.firstError ||= err.message || String(err); return; }
      if(autoOut) autoOut.receipt_dt = r.delivery_date;
      const saveRecord = payload => hadDelivery
        ? sb.from("deliveries").update(payload).eq("vehicle_id", vehicle.id).select("vehicle_id")
        : sb.from("deliveries").insert(payload).select("vehicle_id");
      let saved = {data:[{vehicle_id:vehicle.id}],error:null};
      if(Object.keys(deliveryPatch).length){
        saved = await importWrite(saveRecord, deliveryPatch);
      }
      if(saved.error && !hadDelivery && /delivery_no/i.test(saved.error.message || "") && /null/i.test(saved.error.message || "")){
        saved = await importWrite(saveRecord, {...record, delivery_no:vehicle.vin.slice(-8)});
      }
      if(saved.error || !saved.data?.length){ res.failed++; res.firstError ||= saved.error?.message || `Delivery record not saved for ${r.vin}`; return; }
      if(Object.keys(vehicleChanges).length){
        const updated = await importWrite(b => sb.from("vehicles").update(b).eq("id", vehicle.id).select("id"), vehicleChanges);
        if(updated.error || !updated.data?.length){ res.failed++; res.firstError ||= updated.error?.message || `Vehicle status not updated for ${r.vin}`; return; }
      }
      if(autoOut){
        const movement = await sb.from("gate_movements").insert(autoOut);
        if(movement.error){ res.failed++; res.firstError ||= `Delivery completed for ${r.vin}, but automatic OUT movement could not be recorded: ${movement.error.message}`; return; }
        invalidateGateMovementCache();
      }
      if(hadDelivery) res.updated++; else res.added++;
      res.deliveredUpdated++;
      } finally { rowComplete(); }
    },control);
    if(control?.cancelled) res.stopped = true;
    return res;
  }
  if(key === "SALES"){                                       // matched VIN -> Sales details; Delivered status stays Delivered
    await getLocations();
    const ex = await importFetchExisting(rows), now = new Date().toISOString();
    if(control?.cancelled) return {...res,stopped:true};
    await importForEachConcurrent(rows.map(importSalesOnly),8,async r => {
      try {
      if(!r.vin){ res.failed++; res.firstError ||= "VIN missing"; return; }
      const salesLocation = matchLocationName(r.sales_location);
      if(!salesLocation){ res.failed++; res.firstError ||= `Tally Location for ${r.vin} is not in Locations settings: ${r.sales_location || "missing"}`; return; }
      r.sales_location = salesLocation;
      const cur = ex.byVin.get(r.vin);
      if(!importHasPurchase(cur)){ res.ignored++; importIgnored.push(r.vin); return; }   // not in Purchase report -> ignore
      const delivered = vStage(cur) === "delivered";
      if(!importSalesStageEligible(cur)){
        res.failed++;
        res.firstError ||= `${r.vin}: Sales blocked — vehicle must reach Free Stock before Tally Done (current status: ${cur.status || "Unknown"}).`;
        return;
      }
      const salesFields = {};
      if(!delivered) salesFields.status = IMPORT_TYPES["sales-import"].status;
      ["tally_customer_name","bill_date","bill_no","sales_location"].forEach(k => { salesFields[k] = r[k] || null; });
      const changedSalesFields = importChangedFields(salesFields,cur);
      if(!Object.keys(changedSalesFields).length && cur.sales_imported_at){ res.skipped++; return; }
      const patch = {...changedSalesFields,sales_imported_at:cur.sales_imported_at || now};
      // Engine No / Model / Variant / Color / Total Invoice Value stay as per the Purchase report (not taken from the Sales file)
      const x = await importWrite(b => sb.from("vehicles").update(b).eq("id", cur.id).select("id"), patch);
      if(x.error){ res.failed++; res.firstError ||= x.error.message; }
      else if(!x.data?.length){ res.failed++; res.firstError ||= "Not saved — no permission to update vehicles (" + r.vin + ")"; }
      else {
        res.updated++;
        if(delivered) res.deliveredUpdated++;
        const deliveryUpdate = await sb.from("deliveries").update({
          customer_name:Object.prototype.hasOwnProperty.call(patch,"tally_customer_name") ? patch.tally_customer_name : cur.tally_customer_name,
          bill_no:Object.prototype.hasOwnProperty.call(patch,"bill_no") ? patch.bill_no : cur.bill_no
        }).eq("vehicle_id",cur.id).select("vehicle_id");
        if(deliveryUpdate.error){
          res.failed++;
          res.firstError ||= `Sales updated for VIN ${r.vin}, but its Delivery record customer/invoice could not be updated: ${deliveryUpdate.error.message}`;
        }
      }
      } finally { rowComplete(); }
    },control);
    if(control?.cancelled) res.stopped = true;
    return res;
  }
  const ex = await importFetchExisting(rows), fresh = [], updates = [];
  if(control?.cancelled) return {...res,stopped:true};
  if(key === "ORDER"){
    for(const r of rows){
      if(!r.order_no){ res.failed++; res.firstError ||= "Order No missing"; rowComplete(); continue; }
      const cur = importFind(ex, r, key);
      if(cur){
        const curStage = vStage(cur);
        const nextStatus = importIsCancelled(r)
          ? (["pending","cancelled"].includes(curStage) ? "Cancelled" : "")
          : curStage === "cancelled" ? "Pending Order" : "";
        const patch = importChangedFields(importPayload(r, "ORDER", nextStatus),cur); delete patch.stock_value; delete patch.purchase_date;
        if(importIsCancelled(r)) res.cancelled++;
        if(!Object.keys(patch).length){ res.skipped++; rowComplete(); continue; }
        updates.push({id:cur.id, patch, moved:false}); continue;
      }
      if(importIsCancelled(r)) res.cancelled++;
      fresh.push(importPayload(r, "ORDER", importIsCancelled(r) ? "Cancelled" : "Pending Order"));
    }
  } else {
    for(const r of rows){
      if(!r.order_no && !r.vin){ res.failed++; res.firstError ||= "Order No or VIN missing"; rowComplete(); continue; }
      const cur = importFind(ex, r, key);
      if(!cur){
        if(!r.vin){ res.failed++; res.firstError ||= `VIN missing for new Purchase record${r.order_no ? ` (Order No ${r.order_no})` : ""}`; rowComplete(); continue; }
        fresh.push(importPayload(r, "PURCHASE", "In Transit")); continue;
      }
      const curSt = String(cur.status || "").toLowerCase();
      const movable = STATUS_MOVABLE.includes(curSt);
      const patch = importChangedFields(importPayload(r, "PURCHASE", movable ? "In Transit" : ""),cur);
      if(!Object.keys(patch).length){ res.skipped++; rowComplete(); continue; }
      updates.push({id:cur.id, patch, moved:movable && curSt === "pending order"});
    }
  }
  const updatesByVehicle = new Map();
  updates.forEach(update => {
    if(!updatesByVehicle.has(update.id)) updatesByVehicle.set(update.id,[]);
    updatesByVehicle.get(update.id).push(update);
  });
  await importForEachConcurrent([...updatesByVehicle.values()],8,async vehicleUpdates => {
    for(const u of vehicleUpdates){
      if(control?.cancelled) break;
      const x = await importWrite(b => sb.from("vehicles").update(b).eq("id", u.id).select("id"), u.patch);
      if(x.error){ res.failed++; res.firstError ||= x.error.message; }
      else if(!x.data?.length){ res.failed++; res.firstError ||= `Matched vehicle update returned no row (Order No ${u.patch.order_no || "-"}, VIN ${u.patch.vin || "-"}).`; }
      else { res.updated++; if(u.moved) res.moved++; }
      rowComplete();
    }
  },control);
  if(control?.cancelled) res.stopped = true;
  if(!res.stopped) await importInsertRows(fresh, res, rowComplete, control);
  if(control?.cancelled) res.stopped = true;
  return res;
}
async function importRun(page){
  if(!can(page)) return renderDenied();
  const t = IMPORT_TYPES[page], msg = $("importMsg");
  const control = {cancelled:false};
  let completedRows = 0;
  $("importGo").disabled = true;
  $("importPreview").disabled = true;
  $("fileInput").disabled = true;
  document.querySelector('[data-file-picker="fileInput"]').disabled = true;
  msg.className = "message"; msg.textContent = "Importing…"; importDropped.clear(); importIgnored = [];
  let res;
  updateImportProgress("importProgress",0,importRows.length,"Starting import");
  bindImportCancel("importProgress",control);
  try { res = await importRunRows(t.key, importRows, done => {
    completedRows = done;
    updateImportProgress("importProgress",done,importRows.length,"Importing");
  },control); }
  catch(err){ $("importProgress").querySelector("[data-progress-label]").textContent = "Import stopped"; msg.textContent = importMissingColumn(err) ? SQL_HINT : "Import stopped: " + (err.message || err); msg.className = "message error"; $("importGo").disabled = false; $("importPreview").disabled = false; $("fileInput").disabled = false; document.querySelector('[data-file-picker="fileInput"]').disabled = false; finishImportCancel("importProgress"); return; }
  finishImportCancel("importProgress");
  if((res.added || res.updated) && typeof invalidateVehicleCache === "function") invalidateVehicleCache();
  const bits = t.key === "DELIVERY" ? [] : [`${res.added} added`];
  if(t.key === "PURCHASE") bits.push(`${res.updated} updated (${res.moved} moved Pending Order → In Transit)`);
  if(t.key === "ORDER") bits.push(`${res.updated} existing filled`, `${res.cancelled} Cancelled (excluded from Pending Order)`);
  if(t.key === "ALLOTMENT") bits.push(`${res.updated} vehicles allotted`, `${res.skipped} unchanged skipped`, `${res.ignored} VINs not found`);
  if(t.key === "SALES") bits.push(`${res.updated} VIN details updated`, `${res.deliveredUpdated} Delivered status kept`, `${res.skipped} unchanged skipped`, `${res.ignored} ignored (VIN not in Purchase report)`);
  if(t.key === "DELIVERY") bits.push(`${res.added} delivery entries added`, `${res.updated} existing delivery entries updated`, `${res.deliveredUpdated} vehicles marked Delivered`, `${res.skipped} unchanged skipped`, `${res.ignored} ignored (VIN not found)`);
  if(["ORDER","PURCHASE"].includes(t.key)) bits.push(`${res.skipped} unchanged skipped`);
  bits.push(`${res.failed} failed`);
  let text = `${res.stopped ? "Import cancelled. " : ""}${bits.join(", ")}.`;
  if(res.firstError) text += ` First error: ${res.firstError}` + (importMissingColumn({message:res.firstError}) ? ` — ${SQL_HINT}` : "");
  if(importDropped.size) text += ` Not saved (no such column in database): ${[...importDropped].map(c => FIELD_HEADING[c] || c).join(", ")}. ${SQL_HINT}`;
  if(["ALLOTMENT","SALES","DELIVERY"].includes(t.key) && res.ignored) text += ` Ignored VINs: ${importIgnored.slice(0, 10).join(", ")}${res.ignored > 10 ? " …" : ""}.`;
  if(res.stopped) text += " Any database request already in progress was allowed to finish; no further rows were started.";
  msg.textContent = text; msg.className = "message " + (res.stopped || res.failed ? "error" : "success");
  if(["ALLOTMENT","SALES","DELIVERY"].includes(t.key) && res.ignored){ const b = document.createElement("button"); b.type = "button"; b.className = "secondary-btn"; b.textContent = "⤓ Download ignored VINs"; b.style.marginLeft = "10px";
    const reason = t.key === "SALES" ? "VIN not in Purchase report" : "VIN not found in Vehicle Stock";
    b.onclick = () => exportSheet(t.key.toLowerCase() + "-ignored-vins", ["VIN No.","Reason"], importIgnored.map(v => [v, reason])); msg.appendChild(b); }
  try {
    const importFileNames = importSourceFiles.map(file => file.name).join(" + ");
    await importWrite(b => state.db.from("import_batches").insert(b), {import_type:t.key, file_name:importFileNames, total_rows:importRows.length,
      successful_rows:res.added + res.updated + res.skipped, failed_rows:res.failed, status:res.stopped ? "Cancelled" : res.failed ? "Partial" : "Completed"});
  } catch { /* history is best effort */ }
  updateImportProgress("importProgress",res.stopped ? completedRows : importRows.length,importRows.length,res.stopped ? "Import cancelled" : "Import complete");
  finishImportCancel("importProgress");
  logAudit("IMPORT", "import", t.key, null, res);
  $("importGo").disabled = false;
  $("importPreview").disabled = false;
  $("fileInput").disabled = false;
  document.querySelector('[data-file-picker="fileInput"]').disabled = false;
  toast(`${t.title} import ${res.stopped ? "cancelled" : "completed"}: ${res.added + res.updated} added/updated, ${res.skipped} unchanged skipped, ${res.failed} failed`, res.failed || res.stopped ? "error" : "success");
}
async function renderImportHistory(){
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Import History</h3>${state.isAdmin ? `<button class="secondary-btn danger" type="button" id="clearImportHistory">Clear History</button>` : ""}</div><div id="importHistory" class="table-wrap"></div></div>`;
  const r = await state.db.from("import_batches").select("*").order("created_at",{ascending:false}).limit(100);
  $("importHistory").innerHTML = r.error ? emptyState("No import history yet.") :
    table(["Date","Type","File","Rows","Success","Failed","Status"], (r.data||[]).map(x => [fmtDT(x.created_at),x.import_type,x.file_name,x.total_rows,x.successful_rows,x.failed_rows,x.status]));
  const clear = $("clearImportHistory");
  if(clear){
    clear.disabled = !!r.error || !(r.data || []).length;
    clear.addEventListener("click", async () => {
      if(!confirm("Clear import history logs only? Imported vehicles and their statuses will not be changed.")) return;
      clear.disabled = true; clear.textContent = "Clearing…";
      const del = await state.db.from("import_batches").delete().not("id","is",null).select("id");
      if(del.error){ toast("Could not clear import history: " + del.error.message,"error"); clear.disabled = false; clear.textContent = "Clear History"; return; }
      toast(`Import history cleared (${(del.data || []).length} log${(del.data || []).length === 1 ? "" : "s"}).`,"success");
      renderImportHistory();
    });
  }
}

/* ---------------------------------------------------------------------------------------------
   IMPORTED DATA: one window for Order / Purchase / Sales data with filter, paging and bulk delete.
   Order / Purchase: delete = the vehicle record is removed (same as Data Management).
   Sales: "remove" = the sales entry is undone, the vehicle goes back to its earlier stage.
   --------------------------------------------------------------------------------------------- */
const IDATA = {tab:"ORDER", sel:new Set(), q:"", vinQ:""};
const IDATA_TABS = {
  ORDER:{label:"Order Data", test:v => !isBlank(v.order_no),
    cols:IMPORT_COLUMNS.ORDER.map(k => col(importColumnLabel("ORDER",k),k,FIELD_TYPE[k]))},
  PURCHASE:{label:"Purchase Data", test:v => !isBlank(v.hmi_invoice_no) || !isBlank(v.hmi_invoice_date) || !isBlank(v.purchase_date),
    cols:IMPORT_COLUMNS.PURCHASE.map(k => col(importColumnLabel("PURCHASE",k),k,FIELD_TYPE[k]))},
  MANUAL_PURCHASE:{label:"Manual Purchase", test:v => Number(v.manual_purchase_entry) === 1,
    cols:IMPORT_COLUMNS.PURCHASE.map(k => col(importColumnLabel("PURCHASE",k),k,FIELD_TYPE[k]))},
  SALES:{label:"Sales Data", test:v => ["bill","delivered"].includes(vStage(v)) || !isBlank(v.sales_imported_at),
    cols:IMPORT_COLUMNS.SALES.map(k => col(importColumnLabel("SALES",k),k,FIELD_TYPE[k]))},
  DELIVERY:{label:"Delivery Data", test:v => Number(v.delivery_report_imported) === 1,
    cols:IMPORT_COLUMNS.DELIVERY.map(k => col(importColumnLabel("DELIVERY",k),k,FIELD_TYPE[k] || "text"))}
};
const IDATA_TAB_ORDER = ["ORDER","PURCHASE","MANUAL_PURCHASE","SALES","DELIVERY"];
const idataList = all => {
  const t = IDATA_TABS[IDATA.tab], q = IDATA.q.trim().toLowerCase();
  const vinQ = IDATA.vinQ.replace(/\s+/g, "").toUpperCase();
  return all.filter(t.test).filter(v =>
    (!vinQ || String(v.vin || "").replace(/\s+/g, "").toUpperCase().includes(vinQ)) &&
    (!q || t.cols.some(c => String(fmtCell(c.t, v[c.k]) ?? "").toLowerCase().includes(q)))
  );
};
async function renderImportedData(){
  if(IDATA.tab === "MANUAL_PURCHASE" && !can("manual-purchase")) IDATA.tab = "ORDER";
  if(IDATA.tab === "DELIVERY" && !can("delivery-entry")) IDATA.tab = "ORDER";
  let all = await allVehicles(true); await getLocations();
  if(IDATA.tab === "DELIVERY"){
    const deliveries = await fetchAll(() => state.db.from("deliveries").select("*").eq("delivery_report_imported",1).order("created_at",{ascending:false}), {max:50000});
    const deliveryByVehicle = new Map();
    deliveries.forEach(d => {
      const key = String(d.vehicle_id);
      if(!deliveryByVehicle.has(key)) deliveryByVehicle.set(key,d);
    });
    const receiptDates = await importFetchBhilarewadiInDates(all);
    all = all.map(v => {
      const d = deliveryByVehicle.get(String(v.id)) || {};
      return {...v,...d,id:v.id,delivery_record_id:d.id || null,bhilarwadi_in_date:importBhilarewadiInDate(receiptDates,v),
      gst:Number(v.igst || 0) + Number(v.cgst || 0) + Number(v.sgst || 0),
      delivery_location:d.delivery_location || v.delivery_location || ""};
    });
  }
  const t = IDATA_TABS[IDATA.tab];
  const tabs = IDATA_TAB_ORDER.filter(k => k === "MANUAL_PURCHASE" ? can("manual-purchase") : IDATA_TABS[k] && (k !== "DELIVERY" || can("delivery-entry")));
  IDATA.sel = new Set();
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Imported Data</h3></div>
    <p class="form-help">Review imported records by type. Manual Purchase entries can be edited or deleted here.</p>
    <div class="tabs">${tabs.map(k =>
      `<button type="button" class="tab-btn ${k === IDATA.tab ? "active" : ""}" data-itab="${k}">${IDATA_TABS[k].label} (${all.filter(IDATA_TABS[k].test).length.toLocaleString("en-IN")})</button>`).join("")}</div>
    <div class="report-tools idata-tools">${filterBtn("idFilter")}
      <button class="secondary-btn" type="button" id="idAll">☑ Select all (filtered)</button><button class="secondary-btn" type="button" id="idNone">☐ Clear</button>
      ${IDATA.tab === "MANUAL_PURCHASE" && can("manual-purchase") ? `<button class="secondary-btn" type="button" id="idNewManualPurchase">＋ Manual Purchase Entry</button>` : ""}
      <button class="secondary-btn" type="button" id="idExp">⤓ Export (Import Format)</button>
      ${IDATA.tab !== "MANUAL_PURCHASE" || state.isAdmin ? `<button class="secondary-btn danger" type="button" id="idDel">${["SALES","DELIVERY"].includes(IDATA.tab) ? `🗑 Remove selected ${IDATA.tab === "SALES" ? "sales" : "delivery"} entries` : "🗑 Delete selected"}</button>` : ""}</div>
    <div class="filter-grid"><label for="idVinSearch">Search by VIN<input id="idVinSearch" type="search" placeholder="Enter full VIN or last digits" value="${esc(IDATA.vinQ)}" autocomplete="off"></label></div>
    ${filterPanel("idFilter", `<div class="filter-grid"><label>Search other fields<input id="idSearch" type="search" placeholder="Order no, model…" value="${esc(IDATA.q)}"></label></div>`)}
    <div id="idInfo" class="form-help"></div><div id="idList" class="table-wrap"></div></div>`;
  document.querySelectorAll("[data-itab]").forEach(b => b.addEventListener("click", () => { IDATA.tab = b.dataset.itab; IDATA.q = ""; IDATA.vinQ = ""; renderImportedData(); }));
  $("idNewManualPurchase")?.addEventListener("click", () => loadPage("manual-purchase"));
  const info = () => { $("idInfo").textContent = `${idataList(all).length.toLocaleString("en-IN")} records · ${IDATA.sel.size.toLocaleString("en-IN")} selected`; };
  const draw = () => {
    const list = idataList(all); info();
    const canEditRows = state.isAdmin || (IDATA.tab === "DELIVERY" && can("delivery-entry")) || (IDATA.tab === "MANUAL_PURCHASE" && can("manual-purchase"));
    const canDeleteRows = state.isAdmin || (IDATA.tab === "DELIVERY" && can("delivery-entry")) || (IDATA.tab === "MANUAL_PURCHASE" && can("manual-purchase"));
    mountPaged($("idList"), {headers:["✓", ...t.cols.map(c => c.h), ...(canEditRows ? ["Actions"] : [])], empty:"No imported records.",
      rows:list.map(v => [raw(`<input type="checkbox" class="id-chk" data-id="${esc(v.id)}" ${IDATA.sel.has(String(v.id)) ? "checked" : ""} aria-label="Select">`), ...t.cols.map(c => c.k === "status" ? statusBadge(v[c.k]) : fmtCell(c.t, v[c.k])), ...(canEditRows ? [raw(
        `<div class="inline-actions">` +
        `<button type="button" class="table-icon-btn" data-idedit="${esc(v.id)}" title="Edit">✎</button>` +
        (canDeleteRows ? `<button type="button" class="table-icon-btn danger" data-iddel="${esc(v.id)}" title="Delete">🗑</button>` : "") +
        `</div>`
      )] : [])]),
      onDraw:el => { el.querySelectorAll(".id-chk").forEach(cb => cb.addEventListener("change", () => { cb.checked ? IDATA.sel.add(cb.dataset.id) : IDATA.sel.delete(cb.dataset.id); info(); }));
        el.querySelectorAll("[data-idedit]").forEach(b => b.addEventListener("click", () => {
          const row = all.find(x => String(x.id) === b.dataset.idedit);
          if(IDATA.tab === "DELIVERY"){ DEL.rows = all; delEdit(b.dataset.idedit, renderImportedData); }
          else if(IDATA.tab === "MANUAL_PURCHASE") editManualPurchaseEntry(row);
          else openVehicleEdit(row, renderImportedData);
        }));
        el.querySelectorAll("[data-iddel]").forEach(b => b.addEventListener("click", async () => {
          const row = all.find(x => String(x.id) === b.dataset.iddel);
          if(!row) return;
          if(IDATA.tab === "DELIVERY") return removeImportedDeliveryEntries([row]);
          if(IDATA.tab === "SALES") return removeSalesEntries([row]);
          return deleteVehicles([row], renderImportedData);
        })); }});
  };
  $("idVinSearch").addEventListener("input", e => { IDATA.vinQ = e.target.value; IDATA.sel.clear(); draw(); });
  $("idSearch").addEventListener("input", e => { IDATA.q = e.target.value; draw(); });
  $("idAll").onclick = () => { idataList(all).forEach(v => IDATA.sel.add(String(v.id))); draw(); };
  $("idNone").onclick = () => { IDATA.sel.clear(); draw(); };
  $("idExp").onclick = () => {
    const rows = idataList(all);
    if(!rows.length) return toast("Nothing to export.","error");
    const importKey = IDATA.tab === "MANUAL_PURCHASE" ? "PURCHASE" : IDATA.tab;
    const columns = IMPORT_SOURCE_COLUMNS[importKey];
    if(!columns?.length) return toast("Import-format columns are unavailable for this data type.","error");
    const canViewValues = hasPerm("value.view");
    const headers = columns.map(column => importSourceHeading(importKey,column));
    const data = rows.map(row => columns.map(column => {
      const type = FIELD_TYPE[column] || (column === "gst" ? "money" : column === "bhilarwadi_in_date" || column === "delivery_date" ? "date" : "text");
      if(!canViewValues && type === "money") return "";
      const value = row[column];
      if(value == null || value === "") return "";
      if(type === "date") return String(value).slice(0,10);
      return type === "money" || type === "num" ? Number(value) : value;
    }));
    exportSheet("imported-" + importKey.toLowerCase() + "-import-format", headers, data);
  };
  if($("idDel")) $("idDel").onclick = async () => {
    const vs = all.filter(v => IDATA.sel.has(String(v.id))); if(!vs.length) return toast("Select rows first.","error");
    if(IDATA.tab === "DELIVERY") return can("delivery-entry") ? removeImportedDeliveryEntries(vs) : toast("You do not have permission to edit delivery data.", "error");
    if(IDATA.tab === "SALES") return removeSalesEntries(vs);
    deleteVehicles(vs, renderImportedData);
  };
  draw();
}
async function editManualPurchaseEntry(vehicle){
  if(!vehicle || !can("manual-purchase")) return toast("You do not have permission to edit Manual Purchase entries.","error");
  const fields = IMPORT_COLUMNS.PURCHASE.map(key => {
    const type = FIELD_TYPE[key] || "text", inputType = type === "date" ? "date" : ["money","num"].includes(type) ? "number" : "text";
    return `<div><label for="mpe_${key}">${esc(importColumnLabel("PURCHASE",key))}</label><input id="mpe_${key}" name="${key}" type="${inputType}" ${inputType === "number" ? 'step="any"' : ""} value="${esc(type === "date" ? String(vehicle[key] || "").slice(0,10) : vehicle[key] ?? "")}" ${key === "vin" ? "required" : ""}></div>`;
  }).join("");
  openModal(`<div class="modal-bg"><div class="modal wide" role="dialog" aria-modal="true"><div class="panel-head"><h3>Edit Manual Purchase — <span class="mono">${esc(vehicle.vin || "")}</span></h3><button class="icon-btn" type="button" id="modalClose">×</button></div>
    <form id="manualPurchaseEditForm"><div class="edit-scroll"><div class="edit-grid">${fields}</div></div>
    <div class="form-actions"><button type="button" class="secondary-btn" id="modalCancel">Cancel</button><button class="primary-btn" type="submit">Save Changes</button></div></form></div></div>`);
  $("modalClose").onclick = closeModal; $("modalCancel").onclick = closeModal;
  $("manualPurchaseEditForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button[type="submit"]'), patch = {};
    for(const [key, value] of new FormData(form).entries()){
      const text = String(value).trim(), type = FIELD_TYPE[key] || "text";
      patch[key] = text === "" ? null : type === "date" ? importDate(text) : ["money","num"].includes(type) ? importNum(text) : text;
    }
    if(!patch.vin) return toast("VIN No. is required.","error");
    patch.vin = String(patch.vin).replace(/\s+/g,"").toUpperCase();
    const changed = importChangedFields(patch,vehicle);
    if(!Object.keys(changed).length){ closeModal(); return; }
    button.disabled = true;
    const result = await state.db.from("vehicles").update(changed).eq("id",vehicle.id).select("id");
    button.disabled = false;
    if(result.error) return toast(result.error.code === "23505" ? "This VIN / Order No already exists." : result.error.message + dbHint(result.error),"error");
    if(!result.data?.length) return toast("Manual Purchase entry was not saved — check your permissions.","error");
    invalidateVehicleCache(); logAudit("UPDATE_MANUAL_PURCHASE","import","vehicle",vehicle.vin,changed);
    toast("Manual Purchase entry updated.","success"); closeModal(); renderImportedData();
  });
}
async function removeImportedDeliveryEntries(vehicles){
  vehicles = vehicles.filter(vehicle => Number(vehicle.delivery_report_imported) === 1 && vehicle.delivery_record_id);
  if(!vehicles.length) return toast("The selected vehicles do not have imported Delivery Data entries to remove.", "error");
  if(!confirm(`Remove ${vehicles.length} selected delivery entr${vehicles.length === 1 ? "y" : "ies"}? Vehicle records will remain and their status will be restored.`)) return;
  let removed = 0, failed = 0;
  for(const vehicle of vehicles){
    const result = await deleteDeliveryRecord(vehicle);
    if(result.error) failed++; else removed++;
  }
  toast(`${removed} delivery entr${removed === 1 ? "y" : "ies"} removed${failed ? `, ${failed} failed` : ""}. Vehicle records were kept.`, failed ? "error" : "success");
  renderImportedData();
}
function statusBeforeSalesEntry(vehicle){
  return "In Stock";
}
async function restoreVehicleAfterSalesRemoval(vehicle){
  const patch = {
    status:statusBeforeSalesEntry(vehicle),
    bill_date:null,
    bill_no:null,
    tally_customer_name:null,
    sales_location:null,
    sales_imported_at:null
  };
  const result = await importWrite(b => state.db.from("vehicles").update(b).eq("id",vehicle.id).select("id"), patch);
  if(result.error) throw new Error(result.error.message);
  if(!result.data?.length) throw new Error(`Not saved — no permission to update vehicle ${vehicle.vin || vehicle.id}.`);
  return patch.status;
}
async function removeSalesEntries(vehicles, after = renderImportedData){
  const targets = vehicles.filter(vehicle => vStage(vehicle) === "bill" || (!isBlank(vehicle.sales_imported_at) && vStage(vehicle) !== "delivered"));
  const skipped = vehicles.length - targets.length;
  if(!targets.length) return toast("Only non-delivered vehicles with Tally/Sales data can be cleared. Delivered vehicles must first be reset from Delivery data.","error");
  if(!confirm(`Remove the Tally entry for ${targets.length} vehicle${targets.length === 1 ? "" : "s"}?\n\nVehicle records will be kept and returned to Free Stock.` + (skipped ? `\n${skipped} Delivered or non-Sales row(s) will be left unchanged.` : ""))) return;
  let done = 0, failed = 0, firstError = "";
  for(const vehicle of targets){
    try { await restoreVehicleAfterSalesRemoval(vehicle); done++; }
    catch(err){
      failed++;
      firstError ||= `${vehicle.vin || vehicle.id}: ${err.message || err}`;
      console.error(`Could not clear Sales/Tally data for ${vehicle.vin || vehicle.id}:`,err);
    }
  }
  invalidateVehicleCache(); logAudit("REMOVE_SALES_ENTRIES","import","vehicles",null,{count:done, failed});
  toast(`${done} Tally entr${done === 1 ? "y" : "ies"} removed; vehicles returned to Free Stock${failed ? `; ${failed} failed. ${firstError}` : "."}`, failed ? "error" : "success");
  after();
}
