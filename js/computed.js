"use strict";
/* =====================================================================
   COMPUTED REPORTS: dashboard + reports are calculated straight from the
   `vehicles` table, so they always match imported data and never depend on
   database views that may be missing or filtered differently.
   ===================================================================== */
const VCACHE = {t:0, rows:null, pending:null, revision:0};
const DASH_VCACHE = {t:0, rows:null, pending:null, revision:0};
const GATE_CACHE = {t:0, rows:null, pending:null, revision:0};
const DASH_GATE_CACHE = {t:0, rows:null, pending:null, revision:0};
const DATA_CACHE_TTL = 5 * 60 * 1000;
function invalidateVehicleCache(){
  VCACHE.rows = null;
  VCACHE.t = 0;
  VCACHE.pending = null;
  VCACHE.revision++;
  DASH_VCACHE.rows = null;
  DASH_VCACHE.t = 0;
  DASH_VCACHE.pending = null;
  DASH_VCACHE.revision++;
}
function invalidateGateMovementCache(){
  GATE_CACHE.rows = null;
  GATE_CACHE.t = 0;
  GATE_CACHE.pending = null;
  GATE_CACHE.revision++;
  DASH_GATE_CACHE.rows = null;
  DASH_GATE_CACHE.t = 0;
  DASH_GATE_CACHE.pending = null;
  DASH_GATE_CACHE.revision++;
}
async function allVehicles(force = false){
  if(VCACHE.pending && !force) return VCACHE.pending;
  if(!force && VCACHE.rows && Date.now() - VCACHE.t < DATA_CACHE_TTL) return VCACHE.rows;
  const revision = VCACHE.revision;
  const pending = fetchAll(() => state.db.from("vehicles").select("*").order("id"), {page:5000,max:50000})
    .then(rows => {
      const normalizedRows = rows.map(row => ({...row, hmi_invoice_date:row.hmi_invoice_date || row.purchase_date}));
      if(VCACHE.revision === revision){ VCACHE.rows = normalizedRows; VCACHE.t = Date.now(); }
      return normalizedRows;
    })
    .finally(() => { if(VCACHE.pending === pending) VCACHE.pending = null; });
  VCACHE.pending = pending;
  return pending;
}
const DASHBOARD_VEHICLE_FIELDS = [
  "id","vin","chassis_no","vehicle_no","engine_no","status","order_status","manual_purchase_entry","stock_value","order_amount",
  "model","finance_company","dealer_code","location_id","delivery_location","sales_location",
  "order_date","purchase_date","hmi_invoice_date","delivery_date","bill_date","created_at"
].join(",");
async function dashboardVehicles(force = false){
  if(DASH_VCACHE.pending) return DASH_VCACHE.pending;
  if(!force && DASH_VCACHE.rows && Date.now() - DASH_VCACHE.t < DATA_CACHE_TTL) return DASH_VCACHE.rows;
  const revision = DASH_VCACHE.revision;
  const pending = fetchAll(() => state.db.from("vehicles").select(DASHBOARD_VEHICLE_FIELDS).order("id"), {page:5000,max:50000})
    .then(rows => {
      const normalizedRows = rows.map(row => ({...row, hmi_invoice_date:row.hmi_invoice_date || row.purchase_date}));
      if(DASH_VCACHE.revision === revision){ DASH_VCACHE.rows = normalizedRows; DASH_VCACHE.t = Date.now(); }
      return normalizedRows;
    })
    .finally(() => { if(DASH_VCACHE.pending === pending) DASH_VCACHE.pending = null; });
  DASH_VCACHE.pending = pending;
  return pending;
}
function vStage(v){
  const s = String(v.status || "").toLowerCase();
  const hasStockStatus = /in\s*stock|free\s*stock|\bstock\b/.test(s);
  const manualPurchase = Number(v.manual_purchase_entry) === 1 && !hasStockStatus && !/deliver|cancel/.test(s);
  if(s.includes("cancel")) return "cancelled";
  if(s.includes("pending") && /cancel/i.test(String(v.order_status || ""))) return "cancelled";
  if(s.includes("tally")) return "bill";                                  // "Tally Done" = billed, not yet delivered
  if(/not[\s\-_\/]*deliver|undeliver/.test(s)) return "bill";          // "Tally Done" must not count as Delivered
  if(s.includes("deliver")) return "delivered";
  if(s.includes("arriv")) return "arriving";
  if(s.includes("pending")) return "pending";
  if(s.includes("transit") || manualPurchase) return "transit";
  if(s.includes("bill")) return "bill";
  return "stock";
}
const vValue = v => Number(v.stock_value || 0);
function normalizeLocationStockName(name){
  const location = canonicalLocationName(name);
  const normalized = String(location || "").trim().toLowerCase().replace(/\s+/g," ");
  if(normalized === "in transit") return "In Transit";
  if(normalized === "bhilarewadi stock arriving" || normalized === "bhilarwadi stock arriving")
    return "In Transit";
  return ["-","arriving","not assigned","location not recorded"].includes(normalized)
    ? canonicalLocationName("Bhilarewadi")
    : location;
}
// Tally Done vehicles stay in their location until delivery. Unassigned In Transit vehicles are awaiting Bhilarewadi arrival.
function vLocName(v){
  const stage = vStage(v);
  if(stage === "transit") return "In Transit";
  if(stage === "delivered" && v.delivery_location) return canonicalLocationName(v.delivery_location);
  if(v.location_id) return locName(v.location_id);
  if(stage === "bill" && v.sales_location){
    return canonicalLocationName(v.sales_location);
  }
  return "Not Assigned";
}
function displayVehicleLocation(vehicle, location = vLocName(vehicle)){
  return vStage(vehicle) === "transit" && /^bhilarwadi stock arriving$/i.test(String(location || "").trim())
    ? "In Transit"
    : location;
}
function latestGateMovementByVehicle(rows){
  const byVehicle = new Map(), byVin = new Map(), latestInByVehicle = new Map(), latestInByVin = new Map();
  latestGateMovementRows(rows).forEach(row => {
    if(row.vehicle_id != null) byVehicle.set(String(row.vehicle_id), row);
    [row.vin,row.chassis_no,row.vehicle_no].filter(Boolean).forEach(value =>
      byVin.set(String(value).trim().toUpperCase().replace(/\s+/g, ""), row)
    );
  });
  const inRows = rows.filter(row => String(row.movement_type || "").toUpperCase() === "IN")
    .sort((a,b) => gateMovementTime(b) - gateMovementTime(a));
  inRows.forEach(row => {
    if(row.vehicle_id != null && !latestInByVehicle.has(String(row.vehicle_id)))
      latestInByVehicle.set(String(row.vehicle_id), row);
    [row.vin,row.chassis_no,row.vehicle_no].filter(Boolean).forEach(value => {
      const key = String(value).trim().toUpperCase().replace(/\s+/g, "");
      if(!latestInByVin.has(key)) latestInByVin.set(key, row);
    });
  });
  return {byVehicle, byVin, latestInByVehicle, latestInByVin};
}
function latestGateMovementForVehicle(vehicle, movementsByVehicle){
  const byVehicle = movementsByVehicle.byVehicle || movementsByVehicle;
  const byVin = movementsByVehicle.byVin || new Map();
  if(vehicle.id != null && byVehicle.has(String(vehicle.id))) return byVehicle.get(String(vehicle.id));
  for(const value of [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no].filter(Boolean)){
    const movement = byVin.get(String(value).trim().toUpperCase().replace(/\s+/g, ""));
    if(movement) return movement;
  }
  return null;
}
function latestGateInForVehicle(vehicle, movementsByVehicle){
  const byVehicle = movementsByVehicle.latestInByVehicle || new Map();
  const byVin = movementsByVehicle.latestInByVin || new Map();
  if(vehicle.id != null && byVehicle.has(String(vehicle.id))) return byVehicle.get(String(vehicle.id));
  for(const value of [vehicle.vin,vehicle.chassis_no,vehicle.vehicle_no].filter(Boolean)){
    const movement = byVin.get(String(value).trim().toUpperCase().replace(/\s+/g, ""));
    if(movement) return movement;
  }
  return null;
}
function locationStockName(vehicle, movementsByVehicle){
  if(vStage(vehicle) === "pending") return canonicalLocationName("Bhilarewadi");
  if(vStage(vehicle) === "bill"){
    const movement = latestGateMovementForVehicle(vehicle, movementsByVehicle);
    if(String(movement?.movement_type || "").toUpperCase() === "OUT")
      return canonicalLocationName(movement.location_name || gateMovementLocation(movement));
    if(String(movement?.movement_type || "").toUpperCase() === "IN")
      return canonicalLocationName(movement.location_name || gateMovementLocation(movement));
    const vehicleLocation = vehicle.location_id ? locName(vehicle.location_id) : "";
    if(vehicleLocation && vehicleLocation !== "-") return canonicalLocationName(vehicleLocation);
    const inbound = latestGateInForVehicle(vehicle, movementsByVehicle);
    if(inbound) return canonicalLocationName(inbound.location_name || gateMovementLocation(inbound));
    return "Location not recorded";
  }
  const movement = latestGateMovementForVehicle(vehicle, movementsByVehicle);
  const movementType = String(movement?.movement_type || "").toUpperCase();
  if(movementType === "OUT")
    return canonicalLocationName(movement.location_name || movement.to_location || "Arriving");
  if(vStage(vehicle) === "transit") return canonicalLocationName("Bhilarewadi");
  if(!movement) return vLocName(vehicle);
  if(movementType !== "IN") return vLocName(vehicle);
  return canonicalLocationName(movement.location_name || gateMovementLocation(movement));
}
function locationStockScopeName(vehicle, movementsByVehicle){
  if(vStage(vehicle) === "pending") return canonicalLocationName("Bhilarewadi");
  if(vStage(vehicle) === "bill") return locationStockName(vehicle, movementsByVehicle);
  const movement = latestGateMovementForVehicle(vehicle, movementsByVehicle);
  if(String(movement?.movement_type || "").toUpperCase() === "OUT")
    return canonicalLocationName(movement.location_name || gateMovementLocation(movement));
  return locationStockName(vehicle, movementsByVehicle);
}
function locationStockStage(vehicle, movementsByVehicle){
  const stage = vStage(vehicle);
  if(["delivered","cancelled"].includes(stage)) return stage;
  const movement = latestGateMovementForVehicle(vehicle, movementsByVehicle);
  if(String(movement?.movement_type || "").toUpperCase() === "OUT"){
    const destination = String(movement.location_name || movement.to_location || "").trim();
    if(!destination) return "transit";
    return "arriving";
  }
  return stage;
}
function locationStockCountState(vehicle, movementsByVehicle){
  const stage = locationStockStage(vehicle, movementsByVehicle);
  return {location:locationStockName(vehicle, movementsByVehicle), stage};
}
function compareLocationStockNames(a,b){
  if(a === "Arriving") return b === "Arriving" ? 0 : 1;
  if(b === "Arriving") return -1;
  return compareLocationNames(a,b);
}
// Location-wise Free Stock, In Transit, Arriving and Tally Done counts and values.
function locationRows(all, movements = [], scopedLocation = null){
  const movementByVehicle = latestGateMovementByVehicle(movements);
  const m = new Map();
  all.forEach(v => { const countState = locationStockCountState(v, movementByVehicle);
    const k = normalizeLocationStockName(countState.location), st = countState.stage;
    const scopeName = k;
    if(!k || (scopedLocation !== null && (Array.isArray(scopedLocation) ? !scopedLocation.includes(scopeName) : scopeName !== scopedLocation))) return;
    if(!["stock","transit","arriving","bill"].includes(st)) return;
    const x = m.get(k) || {key:k, location_name:k, stock_count:0, stock_value:0, in_transit_count:0, in_transit_value:0, arriving_count:0, arriving_value:0, bill_count:0, bill_value:0};
    if(st === "stock"){ x.stock_count++; x.stock_value += vValue(v); }
    else if(st === "transit"){ x.in_transit_count++; x.in_transit_value += vValue(v); }
    else if(st === "arriving"){ x.arriving_count++; x.arriving_value += vValue(v); }
    else if(st === "bill"){ x.bill_count++; x.bill_value += vValue(v); }
    m.set(k, x); });
  const includedLocations = scopedLocation === null
    ? (state.locations || []).filter(location => location.active !== false).map(location => location.location_name)
    : Array.isArray(scopedLocation)
      ? scopedLocation
      : [scopedLocation];
  includedLocations.forEach(name => {
    const locationName = normalizeLocationStockName(name);
    if(locationName && !m.has(locationName))
      m.set(locationName, {key:locationName,location_name:locationName,stock_count:0,stock_value:0,
        in_transit_count:0,in_transit_value:0,arriving_count:0,arriving_value:0,bill_count:0,bill_value:0});
  });
  return [...m.values()]
    .map(x => ({...x, available_count:x.stock_count + x.bill_count,
      total_count:x.stock_count + x.bill_count,
      total_value:x.stock_value + x.bill_value}))
    .sort((a,b) => compareLocationStockNames(a.location_name,b.location_name));
}
function groupStock(vehicles, keyOf){
  // Free Stock = stage "stock" only. In Transit, Pending Order and Tally Done are counted separately; Delivered is left out.
  const g = new Map();
  vehicles.filter(v => !["delivered","cancelled"].includes(vStage(v))).forEach(v => {
    const k = keyOf(v) || "Not Available";
    const x = g.get(k) || {key:k, stock_count:0, in_transit_count:0, pending_count:0, bill_count:0, stock_value:0, in_transit_value:0, bill_value:0};
    const st = vStage(v);
    if(st === "pending") x.pending_count++;
    else if(st === "bill"){ x.bill_count++; x.bill_value += vValue(v); }
    else if(st === "transit"){ x.in_transit_count++; x.in_transit_value += vValue(v); }
    else { x.stock_count++; x.stock_value += vValue(v); }
    g.set(k, x);
  });
  return [...g.values()].map(x => ({...x,
    vehicle_count:x.stock_count + x.in_transit_count + x.pending_count + x.bill_count,
    total_count:x.stock_count + x.in_transit_count + x.bill_count,
    total_value:x.stock_value + x.in_transit_value + x.bill_value}));
}
// Ageing limits come from System Settings (default 30 / 60 / 90 days).
function ageLimits(){ const s = (typeof state !== "undefined" && state.settings?.sys) || {}, n = (k, d) => { const x = parseInt(s[k], 10); return x > 0 ? x : d; };
  const a = n("age_limit_1", 30), b = Math.max(a + 1, n("age_limit_2", 60)), c = Math.max(b + 1, n("age_limit_3", 90)); return [a, b, c]; }
function ageBucketNames(){ const [a, b, c] = ageLimits(); return [`0-${a} days`, `${a+1}-${b} days`, `${b+1}-${c} days`, `${c}+ days`]; }
function agingBucket(d){ const [a, b, c] = ageLimits(), n = ageBucketNames(); return d <= a ? n[0] : d <= b ? n[1] : d <= c ? n[2] : n[3]; }
function daysSince(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); if(!m) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(+m[1], +m[2]-1, +m[3]).getTime()) / 86400000));
}
function gateRowsWithVehicles(rows, vehicles){
  const normalize = value => String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const hasModel = vehicle => [vehicle?.model,vehicle?.model_name,vehicle?.main_model]
    .some(value => String(value || "").trim() && String(value).trim() !== "-");
  const byId = new Map(), byVin = new Map(), byEngine = new Map(), ambiguousEngines = new Set();
  vehicles.forEach(v => {
    if(v.id != null) byId.set(String(v.id), v);
    [v.vin,v.chassis_no,v.vehicle_no].map(normalize).filter(Boolean).forEach(id => {
      const previous = byVin.get(id);
      if(!previous || (!hasModel(previous) && hasModel(v))) byVin.set(id, v);
    });
    const engine = normalize(v.engine_no);
    if(engine && byEngine.has(engine)) ambiguousEngines.add(engine);
    else if(engine) byEngine.set(engine, v);
  });
  return rows.map(x => {
    const identifiers = [x.vin,x.chassis_no,x.vehicle_no].map(normalize).filter(Boolean);
    const identifierVehicle = identifiers.map(id => byVin.get(id)).find(Boolean);
    const engineVehicle = ambiguousEngines.has(normalize(x.engine_no)) ? null : byEngine.get(normalize(x.engine_no));
    const vehicle = byId.get(String(x.vehicle_id)) || identifierVehicle || engineVehicle;
    const model = [x.model,vehicle?.model,vehicle?.model_name,vehicle?.main_model,
      identifierVehicle?.model,identifierVehicle?.model_name,identifierVehicle?.main_model]
      .find(value => String(value || "").trim() && String(value).trim() !== "-") || "-";
    const toLocation = x.to_location || x.location_name || "";
    const fromLocation = x.from_location || (
      String(x.movement_type || "").toUpperCase() === "OUT" && vehicle?.location_id
        ? locName(vehicle.location_id)
        : ""
    );
    return {...vehicle, ...x, vehicle_record_id:vehicle?.id || x.vehicle_id || null, vin:x.vin || vehicle?.vin || x.chassis_no || "", model,
      main_model:vehicle?.main_model || vehicle?.model_name || vehicle?.model || "",
      vehicle_status:vehicle?.status || "",
      from_location:fromLocation,
      stock_location:x.stock_location || (vehicle?.location_id ? locName(vehicle.location_id) : ""),
      stock_value:x.stock_value ?? vehicle?.stock_value ?? 0, vehicle_location_id:vehicle?.location_id || null,
      source_location:fromLocation, destination_location:toLocation};
  });
}
async function gateRowsFallback(vehicles = null){
  const sb = state.db;
  let rows;
  if(GATE_CACHE.pending) rows = await GATE_CACHE.pending;
  else if(GATE_CACHE.rows && Date.now() - GATE_CACHE.t < DATA_CACHE_TTL) rows = GATE_CACHE.rows;
  else {
    const revision = GATE_CACHE.revision;
    const select = "id,vehicle_id,vin,vehicle_no,engine_no,location_name,movement_type,movement_reason,remarks,receipt_dt,gate_name,created_at";
    const pending = fetchAll(() => sb.from("gate_movements").select(select).order("created_at",{ascending:false}), {page:5000,max:50000})
      .then(result => {
        if(GATE_CACHE.revision === revision){ GATE_CACHE.rows = result; GATE_CACHE.t = Date.now(); }
        return result;
      })
      .finally(() => { if(GATE_CACHE.pending === pending) GATE_CACHE.pending = null; });
    GATE_CACHE.pending = pending;
    rows = await pending;
  }
  const normalized = rows.map(x => {
    const loc = x.location_name || "";
    return {...x, movement_time:x.movement_time || x.receipt_dt || x.created_at,
      from_location:x.from_location || "", to_location:x.to_location || loc};
  });
  const keys = gateMovementKeys(normalized), latestIn = new Map(), bhilarwadiIn = new Map();
  normalized.forEach((row,index) => {
    if(String(row.movement_type || "").toUpperCase() !== "IN" || !row.location_name) return;
    const key = keys[index];
    if(!key) return;
    const time = Date.parse(row.receipt_dt || row.created_at || "") || 0;
    const previous = latestIn.get(key);
    if(!previous || time >= previous.time) latestIn.set(key, {location:row.location_name, time});
    if(isBhilarewadiLocationName(row.gate_name)){
      const previousReceipt = bhilarwadiIn.get(key);
      if(!previousReceipt || time >= previousReceipt.time)
        bhilarwadiIn.set(key, {date:row.receipt_dt || row.created_at || "", time});
    }
  });
  const routed = gateRowsWithRoutes(normalized).map((row,index) => ({
    ...row,
    stock_location:latestIn.get(keys[index])?.location || "",
    bhilarwadi_in_date:bhilarwadiIn.get(keys[index])?.date || ""
  }));
  return gateRowsWithVehicles(routed, vehicles ?? await allVehicles());
}
async function dashboardGateRowsFallback(vehicles = null, force = false){
  const enrich = async rows => {
    const normalized = rows.map(row => {
      const location = row.location_name || "";
      return {...row, movement_time:row.movement_time || row.created_at || row.receipt_dt,
        from_location:row.from_location || "",
        to_location:row.to_location || location};
    });
    const vehicleRows = vehicles ? await vehicles : await allVehicles();
    return gateRowsWithVehicles(gateRowsWithRoutes(normalized), vehicleRows);
  };
  if(force){
    DASH_GATE_CACHE.revision++;
    DASH_GATE_CACHE.pending = null;
  }
  if(!force && DASH_GATE_CACHE.pending) return DASH_GATE_CACHE.pending.then(enrich);
  if(!force && DASH_GATE_CACHE.rows && Date.now() - DASH_GATE_CACHE.t < DATA_CACHE_TTL)
    return enrich(DASH_GATE_CACHE.rows);
  const revision = DASH_GATE_CACHE.revision;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),30000);
  const requestMarker = `&request=${Date.now()}-${DASH_GATE_CACHE.revision}`;
  const pending = fetch(`api.php?action=dashboard_gate_movements${requestMarker}`, {
    method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin", cache:"no-store", body:"{}", signal:controller.signal
  }).then(async response => {
    const result = await response.json();
    if(!response.ok || result.error) throw new Error(result.error?.message || `Dashboard gate movements failed (HTTP ${response.status}).`);
    if(!Array.isArray(result.data)) throw new Error("Dashboard gate movements returned invalid data.");
    if(DASH_GATE_CACHE.revision === revision){ DASH_GATE_CACHE.rows = result.data; DASH_GATE_CACHE.t = Date.now(); }
    return result.data;
  }).catch(err => {
    if(controller.signal.aborted) throw new Error("Dashboard gate movements timed out after 30 seconds. Check the server connection and try again.");
    throw err;
  }).finally(() => {
    clearTimeout(timer);
    if(DASH_GATE_CACHE.pending === pending) DASH_GATE_CACHE.pending = null;
  });
  DASH_GATE_CACHE.pending = pending;
  return pending.then(enrich);
}
async function dashboardGateArrivalRows(location){
  const url = `api.php?action=dashboard_gate_movements&arrival_location=${encodeURIComponent(location)}&request=${Date.now()}`;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(),30000);
  try {
    const response = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:"{}",signal:controller.signal});
    const result = await response.json();
    if(!response.ok || result.error) throw new Error(result.error?.message || `Arrival vehicle lookup failed (HTTP ${response.status}).`);
    if(!Array.isArray(result.data)) throw new Error("Arrival vehicle lookup returned invalid data.");
    return result.data.map(row => ({...row,movement_time:row.movement_time || row.created_at || row.receipt_dt,
      from_location:row.from_location || "",to_location:row.location_name || ""}));
  } catch(error){
    if(controller.signal.aborted) throw new Error("Arrival vehicle lookup timed out after 30 seconds. Check the server connection and try again.");
    throw error;
  } finally { clearTimeout(timer); }
}
function gateMovementKeys(rows){
  const vehicleIdByVin = new Map();
  rows.forEach(row => {
    const aliases = [row.vin,row.chassis_no,row.vehicle_no]
      .map(value => String(value || "").trim().toUpperCase().replace(/\s+/g, ""))
      .filter(Boolean);
    if(row.vehicle_id) aliases.forEach(alias => vehicleIdByVin.set(alias, String(row.vehicle_id)));
  });
  return rows.map(row => {
    const aliases = [row.vin,row.chassis_no,row.vehicle_no]
      .map(value => String(value || "").trim().toUpperCase().replace(/\s+/g, ""))
      .filter(Boolean);
    const vehicleId = row.vehicle_id || aliases.map(alias => vehicleIdByVin.get(alias)).find(Boolean);
    return vehicleId ? `id:${vehicleId}` : aliases[0] || "";
  });
}
function gateMovementTime(row){ return Date.parse(row.receipt_dt || row.movement_time || row.created_at || "") || 0; }
function gateRowsWithRoutes(rows){
  const keys = gateMovementKeys(rows), histories = new Map(), routed = rows.slice();
  const distinctFrom = (from,to) =>
    String(from || "").trim().toLowerCase() === String(to || "").trim().toLowerCase() ? "" : from || "";
  rows.forEach((row,index) => {
    const key = keys[index];
    if(!key) return;
    if(!histories.has(key)) histories.set(key, []);
    histories.get(key).push({row,index});
  });
  histories.forEach(history => {
    history.sort((a,b) => {
      const timeOrder = gateMovementTime(a.row) - gateMovementTime(b.row);
      if(timeOrder) return timeOrder;
      const createdOrder = (Date.parse(a.row.created_at || "") || 0) - (Date.parse(b.row.created_at || "") || 0);
      if(createdOrder) return createdOrder;
      const aIsOut = String(a.row.movement_type || "").toUpperCase() === "OUT";
      const bIsOut = String(b.row.movement_type || "").toUpperCase() === "OUT";
      return Number(bIsOut) - Number(aIsOut);
    });
    let currentLocation = "";
    let pendingOut = null;
    history.forEach(({row,index}) => {
      const type = String(row.movement_type || "").toUpperCase();
      if(type === "OUT"){
        const destination = row.location_name || row.to_location || "";
        const from = distinctFrom(row.from_location || currentLocation,destination);
        routed[index] = {...row, from_location:from, to_location:destination};
        pendingOut = {index, from, destination};
      } else if(type === "IN"){
        const bhilarwadiArrival = isBhilarewadiLocationName(row.gate_name);
        const arrival = row.to_location || row.location_name || (bhilarwadiArrival ? "Bhilarewadi" : "");
        if(pendingOut){
          routed[pendingOut.index] = {
            ...routed[pendingOut.index],
            to_location:arrival || pendingOut.destination
          };
        }
        const from = bhilarwadiArrival
          ? "Hyundai"
          : distinctFrom(row.from_location || pendingOut?.from || currentLocation,arrival);
        routed[index] = {
          ...row,
          from_location:from,
          to_location:arrival
        };
        currentLocation = arrival;
        pendingOut = null;
      }
    });
  });
  return routed;
}
function latestGateMovementRows(rows){
  const latest = new Map(), keys = gateMovementKeys(rows);
  rows.forEach((row,index) => {
    const key = keys[index];
    if(!key) return;
    const previous = latest.get(key);
    const createdTime = Date.parse(row.created_at || "") || 0;
    const previousCreatedTime = Date.parse(previous?.created_at || "") || 0;
    const time = gateMovementTime(row);
    const previousTime = gateMovementTime(previous || {});
    const isIn = String(row.movement_type || "").toUpperCase() === "IN";
    const previousIsIn = String(previous?.movement_type || "").toUpperCase() === "IN";
    if(!previous || createdTime > previousCreatedTime ||
      (createdTime === previousCreatedTime && (time > previousTime ||
        (time === previousTime && (
          (isIn && !previousIsIn) ||
          (isIn === previousIsIn && String(row.id || "") > String(previous?.id || ""))
        ))))) latest.set(key, row);
  });
  return [...latest.values()].sort((a,b) => gateMovementTime(b) - gateMovementTime(a));
}
function gateMovementLocation(row){
  const inbound = String(row.movement_type || "").toUpperCase() === "IN";
  return (inbound ? row.to_location : row.from_location) || row.location_name || "-";
}
function recentGateMovementRows(rows){
  const keys = gateMovementKeys(rows), byKey = new Map();
  rows.forEach((row,index) => {
    const key = keys[index];
    if(!key) return;
    if(!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  });
  return [...byKey.values()].map(history => {
    history.sort((a,b) => gateMovementTime(b) - gateMovementTime(a));
    const latest = history[0];
    if(String(latest.movement_type || "").toUpperCase() !== "IN") return latest;
    const previousOut = history.find(row => String(row.movement_type || "").toUpperCase() === "OUT" && gateMovementTime(row) <= gateMovementTime(latest));
    return previousOut ? {...latest, paired_out:previousOut} : latest;
  }).sort((a,b) => gateMovementTime(b) - gateMovementTime(a));
}
function hasCompletedDelivery(vehicle){
  return vStage(vehicle) === "delivered" ||
    !isBlank(vehicle.delivery_date) ||
    Number(vehicle.delivery_report_imported) === 1;
}
function hasRecordedArrivalDestination(fromLocation, toLocation){
  const from = String(fromLocation || "").trim().toLowerCase();
  const to = String(toLocation || "").trim().toLowerCase();
  return !!to && to !== "-" && to !== "destination not recorded" &&
    (!from || from === "-" || from !== to);
}
function gateMovementRoute(row){
  if(hasCompletedDelivery({...row, status:row.vehicle_status || row.status})){
    return String(row.delivery_location || row.to_location || row.location_name || "-").trim() || "-";
  }
  const from = String(row.from_location || "-").trim() || "-";
  const outbound = String(row.movement_type || "").toUpperCase() === "OUT";
  const to = String((outbound ? row.location_name || row.to_location : row.to_location || row.location_name) || "-").trim() || "-";
  if(outbound &&
    from.toLowerCase() !== "-" && from.toLowerCase() === to.toLowerCase()){
    return `${from} → Destination not recorded`;
  }
  return `${from} → ${to}`;
}
function awaitingArrivalRows(rows){
  const keys = gateMovementKeys(rows), byKey = new Map();
  const keyByRow = new Map();
  rows.forEach((row,index) => {
    const key = keys[index];
    if(!key) return;
    keyByRow.set(row, key);
    if(!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  });
  return latestGateMovementRows(rows).filter(row =>
    String(row.movement_type || "").toUpperCase() === "OUT" &&
    String(row.movement_reason || "").trim().toUpperCase() !== "DELIVERY" &&
    !hasCompletedDelivery({...row, status:row.vehicle_status || row.status})
  ).map(row => {
    const history = byKey.get(keyByRow.get(row)) || [], outTime = gateMovementTime(row);
    const previousIn = history.filter(entry =>
      String(entry.movement_type || "").toUpperCase() === "IN" && gateMovementTime(entry) < outTime
    ).sort((a,b) => gateMovementTime(b) - gateMovementTime(a))[0];
    const vehicleStatus = row.vehicle_status || row.status || "-";
    const stage = vStage({...row, status:vehicleStatus});
    const fromLocation = previousIn ? gateMovementLocation(previousIn) : row.from_location || "-";
    let toLocation = row.location_name || row.to_location || "-";
    if(!hasRecordedArrivalDestination(fromLocation,toLocation)){
      toLocation = "Destination not recorded";
      return null;
    }
    return {
      ...row,
      vehicle_status:stage === "stock" ? "Free Stock"
        : stage === "bill" ? "Tally Done"
        : stage === "transit" ? "In Transit"
        : stage === "pending" ? "Pending Order"
        : stage === "delivered" ? "Delivered"
        : stage === "cancelled" ? "Cancelled"
        : vehicleStatus,
      status:vehicleStatus,
      movement_status:"Arriving",
      in_location:fromLocation,
      out_location:toLocation,
      movement_route:`${fromLocation} → ${toLocation}`
    };
  }).filter(Boolean);
}
async function computedRows(source, scopedLocation = null){
  const matchesLocation = value => Array.isArray(scopedLocation)
    ? scopedLocation.some(name => String(value || "").trim().toLowerCase() === String(name || "").trim().toLowerCase())
    : String(value || "").trim().toLowerCase() === String(scopedLocation || "").trim().toLowerCase();
  if(source === "gate_movement_report"){
    const rows = await gateRowsFallback();
    return scopedLocation === null ? rows : rows.filter(row =>
      [row.location_name,row.from_location,row.to_location].some(matchesLocation)
    );
  }
  if(source === "awaiting_arrival_report"){
    const rows = await dashboardGateRowsFallback(null,true);
    await getLocations();
    const arrivals = awaitingArrivalRows(rows);
    return scopedLocation === null ? arrivals : arrivals.filter(row =>
      matchesLocation(row.out_location)
    );
  }
  const vehicles = ["model_stock_report","finance_stock_report","dealer_code_stock_report","aging_report"].includes(source)
    ? await dashboardVehicles()
    : await allVehicles();
  await getLocations();
  if(source === "vehicle_stock_report"){
    return vehicles.filter(v => ["pending","cancelled","transit","stock","bill"].includes(vStage(v)) &&
      (scopedLocation === null || matchesLocation(vLocName(v))));
  }
  if(source === "location_stock_report"){
    const movements = await gateRowsFallback(vehicles);
    return locationRows(vehicles, movements, scopedLocation);
  }
  const transitMovements = ["in_transit_report","pending_order_report"].includes(source)
    ? latestGateMovementByVehicle(await gateRowsFallback(vehicles))
    : null;
  const all = scopedLocation === null ? vehicles : vehicles.filter(v => matchesLocation(
    ["in_transit_report","pending_order_report"].includes(source)
      ? locationStockScopeName(v, transitMovements)
      : vLocName(v)
  ));
  switch(source){
    case "dashboard_stock_summary": {
      const c = {stock:0, pending:0, transit:0, bill:0, delivered:0, cancelled:0}; all.forEach(v => c[vStage(v)]++);
      return [{total_stock:c.stock + c.transit + c.pending + c.bill, available_stock:c.stock, in_transit:c.transit, pending_order:c.pending, bill_not_delivered:c.bill, delivered:c.delivered}];
    }
    case "model_stock_report":       return groupStock(all, v => v.model).map(x => ({...x, model:x.key}));
    case "finance_stock_report":     return groupStock(all, v => v.finance_company || "Not Financed").map(x => ({...x, finance_company:x.key}));
    case "dealer_code_stock_report": return groupStock(all, v => v.dealer_code).map(x => ({...x, dealer_code:x.key}));
    case "aging_report": return all.filter(v => vStage(v) === "stock").map(v => {
      const d = daysSince(v.purchase_date ?? v.hmi_invoice_date); return d === null ? null : {id:v.id, vin:v.vin, model:v.model, status:v.status, purchase_date:v.purchase_date ?? v.hmi_invoice_date, aging_days:d, aging_bucket:agingBucket(d)};
    }).filter(Boolean);
    case "in_transit_report": {
      return all.filter(v => vStage(v) === "transit" && locationStockStage(v, transitMovements) === "transit");
    }
    case "pending_order_report": return all.filter(v => vStage(v) === "pending").map(v => ({...v, quantity:v.quantity || 1}));
    case "delivery_report":      return all.filter(v => vStage(v) === "delivered").map(v => ({...v, vehicle_id:v.id, location_name:v.location_id ? locName(v.location_id) : ""}));
    case "allotment_report":    return all.filter(v => isAllotmentVehicle(v));
    default: return all;
  }
}
