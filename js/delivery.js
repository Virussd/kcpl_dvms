"use strict";
/* =====================================================================
   DELIVERY: Delivery Entry (auto-fill by VIN, every field editable / manual) |
             Delivered Vehicles + Delivery History (date / location filter, Excel export, edit, delete)
  Auto-fill: Engine No, Model, Variant, Colour, Finance Name  <- Purchase report
          Customer Name, Bill Inv No, Bill Location <- Sales report
   ===================================================================== */
const DEL = {vehicle:null, currentLocation:"", rows:[], from:"", to:"", loc:"", q:"", bulkInDates:new Map(), bulkPreviewVehicles:[], bulkDeliveryDates:new Map(), bulkDeliveryLocations:new Map()};
let BULK_DELIVERY_FETCH_TIMER = null, BULK_DELIVERY_FETCH_REQUEST = 0;
let DELIVERY_FETCH_TIMER = null, DELIVERY_FETCH_REQUEST = 0;
let DELIVERY_VIN_MATCHES = [];
// [key, label, input type, source hint]
const DEL_FIELDS = [
  ["engine_no","ENGINE NO","text","Purchase report"], ["model","MODEL","text","Purchase report"], ["variant","VARIANT","text","Purchase report"],
  ["color","COLOUR","text","Purchase report"], ["finance_company","FINANCE NAME","text","Purchase report"], ["customer_name","TALLY CUSTOMER NAME","text","Sales report"],
  ["bill_no","TALLY INVOICE NO","text","Sales report"]
];
const DEL_ENTRY_FIELDS = [
  ["main_dealer",FIELD_HEADING.main_dealer,"Purchase report"],["dealer_code",FIELD_HEADING.dealer_code,"Purchase report"],["excise_invoice_no",FIELD_HEADING.excise_invoice_no,"Purchase report"],
  ["hmi_invoice_no",FIELD_HEADING.hmi_invoice_no,"Purchase report"],["order_date",FIELD_HEADING.order_date,"Purchase report","date"],["order_no",FIELD_HEADING.order_no,"Purchase report"],
  ["hmi_invoice_date",FIELD_HEADING.hmi_invoice_date,"Purchase report","date"],["hmi_invoice_amount",FIELD_HEADING.hmi_invoice_amount,"Purchase report","money"],
  ["bhilarwadi_in_date","Bhilarewadi Vehicle IN Date","Bhilarewadi IN","date"],["model","Model","Purchase report"],["variant","Variant","Purchase report"],
  ["color",FIELD_HEADING.color,"Purchase report"],["vin",FIELD_HEADING.vin,"Vehicle Stock"],["basic_price",FIELD_HEADING.basic_price,"Purchase report","money"],
  ["freight_insurance",FIELD_HEADING.freight_insurance,"Purchase report","money"],["total_invoice_value",FIELD_HEADING.total_invoice_value,"Purchase report","money"],
  ["gst","GST (IGST + CGST + SGST)","Purchase report","money"],["comp_cess","Comp Cess","Purchase report","money"],["engine_no","Engine No","Purchase report"],
  ["finance_company",FIELD_HEADING.finance_company,"Purchase report"],["delivery_date",FIELD_HEADING.delivery_date,"manual","date"],
  ["delivery_location","Delivery Location","manual"],["bill_date",FIELD_HEADING.bill_date,"Sales report","date"],
  ["bill_no",FIELD_HEADING.bill_no,"Sales report"],["customer_name","Tally Customer Name","Sales report"]
];
const DEL_COLS = IMPORT_COLUMNS.DELIVERY.map(key => [
  importColumnLabel("DELIVERY",key),
  key === "delivery_location" ? "dloc" : key,
  FIELD_TYPE[key] || (key === "gst" ? "money" : key === "bhilarwadi_in_date" ? "date" : "")
]);
const delClean = v => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
const delVin = v => String(v || "").replace(/\s+/g, "").toUpperCase();

/** Exact VIN/chassis, or matching final VIN/chassis characters. */
async function delFindVehicle(vinRaw){
  const vin = delVin(vinRaw).replace(/[^A-Z0-9]/g,""), sb = state.db;
  if(!vin) return {error:"Enter the VIN."};
  const exact = await sb.from("vehicles").select("*")
    .or(`vin.ilike.${vin},chassis_no.ilike.${vin},vehicle_no.ilike.${vin}`).limit(2);
  if(exact.error) return {error:exact.error.message};
  if(exact.data?.length === 1) return {v:exact.data[0]};
  if(exact.data?.length > 1) return {matches:exact.data};
  if(vin.length >= 5){
    const suffix = await sb.from("vehicles").select("*")
      .or(`vin.ilike.%${vin},chassis_no.ilike.%${vin},vehicle_no.ilike.%${vin}`).limit(20);
    if(suffix.error) return {error:suffix.error.message};
    const matches = suffix.data || [];
    if(matches.length === 1) return {v:matches[0]};
    if(matches.length > 1) return {matches};
  }
  return {error:"VIN not found in vehicle stock. Import the Purchase report first."};
}
function delLocOptions(selected){
  return locationOptionsMarkup(selected || userDefaultLocationName());
}
const delInput = (k, label, val, hint, id = "d_") => `<div><label for="${id}${k}">${label}${hint ? ` <small style="font-weight:400;color:#98a2b3">(${hint})</small>` : ""}</label><input id="${id}${k}" name="${k}" value="${esc(val ?? "")}" autocomplete="off"></div>`;

async function renderDelivery(page){
  const titles = {"delivery-entry":"Manual Delivery", "bulk-delivery":"Bulk Delivery", delivered:"Delivered Vehicles", "delivery-history":"Delivery History"};
  if(page === "bulk-delivery") return renderBulkDelivery();
  if(page !== "delivery-entry") return renderDeliveryList(page, titles[page]);
  await getLocations(); DEL.vehicle = null; DEL.currentLocation = "";
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Manual Delivery</h3></div>
  <p class="form-help">Enter the full VIN No. or its last 5–6 digits. Delivery Location must match the vehicle's current location; record an IN there first. Bhilarewadi is a stockyard and cannot be a delivery location.</p>
  <form id="deliveryForm" class="form-grid">
    <div class="full"><label for="d_vin">VIN NO. *</label><input id="d_vin" name="vin" required autocomplete="off" placeholder="Enter VIN No. or last 5–6 digits"><div id="d_vin_matches" class="gate-suggestions" hidden></div><div id="d_info" class="form-help"></div></div>
    ${DEL_ENTRY_FIELDS.filter(([k]) => k !== "vin").map(([k,label,source,type]) => `<div><label for="d_${k}">${esc(DELIVERY_COLUMN_LABELS[k] || label)}${source ? ` <small style="font-weight:400;color:#98a2b3">(${esc(source)})</small>` : ""}</label>${k === "delivery_location" ? `<select id="d_${k}" name="${k}" required>${delLocOptions("")}</select>` : `<input id="d_${k}" name="${k}" type="${type === "date" ? "date" : "text"}" ${source === "manual" ? "" : "readonly"} ${k === "delivery_date" ? "required" : ""}>`}</div>`).join("")}
    <div class="full form-actions"><button class="primary-btn" type="submit" disabled>Complete Delivery</button></div></form></div>`;
  $("deliveryForm").addEventListener("submit", saveDelivery);
  $("d_delivery_location").addEventListener("change", () => {
    if(!DEL.vehicle) return;
    const info = $("d_info"), submit = $("deliveryForm").querySelector('button[type="submit"]');
    const issue = deliveryLocationIssue(DEL.currentLocation,$("d_delivery_location").value);
    if(issue){
      info.textContent = issue;
      info.style.color = "#b42318";
      submit.disabled = true;
    } else {
      info.textContent = `Eligible for delivery at ${DEL.currentLocation}.`;
      info.style.color = "#027a48";
      submit.disabled = false;
    }
  });
  clearTimeout(DELIVERY_FETCH_TIMER);
  DELIVERY_FETCH_TIMER = null;
  DELIVERY_FETCH_REQUEST++;
  $("d_vin").addEventListener("input", () => {
    clearTimeout(DELIVERY_FETCH_TIMER);
    const request = ++DELIVERY_FETCH_REQUEST;
    DEL.vehicle = null;
    DEL.currentLocation = "";
    DELIVERY_VIN_MATCHES = [];
    $("d_vin_matches").hidden = true;
    $("d_vin_matches").innerHTML = "";
    $("deliveryForm").querySelector('button[type="submit"]').disabled = true;
    DEL_ENTRY_FIELDS.forEach(([key,,source]) => {
      if(key === "vin" || source === "manual") return;
      const field = $("d_" + key);
      if(field) field.value = "";
    });
    const vin = $("d_vin").value;
    if(delVin(vin).length < 5){
      $("d_info").textContent = vin.trim() ? "Keep entering the VIN No.; vehicle details will load automatically." : "";
      $("d_info").style.color = "#b54708";
      return;
    }
    $("d_info").textContent = "Finding vehicle and loading details…";
    $("d_info").style.color = "";
    DELIVERY_FETCH_TIMER = setTimeout(() => void delFetchInto(request), 350);
  });
  $("d_vin").addEventListener("keydown", e => {
    if(e.key === "Enter"){
      e.preventDefault();
      clearTimeout(DELIVERY_FETCH_TIMER);
      void delFetchInto(++DELIVERY_FETCH_REQUEST);
    }
  });
  $("d_vin").addEventListener("change", () => {
    if(delVin($("d_vin").value).length < 5) return;
    clearTimeout(DELIVERY_FETCH_TIMER);
    void delFetchInto(++DELIVERY_FETCH_REQUEST);
  });
  $("d_vin_matches").addEventListener("click", event => {
    const button = event.target.closest("[data-delivery-vehicle]");
    if(!button) return;
    const vehicle = DELIVERY_VIN_MATCHES.find(row => String(row.id) === button.dataset.deliveryVehicle);
    if(!vehicle) return;
    $("d_vin").value = vehicle.vin || vehicle.chassis_no || vehicle.vehicle_no || "";
    $("d_vin_matches").hidden = true;
    clearTimeout(DELIVERY_FETCH_TIMER);
    void delFetchInto(++DELIVERY_FETCH_REQUEST, vehicle);
  });
}
async function renderBulkDelivery(){
  if(!can("bulk-delivery")) return renderDenied();
  await getLocations();
  clearTimeout(BULK_DELIVERY_FETCH_TIMER);
  BULK_DELIVERY_FETCH_TIMER = null;
  BULK_DELIVERY_FETCH_REQUEST++;
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Bulk Delivery</h3></div>
    <p class="form-help">Enter a VIN No. per line, or paste VIN No., Delivery Date and Delivery Location columns from Excel. Pasted dates and locations are saved for each vehicle; the default fields below are used only when a row omits them. The Delivery Location must match the vehicle's current location; record an IN there first. Delivery at the Bhilarewadi stockyard is not allowed. Tally Location is kept separate.</p>
    <div class="form-grid">
      <div class="full"><label for="bulkDeliveryVins">VIN NO. + DELIVERY DATE + DELIVERY LOCATION</label><textarea id="bulkDeliveryVins" rows="5" placeholder="Paste Excel columns: VIN No.    Delivery Date    Delivery Location (one vehicle per row)"></textarea></div>
      <div><label for="bulkDeliveryDate">DEFAULT DELIVERY DATE</label><input id="bulkDeliveryDate" type="date" value="${todayLocal()}"></div>
      <div><label for="bulkDeliveryLocation">DEFAULT DELIVERY LOCATION</label><select id="bulkDeliveryLocation">${delLocOptions("")}</select></div>
      <div class="full form-actions"><button class="primary-btn" type="button" id="bulkDeliveryFetch">Fetch &amp; Validate VINs</button><button class="secondary-btn" type="button" id="bulkDeliverySave" disabled>Complete Bulk Delivery</button></div>
    </div>
    <p id="bulkDeliveryInfo" class="form-help"></p><div id="bulkDeliveryPreview" class="table-wrap"></div>
  </div>`;
  $("bulkDeliveryFetch").addEventListener("click", fetchBulkDeliveryVehicles);
  $("bulkDeliverySave").addEventListener("click", saveBulkDelivery);
  $("bulkDeliveryDate").addEventListener("change", () => {
    if(DEL.bulkPreviewVehicles.length) drawBulkDeliveryPreview(DEL.bulkPreviewVehicles, DEL.bulkInDates);
    else scheduleBulkDeliveryFetch();
  });
  $("bulkDeliveryLocation").addEventListener("change", () => {
    if(DEL.bulkPreviewVehicles.length) void fetchBulkDeliveryVehicles();
    else scheduleBulkDeliveryFetch();
  });
  $("bulkDeliveryVins").addEventListener("input", () => {
    clearTimeout(BULK_DELIVERY_FETCH_TIMER);
    BULK_DELIVERY_FETCH_TIMER = null;
    BULK_DELIVERY_FETCH_REQUEST++;
    DEL.bulkVehicles = [];
    DEL.bulkPreviewVehicles = [];
    DEL.bulkInDates = new Map();
    DEL.bulkDeliveryDates = new Map();
    DEL.bulkDeliveryLocations = new Map();
    $("bulkDeliverySave").disabled = true;
    $("bulkDeliveryFetch").disabled = false;
    $("bulkDeliveryFetch").textContent = "Fetch & Validate VINs";
    $("bulkDeliveryPreview").innerHTML = "";
    $("bulkDeliveryInfo").textContent = "Checking VIN No.…";
    scheduleBulkDeliveryFetch();
  });
}
function scheduleBulkDeliveryFetch(){
  clearTimeout(BULK_DELIVERY_FETCH_TIMER);
  BULK_DELIVERY_FETCH_TIMER = null;
  const input = $("bulkDeliveryVins"), date = $("bulkDeliveryDate"), location = $("bulkDeliveryLocation");
  if(!input || !input.value.trim()) return;
  const parsed = parseBulkDeliveryRows(input.value);
  if(parsed.error || !parsed.rows.length) return;
  const hasMissingDate = parsed.rows.some(row => !row.deliveryDate) && !date?.value;
  const hasMissingLocation = parsed.rows.some(row => !row.deliveryLocation) && !location?.value;
  if(hasMissingDate || hasMissingLocation) return;
  const request = ++BULK_DELIVERY_FETCH_REQUEST;
  BULK_DELIVERY_FETCH_TIMER = setTimeout(() => {
    if(request === BULK_DELIVERY_FETCH_REQUEST) void fetchBulkDeliveryVehicles(request);
  }, 450);
}
function drawBulkDeliveryPreview(vehicles, inDates, locationIssues = new Map()){
  $("bulkDeliveryPreview").innerHTML = table(
    [...DASH_DELIVERY_COLS.map(c => c.h),"Status"],
    vehicles.map(v => {
      const deliveryDate = DEL.bulkDeliveryDates.get(String(v.id)) || $("bulkDeliveryDate").value;
      const deliveryLocation = DEL.bulkDeliveryLocations.get(String(v.id)) || canonicalLocationName($("bulkDeliveryLocation").value || "");
      const values = {...v,delivery_date:deliveryDate,dloc:deliveryLocation,
        bhilarwadi_in_date:importBhilarewadiInDate(inDates,v),gst:purchaseGstTotal(v)};
      return [...DASH_DELIVERY_COLS.map(c => c.k === "delivery_date"
        ? raw(`<input type="date" data-delivery-date="${esc(v.id)}" value="${esc(deliveryDate)}" aria-label="Delivery date for ${esc(v.vin)}" required>`)
        : fmtCell(c.t,values[c.k])),
        locationIssues.has(String(v.id))
          ? raw(`<span class="error-text">${esc(locationIssues.get(String(v.id)))}</span>`)
          : statusBadge(vStage(v) === "bill" ? "Ready" : (v.status || "Not eligible"))];
    })
  );
  $("bulkDeliveryPreview").querySelectorAll("[data-delivery-date]").forEach(input => input.addEventListener("change", () => {
    DEL.bulkDeliveryDates.set(String(input.dataset.deliveryDate), input.value);
  }));
}
function parseBulkDeliveryRows(text){
  const rows = [], headers = new Set(["VIN","VINNO","VINNUMBER","CHASSIS","CHASSISNO","DELIVERYDATE","DATE","CONFIRMDATE","DELIVERYLOCATION","LOCATION"]);
  for(const line of String(text || "").split(/\r?\n/)){
    if(!line.trim()) continue;
    const hasColumns = line.includes("\t") || line.includes(",");
    const cells = (line.includes("\t") ? line.split("\t") : line.split(",")).map(cell => cell.trim());
    const normalized = cells.map(cell => cell.toUpperCase().replace(/[^A-Z0-9]/g,""));
    if(normalized.some(header => ["VIN","VINNO","VINNUMBER","CHASSIS","CHASSISNO"].includes(header)) &&
      normalized.some(header => ["DATE","DELIVERYDATE","CONFIRMDATE"].includes(header))) continue;
    let deliveryDate = "", dateIndex = -1;
    cells.forEach((cell,index) => {
      const parsed = pastedReceiptDate(cell);
      if(parsed && !deliveryDate){ deliveryDate = parsed; dateIndex = index; }
    });
    if(!deliveryDate){
      const dateMatch = line.match(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/\s]+[A-Za-z]{3,9}[-,\s]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/);
      if(dateMatch){
        deliveryDate = pastedReceiptDate(dateMatch[0]);
        if(!deliveryDate) return {error:`Invalid delivery date in pasted row: ${line}`};
        dateIndex = cells.findIndex(cell => cell.includes(dateMatch[0]));
      }
    }
    if(!hasColumns){
      const vinText = line.replace(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/\s]+[A-Za-z]{3,9}[-,\s]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/," ");
      const tokens = vinText.toUpperCase().split(/[\s;]+/)
        .map(token => token.replace(/[^A-Z0-9]/g,""))
        .filter(token => token.length >= 5 && /\d/.test(token) && !headers.has(token));
      tokens.forEach(vin => rows.push({vin,deliveryDate,deliveryLocation:""}));
      continue;
    }
    const vinIndex = cells.findIndex((cell,index) => {
      if(index === dateIndex || headers.has(normalized[index])) return false;
      const token = cell.toUpperCase().replace(/[^A-Z0-9]/g,"");
      return token.length >= 5 && /\d/.test(token);
    });
    if(vinIndex < 0) continue;
    const vin = cells[vinIndex].toUpperCase().replace(/[^A-Z0-9]/g,"");
    const locationCells = cells.filter((cell,index) =>
      index !== vinIndex && index !== dateIndex && cell && !headers.has(normalized[index])
    );
    rows.push({vin,deliveryDate,deliveryLocation:locationCells.join(" ").trim()});
  }
  return {rows};
}
async function fetchBulkDeliveryVehicles(request = ++BULK_DELIVERY_FETCH_REQUEST){
  const info = $("bulkDeliveryInfo"), preview = $("bulkDeliveryPreview"), button = $("bulkDeliveryFetch");
  clearTimeout(BULK_DELIVERY_FETCH_TIMER);
  BULK_DELIVERY_FETCH_TIMER = null;
  DEL.bulkVehicles = [];
  DEL.bulkPreviewVehicles = [];
  DEL.bulkInDates = new Map();
  DEL.bulkDeliveryDates = new Map();
  DEL.bulkDeliveryLocations = new Map();
  $("bulkDeliverySave").disabled = true;
  if(!state.db){ info.textContent = "Connect MySQL first."; return; }
  const parsed = parseBulkDeliveryRows($("bulkDeliveryVins").value);
  if(parsed.error){ info.textContent = parsed.error; return; }
  const pastedRows = parsed.rows, vins = [...new Set(pastedRows.map(row => delVin(row.vin)))];
  if(!vins.length){ info.textContent = "Enter at least one VIN."; return; }
  if(vins.length > 200){ info.textContent = "Bulk Delivery is limited to 200 VINs per batch."; return; }
  if(pastedRows.length !== vins.length){ info.textContent = "Duplicate VINs in pasted list. Remove duplicates and try again."; return; }
  const defaultDate = $("bulkDeliveryDate").value;
  const defaultLocation = canonicalLocationName($("bulkDeliveryLocation").value || "");
  const missingDates = pastedRows.filter(row => !row.deliveryDate && !defaultDate).map(row => row.vin);
  const missingLocations = pastedRows.filter(row => !row.deliveryLocation && !defaultLocation).map(row => row.vin);
  if(missingDates.length){ info.textContent = `Delivery Date missing for: ${missingDates.slice(0,5).join(", ")}${missingDates.length > 5 ? ", …" : ""}. Enter a default date or paste one per row.`; return; }
  if(missingLocations.length){ info.textContent = `Delivery Location missing for: ${missingLocations.slice(0,5).join(", ")}${missingLocations.length > 5 ? ", …" : ""}. Select a default location or paste one per row.`; return; }
  const locationsByVin = new Map();
  for(const row of pastedRows){
    const rawLocation = row.deliveryLocation || defaultLocation;
    if(!rawLocation) continue;
    const location = matchLocationName(rawLocation);
    if(!location){
      info.textContent = `Unknown Delivery Location "${rawLocation}" for ${row.vin}. Use a location from Locations settings.`;
      return;
    }
    if(isBhilarewadiLocationName(location)){
      info.textContent = `Delivery cannot be recorded at the Bhilarewadi stockyard (${row.vin}).`;
      return;
    }
    if(row.deliveryLocation) locationsByVin.set(delVin(row.vin),location);
  }
  const datesByVin = new Map(pastedRows.filter(row => row.deliveryDate).map(row => [delVin(row.vin),row.deliveryDate]));
  button.disabled = true; button.textContent = "Fetching vehicles…";
  info.textContent = ""; info.style.color = ""; preview.innerHTML = "";
  try {
    const results = [];
    for(let i = 0; i < vins.length; i += 10){
      results.push(...await Promise.all(vins.slice(i,i + 10).map(delFindVehicle)));
    }
    if(request !== BULK_DELIVERY_FETCH_REQUEST) return;
    const missing = results.map((result,index) => result.error ? `${vins[index]}: ${result.error}` : null).filter(Boolean);
    if(missing.length) throw new Error(missing.join("\n"));
    const vehicles = results.map(result => result.v);
    if(new Set(vehicles.map(v => String(v.id))).size !== vehicles.length) throw new Error("The VIN list contains duplicate vehicles. Remove duplicates and try again.");
    vehicles.forEach((vehicle,index) => {
      const deliveryDate = datesByVin.get(vins[index]);
      if(deliveryDate) DEL.bulkDeliveryDates.set(String(vehicle.id),deliveryDate);
      const deliveryLocation = locationsByVin.get(vins[index]);
      if(deliveryLocation) DEL.bulkDeliveryLocations.set(String(vehicle.id),deliveryLocation);
    });
    const [inDates,movementsByVin] = await Promise.all([
      importFetchBhilarewadiInDates(vehicles),
      latestGateMovementsByVin(vehicles.map(vehicle => vehicle.vin))
    ]);
    if(request !== BULK_DELIVERY_FETCH_REQUEST) return;
    const locationIssues = new Map();
    vehicles.filter(vehicle => vStage(vehicle) === "bill").forEach(vehicle => {
      const movement = movementsByVin.get(delVin(vehicle.vin)) || null;
      const location = DEL.bulkDeliveryLocations.get(String(vehicle.id)) || defaultLocation;
      const issue = deliveryMovementIssue(vehicle,movement,location);
      if(issue) locationIssues.set(String(vehicle.id),issue);
    });
    DEL.bulkInDates = inDates;
    DEL.bulkPreviewVehicles = vehicles;
    DEL.bulkVehicles = vehicles.filter(v => vStage(v) === "bill" && !locationIssues.has(String(v.id)));
    const blocked = vehicles.filter(v => vStage(v) !== "bill");
    drawBulkDeliveryPreview(vehicles,inDates,locationIssues);
    const messages = [];
    if(blocked.length) messages.push(`${blocked.length} vehicle(s) are not Tally Done and will be excluded.`);
    if(locationIssues.size) messages.push(`${locationIssues.size} vehicle(s) are not at the selected Delivery Location. Move them there and record IN first.`);
    if(messages.length){
      info.textContent = messages.join(" ");
      info.style.color = "#b42318";
    }
    else info.textContent = `${DEL.bulkVehicles.length} vehicle(s) validated.`;
    $("bulkDeliverySave").disabled = DEL.bulkVehicles.length === 0;
  } catch(err){
    if(request !== BULK_DELIVERY_FETCH_REQUEST) return;
    DEL.bulkVehicles = [];
    DEL.bulkPreviewVehicles = [];
    DEL.bulkInDates = new Map();
    DEL.bulkDeliveryDates = new Map();
    info.textContent = "Could not validate VINs: " + (err.message || err);
    info.style.color = "#b42318";
  } finally {
    if(request === BULK_DELIVERY_FETCH_REQUEST){ button.disabled = false; button.textContent = "Fetch & Validate VINs"; }
  }
}
async function saveBulkDelivery(){
  const vehicles = DEL.bulkVehicles || [];
  const deliveryDate = $("bulkDeliveryDate").value, deliveryLocation = canonicalLocationName($("bulkDeliveryLocation").value || "");
  if(!vehicles.length) return toast("Validate the VIN list first.","error");
  const missingRows = vehicles.filter(vehicle =>
    !(DEL.bulkDeliveryDates.get(String(vehicle.id)) || deliveryDate) ||
    !(DEL.bulkDeliveryLocations.get(String(vehicle.id)) || deliveryLocation)
  );
  if(missingRows.length) return toast(`Delivery date or location is missing for ${missingRows.slice(0,5).map(vehicle => vehicle.vin).join(", ")}.`,"error");
  const button = $("bulkDeliverySave"); button.disabled = true;
  try {
    const response = await fetch("api.php?action=bulk_delivery", {
      method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin",
      body:JSON.stringify({rows:vehicles.map(v => ({
        vehicle_id:v.id,
        delivery_date:DEL.bulkDeliveryDates.get(String(v.id)) || deliveryDate,
        delivery_location:DEL.bulkDeliveryLocations.get(String(v.id)) || deliveryLocation
      })),delivery_date:deliveryDate,delivery_location:deliveryLocation})
    });
    const result = await response.json();
    if(!response.ok || result.error) throw new Error(result.error?.message || `HTTP ${response.status}`);
    invalidateVehicleCache(); invalidateGateMovementCache(); logAudit("BULK_DELIVERY","delivery","vehicles",null,{count:result.data?.count || vehicles.length,vins:vehicles.map(v => v.vin)});
    toast(`${result.data?.count || vehicles.length} vehicles delivered successfully.`,"success");
    $("bulkDeliveryVins").value = ""; $("bulkDeliveryPreview").innerHTML = ""; $("bulkDeliveryInfo").textContent = "";
    DEL.bulkVehicles = [];
    DEL.bulkDeliveryDates = new Map();
    DEL.bulkDeliveryLocations = new Map();
  } catch(err){
    toast("Bulk Delivery failed: " + (err.message || err),"error");
    button.disabled = false;
  }
}
async function delFetchInto(request = ++DELIVERY_FETCH_REQUEST, selectedVehicle = null){
  const info = $("d_info"); if(!info) return;
  clearTimeout(DELIVERY_FETCH_TIMER);
  DELIVERY_FETCH_TIMER = null;
  const matchesBox = $("d_vin_matches");
  if(matchesBox){ matchesBox.hidden = true; matchesBox.innerHTML = ""; }
  DELIVERY_VIN_MATCHES = [];
  const submit = $("deliveryForm")?.querySelector('button[type="submit"]');
  if(submit) submit.disabled = true;
  DEL.vehicle = null;
  DEL.currentLocation = "";
  if(!state.db){ info.textContent = "Delivery eligibility could not be checked: MySQL is not connected."; info.style.color = "#b42318"; return; }
  const enteredVin = $("d_vin").value;
  if(delVin(enteredVin).length < 5){ info.textContent = "Enter at least 5 VIN No. characters."; info.style.color = "#b54708"; return; }
  const r = selectedVehicle ? {v:selectedVehicle} : await delFindVehicle(enteredVin);
  if(request !== DELIVERY_FETCH_REQUEST || delVin($("d_vin")?.value) !== delVin(enteredVin)) return;
  if(r.matches?.length){
    DELIVERY_VIN_MATCHES = r.matches;
    matchesBox.hidden = false;
    matchesBox.innerHTML = r.matches.map((vehicle,index) => {
      const vin = vehicle.vin || vehicle.chassis_no || vehicle.vehicle_no || "VIN unavailable";
      const details = [vehicle.model,vehicle.variant,vehicle.color,vehicle.status].filter(Boolean).join(" · ");
      return `<button type="button" class="gate-suggestion" data-delivery-vehicle="${esc(vehicle.id)}"><strong class="mono">${esc(vin)}</strong><span>${esc(details || `Match ${index + 1}`)}</span></button>`;
    }).join("");
    info.textContent = `${r.matches.length} vehicles end with those digits. Select the correct VIN No.`;
    info.style.color = "#b54708";
    return;
  }
  if(r.error){ DEL.vehicle = null; info.textContent = r.error + " You can still type the details manually only after the VIN exists in stock."; info.style.color = "#b42318"; return; }
  const v = r.v, vehicleVin = v.vin || v.chassis_no || v.vehicle_no || "";
  $("d_vin").value = vehicleVin;
  if(vStage(v) !== "bill"){
    const currentStatus = String(v.status || "Unknown").trim();
    info.textContent = vStage(v) === "delivered"
      ? `Delivery blocked: this vehicle is already Delivered (current status: ${currentStatus}).`
      : `Delivery blocked: Tally Done is incomplete (current status: ${currentStatus}). Complete/import the Sales (Tally) entry for this VIN before Delivery Entry.`;
    info.style.color = "#b42318";
    return;
  }
  DEL.vehicle = v;
  let latestMovement;
  try { latestMovement = await delLatestGateMovement(v); }
  catch(error){ info.textContent = "Could not verify the vehicle's current location: " + error.message; info.style.color = "#b42318"; return; }
  if(String(latestMovement?.movement_type || "").toUpperCase() === "OUT"){
    const destination = latestMovement.location_name || "the next location";
    info.textContent = `Delivery blocked: the vehicle is currently OUT to ${destination}. Record an IN movement at its location before delivery.`;
    info.style.color = "#b42318";
    return;
  }
  const currentLocation = delDeliveryCurrentLocation(v,latestMovement);
  const locationIssue = deliveryLocationIssue(currentLocation,currentLocation);
  if(locationIssue){
    info.textContent = locationIssue;
    info.style.color = "#b42318";
    return;
  }
  const locationSelect = $("d_delivery_location");
  const matchingOption = [...locationSelect.options].find(option => sameDeliveryLocation(option.value,currentLocation));
  if(!matchingOption){
    info.textContent = `Delivery blocked: ${currentLocation} is not available as a delivery location. Check active Locations or record the vehicle IN at an active location.`;
    info.style.color = "#b42318";
    return;
  }
  locationSelect.value = matchingOption.value;
  DEL.currentLocation = matchingOption.value;
  const inMovement = await state.db.from("gate_movements").select("receipt_dt,created_at").eq("vin", v.vin).in("gate_name", ["Bhilarewadi","Bhilarwadi"]).eq("movement_type", "IN").order("created_at", {ascending:false}).limit(1).maybeSingle();
  if(request !== DELIVERY_FETCH_REQUEST || delVin($("d_vin")?.value) !== delVin(vehicleVin)) return;
  if(inMovement.error){ info.textContent = "Could not fetch Bhilarewadi vehicle IN date: " + inMovement.error.message; info.style.color = "#b42318"; return; }
  const values = {...v,
    customer_name:v.tally_customer_name || "",
    bhilarwadi_in_date:inMovement.data?.receipt_dt || inMovement.data?.created_at || "",
    gst:purchaseGstTotal(v)
  };
  DEL_ENTRY_FIELDS.forEach(([k,,source,type]) => {
    const el = $("d_" + k); if(!el) return;
    if(source === "manual") return;
    const value = values[k] ?? "";
    el.value = type === "date" && value ? String(value).slice(0,10) : type === "money" && k === "gst" ? String(value) : value;
  });
  const purchase = !isBlank(v.hmi_invoice_no) || !isBlank(v.engine_no), sales = !isBlank(v.bill_no) || !isBlank(v.sales_imported_at);
  info.style.color = vStage(v) === "delivered" ? "#b42318" : "#027a48";
  if(submit) submit.disabled = false;
  info.textContent = `Eligible for delivery${currentLocation ? ` · Current location: ${currentLocation}` : ""} · Status: ${v.status || "-"} · Purchase data: ${purchase ? "found" : "not found"} · Sales/Tally data: ${sales ? "found" : "not found"}.`;
}
/** Fields that go on the vehicle record. clear=true lets an empty box erase the value (edit). */
function delVehiclePatch(f, clear){
  const p = {};
  [...DEL_FIELDS.map(x => x[0]), "delivery_date", "delivery_location"].forEach(k => {
    let v = f[k]; if(k === "engine_no" && v) v = delVin(v);
    if(["delivery_location","sales_location"].includes(k) && v) v = canonicalLocationName(v);
    const vehicleKey = k === "customer_name" ? "tally_customer_name" : k;
    if(v !== null && v !== undefined) p[vehicleKey] = v; else if(clear) p[vehicleKey] = null;
  });
  return p;
}
const delRowPayload = (f, vehicleId) => { const p = {vehicle_id:vehicleId}; ["delivery_date","finance_company","delivery_location","engine_no","model","variant","color","bill_no"].forEach(k => { if(f[k] !== null && f[k] !== undefined) p[k] = k === "delivery_location" && f[k] ? canonicalLocationName(f[k]) : f[k]; }); if(f.customer_name !== null && f.customer_name !== undefined) p.customer_name = f.customer_name; return p; };

async function delLatestGateMovement(vehicle){
  const columns = "id,vehicle_id,vin,movement_type,location_name,gate_name,receipt_dt,created_at";
  const queries = [];
  if(vehicle.id != null) queries.push(state.db.from("gate_movements").select(columns).eq("vehicle_id",vehicle.id).order("receipt_dt",{ascending:false}).order("created_at",{ascending:false}).limit(1));
  if(vehicle.vin) queries.push(state.db.from("gate_movements").select(columns).eq("vin",delVin(vehicle.vin)).order("receipt_dt",{ascending:false}).order("created_at",{ascending:false}).limit(1));
  const results = await Promise.all(queries);
  const failed = results.find(result => result.error);
  if(failed) throw new Error(failed.error.message);
  const rows = [...new Map(results.flatMap(result => result.data || []).map(row => [String(row.id || `${row.vehicle_id}:${row.created_at}`),row])).values()];
  rows.sort((a,b) => {
    const at = Date.parse(a.receipt_dt || a.created_at || "") || 0;
    const bt = Date.parse(b.receipt_dt || b.created_at || "") || 0;
    return bt - at || String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
  return rows[0] || null;
}
function delDeliveryCurrentLocation(vehicle, movement){
  const vehicleLocation = vehicle.location_id ? locName(vehicle.location_id) : "";
  const movementLocation = movement?.location_name ||
    (isBhilarewadiLocationName(movement?.gate_name) ? movement.gate_name : "");
  return String(movementLocation || (vehicleLocation !== "-" ? vehicleLocation : "") ||
    (!movement ? vehicle.sales_location : "") || "").trim();
}
function sameDeliveryLocation(first, second){
  const left = canonicalLocationName(first).trim().toLowerCase();
  const right = canonicalLocationName(second).trim().toLowerCase();
  return !!left && !!right && left === right;
}
function deliveryLocationIssue(currentLocation, deliveryLocation){
  if(!currentLocation)
    return "Delivery blocked: could not verify the vehicle's current location. Record an IN movement at the delivery location first.";
  if(isBhilarewadiLocationName(currentLocation))
    return "Delivery blocked: Bhilarewadi is a stockyard. Move the vehicle to its delivery location and record IN first.";
  if(!deliveryLocation)
    return "Choose the vehicle's current location as the Delivery Location.";
  if(!sameDeliveryLocation(currentLocation,deliveryLocation))
    return `Delivery blocked: the vehicle is currently at ${canonicalLocationName(currentLocation)}. Move it to ${canonicalLocationName(deliveryLocation)} and record IN before delivery.`;
  return "";
}
function deliveryMovementIssue(vehicle, movement, deliveryLocation){
  if(String(movement?.movement_type || "").toUpperCase() === "OUT"){
    const destination = movement.location_name || movement.gate_name || "the next location";
    return `Delivery blocked: the vehicle is currently OUT to ${destination}. Record an IN movement there first.`;
  }
  return deliveryLocationIssue(delDeliveryCurrentLocation(vehicle,movement),deliveryLocation);
}
async function delPendingAutoOut(vehicle, latestMovement = null, deliveryLocation = ""){
  const movement = latestMovement || await delLatestGateMovement(vehicle);
  const movementIssue = deliveryMovementIssue(vehicle,movement,deliveryLocation);
  if(movementIssue) throw new Error(movementIssue);
  if(String(movement?.movement_type || "").toUpperCase() !== "IN") return null;
  const location = movement.location_name || movement.gate_name;
  if(!location) throw new Error("The latest IN movement has no location, so an automatic OUT movement cannot be recorded.");
  return {vehicle_id:vehicle.id,vin:vehicle.vin,location_name:location,engine_no:vehicle.engine_no || null,
    variant:vehicle.variant || null,color:vehicle.color || null,finance_bank:vehicle.finance_company || null,
    movement_type:"OUT",movement_reason:"DELIVERY",receipt_dt:null,remarks:"Delivery",gate_name:"Branch"};
}

async function saveDelivery(e){
  e.preventDefault();
  if(!state.db){ toast("Connect MySQL first.","error"); return; }
  const btn = e.target.querySelector("button[type=submit]"); let canSubmit = false; btn.disabled = true;
  try {
    const f = {}; for(const [k, v] of new FormData(e.target).entries()) f[k] = delClean(v);
    const r = await delFindVehicle(f.vin); if(r.error){ toast(r.error,"error"); return; }
    const v = r.v;
    if(vStage(v) !== "bill"){
      const currentStatus = String(v.status || "Unknown").trim();
      toast(vStage(v) === "delivered"
        ? `Delivery blocked: this vehicle is already Delivered (current status: ${currentStatus}).`
        : `Delivery blocked: Tally Done is incomplete (current status: ${currentStatus}). Complete/import the Sales (Tally) entry for this VIN first.`, "error");
      return;
    }
    canSubmit = true;
    if(!f.delivery_date || !f.delivery_location){ toast("Enter both Delivery Date and Delivery Location.","error"); return; }
    if(isBhilarewadiLocationName(f.delivery_location)){
      toast("Delivery cannot be recorded at the Bhilarewadi stockyard.","error");
      return;
    }
    let autoOut;
    try { autoOut = await delPendingAutoOut(v,null,f.delivery_location); }
    catch(err){ toast(err.message || String(err),"error"); return; }
    if(autoOut) autoOut.receipt_dt = f.delivery_date;
    importDropped.clear();
    let ins = await importWrite(b => state.db.from("deliveries").insert(b), delRowPayload(f, v.id));
    if(ins.error && /delivery_no/i.test(ins.error.message) && /null/i.test(ins.error.message))     // old database still requires a number: use the VIN tail
      ins = await importWrite(b => state.db.from("deliveries").insert(b), {...delRowPayload(f, v.id), delivery_no:v.vin.slice(-8)});
    if(ins.error){ toast(ins.error.message,"error"); return; }
    const up = await importWrite(b => state.db.from("vehicles").update(b).eq("id", v.id).select("id"), {...delVehiclePatch(f, false), status: window.APP_CONFIG.deliveredStatus});
    if(up.error || !up.data?.length){ toast("Delivery saved, but vehicle status was not updated: " + (up.error?.message || "no permission"), "error"); return; }
    invalidateVehicleCache(); logAudit("DELIVERY","delivery","vehicles",v.id,{vin:v.vin});
    if(autoOut){
      const movement = await state.db.from("gate_movements").insert(autoOut);
      if(movement.error){
        toast("Delivery completed, but the automatic OUT movement could not be recorded: " + movement.error.message,"error");
        return;
      }
      invalidateGateMovementCache();
    }
    const skipped = [...importDropped]; 
    e.target.reset(); DEL.vehicle = null; $("d_info").textContent = ""; canSubmit = false;
    toast(skipped.length ? `Delivery completed. Not saved (run DELIVERY_ENTRY.sql): ${skipped.join(", ")}` : "Delivery completed.", skipped.length ? "error" : "success");
  } finally { btn.disabled = !canSubmit; }
}

/* ---------------------------------------------------------------- Delivered Vehicles / Delivery History */
const delCell = (v, [, k, t]) => t === "date" ? fmtD(v[k]) : (v[k] ?? "");
function delFiltered(){
  const q = delVin(DEL.q);
  return DEL.rows.filter(v => {
    const d = String(v.delivery_date || "").slice(0, 10);
    if(DEL.from && (!d || d < DEL.from)) return false;
    if(DEL.to && (!d || d > DEL.to)) return false;
    if(DEL.loc && v.dloc !== DEL.loc) return false;
    return !q || delVin(v.vin).includes(q);
  });
}
async function renderDeliveryList(page, title){
  DEL.from = DEL.to = DEL.loc = DEL.q = "";
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>${esc(title)}</h3>
    <div class="report-tools"><button class="secondary-btn" type="button" id="delExport" title="Export delivery records">⤓ Export</button></div></div>
    <div class="delivery-filter-row">
      <label class="delivery-vin-search">Search VIN<input id="delQ" type="search" placeholder="Enter VIN / last 5–6 digits" autocomplete="off"></label>
      <label class="delivery-location-filter">Delivery location<select id="delLoc"><option value="">All locations</option></select></label>
      <div class="delivery-date-filters"><label>From date<input id="delFrom" type="date"></label><label>To date<input id="delTo" type="date"></label></div>
      <button class="secondary-btn delivery-clear-filter" type="button" id="delClear">Clear</button>
    </div>
    <p id="delMeta" class="form-help"></p><div id="deliveryResults">${emptyState("Loading...")}</div></div>`;
  await loadDeliveries();
}
async function loadDeliveries(){
  const box = $("deliveryResults"); if(!box || !state.db) return;
  try {
    const all = await allVehicles(); await getLocations();
    const bhilarwadiInDates = await importFetchBhilarewadiInDates(all);
    const vehiclesById = new Map(all.map(v => [String(v.id),v]));
    const deliveryRecords = await fetchAll(() => state.db.from("deliveries").select("*").order("created_at",{ascending:false}), {max:50000});
    const seenVehicles = new Set();
    const fromDeliveries = deliveryRecords.map(d => {
      const vehicle = vehiclesById.get(String(d.vehicle_id));
      if(!vehicle || seenVehicles.has(String(vehicle.id))) return null;
      seenVehicles.add(String(vehicle.id));
      return {...vehicle,...d,id:vehicle.id,delivery_record_id:d.id,status:vStage(vehicle) === "delivered" ? vehicle.status : window.APP_CONFIG.deliveredStatus,
        delivery_date:d.delivery_date || vehicle.delivery_date,bhilarwadi_in_date:importBhilarewadiInDate(bhilarwadiInDates,vehicle),
        dno:d.delivery_no || vehicle.delivery_no || vehicle.grn_no || "",
        dloc:canonicalLocationName(d.delivery_location || vehicle.delivery_location || "")};
    }).filter(Boolean);
    const withoutDeliveryRecord = all.filter(v => vStage(v) === "delivered" && !seenVehicles.has(String(v.id)))
      .map(v => ({...v,bhilarwadi_in_date:importBhilarewadiInDate(bhilarwadiInDates,v),
        dno:v.delivery_no || v.grn_no || "",dloc:canonicalLocationName(v.delivery_location || "")}));
    DEL.rows = [...fromDeliveries,...withoutDeliveryRecord]
      .sort((a,b) => String(b.delivery_date || b.created_at || "").localeCompare(String(a.delivery_date || a.created_at || "")));
    const locs = sortLocationNames(new Set([...(state.locations || []).map(l => l.location_name), ...DEL.rows.map(v => v.dloc).filter(Boolean)]));
    $("delLoc").innerHTML = `<option value="">All locations</option>` + locs.map(n => `<option ${n === DEL.loc ? "selected" : ""}>${esc(n)}</option>`).join("");
    const pg = mountPaged(box, {headers:[...DEL_COLS.map(c => c[0]), ""], empty:"No delivered vehicles for this filter.",
      rows:() => delFiltered().map(v => [...DEL_COLS.map(c => c[1] === "vin" ? raw(`<b class="mono">${esc(v.vin)}</b>`) : delCell(v, c)),
        raw(`<button type="button" class="table-icon-btn" data-dedit="${esc(v.id)}" title="Edit delivery">✎</button><button type="button" class="table-icon-btn danger" data-ddel="${esc(v.id)}" title="Delete delivery entry">🗑</button>`)]),
      onDraw:el => {
        el.querySelectorAll("[data-dedit]").forEach(b => b.addEventListener("click", () => delEdit(b.dataset.dedit)));
        el.querySelectorAll("[data-ddel]").forEach(b => b.addEventListener("click", () => delDelete(b.dataset.ddel)));
      }});
    const meta = () => { $("delMeta").textContent = `${delFiltered().length.toLocaleString("en-IN")} of ${DEL.rows.length.toLocaleString("en-IN")} delivered vehicles`; };
    const apply = () => { DEL.from = $("delFrom").value; DEL.to = $("delTo").value; DEL.loc = $("delLoc").value; DEL.q = $("delQ").value; meta(); pg.reset(); };
    ["delFrom","delTo","delLoc","delQ"].forEach(id => { $(id).oninput = apply; $(id).onchange = apply; });
    $("delClear").onclick = () => { ["delFrom","delTo","delLoc","delQ"].forEach(id => { $(id).value = ""; }); apply(); };
    $("delExport").onclick = () => {
      const l = delFiltered(); if(!l.length) return toast("Nothing to export.","error");
      exportSheet("delivered-vehicles", DEL_COLS.map(c => c[0]), l.map(v => DEL_COLS.map(c => c[2] === "date" ? String(v[c[1]] || "").slice(0, 10) : (v[c[1]] ?? ""))));
    };
    apply();
  } catch(err){ box.innerHTML = emptyState("Could not load: " + (err.message || err)); }
}
/* ---------------------------------------------------------------- Edit / Delete delivery entry */
async function delEdit(id, reload = loadDeliveries){
  const v = DEL.rows.find(x => String(x.id) === String(id)); if(!v) return;
  const sb = state.db;
  const d = (await sb.from("deliveries").select("*").eq("vehicle_id", v.id).limit(1)).data?.[0] || {};
  await getLocations();
  const val = k => v[k] ?? d[k] ?? "";
  openModal(`<div class="modal-bg"><div class="modal wide" role="dialog" aria-modal="true"><div class="panel-head"><h3>Edit Delivery — <span class="mono">${esc(v.vin)}</span></h3><button class="icon-btn" type="button" id="modalClose">×</button></div>
    <form id="delEditForm"><div class="edit-scroll"><div class="edit-grid">
    ${DEL_FIELDS.map(([k, l]) => delInput(k, l, val(k), "", "de_")).join("")}
    <div><label for="de_delivery_location">DELIVERY LOCATION</label><select id="de_delivery_location" name="delivery_location">${delLocOptions(v.dloc)}</select></div>
    <div><label for="de_delivery_date">DELIVERY DATE</label><input id="de_delivery_date" name="delivery_date" type="date" value="${esc(String(v.delivery_date || "").slice(0, 10))}"></div>
</div></div>
    <div class="form-actions"><button type="button" class="secondary-btn" id="modalCancel">Cancel</button><button class="primary-btn" type="submit">Save Changes</button></div></form></div></div>`);
  $("modalClose").onclick = closeModal; $("modalCancel").onclick = closeModal;
  $("delEditForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = {}; for(const [k, x] of new FormData(e.target).entries()) f[k] = delClean(x);
    if(!f.delivery_date || !f.delivery_location) return toast("Enter both Delivery Date and Delivery Location.","error");
    if(isBhilarewadiLocationName(f.delivery_location))
      return toast("Delivery cannot be recorded at the Bhilarewadi stockyard.","error");
    importDropped.clear();
    const up = await importWrite(b => sb.from("vehicles").update(b).eq("id", v.id).select("id"), {...delVehiclePatch(f, true),status:window.APP_CONFIG.deliveredStatus});
    if(up.error) return toast(up.error.message, "error");
    if(!up.data?.length) return toast("Not saved — no permission to edit.", "error");
    const payload = delRowPayload(f, v.id); ["delivery_date","customer_name","finance_company","delivery_location","engine_no","model","variant","color","bill_no"].forEach(k => { if(!(k in payload)) payload[k] = null; });
    delete payload.vehicle_id;
    const has = (await sb.from("deliveries").select("vehicle_id").eq("vehicle_id", v.id).limit(1)).data?.length;
    const x = has ? await importWrite(b => sb.from("deliveries").update(b).eq("vehicle_id", v.id), payload)
                  : await importWrite(b => sb.from("deliveries").insert(b), {...payload, vehicle_id:v.id});
    if(x.error) toast("Vehicle updated, delivery record not updated: " + x.error.message, "error");
    else toast("Delivery updated.", "success");
    invalidateVehicleCache(); logAudit("UPDATE_DELIVERY","delivery","vehicles",v.id,f); closeModal(); reload();
  });
}
function statusBeforeDeliveryRemoval(vehicle){
  return "Tally Done";
}
async function deleteDeliveryRecord(v){
  if(!v) return {error:"Vehicle not found."};
  const back = statusBeforeDeliveryRemoval(v);
  const sb = state.db; importDropped.clear();
  const result = await sb.rpc("remove_delivery_entry",{vehicle_id:v.id});
  if(result.error) return {error:result.error.message};
  invalidateVehicleCache(); invalidateGateMovementCache();
  return {back};
}
async function delDelete(id, reload = loadDeliveries){
  const v = DEL.rows.find(x => String(x.id) === String(id)); if(!v) return;
  const back = statusBeforeDeliveryRemoval(v);
  if(!confirm(`Delete the delivery entry of ${v.vin}?\n\nThe vehicle goes back to "${statusLabel(back)}". The vehicle record itself is kept.`)) return;
  const result = await deleteDeliveryRecord(v);
  if(result.error) return toast(result.error, "error");
  toast("Delivery entry deleted.", "success"); reload();
}
