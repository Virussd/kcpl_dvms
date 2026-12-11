"use strict";
/* =====================================================================
   GATE: Bhilarewadi / Branch In-Out, In-Out Register, Gate Pass, scanner
   ===================================================================== */

const GATE_HELP = "";
const GATE_COLS_ALL = ["Vehicle IN / OUT Date","Sr No","Movement","Location","VIN No.","Engine No.","Variant","Color","Finance Bank","Reason","Driver","Remarks"];
const GATE_RECENT_COLS_ALL = GATE_COLS_ALL.filter(c => c !== "Sr No");
let BHILARWADI_TRANSIT_ROWS = [];
// Bhilarewadi has no driver details; Branch and the register keep them.
function gateMovementDateLabel(gate, movement){
  if(gate === "Bhilarewadi") return "Bhilarewadi Vehicle IN Date";
  if(movement === "IN") return "Vehicle IN Date";
  if(movement === "OUT") return "Vehicle OUT Date";
  return "Vehicle IN / OUT Date";
}
const gateCols = (gate, includeSerial = true, movement = "") => {
  let cols = includeSerial ? GATE_COLS_ALL : GATE_RECENT_COLS_ALL;
  cols = cols.map((label,index) => index === 0 ? gateMovementDateLabel(gate,movement) : label);
  return gate === "Bhilarewadi" ? cols.filter(c => c !== "Driver") : cols;
};
const GATE_COLS = GATE_COLS_ALL;
let GATE_DESTINATION_LOCATIONS = [];

// Location dropdown: all active locations (Bhilarewadi always present). blankLabel => adds an empty first option.
function gateLocNames(){
  const names = sortLocationNames((state.locations || []).filter(l => l.active !== false).map(l => l.location_name).filter(Boolean));
  if(state.isAdmin && !names.some(isBhilarewadiLocationName)) names.unshift("Bhilarewadi");
  return names;
}
function assignedGateLocations(){
  if(state.isAdmin || state.profile?.all_locations) return null;
  return profileLocationNames();
}
function gateMovementLocationNames(gate, movement, excludedLocations = []){
  if(gate === "Bhilarewadi") return ["Bhilarewadi"];
  const assigned = assignedGateLocations();
  const names = assigned === null
    ? gateLocNames()
    : !assigned.length
      ? []
      : movement === "OUT"
        ? GATE_DESTINATION_LOCATIONS.map(l => l.location_name)
        : [...new Set([...assigned, ...gateLocNames().filter(isBhilarewadiLocationName)])];
  if(movement !== "OUT" || !excludedLocations.length) return names;
  const excluded = new Set(excludedLocations.map(name => String(name || "").trim().toLowerCase()).filter(Boolean));
  return names.filter(name => !excluded.has(String(name).trim().toLowerCase()));
}
function gateMovementLocationSelect(gate, movement){
  if(gate === "Bhilarewadi") return '<select id="gateLocation" name="location_name" required><option value="Bhilarewadi" selected>Bhilarewadi</option></select>';
  const assigned = assignedGateLocations();
  const current = assigned !== null && movement === "IN" && assigned.length === 1 ? assigned[0] : "";
  const blank = current ? "" : '<option value="">— Select Location —</option>';
  const names = gateMovementLocationNames(gate,movement);
  return `<select id="gateLocation" name="location_name" required>${blank}${names.map(n => `<option value="${esc(n)}" ${n === current ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
}
function updateGateMovementLocation(gate, movement, excludedLocations = [], preserveSelection = false){
  const select = $("gateLocation"); if(!select) return;
  const assigned = assignedGateLocations();
  const previous = preserveSelection ? select.value : "";
  const names = gateMovementLocationNames(gate,movement,excludedLocations);
  const previousName = names.find(name =>
    String(name).trim().toLowerCase() === String(previous).trim().toLowerCase() ||
    canonicalLocationName(name).toLowerCase() === canonicalLocationName(previous).toLowerCase()
  ) || "";
  const current = movement === "IN" && assigned?.length === 1
    ? assigned[0]
    : previousName || "";
  select.innerHTML = `${current ? "" : '<option value="">— Select Location —</option>'}` + names.map(n => `<option value="${esc(n)}" ${n === current ? "selected" : ""}>${esc(n)}</option>`).join("");
  select.value = current;
}
let GATE_OUT_LOCATION_REQUEST = 0;
async function updateGateOutDestinationForVehicle(vehicle){
  const request = ++GATE_OUT_LOCATION_REQUEST;
  const movement = $("gateMovementType")?.value;
  const gate = $("gateForm")?.querySelector('[name="gate_name"]')?.value || "Branch";
  if(movement !== "OUT"){
    updateGateMovementLocation(gate,movement || "IN",[],true);
    return;
  }
  const exclusions = [];
  if(vehicle?.vin){
    try {
      const latest = await latestGateMovement(vehicle.vin);
      if(request !== GATE_OUT_LOCATION_REQUEST) return;
      if(String(latest?.movement_type || "").toUpperCase() === "IN"){
        const currentLocation = latest.location_name || latest.gate_name;
        if(currentLocation) exclusions.push(currentLocation);
      }
    } catch(error){
      if(request === GATE_OUT_LOCATION_REQUEST) toast("Could not check the vehicle's current IN location: " + (error.message || error),"error");
      return;
    }
  }
  if(request === GATE_OUT_LOCATION_REQUEST) updateGateMovementLocation(gate,"OUT",exclusions,true);
}
function gateMovementLocationAllowed(gate, movement, location){
  if(gate === "Bhilarewadi") return movement === "IN" && location === "Bhilarewadi";
  const assigned = assignedGateLocations();
  if(assigned === null) return gateLocNames().includes(location);
  if(!assigned.length) return false;
  return movement === "IN"
    ? assigned.includes(location) || isBhilarewadiLocationName(location)
    : movement === "OUT" && GATE_DESTINATION_LOCATIONS.some(l => l.location_name === location);
}
function locSelect(id, name, cur, blankLabel, required){
  const names = gateLocNames(); if(cur && !names.includes(cur)) names.push(cur);
  return `<select id="${id}" name="${name}"${required ? " required" : ""}>${blankLabel !== undefined ? `<option value="">${esc(blankLabel)}</option>` : ""}${names.map(n => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
}
const gateLocOf = x => x.location_name || (isBhilarewadiLocationName(x.gate_name) ? "Bhilarewadi" : "");
async function searchGateStockVehicles(value, limit = 50, gate = ""){
  const query = cleanQuery(value).replace(/[^A-Z0-9]/gi,"").toUpperCase();
  if(query.length < 3) return {data:[],error:null};
  const builder = state.db.from("vehicles").select("*");
  if(query.length >= 17){
    builder.or(`vin.ilike.${query},chassis_no.ilike.${query},vehicle_no.ilike.${query}`);
  } else if(/^\d{5,6}$/.test(query)){
    builder.or(`vin.ilike.%${query},chassis_no.ilike.%${query},vehicle_no.ilike.%${query}`);
  } else {
    builder.or(`vin.ilike.%${query}%,chassis_no.ilike.%${query}%,vehicle_no.ilike.%${query}%`);
  }
  const response = await builder.limit(limit);
  if(response.error) return response;
  const gateName = String(gate || "").trim().toLowerCase();
  const eligible = (response.data || []).filter(vehicle => {
    const stage = vStage(vehicle);
    if(stage === "delivered" || stage === "cancelled") return false;
    if(isBhilarewadiLocationName(gateName)) return stage === "transit";
    return true;
  });
  return {...response, data:eligible};
}
function gateMovementStatusMessage(latest){
  if(!latest?.movement_type) return "";
  const movement = String(latest.movement_type).toUpperCase();
  const location = latest.location_name || latest.gate_name || "Location not recorded";
  const date = fmtD(latest.receipt_dt);
  return `Latest register entry: ${movement} — ${location}${date ? ` · ${date}` : ""}`;
}
function gateMovementBlockMessage(latest, movement){
  if(String(latest?.movement_type || "").toUpperCase() !== String(movement || "").toUpperCase()) return "";
  const status = gateMovementStatusMessage(latest);
  return movement === "IN"
    ? `${status}. This vehicle is already IN. Record an OUT movement before another IN.`
    : `${status}. This vehicle is already OUT. Record an IN movement before another OUT.`;
}
function gateInDateFromOut(latest, destination){
  if(String(latest?.movement_type || "").toUpperCase() !== "OUT") return "";
  const outLocation = canonicalLocationName(latest.location_name || latest.to_location || "");
  return outLocation && outLocation.toLowerCase() === canonicalLocationName(destination || "").toLowerCase()
    ? String(latest.receipt_dt || latest.created_at || "").slice(0,10)
    : "";
}
function gateTransitMovementError(vehicle, gate, movement, location){
  return vStage(vehicle) === "transit" && !(isBhilarewadiLocationName(gate)
    && isBhilarewadiLocationName(location) && movement === "IN")
    ? "This vehicle is In Transit. First record IN at Bhilarewadi; no other IN/OUT movement is allowed before that."
    : "";
}
function gateOutBeforeInDateError(latest, outDate){
  if(String(latest?.movement_type || "").toUpperCase() !== "IN") return "";
  const inDate = String(latest.receipt_dt || latest.created_at || "").slice(0,10);
  return inDate && outDate && outDate < inDate
    ? `OUT date cannot be earlier than the previous IN date (${inDate}).`
    : "";
}
async function showGateMovementStatus(vehicle){
  if(!vehicle?.vin){ setLookupMsg("Vehicle Stock match found.","success-text"); return; }
  try{
    const latest = await latestGateMovement(vehicle.vin);
    if(state.gateSelectedVehicleId !== vehicle.id) return;
    const gate = $("gateForm")?.querySelector('[name="gate_name"]')?.value || "";
    const movement = $("gateMovementType")?.value || "IN";
    if(movement === "IN"){
      const inDate = gateInDateFromOut(latest,$("gateLocation")?.value);
      if(inDate) $("gateReceiptDate").value = inDate;
    }
    const transitError = gateTransitMovementError(vehicle,gate,movement,$("gateLocation")?.value);
    setLookupMsg(transitError || gateMovementStatusMessage(latest) || "Vehicle Stock match found.", transitError ? "error-text" : "success-text");
  }catch(error){
    setLookupMsg("Vehicle Stock match found. Could not read the latest movement: " + error.message,"error-text");
  }
}
function bhilarwadiOutThenInAllowed(latest, destination){
  if(!isBhilarewadiLocationName(destination)) return "";
  if(String(latest?.movement_type || "").toUpperCase() !== "OUT")
    return "Bhilarewadi IN is allowed only for a vehicle already OUT to Bhilarewadi.";
  const outDestination = canonicalLocationName(latest.location_name || latest.gate_name || "");
  return isBhilarewadiLocationName(outDestination)
    ? ""
    : "Bhilarewadi IN is allowed only when the latest OUT destination is Bhilarewadi.";
}
function gateOutDestinationMessage(latest, destination){
  if(String(latest?.movement_type || "").toUpperCase() !== "IN") return "";
  const currentLocation = canonicalLocationName(latest.location_name || latest.gate_name || "");
  const destinationLocation = canonicalLocationName(destination || "");
  return currentLocation && destinationLocation &&
    currentLocation.trim().toLowerCase() === destinationLocation.trim().toLowerCase()
    ? `OUT destination cannot be the same as the current location (${currentLocation}). Select the location where the vehicle is being sent.`
    : "";
}
async function latestGateMovement(vin){
  const normalizedVin = String(vin || "").trim().toUpperCase().replace(/\s+/g,"");
  const result = await state.db.from("gate_movements").select("movement_type,receipt_dt,location_name,gate_name,created_at")
    .eq("vin", normalizedVin).order("receipt_dt",{ascending:false}).order("created_at",{ascending:false}).limit(1);
  if(result.error) throw result.error;
  return result.data?.[0] || null;
}
async function latestGateMovementsByVin(vins){
  const unique = [...new Set((vins || []).map(v => String(v || "").trim().toUpperCase().replace(/\s+/g, "")).filter(Boolean))];
  if(!unique.length) return new Map();
  const result = await state.db.from("gate_movements").select("id,vehicle_id,vin,vehicle_no,engine_no,variant,color,movement_type,movement_reason,receipt_dt,location_name,gate_name,created_at").in("vin", unique)
    .order("receipt_dt",{ascending:false}).order("created_at",{ascending:false});
  if(result.error) throw result.error;
  const latest = new Map();
  for(const row of result.data || []){
    const vin = String(row?.vin || "").trim().toUpperCase().replace(/\s+/g,"");
    if(!vin || latest.has(vin)) continue;
    latest.set(vin, row);
  }
  return latest;
}

async function renderGate(page){
  if(page === "allotment-entry") return renderAllotmentEntry();
  if(page === "register") return renderGateRegister();
  if(page === "gate-pass") return renderGatePass();
  const isBhilarewadi = page === "bhilarwadi";
  const title = isBhilarewadi ? "Bhilarewadi Vehicle In" : "Vehicle In/ Out";
  const gateName = page === "bhilarwadi" ? "Bhilarewadi" : "Branch";
  const canSingleEntry = canDirectPage(page) && canChange(page);
  const bulkPage = isBhilarewadi ? "bhilarwadi-bulk" : "gate-bulk";
  const canBulkEntry = can(bulkPage) && canChange(bulkPage);
  state.gateSelectedVehicleId = null;
  state.gateSelectedVehicle = null;
  const showDriver = gateName !== "Bhilarewadi";
  if(state.db) await getLocations();
  GATE_DESTINATION_LOCATIONS = [];
  if(!state.isAdmin && gateName === "Branch" && !assignedGateLocations()?.length){
    toast("Your assigned location could not be resolved. Contact an administrator.","error");
  }
  if(state.db && !state.isAdmin && gateName === "Branch" && assignedGateLocations()?.length){
    const destinations = await state.db.rpc("gate_destination_locations");
    if(destinations.error) toast("Could not load OUT destinations. Run the LOCATION_ACCESS_SECURITY section in database.sql, then reload. " + destinations.error.message,"error");
    else if(!Array.isArray(destinations.data)) toast("OUT destinations returned an invalid response. Check the LOCATION_ACCESS_SECURITY SQL function.","error");
    else {
      GATE_DESTINATION_LOCATIONS = destinations.data.filter(l => l?.location_name);
      GATE_DESTINATION_LOCATIONS.sort((a,b) => compareLocationNames(a.location_name,b.location_name));
      if(!GATE_DESTINATION_LOCATIONS.length) toast("No other active locations were returned. Check that the LOCATION_ACCESS_SECURITY SQL is applied and other locations are active.","error");
    }
  }
  const locField = gateMovementLocationSelect(gateName,"IN");
  $("content").innerHTML = `
  <div class="gate-page gate-compact-shared">
    <div class="panel gate-entry-panel">
      <div class="gate-panel-head"><h3>${esc(title)}</h3>
        <div class="gate-tabs">${canSingleEntry ? `<button type="button" id="tabSingle" class="gate-tab active">Single Entry</button>` : ""}${canBulkEntry ? `<button type="button" id="tabBulk" class="gate-tab ${canSingleEntry ? "" : "active"}">${isBhilarewadi ? "Bulk In" : "Bulk In / Out"}</button>` : ""}</div></div>
      <div id="gateSingle" ${canSingleEntry ? "" : "hidden"}>
      <form id="gateForm" class="gate-form-grid">
        <input type="hidden" name="gate_name" value="${esc(gateName)}">
        <div class="gate-field"><label for="gateMovementType">MOVEMENT <span>*</span></label><select name="movement_type" id="gateMovementType" required>${isBhilarewadi ? '<option value="IN" selected>IN</option>' : '<option value="IN">IN</option><option value="OUT">OUT</option>'}</select></div>
        <div class="gate-field"><label for="gateLocation">LOCATION <span>*</span></label>${locField}</div>
        <div class="gate-field gate-vin-field"><label for="gateVin">VIN NO. <span>*</span></label><div class="gate-input-icon"><input name="vin" id="gateVin" required autocomplete="off" maxlength="17" inputmode="text" autocapitalize="characters" placeholder="VIN No. or last 5–6 digits"><button type="button" id="gateScan" title="Scan VIN barcode" aria-label="Scan VIN barcode">📷 Scan</button></div><div id="gateVinSuggestions" class="gate-suggestions"></div></div>
        <div class="gate-field"><label for="gateEngineNo">ENGINE NO.</label><input name="engine_no" id="gateEngineNo" placeholder="Auto / Manual"></div>
        <div class="gate-field"><label for="gateVariant">VARIANT</label><input name="variant" id="gateVariant" placeholder="Auto / Manual"></div>
        <div class="gate-field"><label for="gateColor">COLOR</label><input name="color" id="gateColor" placeholder="Auto / Manual"></div>
        <div class="gate-field"><label for="gateReason">REASON <span>*</span></label><select name="movement_reason" id="gateReason" required><option value="NEW VEHICLE">NEW VEHICLE</option></select></div>
        <div class="gate-field"><label id="gateMovementDateLabel" for="gateReceiptDate">${esc(gateMovementDateLabel(gateName,"IN").toUpperCase())} <span>*</span></label><input name="receipt_dt" id="gateReceiptDate" type="date" required></div>
        ${showDriver ? `<div class="gate-field"><label for="gateDriver">DRIVER NAME</label><input name="driver_name" id="gateDriver" autocomplete="off"></div>` : ""}
        <div class="gate-field gate-remarks-field"><label for="gateRemarks">REMARKS</label><textarea name="remarks" id="gateRemarks" placeholder="Enter remarks"></textarea></div>
        ${gateName === "Bhilarewadi" && inPhotosMandatory() ? `<div class="gate-in-wrap">${inBlockHtml("gi")}</div>` : ""}
        <div class="gate-form-actions"><span id="purchaseLookupMsg" class="form-help">${GATE_HELP}</span><div class="gate-action-buttons"><button class="secondary-btn" type="button" id="gateClear">↻ Clear</button><button class="primary-btn" type="submit" id="gateSave">▣ Save Gate Movement</button></div></div>
      </form></div>
      ${canBulkEntry ? `<div id="gateBulk" ${canSingleEntry ? "hidden" : ""}>${bulkHtml(showDriver, gateName)}</div>` : ""}
    </div>
    ${isBhilarewadi ? `<div id="bhilarwadiTransitPanel" class="panel gate-transit-panel" ${canSingleEntry ? "" : "hidden"}><div class="gate-recent-head"><h3>In Transit Vehicles Ready for Bhilarewadi IN</h3><span id="bhilarwadiTransitCount" class="form-help">Loading vehicles…</span></div>
      <div class="gate-field"><label for="bhilarwadiTransitSearch">SEARCH VIN / MODEL</label><input id="bhilarwadiTransitSearch" type="search" placeholder="Search VIN No., model or variant"></div>
      <div id="bhilarwadiTransitList" class="table-wrap"></div></div>` : ""}
    <div class="panel gate-recent-panel"><div class="gate-recent-head"><h3>Recent Gate Movements</h3>${gateFiltersHtml()}</div>${gateFilterPanel()}<div id="recentGateMovements" class="table-wrap"></div></div>
    <div id="modal"></div>
  </div>`;
  $("gateReceiptDate").value = todayLocal();
  $("gateMovementType").addEventListener("change", () => {
    const movement = $("gateMovementType").value;
    if(movement === "IN") $("gateReceiptDate").value = todayLocal();
    updateGateMovementLocation(gateName,movement);
    if(state.gateSelectedVehicle?.vin) void showGateMovementStatus(state.gateSelectedVehicle);
    const transitError = gateTransitMovementError(state.gateSelectedVehicle,gateName,movement,$("gateLocation")?.value);
    if(transitError) setLookupMsg(transitError,"error-text");
    if(movement === "OUT") void updateGateOutDestinationForVehicle(state.gateSelectedVehicleId ? {vin:$("gateVin").value} : null);
    $("gateMovementDateLabel").innerHTML = `${esc(gateMovementDateLabel(gateName,movement).toUpperCase())} <span>*</span>`;
  });
  $("gateLocation").addEventListener("change", () => {
    if(state.gateSelectedVehicle?.vin) void showGateMovementStatus(state.gateSelectedVehicle);
  });
  $("gateForm").addEventListener("submit", saveGate);
  $("gateScan").addEventListener("click", () => openScanner((v, qrPhoto) => {
    $("gateVin").value = v;
    state.gateSelectedVehicleId = null;
    state.gateSelectedVehicle = null;
    const qrSaved = gateName !== "Bhilarewadi" || setScannedInPhoto("gi", "photo_right_side_qr", qrPhoto);
    void loadPurchaseVehicleDetails(v, true);
    toast(qrSaved ? "Scanned " + v + " and attached QR photo." : "VIN scanned, but QR image could not be captured. Take the Vehicle Right Side QR Photo before saving.", qrSaved ? "success" : "error");
  }, {captureImage:gateName === "Bhilarewadi"}));
  $("gateClear").addEventListener("click", clearGateForm);
  let lookupTimer;
  $("gateVin").addEventListener("input", () => {
    clearTimeout(lookupTimer);
    state.gateSelectedVehicleId = null;
    state.gateSelectedVehicle = null;
    if($("gateMovementType").value === "OUT") void updateGateOutDestinationForVehicle(null);
    setLookupMsg("Select a VIN from Vehicle Stock before saving.");
    lookupTimer = setTimeout(() => loadPurchaseVehicleDetails($("gateVin").value.trim(), true), 250);
  });
  $("gateVin").addEventListener("blur", () => setTimeout(hideGateSuggestions, 180));
  bindGateFilters(loadRecentGateMovements);
  bindGateIn();
  if(canBulkEntry) initBulk(gateName, showDriver, canSingleEntry);
  if(isBhilarewadi) void loadBhilarewadiTransitVehicles();
  return loadRecentGateMovements();
}

let ALLOTMENT_VEHICLE = null;
function renderAllotmentEntry(){
  $("content").innerHTML = `<div class="panel">
    <div class="panel-head"><h3>Allotment Entry</h3></div>
    <p class="form-help">Enter the VIN No. and press <b>Fetch</b> (or Enter). Purchase details are fetched automatically. Enter the Allotment Customer Name and Allotment Date.</p>
    <form id="allotmentForm" class="form-grid">
      <div class="full"><label for="allotmentVin">VIN NO. *</label><div class="searchbox" style="max-width:none">
        <input id="allotmentVin" type="search" autocomplete="off" maxlength="17" placeholder="VIN No. or last 6 digits" aria-label="VIN No." required>
        <button class="primary-btn" type="button" id="allotmentFetch">Fetch</button>
      </div><div id="allotmentInfo" class="form-help"></div></div>
      <div class="full"><h4>Purchase Details</h4></div>
      ${IMPORT_COLUMNS.PURCHASE.map(key => {
        const label = DELIVERY_COLUMN_LABELS[key] || FIELD_HEADING[key] || key;
        const type = FIELD_TYPE[key] || "text";
        return `<div><label for="allotmentDetail_${esc(key)}">${esc(label)} <small style="font-weight:400;color:#98a2b3">(Purchase report)</small></label>
          <input id="allotmentDetail_${esc(key)}" type="${type === "date" ? "date" : "text"}" readonly></div>`;
      }).join("")}
      <div><label for="allotmentCustomerName">Allotment Customer Name *</label><input id="allotmentCustomerName" type="text" maxlength="200" required autocomplete="off"></div>
      <div><label for="allotmentDate">Allotment Date *</label><input id="allotmentDate" type="date" required value="${todayLocal()}"></div>
      <div class="full form-actions"><button class="primary-btn" type="submit" id="confirmAllotment" disabled>Save Allotment</button></div>
    </form>
  </div>`;
  $("allotmentForm").addEventListener("submit", event => {
    event.preventDefault();
    if(event.submitter?.id === "confirmAllotment"){
      if(ALLOTMENT_VEHICLE) void saveAllotment(ALLOTMENT_VEHICLE);
      return;
    }
    void searchAllotmentVehicle();
  });
  $("allotmentFetch").addEventListener("click", () => searchAllotmentVehicle());
  let lookupTimer;
  $("allotmentVin").addEventListener("input", () => {
    clearTimeout(lookupTimer);
    const term = cleanQuery($("allotmentVin").value).replace(/\s+/g,"");
    ALLOTMENT_VEHICLE = null;
    $("confirmAllotment").disabled = true;
    $("allotmentInfo").textContent = "";
    IMPORT_COLUMNS.PURCHASE.forEach(key => { $("allotmentDetail_" + key).value = ""; });
    $("allotmentCustomerName").value = "";
    if(term.length < 6) return;
    lookupTimer = setTimeout(() => searchAllotmentVehicle(), 350);
  });
}

async function searchAllotmentVehicle(event){
  event?.preventDefault();
  const term = cleanQuery($("allotmentVin").value).replace(/\s+/g,"").toUpperCase();
  const info = $("allotmentInfo");
  const saveButton = $("confirmAllotment");
  if(term.length < 6){ info.textContent = "Enter the full VIN No. or at least its last 6 digits."; return; }
  ALLOTMENT_VEHICLE = null;
  saveButton.disabled = true;
  info.style.color = "";
  info.textContent = "Fetching vehicle and Purchase details...";
  try {
    let query = state.db.from("vehicles").select("*");
    query = term.length >= 17 ? query.eq("vin",term) : query.ilike("vin",`%${term.slice(-6)}`);
    const response = await query.limit(3);
    if(response.error) throw response.error;
    const matches = response.data || [];
    if(!matches.length){ info.textContent = "No accessible vehicle matched that VIN No."; return; }
    if(matches.length > 1){ info.textContent = "More than one vehicle matched. Enter the full VIN."; return; }
    const vehicle = matches[0];
    if(isAllotmentVehicle(vehicle)){ info.textContent = "This vehicle is already allotted."; return; }
    if(vStage(vehicle) !== "stock"){ info.textContent = "Only Free Stock vehicles can be allotted."; return; }
    if(cleanQuery($("allotmentVin").value).replace(/\s+/g,"").toUpperCase() !== term) return;
    IMPORT_COLUMNS.PURCHASE.forEach(key => {
      const value = vehicle[key] ?? "";
      $("allotmentDetail_" + key).value = FIELD_TYPE[key] === "date" && value ? String(value).slice(0,10) : value;
    });
    $("allotmentVin").value = vehicle.vin || term;
    $("allotmentCustomerName").value = vehicle.customer_name || "";
    ALLOTMENT_VEHICLE = vehicle;
    info.textContent = `Purchase details loaded · Status: ${vehicle.status || "-"}`;
    saveButton.disabled = false;
  } catch(err){
    info.textContent = "Vehicle search failed: " + (err.message || err);
    info.style.color = "#b42318";
  }
}

async function saveAllotment(vehicle){
  const button = $("confirmAllotment");
  if(!button || !vehicle) return;
  const form = $("allotmentForm");
  if(!form.reportValidity()) return;
  const customerName = $("allotmentCustomerName");
  const allotmentDate = $("allotmentDate");
  button.disabled = true;
  try {
    const allotment = {
      status:"Allotment",
      allotment_customer_name:customerName.value.trim(),
      allotment_date:allotmentDate.value
    };
    let update = state.db.from("vehicles").update(allotment).eq("id",vehicle.id);
    update = vehicle.status == null ? update.is("status",null) : update.eq("status",vehicle.status);
    const response = await update.select("id");
    if(response.error) throw response.error;
    if(!response.data?.length){
      toast("Allotment was not saved. The vehicle status changed or you do not have access.","error");
      button.disabled = false;
      return;
    }
    invalidateVehicleCache();
    logAudit("CREATE_ALLOTMENT","vehicle","vehicles",vehicle.id,{vin:vehicle.vin,...allotment});
    toast("Vehicle marked as Allotment.","success");
    ALLOTMENT_VEHICLE = null;
    $("allotmentForm").reset();
    $("allotmentDate").value = todayLocal();
    IMPORT_COLUMNS.PURCHASE.forEach(key => { $("allotmentDetail_" + key).value = ""; });
    $("allotmentInfo").textContent = "Allotment saved. Enter another VIN No.";
  } catch(err){
    button.disabled = false;
    const message = err.message || err;
    toast("Allotment could not be saved: " + message + (/allotment_customer_name|allotment_date|schema cache/i.test(String(message)) ? " Run the updated database.sql in MySQL SQL Editor, then retry." : ""),"error");
  }
}

function gateFiltersHtml(){
  return `<div class="filter-wrap">${filterBtn("gateFilter")}<button class="secondary-btn" type="button" id="gateExport">⤓ Export</button></div>`;
}
function gateFilterPanel(){
  const locations = gateLocNames();
  const assigned = assignedGateLocations();
  const locationOptions = assigned === null
    ? `<option value="ALL">All Locations</option>${locations.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}`
    : assigned.length > 1
      ? `<option value="SCOPED" selected>All Assigned Locations</option>${assigned.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}`
      : `<option value="SCOPED" selected>${esc(assigned[0] || "Assigned Location unavailable")}</option>`;
  return filterPanel("gateFilter", `<div class="filter-grid"><label>VIN / last 6 digits<input id="gateSearchText" type="search" placeholder="VIN"></label>
    <label>Location<select id="gateLocationFilter" ${assigned !== null && assigned.length <= 1 ? "disabled" : ""}>${locationOptions}</select></label>
    <label>Movement<select id="gateMovementFilter"><option value="ALL">All</option><option value="IN">IN</option><option value="OUT">OUT</option></select></label>
    <label>From movement date<input id="gateFromDate" type="date"></label><label>To movement date<input id="gateToDate" type="date"></label>
    <div class="filter-actions"><button class="primary-btn" type="button" id="gateSearch">Apply</button></div></div>`);
}
function bindGateFilters(loader){
  $("gateSearch").addEventListener("click", loader);
  $("gateSearchText").addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); loader(); } });
  $("gateExport").addEventListener("click", exportGateRows);
}

function hideGateSuggestions(){ const el = $("gateVinSuggestions"); if(el) el.innerHTML = ""; }
function vehicleFieldValue(v, keys){
  for(const k of keys) if(v && v[k] !== undefined && v[k] !== null && String(v[k]).trim() !== "") return v[k];
  return "";
}
function setLookupMsg(text, cls){ const el = $("purchaseLookupMsg"); if(el){ el.textContent = text; el.className = "form-help" + (cls ? " " + cls : ""); } }

async function loadPurchaseVehicleDetails(value, showSuggestions = true){
  if(!state.db || !value) return;
  const input = cleanQuery(value).replace(/\s+/g,"").toUpperCase();
  if(input.length < 3){ hideGateSuggestions(); return; }
  const r = await searchGateStockVehicles(input,20,$("gateForm")?.querySelector('[name="gate_name"]')?.value || "");
  if(r.error){ setLookupMsg("Vehicle Stock lookup failed. Transaction is blocked until the VIN can be verified.","error-text"); hideGateSuggestions(); return; }
  if(cleanQuery($("gateVin")?.value).replace(/\s+/g,"").toUpperCase() !== input) return;
  const rows = r.data || [];
  if(showSuggestions){
    const box = $("gateVinSuggestions");
    if(box){
      const isBhilarewadi = isBhilarewadiLocationName($("gateForm")?.querySelector('[name="gate_name"]')?.value);
      box.innerHTML = rows.length ? rows.slice(0,10).map((v,i) => {
        const desc = [vehicleFieldValue(v,["model","model_name"]), vehicleFieldValue(v,["variant","variant_name"]), vehicleFieldValue(v,["color","colour"])].filter(Boolean).join(" • ");
      return `<button type="button" class="gate-suggestion" data-suggestion-index="${i}"><strong class="mono">${esc(vehicleFieldValue(v,["vin","chassis_no"]))}</strong><span>${esc(desc)}</span></button>`;
      }).join("") : `<div class="gate-suggestion-empty">${isBhilarewadi ? "Only In Transit vehicles can be selected for Bhilarewadi Vehicle IN." : "VIN is not in Vehicle Stock. Add it to stock before recording IN / OUT."}</div>`;
      box.querySelectorAll(".gate-suggestion").forEach(btn => btn.addEventListener("mousedown", ev => { ev.preventDefault(); applyPurchaseVehicle(rows[Number(btn.dataset.suggestionIndex)]); }));
    }
  }
  if(rows.length === 1 && input.length >= 5) applyPurchaseVehicle(rows[0]);
}
function applyPurchaseVehicle(v){
  state.gateSelectedVehicleId = v?.id || null;
  state.gateSelectedVehicle = v || null;
  const set = (id, keys) => { if($(id)) $(id).value = vehicleFieldValue(v, keys); };
  set("gateEngineNo", ["engine_no","engine_number","engineNo"]);
  set("gateVariant", ["variant","variant_name"]);
  set("gateColor", ["color","colour"]);
  set("gateVin", ["vin","chassis_no","vehicle_no"]);
  const gate = $("gateForm")?.querySelector('[name="gate_name"]')?.value || "";
  const movement = $("gateMovementType")?.value || "IN";
  const transitError = gateTransitMovementError(v,gate,movement,$("gateLocation")?.value);
  setLookupMsg(transitError || "Vehicle Stock match found.",transitError ? "error-text" : "success-text");
  hideGateSuggestions();
  void showGateMovementStatus(v);
  void updateGateOutDestinationForVehicle(v);
}

async function loadBhilarewadiTransitVehicles(){
  const list = $("bhilarwadiTransitList"), count = $("bhilarwadiTransitCount");
  if(!list || !count) return;
  list.innerHTML = emptyState("Loading In Transit vehicles…");
  try{
    BHILARWADI_TRANSIT_ROWS = (await allVehicles()).filter(vehicle => vStage(vehicle) === "transit");
    const search = $("bhilarwadiTransitSearch");
    const draw = () => {
      if(!list.isConnected) return;
      const query = String(search?.value || "").trim().toLowerCase();
      const rows = BHILARWADI_TRANSIT_ROWS.filter(vehicle =>
        [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no,vehicle.model,vehicle.variant]
          .some(value => String(value || "").toLowerCase().includes(query))
      );
      count.textContent = `${rows.length.toLocaleString("en-IN")} of ${BHILARWADI_TRANSIT_ROWS.length.toLocaleString("en-IN")} In Transit vehicles`;
      mountPaged(list, {
        size:25,
        headers:["VIN No.","Model","Variant","Color","Status",""],
        empty:query ? "No In Transit vehicles match this search." : "No vehicles are currently In Transit.",
        rows:rows.map(vehicle => [
          raw(`<b class="mono">${esc(vehicleFieldValue(vehicle,["vin","chassis_no","vehicle_no"]))}</b>`),
          esc(vehicleFieldValue(vehicle,["model","model_name"])),
          esc(vehicleFieldValue(vehicle,["variant","variant_name"])),
          esc(vehicleFieldValue(vehicle,["color","colour"])),
          statusBadge(vehicle.status || "In Transit"),
          raw(`<button type="button" class="secondary-btn" data-bhilarwadi-transit-select="${esc(vehicle.id)}">Select for IN</button>`)
        ]),
        onDraw:el => el.querySelectorAll("[data-bhilarwadi-transit-select]").forEach(button => {
          button.addEventListener("click", () => {
            const vehicle = BHILARWADI_TRANSIT_ROWS.find(row => String(row.id) === button.dataset.bhilarwadiTransitSelect);
            if(!vehicle) return;
            applyPurchaseVehicle(vehicle);
            $("gateVin")?.scrollIntoView({behavior:"smooth",block:"center"});
          });
        })
      });
    };
    if(search) search.oninput = draw;
    draw();
  }catch(error){
    count.textContent = "Could not load vehicles";
    list.innerHTML = emptyState("In Transit vehicles could not be loaded: " + (error.message || error));
  }
}

function clearGateForm(){
  const form = $("gateForm"); if(!form) return;
  form.reset();
  clearScannedInPhotos("gi");
  state.gateSelectedVehicleId = null;
  state.gateSelectedVehicle = null;
  void updateGateOutDestinationForVehicle(null);
  $("gateReceiptDate").value = todayLocal();
  document.querySelectorAll("#gateForm .in-note").forEach(n => { n.textContent = ""; });
  hideGateSuggestions();
  setLookupMsg(GATE_HELP);
  resetGateIn();
}

async function saveGate(e){
  e.preventDefault();
  const formValues = new FormData(e.target);
  const singlePermissionPage = formValues.get("gate_name") === "Bhilarewadi" ? "bhilarwadi" : "gate";
  if(!canDirectPage(singlePermissionPage) || !canChange(singlePermissionPage)){ toast("You do not have permission to change gate movements.","error"); return; }
  if(!state.db){ toast("Connect MySQL first.","error"); return; }
  const btn = $("gateSave"); btn.disabled = true;
  try {
    const f = Object.fromEntries(formValues.entries());
    if(f.gate_name === "Bhilarewadi" && f.movement_type !== "IN"){ toast("Bhilarewadi In page only allows IN movements.","error"); return; }
    const vin = (f.vin || "").trim().toUpperCase().replace(/\s+/g,"");
    if(!vin){ toast("Enter a VIN No. or its last 5–6 digits.","error"); return; }
    if(!(f.location_name || "").trim()){ toast("Select Location.","error"); return; }
    if(!gateMovementLocationAllowed(f.gate_name,f.movement_type,f.location_name)){ toast("Selected location is not allowed for this movement.","error"); return; }
    let vehicleId = state.gateSelectedVehicleId || null, vehicle = null;
    const exact = await state.db.from("vehicles").select("id,vin,chassis_no,status,order_status,manual_purchase_entry").eq("vin", vin).maybeSingle();
    if(exact.error){ toast("Vehicle Stock lookup failed: " + exact.error.message,"error"); return; }
    if(exact.data){ vehicleId = exact.data.id; vehicle = exact.data; }
    else if(vin.length >= 6){
      const find = await state.db.from("vehicles").select("id,vin,chassis_no,status,order_status,manual_purchase_entry").ilike("vin", `%${vin.slice(-6)}`).limit(2);
      if(find.error){ toast("Vehicle Stock lookup failed: " + find.error.message,"error"); return; }
      if(find.data?.length === 1){ vehicleId = find.data[0].id; vehicle = find.data[0]; }
    }
    if(!vehicleId || !vehicle){ toast("This VIN is not in Vehicle Stock. Add it to stock before recording IN / OUT.","error"); return; }
    if(vStage(vehicle) === "delivered"){ toast("This vehicle is already Delivered. No further vehicle IN/OUT movements are allowed.","error"); return; }
    if(f.gate_name === "Bhilarewadi" && vStage(vehicle) !== "transit"){
      toast("Bhilarewadi Vehicle IN supports only In Transit vehicles.","error");
      return;
    }
    const transitError = gateTransitMovementError(vehicle,f.gate_name,f.movement_type,f.location_name);
    if(transitError){ toast(transitError,"error"); return; }
    const directBhilarewadiIn = f.gate_name === "Bhilarewadi" && f.movement_type === "IN" && vStage(vehicle) === "transit";
    const finalVin = vehicle?.vin || vin;
    if(!state.isAdmin && f.movement_type === "OUT" && !vehicleId){ toast("OUT movement requires a vehicle assigned to your location.","error"); return; }
    if(f.gate_name === "Bhilarewadi" && f.movement_type === "IN"){
      const missing = missingInPhotos(readIn("gi"));
      if(missing.length){ toast("Upload required Vehicle IN photos before saving: " + missing.join(", "), "error"); return; }
    }

    let last = null;
    try { last = await latestGateMovement(finalVin); }
    catch(err){ toast("Could not verify previous gate movement: " + err.message,"error"); return; }
    if(!directBhilarewadiIn){
      const movementBlock = gateMovementBlockMessage(last, f.movement_type);
      if(movementBlock){ toast(movementBlock,"error"); return; }
      if(f.movement_type === "OUT"){
        const outDateError = gateOutBeforeInDateError(last,f.receipt_dt);
        if(outDateError){ toast(outDateError,"error"); return; }
      }
    }
    const destinationError = f.movement_type === "OUT" ? gateOutDestinationMessage(last,f.location_name) : "";
    if(destinationError){ toast(destinationError,"error"); return; }
    const bhilarwadiInError = !directBhilarewadiIn && f.movement_type === "IN" && f.gate_name !== "Bhilarewadi"
      ? bhilarwadiOutThenInAllowed(last,f.location_name)
      : "";
    if(bhilarwadiInError){ toast(bhilarwadiInError,"error"); return; }

    const nn = v => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
    const sameDestinationOutDate = f.movement_type === "IN" ? gateInDateFromOut(last,f.location_name) : "";
    if(sameDestinationOutDate) $("gateReceiptDate").value = sameDestinationOutDate;
    const payload = {vehicle_id:vehicleId, vin:finalVin, location_name:nn(f.location_name), engine_no:nn(f.engine_no), variant:nn(f.variant), color:nn(f.color),
      movement_type:f.movement_type, movement_reason:f.movement_reason, receipt_dt:nn(sameDestinationOutDate || f.receipt_dt),
      remarks:nn(f.remarks), gate_name:nn(f.gate_name), driver_name:nn(f.driver_name)};
    if(f.gate_name === "Bhilarewadi" && f.movement_type === "IN"){
      btn.textContent = "Uploading photos…";
      try {
        const chassisNo = await inChassisFolder({vehicle_id:vehicleId, vin:finalVin, chassis_no:vehicle?.chassis_no});
        Object.assign(payload, await inExtras(chassisNo, readIn("gi")));
      }
      catch(err){ toast("Photo upload failed: " + err.message, "error"); return; }
    }
    const ins = await state.db.from("gate_movements").insert(payload);
    if(ins.error){ toast(`Save failed: ${ins.error.message || "Database insert error"}`, "error"); return; }
    invalidateGateMovementCache();
    let stockSyncError = null;
    try { await syncVehicleStock([payload]); }
    catch(err){ stockSyncError = err; }
    toast(stockSyncError
      ? `Gate movement saved, but Free Stock status was not updated: ${stockSyncError.message || stockSyncError}`
      : directBhilarewadiIn && vStage(vehicle) === "transit"
        ? "Bhilarewadi IN saved. Vehicle moved from In Transit to Free Stock."
        : vehicleId ? "Gate movement saved." : "Gate movement saved with manual vehicle details.",
      stockSyncError ? "error" : "success");
    clearGateForm();
    if(f.gate_name === "Bhilarewadi") await loadBhilarewadiTransitVehicles();
    await loadRecentGateMovements();
  } finally { btn.disabled = false; btn.textContent = "▣ Save Gate Movement"; }
}

/* ---- Shared movement query (recent list, register, gate pass) ---------------- */
let GATE_ROWS = [], GATE_GATE = "";
async function fetchGateRows(limit = 100, gate = "", options = {}){
  const q = cleanQuery($("gateSearchText")?.value).replace(/\s+/g,"");
  const from = $("gateFromDate")?.value, to = $("gateToDate")?.value, movement = $("gateMovementFilter")?.value, location = $("gateLocationFilter")?.value;
  let query = state.db.from("gate_movements").select("*").order("created_at",{ascending:false}).limit(limit);
  if(from) query = query.gte("receipt_dt", from);
  if(to) query = query.lte("receipt_dt", to);
  if(movement && movement !== "ALL") query = query.eq("movement_type", movement);
  if(location && location !== "ALL" && location !== "SCOPED") query = query.eq("location_name", location);
  if(gate) query = isBhilarewadiLocationName(gate)
    ? query.in("gate_name", ["Bhilarewadi","Bhilarwadi"])
    : query.eq("gate_name", gate);
  if(q) query = query.ilike("vin", `%${q}%`);
  const r = await query;
  if(r.error) throw r.error;
  const rows = r.data || [];
  const allIds = [...new Set(rows.map(x => x.vehicle_id).filter(Boolean))];
  const needsVehicleScope = !state.isAdmin || options.excludeDelivered;
  const ids = needsVehicleScope
    ? allIds
    : [...new Set(rows.filter(x => !x.vin || !x.engine_no || !x.variant || !x.color).map(x => x.vehicle_id).filter(Boolean))];
  const vmap = {};
  if(ids.length){
    const vr = await state.db.from("vehicles").select("id,vin,vehicle_no,engine_no,variant,color,finance_company,status,delivery_date,delivery_report_imported,location_id,delivery_location,sales_location").in("id", ids);
    (vr.data || []).forEach(v => { vmap[v.id] = v; });
  }
  const assignedNames = assignedGateLocations(), assignedIds = profileLocationIds();
  return rows.map(x => { const v = vmap[x.vehicle_id] || {}; return {...x,
    vin: x.vin || v.vin, vehicle_no: x.vehicle_no || v.vehicle_no, engine_no: x.engine_no || v.engine_no,
    variant: x.variant || v.variant, color: x.color || v.color, finance_bank: x.finance_bank || v.finance_company,
    _assignedLocationMatch: state.isAdmin || assignedNames === null || (assignedNames.length > 0 && (
      assignedNames.some(name => String(gateLocOf(x) || "").trim().toLowerCase() === name.trim().toLowerCase())
      || assignedIds.includes(String(v.location_id || ""))
      || [v.delivery_location,v.sales_location].some(name => assignedNames.some(assigned => String(name || "").trim().toLowerCase() === assigned.trim().toLowerCase()))
    ))};     }).filter(x => x._assignedLocationMatch)
      .filter(x => {
        if(!options.excludeDelivered) return true;
        const v = vmap[x.vehicle_id] || {};
        const delivered = vStage(v) === "delivered" ||
          !isBlank(v.delivery_date) || Number(v.delivery_report_imported) === 1;
        return !delivered;
      })
      .map(({_assignedLocationMatch, ...x}) => x);
}
function gatePlainRow(x, i, gate = "", includeSerial = true, colorMovement = false){
  const row = [fmtD(x.receipt_dt || x.created_at), ...(includeSerial ? [i + 1] : []), colorMovement ? movementTypeBadge(x.movement_type) : x.movement_type, gateLocOf(x), x.vin, x.engine_no, x.variant, x.color, x.finance_bank, x.movement_reason,
    [x.driver_name, x.driver_mobile].filter(Boolean).join(" / "),
    gateRemarksDisplay(x.remarks)];
  return gate === "Bhilarewadi" ? row.filter((_, k) => k !== (includeSerial ? 10 : 9)) : row;
}
function gateRemarksDisplay(value){
  return /^Automatically created when delivery was completed\.?$/i.test(String(value || "").trim()) ? "Delivery" : value;
}
function gateRegisterCols(){
  return gateCols("",false,$("gateMovementFilter")?.value)
    .filter(column => !["Finance Bank","Engine No.","Reason"].includes(column));
}
function gateRegisterRow(row,index){
  const columns = gateCols("",false,$("gateMovementFilter")?.value);
  const cells = gatePlainRow(row,index,"",false,true);
  return cells.filter((_,cellIndex) => !["Finance Bank","Engine No.","Reason"].includes(columns[cellIndex]));
}
function exportGateRows(){
  if(!GATE_ROWS.length){ toast("Nothing to export.","error"); return; }
  const g = GATE_GATE || "";
  const columns = gateCols(g,false,$("gateMovementFilter")?.value);
  const rows = GATE_ROWS.map((x,i) => gatePlainRow(x, i, g, false));
  if(state.page === "register"){
    const remove = ["Finance Bank","Engine No.","Reason"];
    for(let i = columns.length - 1; i >= 0; i--){
      if(remove.includes(columns[i])){
        columns.splice(i,1);
        rows.forEach(row => row.splice(i,1));
      }
    }
  }
  if(!g){
    const financeIndex = columns.indexOf("Finance Bank");
    if(financeIndex >= 0){ columns.splice(financeIndex,1); rows.forEach(row => row.splice(financeIndex,1)); }
  }
  exportSheet("gate-movements", columns, rows);
}

/* ---- In-Out Register ------------------------------------------------------------ */
async function renderGateRegister(){
  if(state.db) await getLocations();
  $("content").innerHTML = `<div class="panel gate-recent-panel"><div class="gate-recent-head"><h3>In-Out Register</h3>${gateFiltersHtml()}</div>${gateFilterPanel()}<div id="gateRegister" class="table-wrap">${emptyState("Loading...")}</div></div>`;
  bindGateFilters(loadGateRegister);
  return loadGateRegister();
}
async function loadGateRegister(){
  const box = $("gateRegister"); if(!box) return;
  if(!state.db){ box.innerHTML = emptyState("Connect MySQL to view the register."); return; }
  try {
    GATE_GATE = ""; GATE_ROWS = await fetchGateRows(5000, "", {excludeDelivered:true});
    const canEdit = canEditGate();
    mountPaged(box, {
      headers:[...gateRegisterCols(), ...(canEdit ? ["Actions"] : [])],
      rows:GATE_ROWS.map((x,i) => [...gateRegisterRow(x,i), ...(canEdit ? [raw(`<button class="table-icon-btn" type="button" title="Edit" data-register-edit="${i}">✎</button><button class="table-icon-btn danger" type="button" title="Remove entry" data-register-delete="${i}">🗑 Remove</button>`)] : [])]),
      size:50, empty:"No gate movements yet.",
      onDraw:el => {
        el.querySelectorAll("[data-register-edit]").forEach(b => b.addEventListener("click", () => openGateEdit(GATE_ROWS[+b.dataset.registerEdit], loadGateRegister)));
        el.querySelectorAll("[data-register-delete]").forEach(b => b.addEventListener("click", () => deleteGateMovements([GATE_ROWS[+b.dataset.registerDelete]], loadGateRegister)));
      }
    });
  } catch(err){ box.innerHTML = emptyState("Register unavailable: " + err.message); }
}
