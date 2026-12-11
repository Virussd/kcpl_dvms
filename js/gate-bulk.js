"use strict";
/* =====================================================================
   GATE BULK IN/OUT (Bhilarewadi + Branch) and table actions:
   edit / delete (single + selected rows). Loaded after gate.js.
   ===================================================================== */
const canEditGate = () => state.isAdmin;   // DB: UPDATE/DELETE = Admin only (GATE_BULK_EDIT_DELETE.sql)
const BULK = {gate:"", items:[], pick:[], driver:true, pasting:false};
let BULK_SEARCH_TIMER = null, BULK_SEARCH_REQUEST = 0;
const gateOfPage = () => state.page === "bhilarwadi" ? "Bhilarewadi" : state.page === "gate" ? "Branch" : "";
const nz = v => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
const BULK_ALL_LOCATIONS = "__ALL_LOCATIONS__";
const toItem = (v, fromMove) => ({vehicle_id: fromMove ? (v.vehicle_id || v.id || null) : v.id, vin:v.vin, chassis_no:v.chassis_no || v.vehicle_no || "", engine_no:v.engine_no || "",
  variant:v.variant || v.variant_name || "", color:v.color || v.colour || "", model:v.model || v.model_name || v.main_model || ""});

/* ---------------- Bulk In / Out ---------------- */
const BULK_LOC = gate => gate === "Bhilarewadi"
  ? '<select id="bkLocation" name="bkLocation" required><option value="Bhilarewadi" selected>Bhilarewadi</option></select>'
  : locSelect("bkLocation","bkLocation","","— Select Location —",false);
let BULK_LOCATION_REQUEST = 0, BULK_INSIDE_REQUEST = 0;
function applyBulkSelectedRowLocation(){
  const location = String($("bkLocation")?.value || "").trim();
  if(!location || location === BULK_ALL_LOCATIONS) return;
  BULK.items.forEach(item => {
    item.location_name = location;
    item._locationFromPaste = false;
  });
  drawBulkList();
}
async function updateBulkMovementLocation(preserveSelection = true){
  const select = $("bkLocation");
  if(!select) return;
  const movement = $("bkType")?.value || "IN";
  const previous = preserveSelection ? select.value : "";
  const request = ++BULK_LOCATION_REQUEST;
  const exclusions = [];
  if(movement === "OUT" && BULK.items.length){
    try {
      const latestByVin = await latestGateMovementsByVin(BULK.items.map(item => item.vin));
      if(request !== BULK_LOCATION_REQUEST) return;
      BULK.items.forEach(item => {
        const latest = latestByVin.get(String(item.vin || "").trim().toUpperCase().replace(/\s+/g,""));
        if(String(latest?.movement_type || "").toUpperCase() === "IN"){
          const currentLocation = latest.location_name || latest.gate_name;
          if(currentLocation) exclusions.push(currentLocation);
        }
      });
    } catch(error){
      if(request === BULK_LOCATION_REQUEST) toast("Could not check selected vehicles' current IN locations: " + (error.message || error),"error");
      return;
    }
  }
  if(request !== BULK_LOCATION_REQUEST) return;
  const names = gateMovementLocationNames(BULK.gate,movement,exclusions);
  const assigned = assignedGateLocations();
  const allLocations = BULK.gate === "Branch" && movement === "IN" && names.length > 1;
  const current = movement === "IN" && previous === BULK_ALL_LOCATIONS && allLocations
    ? BULK_ALL_LOCATIONS
    : movement === "IN" && previous && names.includes(previous)
      ? previous
      : movement === "IN" && allLocations
        ? BULK_ALL_LOCATIONS
        : movement === "IN" && names.length === 1
          ? names[0]
          : movement === "IN" && assigned?.length === 1
            ? assigned[0]
            : "";
  select.innerHTML = `${current ? "" : '<option value="">— Select Location —</option>'}` +
    (allLocations ? `<option value="${BULK_ALL_LOCATIONS}" ${current === BULK_ALL_LOCATIONS ? "selected" : ""}>All Locations</option>` : "") +
    names.map(name => `<option value="${esc(name)}" ${name === current ? "selected" : ""}>${esc(name)}</option>`).join("");
  select.value = current;
}
function bulkHtml(showDriver = true, gate = ""){ const bhilarwadi = gate === "Bhilarewadi"; return `<div class="bulk-wrap">
  <div class="gate-form-grid">
    <div class="gate-field"><label>MOVEMENT <span>*</span></label><select id="bkType">${bhilarwadi ? '<option selected>IN</option>' : '<option>IN</option><option>OUT</option>'}</select></div>
    <div class="gate-field"><label>LOCATION <span>*</span></label>${BULK_LOC(gate)}</div>
    <div class="gate-field"><label>REASON <span>*</span></label><select id="bkReason"><option>NEW VEHICLE</option></select></div>
    <div class="gate-field"><label id="bkDateLabel">${esc(gateMovementDateLabel(gate,"IN").toUpperCase())} <span>*</span></label><input id="bkDate" type="date"></div>
    ${showDriver ? `<div class="gate-field"><label>DRIVER NAME</label><input id="bkDriver"></div>` : ""}
    <div class="gate-field gate-remarks-field"><label>REMARKS</label><textarea id="bkRemarks"></textarea></div>
  </div>
  <div class="bulk-block"><b>1. VIN No. निवडा</b>
    <div class="gate-filters"><input id="bkSearch" type="search" placeholder="Type last 5–6 digits to search" style="width:220px"><button class="primary-btn" type="button" id="bkFind">⌕ Search</button><button class="secondary-btn" type="button" id="bkScan">📷 Scan</button><button class="secondary-btn" type="button" id="bkInside" title="Arriving Vehicles मधील या location साठी OUT केलेली वाहने दाखवा">Arriving vehicles for selected location</button></div>
    <textarea id="bkPaste" class="bulk-paste" placeholder="VIN/chassis, date (optional), location paste करा. OUT साठी फक्त location paste केल्यास selected vehicles ला लागू होईल. उदाहरण: chassis<TAB>Fatimanagar किंवा VIN<TAB>28-10-2026<TAB>Kharadi"></textarea>
    <button class="secondary-btn" type="button" id="bkPasteAdd">＋ Add pasted list</button>
    <div id="bkResults" class="table-wrap"></div></div>
  <div class="bulk-block"><b>2. Selected vehicles (<span id="bkCount">0</span>)</b><div id="bkList" class="table-wrap"></div>
    <div class="gate-action-buttons"><button class="secondary-btn" type="button" id="bkClear">↻ Clear list</button><button class="primary-btn" type="button" id="bkSave">▣ Save Bulk Movement</button></div></div></div>`; }

function initBulk(gate, showDriver = true, canSingleEntry = true){
  const permissionPage = gate === "Bhilarewadi" ? "bhilarwadi-bulk" : "gate-bulk";
  if(!can(permissionPage) || !canChange(permissionPage)) return;
  clearTimeout(BULK_SEARCH_TIMER);
  BULK_SEARCH_TIMER = null;
  BULK_SEARCH_REQUEST++;
  BULK.gate = gate; BULK.items = []; BULK.pick = []; BULK.driver = showDriver; BULK.pasting = false; GATE_GATE = gate;
  $("bkDate").value = todayLocal();
  const show = b => {
    $("gateSingle").hidden = b;
    $("gateBulk").hidden = !b;
    const transitPanel = $("bhilarwadiTransitPanel");
    if(transitPanel) transitPanel.hidden = b;
    $("tabSingle")?.classList.toggle("active", !b);
    $("tabBulk")?.classList.toggle("active", b);
  };
  if(canSingleEntry) $("tabSingle").onclick = () => show(false);
  $("tabBulk").onclick = () => show(true);
  $("bkFind").onclick = () => { clearTimeout(BULK_SEARCH_TIMER); void bulkSearch(); };
  $("bkSearch").addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); bulkSearch(); } });
  $("bkSearch").addEventListener("input", () => {
    clearTimeout(BULK_SEARCH_TIMER);
    BULK_SEARCH_TIMER = null;
    const request = ++BULK_SEARCH_REQUEST;
    const query = cleanQuery($("bkSearch").value).replace(/\s+/g,"").toUpperCase();
    $("bkResults").innerHTML = "";
    if(!/^\d{5,6}$/.test(query)) return;
    BULK_SEARCH_TIMER = setTimeout(() => { void bulkSearch(request); }, 350);
  });
  $("bkInside").onclick = bulkInside; $("bkPasteAdd").onclick = bulkPaste;
  let previousMovementType = $("bkType").value;
  $("bkLocation").addEventListener("change", () => {
    applyBulkSelectedRowLocation();
    if($("bkType").value === "IN" && $("bkLocation").value) void bulkInside();
    else if($("bkType").value === "IN") $("bkResults").innerHTML = "";
  });
  $("bkScan").onclick = () => openScanner(bulkAddScanned);
  $("bkClear").onclick = () => { BULK.items = []; drawBulkList(); void updateBulkMovementLocation(false); };
  $("bkSave").onclick = saveBulk;
  $("bkType").onchange = () => {
    const movementType = $("bkType").value;
    if(previousMovementType !== "OUT" && movementType === "OUT"){
      $("bkLocation").value = "";
      BULK.items.forEach(item => {
        item.location_name = "";
        item._locationFromPaste = false;
      });
    } else if(previousMovementType === "OUT" && movementType === "IN"){
      $("bkLocation").value = "";
    }
    previousMovementType = movementType;
    BULK_INSIDE_REQUEST++;
    $("bkResults").innerHTML = "";
    $("bkDateLabel").innerHTML = `${esc(gateMovementDateLabel(gate,$("bkType").value).toUpperCase())} <span>*</span>`;
    drawBulkList();
    void updateBulkMovementLocation().then(() => {
      applyBulkSelectedRowLocation();
      if($("bkType").value === "IN" && $("bkLocation").value) void bulkInside();
    });
  };
  $("bkDate").addEventListener("change", () => {
    BULK.items.forEach(item => { item.receipt_dt = $("bkDate").value; });
    drawBulkList();
    void updateBulkMovementLocation($("bkType").value === "IN");
  });
  drawBulkList();
  void updateBulkMovementLocation().then(() => {
    if($("bkType").value === "IN" && $("bkLocation").value) void bulkInside();
  });
}
async function bulkSearch(request = ++BULK_SEARCH_REQUEST){
  clearTimeout(BULK_SEARCH_TIMER);
  BULK_SEARCH_TIMER = null;
  const q = cleanQuery($("bkSearch").value).replace(/\s+/g,"").toUpperCase();
  if(q.length < 3){ toast("किमान 3 characters टाका.","error"); return; }
  $("bkResults").innerHTML = emptyState("Searching Vehicle Stock…");
  try {
    const r = await searchGateStockVehicles(q,50,BULK.gate);
    if(request !== BULK_SEARCH_REQUEST) return;
    if(r.error){ toast(r.error.message,"error"); $("bkResults").innerHTML = ""; return; }
    showPick((r.data || []).map(v => toItem(v)));
  } catch(error){
    if(request !== BULK_SEARCH_REQUEST) return;
    $("bkResults").innerHTML = "";
    toast("Vehicle Stock lookup failed: " + (error.message || error),"error");
  }
}
async function bulkAddScanned(vin){
  const r = await searchGateStockVehicles(vin,2,BULK.gate);
  if(r.error){ toast("Vehicle Stock lookup failed: " + r.error.message,"error"); return; }
  if(r.data?.length !== 1){
    toast(r.data?.length ? `More than one vehicle matches ${vin}. Search and select the correct VIN No.` : (BULK.gate === "Bhilarewadi" ? `${vin} is not In Transit.` : `${vin} is not in Vehicle Stock. Add it to stock before recording IN / OUT.`),"error");
    return;
  }
  addItem(toItem(r.data[0]));
  toast("Added " + vin,"success"); drawBulkList(); void updateBulkMovementLocation();
}
function pastedReceiptDate(value){
  const text = String(value || "").trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if(match) return validReceiptDate(+match[1], +match[2], +match[3]);
  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if(match){
    const year = +match[3] < 100 ? 2000 + +match[3] : +match[3];
    return validReceiptDate(year, +match[2], +match[1]);
  }
  const months = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"];
  match = text.match(/^(\d{1,2})[-/\s]+([A-Za-z]{3,9})[-,\s]+(\d{2,4})$/) ||
    text.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if(match){
    const dayFirst = /^\d/.test(match[1]);
    const day = +(dayFirst ? match[1] : match[2]);
    const monthName = (dayFirst ? match[2] : match[1]).toUpperCase();
    const month = months.findIndex(name => name.startsWith(monthName));
    const rawYear = +match[3];
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    if(month >= 0) return validReceiptDate(year, month + 1, day);
  }
  if(/^\d{5}$/.test(text) && +text >= 30000 && +text <= 80000){
    const date = new Date(Date.UTC(1899,11,30) + Number(text) * 86400000);
    return validReceiptDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  return "";
}
function validReceiptDate(year, month, day){
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
    ? `${year}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}` : "";
}
async function bulkInside(){
  clearTimeout(BULK_SEARCH_TIMER);
  BULK_SEARCH_TIMER = null;
  BULK_SEARCH_REQUEST++;
  if(!$("bkType") || !$("bkLocation") || !$("bkResults")) return;
  const request = ++BULK_INSIDE_REQUEST;
  const movement = $("bkType").value;
  const location = String($("bkLocation").value || "").trim();
  if(movement === "IN" && !location){
    toast("Location निवडा.","error");
    $("bkResults").innerHTML = "";
    return;
  }
  $("bkResults").innerHTML = emptyState(movement === "IN"
    ? "Loading vehicles OUT to this location…"
    : "Loading vehicles currently IN…");
  try {
    let candidates;
    let destinationArrivalQuery = false;
    if(movement === "IN"){
      const allLocations = location === BULK_ALL_LOCATIONS;
      destinationArrivalQuery = BULK.gate === "Branch";
      const gateRows = destinationArrivalQuery
        ? await dashboardGateArrivalRows(allLocations ? "*" : location)
        : await dashboardGateRowsFallback(null,false);
      const allowedLocations = gateMovementLocationNames(BULK.gate,"IN")
        .map(name => canonicalLocationName(name).toLowerCase());
      candidates = awaitingArrivalRows(gateRows).filter(row => {
        const status = String(row.vehicle_status || row.status || "").trim();
        const movementReason = String(row.movement_reason || "").trim().toUpperCase();
        const destination = canonicalLocationName(row.out_location).toLowerCase();
        return (allLocations ? allowedLocations.includes(destination) : destination === canonicalLocationName(location).toLowerCase()) &&
          vStage({...row, status}) !== "delivered" &&
          movementReason !== "DELIVERY" &&
          !row.delivery_date;
      });
      if(BULK.gate === "Bhilarewadi" && !allLocations){
        const transitVehicles = (await allVehicles(true)).filter(vehicle => vStage(vehicle) === "transit");
        candidates.push(...transitVehicles.map(vehicle => ({
          ...vehicle,
          out_location:"Bhilarewadi",
          _unassignedBhilarewadiTransit:true
        })));
      }
    } else {
      const result = await state.db.from("gate_movements").select("*").eq("movement_type","IN").order("receipt_dt",{ascending:false}).order("created_at",{ascending:false}).limit(3000);
      if(result.error) throw result.error;
      candidates = result.data || [];
    }
    if(request !== BULK_INSIDE_REQUEST || !$("bkType") || !$("bkLocation") || !$("bkResults")) return;
    const normalizeVin = value => String(value || "").trim().toUpperCase().replace(/\s+/g,"");
    const latestByVin = destinationArrivalQuery
      ? new Map(candidates.map(row => [normalizeVin(row.vin),row]).filter(([vin]) => vin))
      : await latestGateMovementsByVin(candidates.map(row => row.vin));
    if(request !== BULK_INSIDE_REQUEST || !$("bkType") || !$("bkLocation") || !$("bkResults")) return;
    const latestRows = [...latestByVin.values()];
    const vehicleIds = [...new Set(latestRows.map(row => row.vehicle_id).filter(Boolean).map(String))];
    const stockByVin = new Map();
    if(vehicleIds.length){
      const stockById = await state.db.from("vehicles")
        .select("id,vin,chassis_no,vehicle_no,engine_no,model,variant,color")
        .in("id",vehicleIds);
      if(stockById.error) throw stockById.error;
      (stockById.data || []).forEach(vehicle => {
        for(const identifier of [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no]){
          const key = normalizeVin(identifier);
          if(key) stockByVin.set(key,vehicle);
        }
      });
    }
    const fallbackVins = latestRows.filter(row => !stockByVin.has(normalizeVin(row.vin))).flatMap(row =>
      [row.vin,row.chassis_no,row.vehicle_no].map(normalizeVin).filter(Boolean)
    );
    for(let start = 0; start < fallbackVins.length; start += 50){
      const identifiers = [...new Set(fallbackVins.slice(start,start + 50))];
      const stockByIdentifier = await state.db.from("vehicles")
        .select("id,vin,chassis_no,vehicle_no,engine_no,model,variant,color")
        .or(identifiers.flatMap(value =>
          [`vin.ilike.${value}`,`chassis_no.ilike.${value}`,`vehicle_no.ilike.${value}`]
        ).join(","));
      if(stockByIdentifier.error) throw stockByIdentifier.error;
      (stockByIdentifier.data || []).forEach(vehicle => {
        for(const identifier of [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no]){
          const key = normalizeVin(identifier);
          if(key && !stockByVin.has(key)) stockByVin.set(key,vehicle);
        }
      });
    }
    const rows = [];
    const seen = new Set();
    for(const candidate of candidates){
      const vin = String(candidate.vin || "").trim().toUpperCase().replace(/\s+/g,"");
      if(!vin || seen.has(vin)) continue;
      seen.add(vin);
      const latest = latestByVin.get(vin);
      let latestIsExpectedOut = false;
      if(movement === "IN"){
        const destination = canonicalLocationName(candidate.out_location || candidate.location_name || "");
        const latestDestination = canonicalLocationName(latest?.location_name || latest?.to_location || "");
        latestIsExpectedOut = String(latest?.movement_type || "").toUpperCase() === "OUT" &&
          latestDestination === destination;
        const isUnassignedBhilarewadiTransit = candidate._unassignedBhilarewadiTransit &&
          vStage(candidate) === "transit";
        if((!latestIsExpectedOut && !isUnassignedBhilarewadiTransit) ||
          (location !== BULK_ALL_LOCATIONS && destination !== canonicalLocationName(location))) continue;
      } else if(String(latest?.movement_type || "").toUpperCase() !== "IN") continue;
      const stock = stockByVin.get(vin) || (candidate._unassignedBhilarewadiTransit ? candidate : null);
      const movementRow = latest || candidate;
      rows.push({...toItem(stock ? {...movementRow,...stock,vin:movementRow.vin || stock.vin} : movementRow,true),
        location_name:canonicalLocationName(candidate.out_location || candidate.location_name || location),
        ...(movement === "IN" && latestIsExpectedOut && (latest?.receipt_dt || latest?.created_at)
          ? {receipt_dt:String(latest.receipt_dt || latest.created_at).slice(0,10)}
          : {})});
    }
    if(movement === "IN"){
      const locationLabel = location === BULK_ALL_LOCATIONS ? "All Locations" : location;
      showPick(rows, BULK.gate === "Bhilarewadi"
        ? `Bhilarewadi IN साठी In Transit वाहने: ${rows.length}`
        : `${locationLabel} साठी OUT केलेली वाहने: ${rows.length}`);
    } else {
      showPick(rows, `${BULK.gate} मध्ये सध्या IN असलेली वाहने: ${rows.length}`);
    }
  } catch(error){
    if(request !== BULK_INSIDE_REQUEST || !$("bkType") || !$("bkLocation") || !$("bkResults")) return;
    toast("Could not load vehicles for this location: " + (error.message || error),"error");
  }
}
function showPick(items, note){
  if(!$("bkType") || !$("bkResults")) return;
  BULK.pick = items; const box = $("bkResults");
  if(!items.length){ box.innerHTML = emptyState("No vehicles found."); return; }
  const showLocation = $("bkType").value === "IN" && BULK.gate !== "Bhilarewadi";
  box.innerHTML = `<div class="bulk-bar"><span>${esc(note || items.length + " vehicles")}</span><button class="secondary-btn" type="button" id="bkAll">☑ Select all</button><button class="primary-btn" type="button" id="bkAdd">＋ Add checked</button></div>` +
    table(["✓","VIN","Model","Variant","Color",...(showLocation ? ["IN LOCATION"] : [])], items.map((it,i) => [raw(`<input type="checkbox" class="bk-chk" data-i="${i}">`), it.vin, it.model, it.variant, it.color,...(showLocation ? [it.location_name || "-"] : [])]));
  $("bkAll").onclick = () => { const cs = [...box.querySelectorAll(".bk-chk")], on = cs.some(c => !c.checked); cs.forEach(c => { c.checked = on; }); };
  $("bkAdd").onclick = () => { box.querySelectorAll(".bk-chk:checked").forEach(c => addItem(BULK.pick[+c.dataset.i])); drawBulkList(); void updateBulkMovementLocation(); };
}
function addItem(it, locationFromPaste = false){
  if(it && it.vin && !BULK.items.some(x => x.vin === it.vin)){
    const globalLocation = String($("bkLocation")?.value || "").trim();
    const location = globalLocation && globalLocation !== BULK_ALL_LOCATIONS ? globalLocation : it.location_name;
    const locationFromPasteOnly = locationFromPaste && !(globalLocation && globalLocation !== BULK_ALL_LOCATIONS);
    BULK.items.push({...it, ...(location ? {location_name:location} : {}), ...(locationFromPasteOnly ? {_locationFromPaste:true} : {}), receipt_dt:it.receipt_dt || $("bkDate")?.value || todayLocal()});
  }
}
function pastedLocationName(cells){
  if($("bkType")?.value !== "OUT") return "";
  const names = gateMovementLocationNames(BULK.gate,"OUT");
  return cells.map(cell => {
    const exact = names.find(name => canonicalLocationName(name).toLowerCase() === canonicalLocationName(cell).toLowerCase());
    return exact || "";
  }).find(Boolean) || "";
}
async function bulkPaste(){
  const input = $("bkPaste"), button = $("bkPasteAdd");
  if(BULK.pasting) return;
  const pasted = input.value;
  const pastedLines = pasted.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if($("bkType")?.value === "OUT" && pastedLines.length){
    const destinations = gateMovementLocationNames(BULK.gate,"OUT");
    const pastedLocations = pastedLines.map(line => destinations.find(name =>
      canonicalLocationName(name).toLowerCase() === canonicalLocationName(line).toLowerCase()
    ));
    if(pastedLocations.every(Boolean)){
      if(!BULK.items.length){ toast("पहिले VIN निवडा, मग OUT Location paste करा.","error"); return; }
      if(pastedLocations.length > 1 && pastedLocations.length !== BULK.items.length){
        toast(`Paste one OUT Location per selected VIN (${BULK.items.length} locations required), or paste one location to apply to all.`, "error");
        return;
      }
      BULK.items.forEach((item,index) => {
        item.location_name = pastedLocations.length === 1 ? pastedLocations[0] : pastedLocations[index];
        item._locationFromPaste = false;
      });
      input.value = "";
      drawBulkList();
      toast(`${pastedLocations.length === 1 ? "OUT Location applied to" : "OUT Locations applied to"} ${BULK.items.length} selected vehicles.`, "success");
      return;
    }
  }
  const vinRows = [], dateRows = [];
  let hasInvalidDate = false;
  pasted.split(/\r?\n/).forEach(line => {
    const cells = line.split(/\t|,/).map(cell => cell.trim()).filter(Boolean);
    let receiptDate = "";
    let locationName = pastedLocationName(cells);
    let vinParts = [];
    cells.forEach((cell,index) => {
      const isFiveDigitChassisSuffix = index === 0 && /^\d{5}$/.test(cell);
      const parsedDate = isFiveDigitChassisSuffix ? "" : pastedReceiptDate(cell);
      if(parsedDate && !receiptDate) receiptDate = parsedDate;
      else vinParts.push(cell);
    });
    if(!receiptDate){
      const match = line.match(/\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/\s]+[A-Za-z]{3,9}[-,\s]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/);
      if(match){
        receiptDate = pastedReceiptDate(match[0]);
        if(!receiptDate) hasInvalidDate = true;
        vinParts = [line.replace(match[0]," ")];
      }
    }
    const candidates = vinParts.join(" ").toUpperCase().split(/[\s,;]+/)
      .map(token => token.replace(/[^A-Z0-9]/g,""))
      .filter(token => token.length >= 5 && /\d/.test(token) && !["CHASSIS","RECEIPT","RECEIPTDATE","DATE","VINNUMBER","VINNO"].includes(token));
    const token = candidates.sort((a,b) => b.length - a.length)[0];
    if(token) vinRows.push({token,receiptDate,locationName});
    else if(receiptDate) dateRows.push(receiptDate);
  });
  if(hasInvalidDate){ toast(`Paste valid ${gateMovementDateLabel(BULK.gate,$("bkType").value).toLowerCase()} values with the VINs.`,"error"); return; }
  const hasPastedDates = vinRows.some(row => row.receiptDate) || dateRows.length > 0;
  const locationsByToken = new Map(vinRows
    .filter(row => row.locationName)
    .map(row => [row.token,row.locationName]));
  let pasteRows;
  if(hasPastedDates){
    if(vinRows.length && dateRows.length){
      const rowsNeedingDate = vinRows.filter(row => !row.receiptDate);
      if(dateRows.length > rowsNeedingDate.length){
        toast(`Too many ${gateMovementDateLabel(BULK.gate,$("bkType").value).toLowerCase()} values for the pasted VINs.`, "error");
        return;
      }
      rowsNeedingDate.forEach((row,index) => { if(dateRows[index]) row.receiptDate = dateRows[index]; });
    }
    if(!vinRows.length && dateRows.length){
      if(!BULK.items.length){ toast(`पहिले VIN निवडा, मग त्याच क्रमाने ${gateMovementDateLabel(BULK.gate,$("bkType").value)} paste करा.`,"error"); return; }
      if(dateRows.length !== BULK.items.length){
        toast(`Paste one ${gateMovementDateLabel(BULK.gate,$("bkType").value).toLowerCase()} per selected VIN (${BULK.items.length} dates required).`, "error");
        return;
      }
      BULK.items.forEach((item,index) => { item.receipt_dt = dateRows[index]; });
      input.value = "";
      drawBulkList();
      toast(`${dateRows.length} ${gateMovementDateLabel(BULK.gate,$("bkType").value).toLowerCase()} values added to selected vehicles.`, "success");
      return;
    }
    pasteRows = vinRows;
  } else {
    const tokens = [...new Set(pasted.toUpperCase().split(/[\s,;]+/).map(t => t.replace(/[^A-Z0-9]/g,""))
      .filter(t => t.length >= 5 && /\d/.test(t) && !["CHASSIS","CHASSISNO","RECEIPT","RECEIPTDATE","DATE","VINNUMBER","VINNO"].includes(t)))];
    pasteRows = tokens.map(token => ({token,receiptDate:"",locationName:locationsByToken.get(token) || ""}));
  }
  if(!pasteRows.length){ toast("VIN No. किंवा त्याचे शेवटचे 5–6 digits paste करा.","error"); return; }
  if(!state.db){ toast("MySQL connected नाही. पुन्हा login करून प्रयत्न करा.","error"); return; }
  BULK.pasting = true;
  button.disabled = true;
  button.textContent = "Checking pasted list…";
  const additions = [], bad = [];
  try {
    for(let start = 0; start < pasteRows.length; start += 5){
      const batch = pasteRows.slice(start,start + 5);
      const results = await Promise.all(batch.map(async ({token,receiptDate,locationName}) => {
        try {
          const result = await searchGateStockVehicles(token,3,BULK.gate);
          if(result.error) return {token,error:result.error.message};
          return {token,receiptDate,locationName,matches:result.data || []};
        } catch(err){ return {token,error:err.message || String(err)}; }
      }));
      const failed = results.filter(result => result.error);
      if(failed.length) throw new Error(failed.map(result => `${result.token}: ${result.error}`).join("; "));
      results.forEach(({token,receiptDate,locationName,matches}) => {
        if(matches.length === 1) additions.push({...toItem(matches[0]),...(receiptDate ? {receipt_dt:receiptDate} : {}),...(locationName ? {location_name:locationName} : {}),_locationFromPaste:$("bkType").value === "OUT"});
        else bad.push(token + (matches.length > 1 ? " (multiple match)" : " (not in Vehicle Stock)"));
      });
    }
    const alreadyIn = [];
    if($("bkType").value === "IN" && additions.length){
      const latestByVin = new Map();
      for(let start = 0; start < additions.length; start += 50){
        const latest = await latestGateMovementsByVin(additions.slice(start,start + 50).map(item => item.vin));
        latest.forEach((movement,vin) => { if(!latestByVin.has(vin)) latestByVin.set(vin,movement); });
      }
      const normalizedVin = value => String(value || "").trim().toUpperCase().replace(/\s+/g,"");
      const blockedVins = new Set();
      additions.forEach(item => {
        const vin = normalizedVin(item.vin), latest = latestByVin.get(vin);
        if(String(latest?.movement_type || "").toUpperCase() !== "IN") return;
        if(blockedVins.has(vin)) return;
        blockedVins.add(vin);
        alreadyIn.push({vin:item.vin,location:latest.location_name || latest.gate_name || "location not recorded"});
      });
      if(blockedVins.size) BULK.items = BULK.items.filter(item => !blockedVins.has(normalizedVin(item.vin)));
      for(let i = additions.length - 1; i >= 0; i--){
        if(blockedVins.has(normalizedVin(additions[i].vin))) additions.splice(i,1);
      }
    }
    const locationFromPaste = $("bkType").value === "OUT";
    additions.forEach(item => {
      const existing = BULK.items.find(current => current.vin === item.vin);
      if(existing){
        if(item.receipt_dt) existing.receipt_dt = item.receipt_dt;
        const selectedLocation = String($("bkLocation")?.value || "").trim();
        if(selectedLocation && selectedLocation !== BULK_ALL_LOCATIONS){
          existing.location_name = selectedLocation;
          existing._locationFromPaste = false;
        } else if(locationFromPaste){
          existing.location_name = item.location_name || "";
          existing._locationFromPaste = true;
        } else if(item.location_name) existing.location_name = item.location_name;
      } else addItem(item, locationFromPaste);
    });
    input.value = bad.join("\n");
    const alreadyInMessage = alreadyIn.length
      ? `${alreadyIn.length} vehicle(s) already IN; removed from selected list: ${alreadyIn.slice(0,4).map(item => `${item.vin} (${item.location})`).join(", ")}${alreadyIn.length > 4 ? ", …" : ""}.`
      : "";
    const invalidMessage = bad.length ? `${bad.length} not added: ${bad.slice(0,3).join(", ")}` : "";
    const missingPasteLocations = locationFromPaste ? additions.filter(item => !item.location_name).length : 0;
    const missingLocationMessage = missingPasteLocations
      ? `${missingPasteLocations} pasted row(s) need an OUT Location; select it in the row.`
      : "";
    const message = [alreadyInMessage,invalidMessage,missingLocationMessage].filter(Boolean).join(" ");
    toast(message || `${additions.length} added.`,alreadyIn.length || bad.length || missingPasteLocations ? "error" : "success");
    drawBulkList();
    void updateBulkMovementLocation();
  } catch(err){
    console.error("Could not add pasted VIN list",err);
    toast("Pasted list was not fully checked: " + (err.message || err) + ". Paste is kept; press Add pasted list to retry.","error");
  } finally {
    BULK.pasting = false;
    button.disabled = false;
    button.textContent = "＋ Add pasted list";
  }
}
function drawBulkList(){
  $("bkCount").textContent = BULK.items.length;
  const box = $("bkList"), bhilarwadiIn = BULK.gate === "Bhilarewadi" && $("bkType").value === "IN" && inPhotosMandatory();
  if(!BULK.items.length){ box.innerHTML = emptyState("अजून कोणताही VIN No. निवडलेला नाही."); return; }
  const inCell = (it,i) => { const d = it.inx, ph = d ? Object.keys(d.files).length : 0, tx = d ? d.tyres.filter(Boolean).length + (d.ev ? 1 : 0) : 0;
    return raw(`<button class="table-icon-btn" type="button" data-bin="${i}" title="Photos / tyre serials / EV battery">📷 ${ph}/7 · ${tx} no.</button>`); };
  const type = $("bkType").value;
  const showLocation = type === "OUT";
  const showInLocation = type === "IN" && BULK.gate !== "Bhilarewadi";
  const locationNames = gateMovementLocationNames(BULK.gate,type);
  box.innerHTML = table(["#","VIN","Model","Variant","Color",gateMovementDateLabel(BULK.gate,type),...(showLocation ? ["OUT LOCATION"] : []),...(showInLocation ? ["IN LOCATION"] : []),...(bhilarwadiIn ? ["IN Details"] : []),""], BULK.items.map((it,i) => [i+1, it.vin, it.model, it.variant, it.color,
    raw(`<input type="date" class="bk-receipt-date" data-date-i="${i}" value="${esc(it.receipt_dt || "")}" aria-label="${esc(gateMovementDateLabel(BULK.gate,$("bkType").value))} for ${esc(it.vin)}" required>`),
    ...(showLocation ? [raw(`<select class="bk-row-location" data-location-i="${i}" aria-label="OUT location for ${esc(it.vin)}"><option value="">— Select Location —</option>${locationNames.map(name => `<option value="${esc(name)}" ${it.location_name === name ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`)] : []),
    ...(showInLocation ? [raw(`<select class="bk-row-location" data-location-i="${i}" aria-label="IN location for ${esc(it.vin)}">${locationNames.map(name => `<option value="${esc(name)}" ${it.location_name === name ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`)] : []),
    ...(bhilarwadiIn ? [inCell(it,i)] : []),
    raw(`<button class="table-icon-btn danger" type="button" data-rm="${i}" title="Remove">✕</button>`)]));
  box.querySelectorAll("[data-date-i]").forEach(input => input.addEventListener("change", () => {
    BULK.items[+input.dataset.dateI].receipt_dt = input.value;
  }));
  box.querySelectorAll("[data-location-i]").forEach(select => select.addEventListener("change", () => {
    const item = BULK.items[+select.dataset.locationI];
    item.location_name = select.value;
    item._locationFromPaste = false;
  }));
  box.querySelectorAll("[data-bin]").forEach(b => b.addEventListener("click", () => openBulkInModal(+b.dataset.bin)));
  box.querySelectorAll("[data-rm]").forEach(b => b.addEventListener("click", () => { BULK.items.splice(+b.dataset.rm, 1); drawBulkList(); void updateBulkMovementLocation(); }));
}
async function saveBulk(){
  const permissionPage = BULK.gate === "Bhilarewadi" ? "bhilarwadi-bulk" : "gate-bulk";
  if(!can(permissionPage) || !canChange(permissionPage)) return toast("You do not have permission to change gate movements.","error");
  const items = BULK.items, type = $("bkType").value, date = $("bkDate").value;
  if(BULK.gate === "Bhilarewadi" && type !== "IN") return toast("Bhilarewadi In page only allows IN movements.","error");
  if(!items.length){ toast("आधी VIN No. निवडा.","error"); return; }
  const missingVinRows = items.map((it, idx) => ({idx, vin: String(it?.vin || "").trim()})).filter(x => !x.vin).map(x => x.idx + 1);
  if(missingVinRows.length){ toast(`Some selected rows do not have a VIN: row ${missingVinRows.slice(0,5).join(", ")}${missingVinRows.length > 5 ? ", …" : ""}`, "error"); return; }
  const missingStockRows = items.map((it,idx) => ({idx,vin:String(it?.vin || "").trim()})).filter(x => !x.vin || !items[x.idx].vehicle_id).map(x => x.idx + 1);
  if(missingStockRows.length){ toast(`Only VINs found in Vehicle Stock can be recorded: row ${missingStockRows.slice(0,5).join(", ")}${missingStockRows.length > 5 ? ", …" : ""}.`,"error"); return; }
  const rowDates = items.map(it => it.receipt_dt || date);
  const missingDates = rowDates.map((receiptDate, idx) => ({receiptDate, idx})).filter(x => !x.receiptDate).map(x => x.idx + 1);
  if(missingDates.length){ toast(`${gateMovementDateLabel(BULK.gate,type)} टाका: row ${missingDates.slice(0,5).join(", ")}${missingDates.length > 5 ? ", …" : ""}.`,"error"); return; }
  const globalLocation = nz($("bkLocation")?.value);
  const rowLocations = items.map(it => nz(it.location_name) || globalLocation);
  if(rowLocations.some(location => !location)){
    toast(type === "OUT" ? "प्रत्येक vehicle साठी OUT Location निवडा." : "Location निवडा.","error");
    return;
  }
  if(type === "IN" && rowLocations.some(location => !gateMovementLocationAllowed(BULK.gate, type, location))){
    toast("एका किंवा अधिक vehicles साठी निवडलेली IN Location परवानगीच्या बाहेर आहे.","error");
    return;
  }
  if(BULK.gate === "Bhilarewadi" && rowLocations.some(location => location !== "Bhilarewadi")) return toast("Bhilarewadi IN location must be Bhilarewadi.","error");
  const directBhilarewadiIn = BULK.gate === "Bhilarewadi" && type === "IN";
  const stock = await state.db.from("vehicles").select("id,status,order_status,manual_purchase_entry").in("id",items.map(item => item.vehicle_id));
  if(stock.error){ toast("Could not verify vehicle stages: " + stock.error.message,"error"); return; }
  const vehiclesById = new Map((stock.data || []).map(vehicle => [String(vehicle.id),vehicle]));
  const missingVerifiedStockRows = items.map((item,index) => vehiclesById.has(String(item.vehicle_id)) ? null : index + 1).filter(Boolean);
  if(missingVerifiedStockRows.length) return toast(`Could not verify Vehicle Stock for row(s): ${missingVerifiedStockRows.join(", ")}. Reload and retry.`,"error");
  const deliveredRows = items.map((item,index) => vStage(vehiclesById.get(String(item.vehicle_id))) === "delivered" ? index + 1 : null).filter(Boolean);
  if(deliveredRows.length) return toast(`Delivered vehicles cannot have further IN/OUT movements. Blocked row(s): ${deliveredRows.join(", ")}.`,"error");
  if(directBhilarewadiIn){
    const blockedRows = items.map((item,index) => vStage(vehiclesById.get(String(item.vehicle_id))) !== "transit" ? index + 1 : null).filter(Boolean);
    if(blockedRows.length) return toast(`Bhilarewadi IN supports only In Transit vehicles. Non-transit row(s): ${blockedRows.join(", ")}.`,"error");
  } else {
    const blockedRows = items.map((item,index) =>
      gateTransitMovementError(vehiclesById.get(String(item.vehicle_id)),BULK.gate,type) ? index + 1 : null
    ).filter(Boolean);
    if(blockedRows.length)
      return toast(`In Transit vehicles must first be recorded IN at Bhilarewadi. Blocked row(s): ${blockedRows.join(", ")}.`,"error");
  }
  const btn = $("bkSave"); btn.disabled = true;
  try {
    const vins = items.map(i => i.vin);
    let latestByVin = new Map();
    try {
      latestByVin = await latestGateMovementsByVin(vins);
    } catch(err){ toast("Could not verify previous gate movements: " + err.message,"error"); return; }
    const blocked = directBhilarewadiIn ? [] : vins.filter(vin => gateMovementBlockMessage(latestByVin.get(String(vin).trim().toUpperCase().replace(/\s+/g,"")), type));
    if(blocked.length){
      const sample = blocked.slice(0,5).join(", ");
      toast(`${blocked.length} vehicle(s) cannot be saved: ${sample}${blocked.length > 5 ? ", …" : ""}. Record the opposite movement first.`,"error");
      return;
    }
    if(type === "OUT"){
      const earlierOut = items.map((item,index) => {
        const vin = String(item.vin).trim().toUpperCase().replace(/\s+/g,"");
        return gateOutBeforeInDateError(latestByVin.get(vin),rowDates[index]) ? vin : "";
      }).filter(Boolean);
      if(earlierOut.length){
        const sample = earlierOut.slice(0,5).join(", ");
        toast(`${earlierOut.length} vehicle(s) have an OUT date before their previous IN date: ${sample}${earlierOut.length > 5 ? ", …" : ""}.`,"error");
        return;
      }
    }
    if(type === "OUT"){
      const sameDestination = vins.filter((vin,index) =>
        gateOutDestinationMessage(latestByVin.get(String(vin).trim().toUpperCase().replace(/\s+/g,"")),rowLocations[index])
      );
      if(sameDestination.length){
        const sample = sameDestination.slice(0,5).join(", ");
        toast(`${sameDestination.length} vehicle(s) cannot be sent to their current location: ${sample}${sameDestination.length > 5 ? ", …" : ""}. Select the destination location.`, "error");
        return;
      }
    }
    if(type === "IN"){
      items.forEach((item,index) => {
        const latest = latestByVin.get(String(item.vin).trim().toUpperCase().replace(/\s+/g,""));
        const outLocation = canonicalLocationName(latest?.location_name || latest?.to_location || "");
        if(String(latest?.movement_type || "").toUpperCase() === "OUT" &&
          outLocation && outLocation.toLowerCase() === canonicalLocationName(rowLocations[index]).toLowerCase() &&
          (latest?.receipt_dt || latest?.created_at))
          rowDates[index] = String(latest.receipt_dt || latest.created_at).slice(0,10);
        item.receipt_dt = rowDates[index];
      });
      drawBulkList();
    }
    const extras = items.map(() => ({}));
    if(BULK.gate === "Bhilarewadi" && type === "IN"){
      try {
        for(let i = 0; i < items.length; i++) if(items[i].inx){
          btn.textContent = `Uploading ${i+1}/${items.length}…`;
          const chassisNo = await inChassisFolder(items[i]);
          extras[i] = await inExtras(chassisNo, items[i].inx);
        }
      }
      catch(err){ toast("Photo upload failed: " + err.message, "error"); return; }
    }
    if(type === "IN" && !directBhilarewadiIn){
    const invalidBhilarewadiRows = items.map((item,index) => {
      if(!isBhilarewadiLocationName(rowLocations[index])) return null;
      const latest = latestByVin.get(String(item.vin).trim().toUpperCase().replace(/\s+/g,""));
      const error = bhilarwadiOutThenInAllowed(latest,rowLocations[index]);
      return error ? index + 1 : null;
    }).filter(Boolean);
    if(invalidBhilarewadiRows.length)
      return toast(`Bhilarewadi IN requires a latest OUT to Bhilarewadi. Invalid row(s): ${invalidBhilarewadiRows.join(", ")}.`,"error");
  }
  const rows = items.map((it,i) => ({vehicle_id:it.vehicle_id || null, vin:it.vin,
      engine_no:nz(it.engine_no), variant:nz(it.variant), color:nz(it.color), movement_type:type, location_name:rowLocations[i],
      movement_reason:$("bkReason").value, receipt_dt:rowDates[i], remarks:nz($("bkRemarks").value), gate_name:BULK.gate,
      driver_name:BULK.driver ? nz($("bkDriver")?.value) : null, ...extras[i]}));
    const ins = await state.db.from("gate_movements").insert(rows).gateBulk();
    if(ins.error){ toast(`Save failed: ${ins.error.message || "Database insert error"}`, "error"); return; }
    invalidateGateMovementCache();
    let stockSyncError = null;
    try { await syncVehicleStock(rows); }
    catch(err){ stockSyncError = err; }
    logAudit("BULK_GATE_MOVEMENT","gate","gate_movements",null,{gate:BULK.gate,movement:type,count:rows.length,vins});
    toast(stockSyncError
      ? `${rows.length} gate movements saved, but Free Stock status was not updated: ${stockSyncError.message || stockSyncError}`
      : `${rows.length} vehicles ${type} saved.`,
      stockSyncError ? "error" : "success");
    BULK.items = []; $("bkResults").innerHTML = ""; drawBulkList(); void updateBulkMovementLocation(false); loadRecentGateMovements();
  } catch(err){
    console.error("Bulk save failed", err);
    toast(`Bulk save failed: ${err?.message || err || "unknown error"}`, "error");
  } finally { btn.disabled = false; btn.textContent = "▣ Save Bulk Movement"; }
}

/* ---------------- Movements table: edit / delete / bulk edit / bulk delete ---------------- */
let recentGateLoadRequest = 0;
async function loadRecentGateMovements(){
  const target = $("recentGateMovements"); if(!target) return;
  if(!state.db){ target.innerHTML = emptyState("Connect MySQL to view gate movements."); return; }
  const requestId = ++recentGateLoadRequest;
  const button = $("gateSearch");
  if(button){ button.disabled = true; button.textContent = "Loading…"; }
  target.innerHTML = emptyState("Loading recent gate movements…");
  try {
    GATE_GATE = gateOfPage();
    const rows = await fetchGateRows(100, GATE_GATE);
    if(requestId !== recentGateLoadRequest || !target.isConnected) return;
    GATE_ROWS = rows;
    showGateTable(target, GATE_ROWS, loadRecentGateMovements);
  } catch(err){
    if(requestId === recentGateLoadRequest && target.isConnected)
      target.innerHTML = emptyState("Gate movements unavailable: " + err.message);
  } finally {
    if(requestId === recentGateLoadRequest && button?.isConnected){
      button.disabled = false;
      button.textContent = "Apply";
    }
  }
}
function bhilarwadiBulkRemovePanel(){
  return `<section class="bhilarwadi-bulk-remove">
    <h4>Remove multiple Bhilarewadi IN entries</h4>
    <p class="form-help">VIN No. किंवा शेवटचे 5–6 digits paste करा (प्रत्येक ओळीत एक). फक्त latest movement Bhilarewadi IN असलेल्या गाड्यांची IN entry remove होईल.</p>
    <textarea id="bhRemoveInput" class="bulk-paste" placeholder="VIN No. paste करा — एक प्रति ओळ"></textarea>
    <div class="gate-action-buttons"><button class="secondary-btn" type="button" id="bhRemoveFind">⌕ Check vehicles</button></div>
    <div id="bhRemoveResults"></div>
  </section>`;
}
function bhilarwadiRemoveTokens(value){
  const ignored = new Set(["VIN","VINNO","VINNUMBER","CHASSIS","CHASSISNO","CHASSISNUMBER"]);
  return [...new Set(String(value || "").toUpperCase().split(/[\s,;]+/)
    .map(token => token.replace(/[^A-Z0-9]/g,""))
    .filter(token => token.length >= 5 && /\d/.test(token) && !ignored.has(token)))];
}
const bhilarwadiRemoveKey = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g,"");
async function checkBhilarewadiRemovals(input, resultsBox, reload){
  const tokens = bhilarwadiRemoveTokens(input.value);
  if(!tokens.length) return toast("VIN No. paste करा.","error");
  if(tokens.length > 3000) return toast("एका वेळी जास्तीत जास्त 3000 VIN No. तपासा.","error");
  const button = $("bhRemoveFind");
  button.disabled = true;
  button.textContent = "Checking…";
  resultsBox.innerHTML = emptyState("Checking vehicle stock and latest gate movements…");
  try {
    const vehicles = await allVehicles();
    const results = tokens.map(token => {
      const exact = vehicles.filter(vehicle =>
        [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no].some(value => bhilarwadiRemoveKey(value) === token)
      );
      const matches = exact.length ? exact : token.length <= 6
        ? vehicles.filter(vehicle =>
          [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no].some(value => bhilarwadiRemoveKey(value).endsWith(token))
        )
        : [];
      return {token,vehicle:matches.length === 1 ? matches[0] : null,matches};
    });
    const matchedVehicles = results.filter(result => result.vehicle).map(result => result.vehicle);
    const movements = [];
    for(let start = 0; start < matchedVehicles.length; start += 100){
      const batch = matchedVehicles.slice(start,start + 100);
      const ids = [...new Set(batch.map(vehicle => vehicle.id).filter(Boolean))];
      const vins = [...new Set(batch.map(vehicle => vehicle.vin).filter(Boolean))];
      const queries = [];
      if(ids.length) queries.push(state.db.from("gate_movements").select("*").in("vehicle_id",ids).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(10000));
      if(vins.length) queries.push(state.db.from("gate_movements").select("*").in("vin",vins).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(10000));
      const responses = await Promise.all(queries);
      const failed = responses.find(response => response.error);
      if(failed) throw new Error(failed.error.message || failed.error);
      responses.forEach(response => movements.push(...(response.data || [])));
    }
    const latestByVehicle = new Map(), latestByVin = new Map();
    movements.sort((a,b) => String(b.created_at || "").localeCompare(String(a.created_at || "")) || String(b.id || "").localeCompare(String(a.id || "")))
      .forEach(movement => {
        if(movement.vehicle_id && !latestByVehicle.has(String(movement.vehicle_id))) latestByVehicle.set(String(movement.vehicle_id),movement);
        const vin = bhilarwadiRemoveKey(movement.vin);
        if(vin && !latestByVin.has(vin)) latestByVin.set(vin,movement);
      });
    results.forEach(result => {
      if(result.matches.length !== 1){
        result.message = result.matches.length ? `More than one vehicle matches ${result.token}.` : `Vehicle not found for ${result.token}.`;
        return;
      }
      const vehicle = result.vehicle;
      result.movement = latestByVehicle.get(String(vehicle.id)) || latestByVin.get(bhilarwadiRemoveKey(vehicle.vin));
      result.eligible = !!result.movement &&
        String(result.movement.movement_type || "").toUpperCase() === "IN" &&
        isBhilarewadiLocationName(result.movement.gate_name);
      result.message = !result.movement
        ? "No gate movement found."
        : result.eligible
          ? "Ready to remove — latest movement is Bhilarewadi IN."
          : `Cannot remove — latest movement is ${result.movement.movement_type || "unknown"} at ${result.movement.gate_name || result.movement.location_name || "unknown location"}.`;
    });
    const removable = results.filter(result => result.eligible);
    resultsBox.innerHTML = `<div class="bulk-bar"><button class="secondary-btn" type="button" data-bh-remove-all ${removable.length ? "" : "disabled"}>☑ Select removable</button><button class="secondary-btn danger" type="button" data-bh-remove-selected disabled>🗑 Remove selected</button></div>` +
      table(["VIN No. entered","Vehicle VIN No.","Latest movement","Result",""],results.map((result,index) => [
        result.token,
        result.vehicle?.vin || (result.matches.length > 1 ? `${result.matches.length} matches` : "-"),
        result.movement ? `${result.movement.movement_type} · ${result.movement.gate_name || result.movement.location_name || "-"}` : "-",
        result.message,
        result.eligible ? raw(`<input type="checkbox" data-bh-remove-row="${index}" aria-label="Select ${esc(result.vehicle.vin)} for removal">`) : "-"
      ]));
    const updateRemoveButton = () => {
      const selectedCount = resultsBox.querySelectorAll("[data-bh-remove-row]:checked").length;
      const removeButton = resultsBox.querySelector("[data-bh-remove-selected]");
      if(removeButton) removeButton.disabled = selectedCount === 0;
    };
    resultsBox.querySelectorAll("[data-bh-remove-row]").forEach(checkbox => checkbox.addEventListener("change",updateRemoveButton));
    resultsBox.querySelector("[data-bh-remove-all]")?.addEventListener("click",() => {
      resultsBox.querySelectorAll("[data-bh-remove-row]").forEach(checkbox => { checkbox.checked = true; });
      updateRemoveButton();
    });
    resultsBox.querySelector("[data-bh-remove-selected]")?.addEventListener("click",() => {
      const selected = [...resultsBox.querySelectorAll("[data-bh-remove-row]:checked")]
        .map(checkbox => results[Number(checkbox.dataset.bhRemoveRow)])
        .filter(result => result?.eligible)
        .map(result => result.movement)
        .filter((movement,index,movements) => movements.findIndex(item => item.id === movement.id) === index);
      if(selected.length) void deleteGateMovements(selected,reload);
    });
    if(!removable.length) toast("दिलेल्या VIN No. पैकी remove करण्यासाठी latest Bhilarewadi IN entry सापडली नाही.","error");
  } catch(error){
    console.error("Could not check Bhilarewadi IN entries for bulk removal.",error);
    resultsBox.innerHTML = emptyState("Could not check gate movements: " + (error.message || error));
    toast("Could not check gate movements: " + (error.message || error),"error");
  } finally {
    button.disabled = false;
    button.textContent = "⌕ Check vehicles";
  }
}
function showGateTable(target, rows, reload){
  const ed = canEditGate(), bh = GATE_GATE === "Bhilarewadi";
  const movementCols = gateCols(GATE_GATE,false,$("gateMovementFilter")?.value);
  const hiddenIndexes = ["Finance Bank","Engine No.","Reason"]
    .map(column => movementCols.indexOf(column))
    .filter(index => index >= 0)
    .sort((a,b) => b - a);
  const cols = [...movementCols.filter(column => !["Finance Bank","Engine No.","Reason"].includes(column)), ...(bh ? ["IN Details"] : [])];
  target.classList.toggle("gate-bhilarwadi-recent", bh);
  target.classList.toggle("gate-bhilarwadi-editing", bh && ed);
  target.classList.toggle("gate-branch-recent", !bh);
  target.classList.toggle("gate-branch-editing", !bh && ed);
  const bar = ed && rows.length ? `<div class="bulk-bar"><button class="secondary-btn" type="button" data-gt="all">☑ Select all (this page)</button><button class="secondary-btn" type="button" data-gt="edit">✎ Edit selected</button><button class="secondary-btn danger" type="button" data-gt="del">🗑 Delete selected</button></div>` : "";
  const canBulkRemoveBhilarewadi = bh && state.isAdmin;
  target.innerHTML = bar + (canBulkRemoveBhilarewadi ? bhilarwadiBulkRemovePanel() : "") + `<div id="gtBody"></div>`;
  if(canBulkRemoveBhilarewadi){
    const input = $("bhRemoveInput"), resultsBox = $("bhRemoveResults");
    $("bhRemoveFind").addEventListener("click",() => { void checkBhilarewadiRemovals(input,resultsBox,reload); });
    input.addEventListener("keydown",event => {
      if((event.ctrlKey || event.metaKey) && event.key === "Enter"){
        event.preventDefault();
        void checkBhilarewadiRemovals(input,resultsBox,reload);
      }
    });
  }
  const body = target.querySelector("#gtBody");
  const cells = rows.map((x,i) => {
    const r = gatePlainRow(x, i, GATE_GATE,false,true);
    hiddenIndexes.forEach(index => r.splice(index,1));
    r[r.length - 1] = raw(`<span class="gate-recent-remark">${esc(gateRemarksDisplay(x.remarks) || "-")}</span>`);
    const extra = bh
      ? [x.movement_type === "IN" ? raw(`<button class="table-icon-btn" type="button" title="Photos / tyre serials / EV battery" data-in-view="${i}">📷 ${inCount(x)}/7</button>`) : ""]
      : [];
    r.push(...extra); if(!ed) return r;
    return [raw(`<input type="checkbox" class="gt-chk" data-i="${i}">`), ...r,
      raw(`<button class="table-icon-btn" type="button" title="Edit" data-gate-edit="${i}">✎</button><button class="table-icon-btn danger" type="button" title="Delete" data-gate-del="${i}">🗑</button>`)];
  });
  mountPaged(body, {headers:ed ? ["✓", ...cols, "Action"] : cols, rows:cells, size:25, empty:"No gate movements yet.", onDraw:() => {
    body.querySelectorAll("[data-in-view]").forEach(b => b.addEventListener("click", () => openInView(rows[+b.dataset.inView], reload)));
    body.querySelectorAll("[data-gate-edit]").forEach(b => b.addEventListener("click", () => openGateEdit(rows[+b.dataset.gateEdit], reload)));
    body.querySelectorAll("[data-gate-del]").forEach(b => b.addEventListener("click", () => deleteGateMovements([rows[+b.dataset.gateDel]], reload)));
  }});
  if(!ed) return;
  const picked = () => [...body.querySelectorAll(".gt-chk:checked")].map(c => rows[+c.dataset.i]);
  target.querySelector('[data-gt="all"]')?.addEventListener("click", () => { const cs = [...body.querySelectorAll(".gt-chk")], on = cs.some(c => !c.checked); cs.forEach(c => { c.checked = on; }); });
  target.querySelector('[data-gt="edit"]')?.addEventListener("click", () => { const p = picked(); if(!p.length) return toast("Select rows first.","error"); p.length === 1 ? openGateEdit(p[0], reload) : openGateBulkEdit(p, reload); });
  target.querySelector('[data-gt="del"]')?.addEventListener("click", () => { const p = picked(); if(!p.length) return toast("Select rows first.","error"); deleteGateMovements(p, reload); });
}
const gateSel = (id, name, opts, cur, blank) => `<select id="${id}" name="${name}">${blank ? '<option value="">— no change —</option>' : ""}${opts.map(o => `<option ${o === cur ? "selected" : ""}>${o}</option>`).join("")}</select>`;
function openGateEdit(x, reload = loadRecentGateMovements){
  if(!x) return;
  const inp = (n, l, v, t = "text") => `<div><label>${l}</label><input name="${n}" type="${t}" value="${esc(v || "")}"></div>`;
  openModal(`<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true"><div class="panel-head"><h3>Edit Gate Movement</h3><button class="icon-btn" type="button" id="modalClose">×</button></div>
    <form id="gateEditForm" class="form-grid"><div><label>VIN</label><input value="${esc(x.vin || "")}" disabled></div>
    <div><label>LOCATION</label>${locSelect("ge_loc","location_name",gateLocOf(x),"— Select —")}</div>${inp("receipt_dt",gateMovementDateLabel(x.gate_name,x.movement_type).toUpperCase(),x.receipt_dt,"date")}
    <div><label>MOVEMENT</label>${gateSel("ge_type","movement_type",["IN","OUT"],x.movement_type)}</div>
    <div><label>REASON</label>${gateSel("ge_reason","movement_reason",[...new Set(["NEW VEHICLE", x.movement_reason].filter(Boolean))],x.movement_reason)}</div>
    ${inp("engine_no","ENGINE NO.",x.engine_no)}${inp("variant","VARIANT",x.variant)}${inp("color","COLOR",x.color)}
    ${isBhilarewadiLocationName(x.gate_name) ? "" : inp("driver_name","DRIVER NAME",x.driver_name)}
    <div class="full"><label>REMARKS</label><textarea name="remarks">${esc(x.remarks || "")}</textarea></div>
    <div class="full form-actions"><button type="button" class="secondary-btn" id="modalCancel">Cancel</button><button class="primary-btn" type="submit">Save Changes</button></div></form></div></div>`);
  $("modalClose").onclick = closeModal; $("modalCancel").onclick = closeModal;
  $("ge_type").addEventListener("change", () => {
    const dateLabel = $("gateEditForm").querySelector('[name="receipt_dt"]').previousElementSibling;
    dateLabel.textContent = gateMovementDateLabel(x.gate_name,$("ge_type").value).toUpperCase();
  });
  $("gateEditForm").addEventListener("submit", async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target).entries());
    const upd = {location_name:nz(f.location_name), receipt_dt:f.receipt_dt || null, movement_type:f.movement_type, movement_reason:f.movement_reason,
      engine_no:nz(f.engine_no), variant:nz(f.variant), color:nz(f.color), remarks:nz(f.remarks)};
    if(!isBhilarewadiLocationName(x.gate_name)) upd.driver_name = nz(f.driver_name);
    const r = await state.db.from("gate_movements").update(upd).eq("id", x.id).select("id");
    if(r.error) return toast(r.error.message,"error");
    if(!r.data?.length) return toast("Not updated — permission नाही (GATE_BULK_EDIT_DELETE.sql run करा).","error");
    invalidateGateMovementCache();
    logAudit("UPDATE_GATE_MOVEMENT","gate","gate_movements",x.id,{vin:x.vin,...upd});
    toast("Gate movement updated.","success"); closeModal(); reload();
  });
}
function openGateBulkEdit(list, reload){
  openModal(`<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true"><div class="panel-head"><h3>Edit ${list.length} selected movements</h3><button class="icon-btn" type="button" id="modalClose">×</button></div>
    <p class="form-help">फक्त भरलेले fields सर्व निवडलेल्या rows मध्ये बदलतील.</p>
    <form id="gateBulkEditForm" class="form-grid"><div><label>MOVEMENT</label>${gateSel("gb_type","movement_type",["IN","OUT"],"",true)}</div>
    <div><label>REASON</label>${gateSel("gb_reason","movement_reason",["NEW VEHICLE"],"",true)}</div>
    <div><label>LOCATION</label>${locSelect("gb_loc","location_name","","— no change —")}</div>
    <div><label id="gbDateLabel">${esc(gateMovementDateLabel(GATE_GATE).toUpperCase())}</label><input name="receipt_dt" type="date"></div>
    ${GATE_GATE === "Bhilarewadi" ? "" : `<div><label>DRIVER NAME</label><input name="driver_name"></div>`}
    <div class="full"><label>REMARKS</label><textarea name="remarks"></textarea></div>
    <div class="full form-actions"><button type="button" class="secondary-btn" id="modalCancel">Cancel</button><button class="primary-btn" type="submit">Update ${list.length} rows</button></div></form></div></div>`);
  $("modalClose").onclick = closeModal; $("modalCancel").onclick = closeModal;
  $("gb_type").addEventListener("change", () => {
    $("gbDateLabel").textContent = gateMovementDateLabel(GATE_GATE,$("gb_type").value).toUpperCase();
  });
  $("gateBulkEditForm").addEventListener("submit", async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target).entries()), upd = {};
    for(const k of ["movement_type","movement_reason","location_name","receipt_dt","driver_name","driver_mobile","remarks"]) if(nz(f[k])) upd[k] = nz(f[k]);
    if(!Object.keys(upd).length) return toast("काहीतरी बदल भरा.","error");
    const r = await state.db.from("gate_movements").update(upd).in("id", list.map(x => x.id)).select("id");
    if(r.error) return toast(r.error.message,"error");
    if(!r.data?.length) return toast("Not updated — permission नाही (GATE_BULK_EDIT_DELETE.sql run करा).","error");
    invalidateGateMovementCache();
    logAudit("BULK_UPDATE_GATE_MOVEMENT","gate","gate_movements",null,{count:r.data.length,...upd});
    toast(`${r.data.length} rows updated.`,"success"); closeModal(); reload();
  });
}
async function deleteGateMovements(list, reload = loadRecentGateMovements){
  const l = list.filter(Boolean); if(!l.length) return;
  if(!confirm(l.length === 1
    ? `Delete this ${l[0].movement_type} entry for ${l[0].vin}? Vehicle stage/location will be restored from its remaining gate history.`
    : `${l.length} entries delete करायचे? वाहनांची stage/location उरलेल्या gate history नुसार restore होईल.`)) return;
  const r = await state.db.rpc("delete_gate_movements",{ids:l.map(x => x.id)});
  if(r.error) return toast("Could not delete gate movement: " + r.error.message,"error");
  if(!r.data?.deleted) return toast("No gate movement was deleted. Check the selected entries and permissions.","error");
  invalidateVehicleCache(); invalidateGateMovementCache();
  await removeInPhotos(l);
  logAudit("DELETE_GATE_MOVEMENT","gate","gate_movements",null,{count:r.data.deleted,vehiclesRestored:r.data.vehicles_restored,vins:l.map(x => x.vin)});
  toast(`${r.data.deleted} entries deleted; ${r.data.vehicles_restored} vehicle stage/location(s) restored.`,"success"); reload();
}
