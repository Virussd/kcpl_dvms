"use strict";
/* =====================================================================
   INVENTORY: dashboard, vehicle stock, timeline, delivery, reports
   ===================================================================== */

const col = (h, k, t = "text") => ({h, k, t});
let dashboardDataRequestId = 0;
let dashboardAutoRefreshTimer = null;
let dashboardAutoRefreshVisibilityHandler = null;
let dashboardLocationSelection = null;
let dashboardReportScope = null;
let dashboardRefreshPromise = null;
let dashboardDeliveryMonth = "";
const DASHBOARD_AUTO_REFRESH_MS = 2 * 60 * 1000;
const DASHBOARD_ARRIVALS = {rows:null,error:null};

document.addEventListener("click", event => {
  const picker = $("dashLocationPicker");
  if(picker?.open && event.target instanceof Node && !picker.contains(event.target))
    picker.open = false;
});

function dashboardDataCacheNeedsRefresh(){
  const isStale = cache => !cache.pending && (!cache.rows || Date.now() - cache.t >= DATA_CACHE_TTL);
  return isStale(DASH_VCACHE) || isStale(DASH_GATE_CACHE);
}
function refreshDashboardLiveData(force = false){
  if(document.hidden || state.page !== "dashboard") return;
  if(dashboardRefreshPromise) return dashboardRefreshPromise;
  const button = $("refreshBtn");
  const ownsButtonState = button && !button.hasAttribute("aria-busy");
  if(ownsButtonState){
    button.disabled = true;
    button.setAttribute("aria-busy","true");
  }
  dashboardRefreshPromise = (async () => {
    if(!force) return loadDashboardData();

    const hasCachedDashboard = !!(DASH_VCACHE.rows && DASH_GATE_CACHE.rows);
    if(!hasCachedDashboard) return loadDashboardData();
    if(state.page !== "dashboard") return;

    try {
      const vehicles = dashboardVehicles(true);
      await Promise.all([vehicles, dashboardGateRowsFallback(vehicles, true)]);
      if(state.page === "dashboard") await loadDashboardData();
    } catch(err) {
      if(state.page === "dashboard") toast("Dashboard refresh failed: " + (err.message || err), "error");
    }
  })().finally(() => {
    dashboardRefreshPromise = null;
    if(ownsButtonState){
      button.removeAttribute("aria-busy");
      button.disabled = false;
    }
  });
  return dashboardRefreshPromise;
}
function stopDashboardAutoRefresh(){
  if(dashboardAutoRefreshTimer) clearInterval(dashboardAutoRefreshTimer);
  dashboardAutoRefreshTimer = null;
  if(dashboardAutoRefreshVisibilityHandler)
    document.removeEventListener("visibilitychange", dashboardAutoRefreshVisibilityHandler);
  dashboardAutoRefreshVisibilityHandler = null;
}
function startDashboardAutoRefresh(){
  stopDashboardAutoRefresh();
  if(!DASHBOARD_AUTO_REFRESH_MS) return;
  dashboardAutoRefreshTimer = setInterval(() => {
    if(dashboardDataCacheNeedsRefresh()) void refreshDashboardLiveData(true);
  }, DASHBOARD_AUTO_REFRESH_MS);
  dashboardAutoRefreshVisibilityHandler = () => {
    if(!document.hidden && dashboardDataCacheNeedsRefresh()) void refreshDashboardLiveData(true);
  };
  document.addEventListener("visibilitychange", dashboardAutoRefreshVisibilityHandler);
}

const STOCK_COLS = [col("Free Stock","stock_count","num"), col("Free Stock Value","stock_value","money"), col("Tally Done","bill_count","num"), col("Tally Done Value","bill_value","money"), col("In Transit","in_transit_count","num"), col("In Transit Value","in_transit_value","money"), col("Total Count","total_count","num"), col("Grand Total Value","total_value","money")];
const DASH_ORDER_COLS = [col("Order Date","order_date","date"),col("Order No","order_no"),col("PIS No","pis_no"),col("Model","model"),col("Variant","variant"),col("Color","color"),col("Order Amount","order_amount","money"),col("Order Type","order_type"),col("Assigned Date","assigned_date","date"),col("Confirm Date","confirm_date","date"),col("VIN No.","vin"),col("Order Status","order_status"),col("Customer ID","customer_id"),col("Customer Name","customer_name")];
const REPORTS = {
  "location-report": {title:"Location-wise Vehicle Status", source:"location_stock_report", totals:true, sort:["total_count","desc"], dim:"location",
    cols:[col("Current Location","location_name"), col("Free Stock","stock_count","num"), col("Free Stock Value","stock_value","money"), col("Tally Done","bill_count","num"), col("Tally Done Value","bill_value","money"), col("Total Count","total_count","num"), col("Total Value","total_value","money")]},
  "model-report": {title:"Model Stock", source:"model_stock_report", totals:true, sort:["vehicle_count","desc"], dim:"model",
    cols:[col("Model","model"), ...STOCK_COLS]},
  "finance-report": {title:"Finance-wise Free Stock", source:"finance_stock_report", totals:true, sort:["total_count","desc"], dim:"finance",
    cols:[col("Financier Name","finance_company"), col("Free Stock","stock_count","num"), col("Free Stock Value","stock_value","money"), col("In Transit","in_transit_count","num"), col("In Transit Value","in_transit_value","money"), col("Free Stock + In Transit","stock_transit_count","num"), col("Free Stock + In Transit Value","stock_transit_value","money"), col("Tally Done","bill_count","num"), col("Tally Done Value","bill_value","money"), col("Total Count","total_count","num"), col("Grand Total Value","total_value","money")]},
  "dealer-report": {title:"Dealer Code-wise Free Stock", source:"dealer_code_stock_report", totals:true, sort:["vehicle_count","desc"], dim:"dealer",
    cols:[col("Dealer","dealer_code"), ...STOCK_COLS]},
  "aging-report": {editable:true, title:"Aging Report", source:"aging_report", sort:["aging_days","desc"],
    cols:[col("VIN No.","vin"), col("Model","model"), col("Status","status"), col("Purchase Date","purchase_date","date"), col("Aging Days","aging_days","num"), col("Bucket","aging_bucket")]},
  "delivery-report": {editable:true, title:"Delivery Report", source:"delivery_report", sort:["delivery_date","desc"],
    cols:[col("Delivery No","delivery_no"), col("Date","delivery_date","date"), col("VIN","vin"), col("Model","model"), col("Customer","customer_name"), col("Finance","finance_company")]},
  "pending-report": {editable:true, title:"Pending Order Report", source:"pending_order_report", sort:["order_date","desc"],
    cols:[...DASH_ORDER_COLS, col("Qty","quantity","num"), col("Status","status")]},
  "transit-report": {editable:true, title:"In Transit Report", source:"in_transit_report",
    cols:[...new Map([...DASH_ORDER_COLS, col("Engine No","engine_no"), col("Dealer","dealer_code"), col("Financier Name","finance_company"), col("HMI Invoice Date","hmi_invoice_date","date"), col("HMI Invoice No","hmi_invoice_no"), col("HMI Invoice Amount","hmi_invoice_amount","money"), col("Status","status")].map(c => [c.k,c])).values()]},
  "arriving-report": {title:"Arriving Vehicles — OUT, awaiting IN", source:"awaiting_arrival_report", sort:["movement_time","desc"],
    cols:[col("OUT Date","movement_time","datetime"), col("VIN No.","vin"), col("Model","model"), col("Type","movement_type"), col("Route","movement_route"), col("Stock Status","vehicle_status"), col("Vehicle Movement Status","movement_status")]},
  "gate-report": {title:"Recent Vehicle Movements", source:"gate_movement_report", sort:["movement_date","desc"],
    cols:[col("Movement Date","movement_date","date"), col("VIN No.","vin"), col("Model","model"), col("Type","movement_type"), col("Movement Location","movement_location"), col("Route","movement_route"), col("Status","status")]}
};

/* ---------------------------------------------------------------- Dashboard */
const vAmt = v => vValue(v) || Number(v.order_amount || 0);            // Pending Order rows carry the order amount
const STAGES = [["stock","Free Stock"],["transit","In Transit"],["pending","Pending Order"],["bill","Tally Done"],["delivered","Delivered"]];
const DASHBOARD_STAGE_KEYS = new Set([...STAGES.map(([key]) => key), "arriving"]);
const isAllotmentVehicle = v => /allot/i.test(String(v.status || ""));
const emptyStageSet = () => ({stock:0, transit:0, arriving:0, pending:0, bill:0, delivered:0, cancelled:0, total:0});
function dashboardLocationGroups(rows){
  const groups = new Map();
  rows.forEach(v => {
    const stage = isAllotmentVehicle(v) ? "allotment" : vStage(v);
    if(!DASHBOARD_STAGE_KEYS.has(stage) && !(stage === "allotment" && sysBool("dashboard_show_allotment"))) return;
    const key = v.stock_location;
    if(!key) return;
    const group = groups.get(key) || {key,n:emptyStageSet(),v:emptyStageSet()};
    const amount = vAmt(v);
    if(group.n[stage] === undefined){ group.n[stage] = 0; group.v[stage] = 0; }
    group.n[stage]++; group.v[stage] += amount;
    groups.set(key,group);
  });
  return [...groups.values()].filter(g => Object.values(g.n).some(count => count > 0));
}
function stageGroup(all, keyOf){          // per key: n = counts, v = values, split by stage
  const m = new Map();
  all.forEach(v => { const k = keyOf(v) || "Not Available"; let g = m.get(k); if(!g){ g = {key:k, n:emptyStageSet(), v:emptyStageSet()}; m.set(k, g); }
    const st = vStage(v), amt = vAmt(v); g.n[st]++; g.v[st] += amt; g.n.total++; g.v.total += amt; });
  return [...m.values()];
}
const DIMS = {
  finance:{label:"Financier", of:v => v.finance_company || "Not Financed"},
  dealer:{label:"Dealer", of:v => v.dealer_code || "Not Available"},
  location:{label:"Location", of:v => vLocName(v)},
  model:{label:"Model", of:v => v.model || "Not Available"},
  status:{label:"Status", of:v => v.status || "UNKNOWN"}
};
const modelIdentity = value => String(value || "Not Available").trim().replace(/\s+/g," ").toLocaleLowerCase();
function modelDisplayNames(rows){
  const names = new Map();
  rows.forEach(v => {
    const name = String(v.model || "Not Available").trim().replace(/\s+/g," ");
    const key = modelIdentity(name), existing = names.get(key);
    if(!existing || (name !== name.toLocaleUpperCase() && existing === existing.toLocaleUpperCase())) names.set(key,name);
  });
  return names;
}
const PIE_COLORS = ["#12b76a","#f79009","#f04438","#7a5af8","#ee46bc","#06aed4","#0b63ce","#84cc16","#667085","#0e9384"];
const dimNum = (n, dim, key, stage) => n ? raw(`<button type="button" class="link-num" data-dim="${dim}" data-key="${esc(key)}" data-stage="${stage}">${Number(n).toLocaleString("en-IN")}</button>`) : 0;
const B = t => raw(`<b>${esc(String(t))}</b>`), N = t => B(Number(t).toLocaleString("en-IN")), MS = t => B(moneyShort(t));
const dashboardLocationKey = location => canonicalLocationName(location).trim().toLowerCase();
function dashboardLocationIdentity(){
  return String(state.user?.id || state.profile?.id || state.profile?.username || state.role || "anonymous");
}
function rememberDashboardLocationSelection(mode, locations = []){
  dashboardLocationSelection = {
    identity:dashboardLocationIdentity(),
    mode,
    locations:[...new Set(locations.map(canonicalLocationName).filter(Boolean))]
  };
}
const dashboardFilters = () => {
  const options = $("dashLocationOptions");
  if(options?.dataset.ready){
    return {
      from:$("dashDateFrom")?.value || "",
      to:$("dashDateTo")?.value || "",
      locations:options.dataset.mode === "all" ? [] : [...options.querySelectorAll("[data-location]:checked")]
        .map(input => input.dataset.location).filter(Boolean)
    };
  }
  const saved = dashboardLocationSelection?.identity === dashboardLocationIdentity() ? dashboardLocationSelection : null;
  return {
    from:$("dashDateFrom")?.value || "",
    to:$("dashDateTo")?.value || "",
    locations:saved?.mode === "selected" ? [...saved.locations] : []
  };
};
const dashboardFilterLocations = filters => (Array.isArray(filters.locations) ? filters.locations : filters.location ? [filters.location] : [])
  .map(location => canonicalLocationName(location).trim().toLowerCase()).filter(Boolean);
function dashboardLocationFilterLabel(locations){
  return locations.length === 0 ? "All Locations" : locations.length === 1 ? locations[0] : `${locations.length} Locations`;
}
function updateDashboardLocationSummary(){
  const options = $("dashLocationOptions");
  if(!options) return;
  const selected = [...options.querySelectorAll("[data-location]:checked")];
  const all = options.querySelector("[data-all-locations]");
  if(!selected.length && !all?.disabled) options.dataset.mode = "all";
  if(all) all.checked = options.dataset.mode === "all" && !all.disabled;
  rememberDashboardLocationSelection(options.dataset.mode || "all",selected.map(input => input.dataset.location));
  const summary = $("dashLocationSummary");
  if(summary) summary.textContent = dashboardLocationFilterLabel(selected.map(input => input.dataset.location));
}
function setDashboardLocationFilter(location){
  const options = $("dashLocationOptions");
  const selected = [...(options?.querySelectorAll("[data-location]") || [])].find(input => input.dataset.location === location);
  if(!selected) return;
  selected.checked = true;
  const all = options.querySelector("[data-all-locations]");
  if(all) all.checked = false;
  selected.dispatchEvent(new Event("change",{bubbles:true}));
}
function dashboardAssignedLocation(){
  if(state.isAdmin) return null;
  if(state.profile?.all_locations) return null;
  const id = state.profile?.location_id || profileLocationIds()[0];
  if(id) return (state.locations || []).find(l => String(l.id) === String(id))?.location_name || "";
  if(String(state.role || "").trim().toLowerCase() === "gate operator")
    return canonicalLocationName("Bhilarewadi");
  return "";
}
function dashboardAssignedLocations(){
  if(state.isAdmin || state.profile?.all_locations) return null;
  const assigned = profileLocationNames().map(canonicalLocationName);
  if(assigned.length) return assigned;
  return String(state.role || "").trim().toLowerCase() === "gate operator"
    ? [canonicalLocationName("Bhilarewadi")]
    : assigned;
}
function arrivalMatchesAssignedLocation(row, assignedLocations = dashboardAssignedLocations()){
  if(assignedLocations === null) return true;
  const destination = canonicalLocationName(row?.out_location).trim().toLowerCase();
  return !!destination && assignedLocations.some(location =>
    canonicalLocationName(location).trim().toLowerCase() === destination
  );
}
function dashboardArrivalsForFilters(rows, filters = dashboardFilters()){
  const selectedLocations = dashboardFilterLocations(filters);
  return rows.filter(row => {
    const day = String(row.movement_time || "").slice(0,10);
    const destination = canonicalLocationName(row.out_location || "").trim().toLowerCase();
    return arrivalMatchesAssignedLocation(row) &&
      (!filters.from || day >= filters.from) &&
      (!filters.to || day <= filters.to) &&
      (!selectedLocations.length || selectedLocations.includes(destination));
  });
}
function dashboardDefaultDeliveryLocation(){
  const id = state.profile?.location_id || profileLocationIds()[0];
  if(id){
    const name = (state.locations || []).find(location => String(location.id) === String(id))?.location_name || "";
    if(name) return canonicalLocationName(name);
  }
  return String(state.role || "").trim().toLowerCase() === "gate operator"
    ? canonicalLocationName("Bhilarewadi")
    : "";
}
function deliveryMonthKey(vehicle){
  const day = String(vehicle.delivery_date || "").slice(0,10);
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(day);
  return match ? `${match[1]}-${match[2]}` : "";
}
function deliveryMonthLabel(month){
  const [year,monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN",{month:"long",year:"numeric"}).format(new Date(year,monthNumber - 1,1));
}
function deliveryMonthOptions(vehicles){
  return [...new Set(vehicles.map(deliveryMonthKey).filter(Boolean))]
    .sort((a,b) => b.localeCompare(a));
}
function deliveredByLocation(vehicles, month = ""){
  const groups = new Map();
  vehicles.filter(vehicle => vStage(vehicle) === "delivered" && (!month || deliveryMonthKey(vehicle) === month)).forEach(vehicle => {
    const location = vLocName(vehicle);
    const group = groups.get(location) || {location,count:0};
    group.count++;
    groups.set(location,group);
  });
  return [...groups.values()].sort((a,b) =>
    b.count - a.count || compareLocationNames(a.location,b.location));
}
function deliveredByModel(vehicles, location, month = ""){
  const groups = new Map();
  const modelNames = modelDisplayNames(vehicles);
  vehicles.filter(vehicle => vStage(vehicle) === "delivered" && vLocName(vehicle) === location &&
    (!month || deliveryMonthKey(vehicle) === month)).forEach(vehicle => {
    const model = modelNames.get(modelIdentity(vehicle.model)) || "Not Available";
    const group = groups.get(model) || {model,count:0};
    group.count++;
    groups.set(model,group);
  });
  return [...groups.values()].sort((a,b) => a.model.localeCompare(b.model));
}
function openDeliveryMonthModal(vehicles, location, selectedMonth, months){
  const monthOptions = `<option value="">All Months</option>${months.map(month =>
    `<option value="${esc(month)}" ${month === selectedMonth ? "selected" : ""}>${esc(deliveryMonthLabel(month))}</option>`).join("")}`;
  openModal(`<div class="modal-bg" id="deliveryMonthBg"><div class="modal" role="dialog" aria-modal="true" aria-label="Model-wise deliveries for ${esc(location)}">
    <div class="panel-head"><h3 id="deliveryModelTitle"></h3><button class="icon-btn" type="button" id="deliveryMonthClose" aria-label="Close">×</button></div>
    <label class="delivery-month-filter">MONTH<select id="deliveryModelMonth">${monthOptions}</select></label>
    <div id="deliveryModelChart"></div></div></div>`);
  const renderModels = () => {
    const month = $("deliveryModelMonth").value;
    const monthLabel = month ? deliveryMonthLabel(month) : "All Months";
    const models = deliveredByModel(vehicles,location,month);
    const totalCount = models.reduce((total,item) => total + item.count,0);
    const maxCount = Math.max(1,...models.map(item => item.count));
    $("deliveryModelTitle").textContent = `${monthLabel} Model-wise Delivery (${location})`;
    $("deliveryModelChart").innerHTML = models.length
      ? `<div class="dashboard-model-chart delivery-model-chart" role="list">${models.map(model =>
        `<div class="dashboard-bar-item" role="img" aria-label="${esc(model.model)}: ${model.count.toLocaleString("en-IN")} delivered vehicles"><b>${model.count.toLocaleString("en-IN")}</b><span class="dashboard-bar-track"><i style="height:${Math.max(4,model.count / maxCount * 100)}%"></i></span><span class="model-chart-name">${esc(model.model)}</span></div>`).join("")}</div><div class="model-chart-total"><b>Total</b><b>${totalCount.toLocaleString("en-IN")} vehicles</b></div>`
      : emptyState(`No deliveries for this location in ${monthLabel}.`);
  };
  $("deliveryModelMonth").addEventListener("change",renderModels);
  renderModels();
  $("deliveryMonthClose").onclick = closeModal;
  $("deliveryMonthBg").addEventListener("mousedown",event => { if(event.target.id === "deliveryMonthBg") closeModal(); });
}
function renderDashboardDeliveryCharts(vehicles, byLocation, months){
  const locationChart = $("deliveredLocationChart");
  const monthSelect = $("deliveredMonthFilter");
  if(monthSelect){
    monthSelect.innerHTML = `<option value="">All Months</option>${months.map(month =>
      `<option value="${esc(month)}" ${month === dashboardDeliveryMonth ? "selected" : ""}>${esc(deliveryMonthLabel(month))}</option>`).join("")}`;
    monthSelect.value = dashboardDeliveryMonth;
  }
  if(locationChart) locationChart.innerHTML = byLocation.length
    ? `<div class="dashboard-bar-chart dashboard-model-chart" role="list">${byLocation.map(group =>
      `<button type="button" class="dashboard-bar-item" data-delivery-location="${esc(group.location)}" aria-label="${esc(group.location)}: ${group.count.toLocaleString("en-IN")} delivered vehicles"><b>${group.count.toLocaleString("en-IN")}</b><span class="dashboard-bar-track"><i style="height:${Math.max(4, group.count / Math.max(1,...byLocation.map(item => item.count)) * 100)}%"></i></span><span class="model-chart-name">${esc(group.location)}</span></button>`
    ).join("")}</div>`
    : emptyState("No delivered vehicles found.");
  locationChart?.querySelectorAll("[data-delivery-location]").forEach(button => button.addEventListener("click", () =>
    openDeliveryMonthModal(vehicles,button.dataset.deliveryLocation,dashboardDeliveryMonth,months)));
}
function dashboardVehicleLocation(v, movementsByVehicle = null){
  const stage = vStage(v);
  let vehicleLocation = stage === "delivered" ? vLocName(v) : movementsByVehicle
    ? locationStockScopeName(v, movementsByVehicle)
    : vLocName(v);
  if(stage === "pending" && (!v.location_id || ["-","Not Assigned"].includes(vehicleLocation)))
    vehicleLocation = canonicalLocationName("Bhilarewadi");
  if(stage === "transit" && (/^bhilarwadi stock arriving$/i.test(String(vehicleLocation || "").trim()) || /^in transit$/i.test(String(vehicleLocation || "").trim())))
    return "In Transit";
  return normalizeLocationStockName(vehicleLocation);
}
function dashboardVehicleScopeLocation(v, movementsByVehicle = null){
  if(vStage(v) === "delivered") return normalizeLocationStockName(vLocName(v));
  const scopeLocation = locationStockScopeName(v, movementsByVehicle);
  if(vStage(v) === "pending" && (!v.location_id || ["-","Not Assigned"].includes(scopeLocation)))
    return dashboardVehicleLocation(v, movementsByVehicle);
  return normalizeLocationStockName(scopeLocation);
}
function dashboardVehicleScopeLocations(v, movementsByVehicle = null){
  return [dashboardVehicleScopeLocation(v,movementsByVehicle)].filter(Boolean);
}
function dashboardMatchesVehicle(v, f = dashboardFilters(), movementsByVehicle = null){
  const locations = dashboardVehicleScopeLocations(v,movementsByVehicle);
  const assignedLocations = dashboardAssignedLocations();
  const selectedLocations = dashboardFilterLocations(f);
  if(assignedLocations !== null && (!assignedLocations.length || !locations.some(location =>
    assignedLocations.some(assigned => dashboardLocationKey(assigned) === dashboardLocationKey(location))
  ))) return false;
  if(selectedLocations.length && !locations.some(location => selectedLocations.includes(canonicalLocationName(location).trim().toLowerCase()))) return false;
  if(f.from || f.to){
    const stage = isAllotmentVehicle(v) ? "allotment" : movementsByVehicle ? locationStockStage(v,movementsByVehicle) : vStage(v);
    const movement = stage === "arriving" && movementsByVehicle ? latestGateMovementForVehicle(v,movementsByVehicle) : null;
    const d = stage === "arriving" ? (movement?.movement_time || movement?.receipt_dt || movement?.created_at)
      : stage === "pending" ? (v.order_date || v.created_at)
      : stage === "delivered" ? (v.delivery_date || v.bill_date || v.purchase_date || v.hmi_invoice_date)
      : stage === "bill" ? (v.bill_date || v.hmi_invoice_date || v.purchase_date)
      : (v.purchase_date || v.hmi_invoice_date || v.order_date || v.created_at);
    const day = String(d || "").slice(0,10);
    if(!day || (f.from && day < f.from) || (f.to && day > f.to)) return false;
  }
  return true;
}
function withCurrentGateStatus(vehicle, movementsByVehicle){
  if(isAllotmentVehicle(vehicle) || !movementsByVehicle) return vehicle;
  const stage = locationStockStage(vehicle,movementsByVehicle);
  return stage !== vStage(vehicle)
    ? {...vehicle,status:stage === "transit" ? "In Transit" : stage === "stock" ? "In Stock" : stage === "arriving" ? "Arriving" : vehicle.status}
    : vehicle;
}
function filterDashboardVehicles(all, movementsByVehicle = null, filters = dashboardFilters()){
  return all.filter(v => dashboardMatchesVehicle(v,filters,movementsByVehicle))
    .map(v => withCurrentGateStatus(v,movementsByVehicle));
}

function renderDashboard(){
  const stats = [["Total Order Stock","stat0","total"],["Free Stock","stat1","stock","🚘"],["In Transit","stat2","transit","🚚"],["Pending Order","stat3","pending","▤"],["Tally Done","stat4","bill","▣"],["Delivered","stat5","delivered","✓"],["Arriving","stat7","arriving","↗"]];
  const showAllotment = sysBool("dashboard_show_allotment");
  if(showAllotment) stats.splice(4, 0, ["Allotment","stat8","allotment","◆"]);
  const link = (page, label) => `<button class="secondary-btn" type="button" onclick="openDashboardReport('${page}')" ${can(page) ? "" : "hidden"}>${label}</button>`;
  $("content").innerHTML = `
  <div class="dashboard-page">
  <div class="dashboard-filterbar">
    <label class="dashboard-filter-field">FROM DATE<input id="dashDateFrom" type="date"></label>
    <label class="dashboard-filter-field">TO DATE<input id="dashDateTo" type="date"></label>
    <div class="dashboard-filter-field"><span>LOCATION</span><details id="dashLocationPicker" class="dashboard-location-picker"><summary id="dashLocationSummary">All Locations</summary><div id="dashLocationOptions" class="dashboard-location-options"></div></details></div>
  </div>
  <div class="cards dashboard-cards dashboard-summary${showAllotment ? " dashboard-with-allotment" : ""}">
    ${stats.map(([x,id,kind,icon]) => `<button type="button" class="stat-card stat-card-button${kind === "total" ? " total-stock-card" : ` dashboard-status-card status-${kind}`}" data-stat="${kind}" title="Click to view vehicles">${kind === "total" ? `<div class="stat-title">${x}</div><div class="total-stock-chart"><div class="total-stock-visual"><svg id="totalStockPie" viewBox="0 0 180 192" role="img" aria-label="Total order stock breakdown"></svg><div class="total-stock-center"><div class="stat-value" id="${id}">0</div><div class="stat-money" id="${id}v">₹ 0</div></div></div><div id="totalStockLegend" class="total-stock-legend"></div></div>` : `<span class="dashboard-status-icon" aria-hidden="true">${icon}</span><span class="stat-title">${x}</span><div class="dashboard-status-count"><div class="stat-value" id="${id}">0</div><span class="dashboard-stat-unit">Vehicles</span></div><div class="stat-money" id="${id}v">₹ 0</div>`}</button>`).join("")}
  </div>
  <div class="dashboard-grid">
    <div class="panel dashboard-finance-panel"><div class="panel-head"><h3>Financier-wise Stock</h3>${link("finance-report","View Report")}</div><div id="financeDash" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
    <div class="panel dashboard-location-panel"><div class="panel-head"><h3>Location-wise Stock (All Locations)</h3>${link("location-report","View Report")}</div><div id="locationChart" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
    <div class="panel dashboard-model-panel"><div class="panel-head"><h3>Model-wise Stock (All Models)</h3>${link("model-report","View Report")}</div><div id="modelStockDash" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
    <div class="panel dashboard-extra-panel"><div class="panel-head"><h3>Dealer Code-wise Stock</h3>${link("dealer-report","View Report")}</div><div id="dealerDash" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
    <div class="panel dashboard-age-panel">
      <div class="panel-head"><h3>Stock Ageing (Free Stock Only)</h3></div>
      <p id="ageNote" class="form-help"></p><div id="ageDash" class="age-cards">${emptyState("Loading...")}</div>
      <div class="panel-head ageing-subhead"><h3>Model-wise Free Stock &amp; Ageing</h3>${link("model-report","View Report")}</div>
      <div id="modelDash" class="table-wrap dashboard-table">${emptyState("Loading...")}</div>
    </div>
    <div class="panel dashboard-extra-panel"><div class="panel-head"><h3 id="deliveredLocationTitle">Location-wise Delivery</h3><div class="delivery-chart-actions"><label class="delivery-month-filter">MONTH<select id="deliveredMonthFilter"><option value="">All Months</option></select></label>${link("delivery-report","View Report")}</div></div><div id="deliveredLocationChart" class="model-chart-scroll delivered-location-chart">${emptyState("Loading...")}</div><div id="deliveredLocationTotal" class="model-chart-total"></div></div>
    <div class="panel dashboard-movements-panel"><div class="panel-head"><h3>Recent Vehicle Movements</h3>${link("gate-report","View All")}</div><div id="gateTable" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
    <div class="panel dashboard-arriving-panel"><div class="panel-head"><h3>Arriving Vehicles — OUT, awaiting IN</h3>${link("arriving-report","View All")}</div><div id="arrivingTable" class="table-wrap dashboard-table">${emptyState("Loading...")}</div></div>
  </div>
  </div>`;
  document.querySelectorAll(".stat-card-button").forEach(b => b.addEventListener("click", () => openStatModal(b.dataset.stat)));
  ["dashDateFrom","dashDateTo"].forEach(id => $(id)?.addEventListener("change", loadDashboardData));
  $("deliveredMonthFilter")?.addEventListener("change", event => {
    dashboardDeliveryMonth = event.target.value;
    loadDashboardData();
  });
  $("dashLocationOptions")?.addEventListener("change", event => {
    const target = event.target;
    const options = $("dashLocationOptions");
    if(target.matches("[data-all-locations]")){
      if(target.checked){
        options.dataset.mode = "all";
        options.querySelectorAll("[data-location]").forEach(input => { input.checked = false; });
      }
    } else if(target.matches("[data-location]")){
      if(target.checked){
        options.dataset.mode = "selected";
        const all = options.querySelector("[data-all-locations]");
        if(all) all.checked = false;
      } else if(!options.querySelector("[data-location]:checked")){
        options.dataset.mode = "all";
      }
    } else return;
    updateDashboardLocationSummary();
    loadDashboardData();
  });
  if(state.db){
    startDashboardAutoRefresh();
    return loadDashboardData();
  }
}
function openDashboardReport(page){
  const filters = dashboardFilters();
  dashboardReportScope = {...filters, locations:[...filters.locations]};
  return navigate(page);
}

async function getStatusSummary(){
  const rows = await allVehicles();
  const groups = {};
  rows.filter(v => vStage(v) !== "cancelled").forEach(v => { const k = v.status || "UNKNOWN"; groups[k] ??= {count:0, value:0}; groups[k].count++; groups[k].value += Number(v.stock_value || 0); });
  return Object.entries(groups).map(([status,v]) => ({status, ...v})).sort((a,b) => b.count - a.count);
}

function totalStockPieHtml(items){
  const total = items.reduce((n,item) => n + item.count, 0);
  if(!total) return {svg:`<circle class="pie-track" cx="90" cy="90" r="72"></circle>`, legend:emptyState("No stock data yet.")};
  const cx = 90, cy = 90, R = 82, r = 52;
  let a0 = -Math.PI / 2;
  const slices = items.map((item,i) => {
    if(!item.count) return "";
    const fraction = item.count / total, end = a0 + fraction * 2 * Math.PI;
    const point = (radius, angle) => `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
    const large = fraction > .5 ? 1 : 0;
    const path = fraction >= .9999
      ? `M${cx} ${cy-R} A${R} ${R} 0 1 1 ${cx-.01} ${cy-R} L${cx-.01} ${cy-r} A${r} ${r} 0 1 0 ${cx} ${cy-r} Z`
      : `M${point(R,a0)} A${R} ${R} 0 ${large} 1 ${point(R,end)} L${point(r,end)} A${r} ${r} 0 ${large} 0 ${point(r,a0)} Z`;
    a0 = end;
    const color = PIE_COLORS[i % PIE_COLORS.length];
    return `<path d="${path}" fill="${color}" stroke="#fff" stroke-width="1.5"><title>${esc(item.label)}: ${item.count.toLocaleString("en-IN")} (${((fraction)*100).toFixed(1)}%)</title></path>`;
  }).join("");
  const legend = items.map((item,i) => `<div class="total-stock-legend-row"><i style="background:${PIE_COLORS[i % PIE_COLORS.length]}"></i><span>${esc(item.label)}</span><b>${item.count.toLocaleString("en-IN")}</b><em>${total ? ((item.count/total)*100).toFixed(1) : "0.0"}%</em><small>${moneyShort(item.value)}</small></div>`).join("");
  return {svg:`<circle class="pie-track" cx="90" cy="90" r="82"></circle>${slices}<circle class="pie-center" cx="90" cy="90" r="48"></circle>`,legend};
}

async function loadDashboardData(){
  const requestId = ++dashboardDataRequestId;
  DASHBOARD_ARRIVALS.rows = null;
  DASHBOARD_ARRIVALS.error = null;
  const isCurrentRequest = () => requestId === dashboardDataRequestId && state.page === "dashboard";
  const safe = p => Promise.resolve(p).then(data => ({data, error:null}), error => ({error, data:null}));
  const vehiclesPromise = dashboardVehicles();
  // Location/date filtering is computed locally. Re-fetching gate movements for
  // every filter change makes the dashboard appear to load slowly.
  const movementsPromise = dashboardGateRowsFallback(vehiclesPromise,false);
  const gatePromise = safe(movementsPromise);
  const arrivalsPromise = safe(movementsPromise.then(async movements => {
    await getLocations();
    return awaitingArrivalRows(movements);
  }));
  const [allRes, gate, arrivalsRes] = await Promise.all([
    safe(vehiclesPromise),
    gatePromise,
    arrivalsPromise
  ]);
  if(!isCurrentRequest()) return;
  const locationOptions = $("dashLocationOptions");
  if(locationOptions && !locationOptions.dataset.ready){
    const assignedLocations = dashboardAssignedLocations();
    const names = sortLocationNames(assignedLocations === null
      ? (state.locations || []).map(l => l.location_name)
      : assignedLocations);
    const allLabel = assignedLocations === null ? "All Locations" : assignedLocations.length ? "All Assigned Locations" : "Assigned location unavailable";
    const allDisabled = assignedLocations !== null && assignedLocations.length === 0;
    const saved = dashboardLocationSelection?.identity === dashboardLocationIdentity() ? dashboardLocationSelection : null;
    const savedLocations = new Set((saved?.locations || []).map(dashboardLocationKey));
    const restoredLocations = names.filter(name => savedLocations.has(dashboardLocationKey(name)));
    const lockedSingleLocation = assignedLocations !== null && names.length === 1;
    const mode = lockedSingleLocation || (saved?.mode === "selected" && restoredLocations.length) ? "selected" : "all";
    locationOptions.innerHTML = `<label class="dashboard-location-option"><input type="checkbox" data-all-locations ${allDisabled ? "disabled" : ""} ${mode === "all" ? "checked" : ""}><span>${esc(allLabel)}</span></label>` +
      names.map(name => {
        const checked = lockedSingleLocation || mode === "selected" && restoredLocations.some(savedName => dashboardLocationKey(savedName) === dashboardLocationKey(name));
        return `<label class="dashboard-location-option"><input type="checkbox" data-location="${esc(name)}" ${checked ? "checked" : ""} ${lockedSingleLocation ? "disabled" : ""}><span>${esc(name)}</span></label>`;
      }).join("");
    locationOptions.dataset.ready = "true";
    locationOptions.dataset.mode = mode;
    updateDashboardLocationSummary();
  }
  const box = id => $(id), fail = msg => ["financeDash","dealerDash","locationTable","locationChart","modelStockDash","deliveredLocationChart","deliveredLocationTotal","ageDash","modelDash","arrivingTable","gateTable"].forEach(i => { if(box(i)) box(i).innerHTML = emptyState("Could not load: " + msg); });
  if(dashboardAssignedLocation() === ""){
    fail("No assigned location is available for this user. Contact Admin.");
    ["stat0","stat1","stat2","stat3","stat4","stat5","stat8"].forEach(id => { if(box(id)) box(id).textContent = "—"; if(box(id + "v")) box(id + "v").textContent = "—"; });
    if(box("stat7")) box("stat7").textContent = "0";
    if(box("stat7v")) box("stat7v").textContent = moneyShort(0);
    if(box("arrivingTable")) box("arrivingTable").innerHTML = emptyState("No vehicles are awaiting arrival.");
    if(box("totalStockLegend")) box("totalStockLegend").innerHTML = emptyState("No assigned location is available.");
    return;
  }
  if(allRes.error){ fail(allRes.error.message || allRes.error); return; }
  else {
    if(gate.error){
      const message = gate.error.message || gate.error;
      fail("Could not load gate movements: " + message);
      ["stat0","stat1","stat2","stat3","stat4","stat5","stat8"].forEach(id => {
        if(box(id)) box(id).textContent = "—";
        if(box(id + "v")) box(id + "v").textContent = "—";
      });
      if(box("stat7")) box("stat7").textContent = "—";
      if(box("stat7v")) box("stat7v").textContent = "—";
      if(box("totalStockPie")) box("totalStockPie").innerHTML = "";
      if(box("totalStockLegend")) box("totalStockLegend").innerHTML = emptyState("Current vehicle positions are unavailable.");
      toast("Dashboard totals could not be reconciled because gate movements failed to load: " + message,"error");
      return;
    }
    const locationMovements = latestGateMovementByVehicle(gate.data || []);
    const all = filterDashboardVehicles(allRes.data,locationMovements), sum = {total:{n:0, v:0}, allotment:{n:0,v:0}};
    const modelNames = modelDisplayNames(all);
    const modelOf = v => modelNames.get(modelIdentity(v.model)) || "Not Available";
    STAGES.forEach(([k]) => { sum[k] = {n:0, v:0}; });
    sum.arriving = {n:0, v:0};
    sum.cancelled = {n:0, v:0};
    const showAllotment = sysBool("dashboard_show_allotment");
    all.forEach(v => {
      const a = vAmt(v);
      if(isAllotmentVehicle(v)){
        if(showAllotment){ sum.allotment.n++; sum.allotment.v += a; sum.total.n++; sum.total.v += a; }
        return;
      }
      const st = vStage(v);
      sum[st].n++; sum[st].v += a;
      if(st !== "delivered" && st !== "cancelled"){ sum.total.n++; sum.total.v += a; }
    });
    [["total","stat0"],["stock","stat1"],["transit","stat2"],["pending","stat3"],["bill","stat4"],["delivered","stat5"]].forEach(([k,id]) => {
      if(box(id)) box(id).textContent = sum[k].n.toLocaleString("en-IN"); if(box(id + "v")) box(id + "v").textContent = moneyShort(sum[k].v); });
    if(box("stat8")) box("stat8").textContent = sum.allotment.n.toLocaleString("en-IN");
    if(box("stat8v")) box("stat8v").textContent = moneyShort(sum.allotment.v);
    const totalPieItems = [["stock","Free Stock"],["transit","In Transit"],["arriving","Arriving"],["pending","Pending Order"],["bill","Tally Done"]]
      .filter(([key]) => key !== "arriving" || sum[key].n > 0)
      .map(([key,label]) => ({label,count:sum[key].n,value:sum[key].v}));
    if(showAllotment) totalPieItems.push({label:"Allotment",count:sum.allotment.n,value:sum.allotment.v});
    const totalPie = totalStockPieHtml(totalPieItems);
    if(box("totalStockPie")) box("totalStockPie").innerHTML = totalPie.svg;
    if(box("totalStockLegend")) box("totalStockLegend").innerHTML = totalPie.legend;
    const bindDim = el => el?.querySelectorAll("[data-dim]").forEach(b => b.addEventListener("click", () => openDimModal(b.dataset.dim, b.dataset.key, b.dataset.stage)));
    const draw = (id, headers, groups, mapper, footer) => { const el = box(id); if(!el) return;
      el.innerHTML = groups.length ? table(headers, groups.map(mapper), footer(groups)) : emptyState("No records found."); bindDim(el); };
    const tot = (gs, set, k) => gs.reduce((t, g) => t + g[set][k], 0);

    // 6. Finance wise stock: counts and values for Free Stock, In Transit and Tally Done
    const fin = stageGroup(all, DIMS.finance.of).filter(g => g.n.stock + g.n.transit + g.n.bill).sort((a,b) => (b.n.stock + b.n.transit + b.n.bill) - (a.n.stock + a.n.transit + a.n.bill));
    const financeStockTransitValue = g => g.v.stock + g.v.transit;
    const financeTotalValue = g => g.v.stock + g.v.transit + g.v.bill;
    const financeStockTransitCount = g => g.n.stock + g.n.transit;
    const financeTotalCount = g => g.n.stock + g.n.transit + g.n.bill;
    draw("financeDash", ["Financier","Free\nStock","Stock\nValue","In\nTransit","Transit\nValue","Free Stock\n+ Transit","Free Stock\n+ Transit Value","Tally\nDone","Tally\nValue","Total\nCount","Total\nValue"], fin,
      g => [g.key,
        dimNum(g.n.stock,"finance",g.key,"stock"),
        moneyShort(g.v.stock),
        dimNum(g.n.transit,"finance",g.key,"transit"),
        moneyShort(g.v.transit),
        Number(financeStockTransitCount(g)).toLocaleString("en-IN"),
        moneyShort(financeStockTransitValue(g)),
        dimNum(g.n.bill,"finance",g.key,"bill"),
        moneyShort(g.v.bill),
        dimNum(financeTotalCount(g),"finance",g.key,"stock-transit-bill"),
        moneyShort(financeTotalValue(g))],
      gs => [B("Grand Total"),
        N(tot(gs,"n","stock")),
        MS(tot(gs,"v","stock")),
        N(tot(gs,"n","transit")),
        MS(tot(gs,"v","transit")),
        N(gs.reduce((t,g) => t + financeStockTransitCount(g), 0)),
        MS(gs.reduce((t,g) => t + financeStockTransitValue(g), 0)),
        N(tot(gs,"n","bill")),
        MS(tot(gs,"v","bill")),
        N(gs.reduce((t,g) => t + financeTotalCount(g), 0)),
        MS(gs.reduce((t,g) => t + financeTotalValue(g), 0))]);
    // 7. Dealer code wise: available, in transit, bill / not delivered (count + short value)
    const dealerPriority = ["W2203","W2230","W2A08","W2281","W2283"], dealerRank = new Map(dealerPriority.map((name,i) => [name,i]));
    const dea = stageGroup(all, DIMS.dealer.of).filter(g => g.n.stock + g.n.transit + g.n.bill).sort((a,b) => {
      const ai = dealerRank.get(a.key), bi = dealerRank.get(b.key);
      if(ai !== undefined || bi !== undefined) return (ai ?? Infinity) - (bi ?? Infinity);
      return b.n.stock - a.n.stock || b.n.transit - a.n.transit;
    });
    draw("dealerDash", ["Dealer","Free Stock","Free Stock Value","Tally Done","Tally Done Value","In Transit","In Transit Value","Total Count","Grand Total Value"], dea,
      g => [g.key, dimNum(g.n.stock,"dealer",g.key,"stock"), moneyShort(g.v.stock), dimNum(g.n.bill,"dealer",g.key,"bill"), moneyShort(g.v.bill), dimNum(g.n.transit,"dealer",g.key,"transit"), moneyShort(g.v.transit), dimNum(g.n.stock + g.n.transit + g.n.bill,"dealer",g.key,"stock-transit-bill"), moneyShort(g.v.stock + g.v.transit + g.v.bill)],
      gs => [B("Total"), N(tot(gs,"n","stock")), MS(tot(gs,"v","stock")), N(tot(gs,"n","bill")), MS(tot(gs,"v","bill")), N(tot(gs,"n","transit")), MS(tot(gs,"v","transit")), N(gs.reduce((t,g) => t + g.n.stock + g.n.transit + g.n.bill, 0)), MS(gs.reduce((t,g) => t + g.v.stock + g.v.transit + g.v.bill, 0))]);
    // 9. Location status uses the same current-position data as the summary cards.
    {
      const locationFilters = dashboardFilters(), assignedLocations = dashboardAssignedLocations();
      const selectedLocationNames = locationFilters.locations.map(canonicalLocationName);
      const isTransitLocation = name => String(name || "").trim().toLowerCase() === "in transit";
      const locationAll = all;
      const loc = locationRows(locationAll, gate.data || [])
        .filter(g => !isTransitLocation(g.location_name))
        .sort((a,b) => compareLocationStockNames(a.location_name,b.location_name));
      const locationsByName = new Map(loc.map(g => [g.location_name,g]));
      const allLocationNames = (selectedLocationNames.length
        ? selectedLocationNames
        : [...new Set([...(assignedLocations === null ? (state.locations || []).map(l => l.location_name) : assignedLocations), ...loc.map(g => g.location_name)].filter(Boolean))])
        .filter(name => !isTransitLocation(name))
        .sort(compareLocationStockNames);
      const allLocations = allLocationNames.map(locationName => locationsByName.get(locationName) || {
        location_name:locationName, stock_count:0, stock_value:0, in_transit_count:0, in_transit_value:0, arriving_count:0, arriving_value:0, bill_count:0, bill_value:0,
        total_count:0, total_value:0
      }).filter(location => !isTransitLocation(location.location_name));
      const showArriving = allLocations.some(location => Number(location.arriving_count) > 0);
      const locationHeaders = ["Current Location","Free Stock","Free Stock Value",
        ...(showArriving ? ["Arriving","Arriving Value"] : []),
        "Tally Done","Tally Done Value","Total Count","Total Value"];
      const locationCells = g => [g.location_name,
        dimNum(g.stock_count,"location",g.location_name,"stock"), moneyShort(g.stock_value),
        ...(showArriving ? [dimNum(g.arriving_count,"location",g.location_name,"arriving"), moneyShort(g.arriving_value)] : []),
        dimNum(g.bill_count,"location",g.location_name,"bill"), moneyShort(g.bill_value),
        dimNum(g.stock_count + g.bill_count,"location",g.location_name,"stock-bill"), moneyShort(g.stock_value + g.bill_value)];
      const locationFooter = gs => [B("Total"),
        N(gs.reduce((t,g) => t + g.stock_count, 0)), MS(gs.reduce((t,g) => t + g.stock_value, 0)),
        ...(showArriving ? [N(gs.reduce((t,g) => t + g.arriving_count, 0)), MS(gs.reduce((t,g) => t + g.arriving_value, 0))] : []),
        N(gs.reduce((t,g) => t + g.bill_count, 0)), MS(gs.reduce((t,g) => t + g.bill_value, 0)),
        N(gs.reduce((t,g) => t + g.stock_count + g.bill_count, 0)),
        MS(gs.reduce((t,g) => t + g.stock_value + g.bill_value, 0))];
      if(box("locationChart")?.previousElementSibling?.querySelector("h3"))
        box("locationChart").previousElementSibling.querySelector("h3").textContent =
          `Location-wise Vehicle Status (${dashboardLocationFilterLabel(selectedLocationNames)})`;
      draw("locationTable", locationHeaders, loc, locationCells, locationFooter);
      if(box("locationChart")){
        box("locationChart").innerHTML = allLocations.length
          ? table(locationHeaders,
            allLocations.map(g => [raw(`<button type="button" class="link-num dashboard-location-filter" data-dashboard-location="${esc(g.key)}" aria-label="Show dashboard for ${esc(g.key)}">${esc(g.key)}</button>`), ...locationCells(g).slice(1)]),
            [B("Grand Total"), ...locationFooter(allLocations).slice(1)])
          : emptyState("No location stock found.");
        box("locationChart").querySelectorAll("[data-dashboard-location]").forEach(button => button.addEventListener("click", () => {
          setDashboardLocationFilter(button.dataset.dashboardLocation);
        }));
        bindDim(box("locationChart"));
      }
    }

    const deliveryFilters = {...dashboardFilters(),from:"",to:""};
    const deliveryRows = filterDashboardVehicles(allRes.data,locationMovements,deliveryFilters)
      .filter(vehicle => vStage(vehicle) === "delivered");
    const deliveryMonths = deliveryMonthOptions(deliveryRows);
    if(dashboardDeliveryMonth && !deliveryMonths.includes(dashboardDeliveryMonth)) dashboardDeliveryMonth = "";
    const deliveredByLocationGroups = deliveredByLocation(deliveryRows,dashboardDeliveryMonth);
    const deliveredCount = deliveredByLocationGroups.reduce((total,group) => total + group.count, 0);
    renderDashboardDeliveryCharts(deliveryRows,deliveredByLocationGroups,deliveryMonths);
    if(box("deliveredLocationTotal")) box("deliveredLocationTotal").innerHTML = deliveredByLocationGroups.length
      ? `<b>Grand Total</b><b>${deliveredCount.toLocaleString("en-IN")} vehicles</b>` : "";
    const locationScope = dashboardAssignedLocations();
    if(box("deliveredLocationTitle")) box("deliveredLocationTitle").textContent =
      `Location-wise Delivery (${locationScope === null ? "All Locations" : locationScope.length > 1 ? "Assigned Locations" : locationScope[0] || "Assigned Location"})`;
    // Ageing = Free Stock only (In Transit, Tally Done, Pending Order and Delivered are not aged)
    const ageRows = ageInfo(all), names = ageBucketNames(), buckets = [...names, ...(ageRows.some(a => a.b === AGE_NODATE) ? [AGE_NODATE] : [])];
    const nf = x => Number(x).toLocaleString("en-IN");
    const ageTotalValue = ageRows.reduce((t, a) => t + vAmt(a.v), 0);
    if(box("ageNote")) box("ageNote").textContent = `Ageing is calculated on Free Stock only: ${nf(ageRows.length)} vehicles.`;
    if(box("ageDash")){
      const cards = [...buckets.map(bk => {
        const l = ageRows.filter(a => a.b === bk);
        return {label: bk, bucket: bk, count: l.length, value: l.reduce((t, a) => t + vAmt(a.v), 0)};
      }), {label:"Total Free Stock", bucket:"Total", count: ageRows.length, value: ageTotalValue}];
      box("ageDash").innerHTML = ageRows.length ? cards.map((card, index) => {
        const isTotal = card.bucket === "Total";
        const bucketTone = isTotal ? "age-total-card" : `age-bucket-${index % 4 + 1}`;
        return `<button type="button" class="stat-card stat-card-button age-card ${bucketTone}" data-age-b="${esc(card.bucket)}"><div class="stat-title">${esc(card.label)}</div><div class="stat-value">${card.count.toLocaleString("en-IN")}</div><div class="stat-note">${moneyShort(card.value)}</div></button>`;
      }).join("")
        : emptyState("No free stock yet. Vehicles appear here after Bhilarewadi / Branch IN.");
      box("ageDash").querySelectorAll("[data-age-b]").forEach(b => b.addEventListener("click", () => openAgeModal(null, b.dataset.ageB)));
    }
    // Model wise free stock (Tally Done, Delivered, Pending and In Transit are excluded) with ageing count + value
    const ageBy = {}; ageRows.forEach(a => { const m = modelOf(a.v), o = ((ageBy[m] ??= {})[a.b] ??= {n:0, v:0}); o.n++; o.v += vAmt(a.v); });
    const mod = stageGroup(all, modelOf).filter(g => g.n.stock).sort((a,b) => b.n.stock - a.n.stock);
    if(box("modelStockDash")){
      const modelCount = g => g.n.stock + g.n.transit + g.n.arriving + g.n.pending + g.n.bill;
      const modelValue = g => g.v.stock + g.v.transit + g.v.arriving + g.v.pending + g.v.bill;
      const models = stageGroup(all, modelOf).filter(g => modelCount(g))
        .sort((a,b) => modelCount(b) - modelCount(a));
      const maxModelCount = Math.max(1, ...models.map(modelCount));
      box("modelStockDash").innerHTML = models.length
        ? `<div class="model-chart-scroll"><div class="dashboard-bar-chart dashboard-model-chart" role="list">${models.map(g => `<button type="button" class="dashboard-bar-item" data-model-stock="${esc(g.key)}" title="${esc(g.key)}: ${nf(modelCount(g))} vehicles · ${esc(moneyShort(modelValue(g)))}" aria-label="${esc(g.key)}: ${nf(modelCount(g))} vehicles, ${esc(moneyShort(modelValue(g)))}"><b>${nf(modelCount(g))}</b><span class="dashboard-bar-track"><i style="height:${Math.max(4, modelCount(g) / maxModelCount * 100)}%"></i></span><span class="model-chart-name">${esc(g.key)}</span><small>${esc(moneyShort(modelValue(g)))}</small></button>`).join("")}</div></div><div class="model-chart-total"><b>Grand Total</b><b>${nf(models.reduce((n,g) => n + modelCount(g), 0))} vehicles</b><b>${esc(moneyShort(models.reduce((n,g) => n + modelValue(g), 0)))}</b></div>`
        : emptyState("No model stock found.");
      box("modelStockDash").querySelectorAll("[data-model-stock]").forEach(b => b.addEventListener("click", () => openModelStockModal(b.dataset.modelStock)));
    }
    if(box("modelDash")){
      const bCell = (m, bk) => { const o = ageBy[m]?.[bk]; return `<td class="num"><div class="age-cell">${o ? `<button type="button" class="link-num" data-age-m="${esc(m)}" data-age-b="${esc(bk)}">${nf(o.n)}</button><span>${moneyShort(o.v)}</span>` : `<span>0</span><span>-</span>`}</div></td>`; };
      const bTot = bk => { const l = ageRows.filter(a => a.b === bk); return `<td class="num"><div class="age-cell"><b>${nf(l.length)}</b><b>${moneyShort(l.reduce((t,a) => t + vAmt(a.v), 0))}</b></div></td>`; };
      box("modelDash").innerHTML = mod.length ? `<table class="age-table"><thead><tr><th>Model</th><th>Free Stock</th><th>Stock Value</th>${buckets.map(b => `<th class="grp">${esc(b)}<span class="age-head-sub">Qty / Value</span></th>`).join("")}</tr></thead>
        <tbody>${mod.map(g => `<tr><td>${esc(g.key)}</td><td class="num">${cell(dimNum(g.n.stock,"model",g.key,"stock"))}</td><td class="num">${moneyShort(g.v.stock)}</td>${buckets.map(bk => bCell(g.key, bk)).join("")}</tr>`).join("")}</tbody>
        <tfoot><tr><td><b>Total</b></td><td class="num"><b>${nf(tot(mod,"n","stock"))}</b></td><td class="num"><b>${moneyShort(tot(mod,"v","stock"))}</b></td>${buckets.map(bTot).join("")}</tr></tfoot></table>` : emptyState("No free stock yet.");
      bindDim(box("modelDash"));
      box("modelDash").querySelectorAll("[data-age-m]").forEach(b => b.addEventListener("click", () => openAgeModal(b.dataset.ageM, b.dataset.ageB)));
    }
  }
  const rows = Math.max(1, parseInt(state.settings?.sys?.dashboard_recent_rows, 10) || 8);
  const f = dashboardFilters(), selectedLocations = dashboardFilterLocations(f), allMovements = gate.data || [], movements = recentGateMovementRows(allMovements).filter(r => {
    const day = String(r.movement_time || "").slice(0,10);
    const locations = [r.from_location, r.to_location];
    return (!f.from || day >= f.from) && (!f.to || day <= f.to) &&
      (!selectedLocations.length || locations.some(location => selectedLocations.includes(canonicalLocationName(location).trim().toLowerCase())));
  });
  DASHBOARD_ARRIVALS.rows = arrivalsRes.error ? null : arrivalsRes.data || [];
  DASHBOARD_ARRIVALS.error = arrivalsRes.error || null;
  const arriving = dashboardArrivalsForFilters(DASHBOARD_ARRIVALS.rows || [],f);
  const arrivingValue = arriving.reduce((sum, r) => sum + Number(r.stock_value || 0), 0);
  if(arrivalsRes.error){
    if(box("stat7")) box("stat7").textContent = "—";
    if(box("stat7v")) box("stat7v").textContent = "—";
    if(box("arrivingTable")) box("arrivingTable").innerHTML = emptyState("Could not load: " + (arrivalsRes.error.message || arrivalsRes.error));
  } else {
    if(box("stat7")) box("stat7").textContent = arriving.length.toLocaleString("en-IN");
    if(box("stat7v")) box("stat7v").textContent = moneyShort(arrivingValue);
    if(box("arrivingTable")) box("arrivingTable").innerHTML = arriving.length
    ? table(REPORTS["arriving-report"].cols.map(c => c.h), [...arriving].sort((a,b) => (Date.parse(b.movement_time || "") || 0) - (Date.parse(a.movement_time || "") || 0)).slice(0,10).map(r => [fmtDT(r.movement_time), r.vin || "-", r.model || "-", movementTypeBadge(r.movement_type), r.movement_route, statusBadge(r.vehicle_status || "-"), statusBadge(r.movement_status)]))
    : emptyState("No vehicles are awaiting arrival.");
  }
  if(box("gateTable")) box("gateTable").innerHTML = gate.error ? emptyState("Could not load: " + (gate.error.message || gate.error)) :
    table(["Movement Date","VIN No.","Model","Type","Movement Location","Route","Status"], movements.slice(0, rows).map(r => [
      fmtD(r.receipt_dt || r.movement_time), r.vin || "-", r.model || "-", movementTypeBadge(r.movement_type),
      r.location_name || r.to_location || r.from_location || "-", gateMovementRoute(r), statusBadge(r.vehicle_status || r.status || "-")
    ]));
}

/* ------------------------------------------- Dashboard: click-through windows + ageing */
const AGE_NODATE = "No date";
function ageInfo(all){      // Free Stock only (In Transit, Tally Done, Delivered and Pending are not ageing stock)
  return all.filter(v => vStage(v) === "stock").map(v => {
    const d = daysSince(v.purchase_date ?? v.hmi_invoice_date); return {v, d, b:d === null ? AGE_NODATE : agingBucket(d)}; });
}
const vRow = v => ({...v, location_name:displayVehicleLocation(v), aging_days:daysSince(v.purchase_date ?? v.hmi_invoice_date), delivery_no_c:v.delivery_no || v.grn_no});
const DASH_PURCHASE_KEYS = ["main_dealer","dealer_code","hmi_invoice_date","hmi_invoice_no","excise_invoice_no","order_date","order_no","model","variant","color","vin","fsc","variant_code","engine_no","finance_company","departure_date","lot_number","transporter_name","transporter_vehicle_no","basic_price","freight_insurance","total_invoice_value","igst_pct","igst","cgst_pct","cgst","sgst_pct","sgst","comp_cess_pct","comp_cess","tcs_pct","tcs_value","hmi_invoice_amount","hsn_code","emission_type","quantity","grn_no","grn_date","sale_tax","fob_key"];
const DASH_PURCHASE_COLS = DASH_PURCHASE_KEYS.map(k => col(FIELD_HEADING[k],k,FIELD_TYPE[k]));
REPORTS["transit-report"].cols = DASH_PURCHASE_COLS;
const DASH_TRANSIT_PURCHASE_COLS = DASH_PURCHASE_COLS;
const DASH_ALLOTMENT_COLS = [col("Allotment Customer Name","allotment_customer_name"),col("Allotment Date","allotment_date","date"),...DASH_PURCHASE_COLS,col("Status","status"),col("Location","location_name")];
const DASH_LOCATION_TALLY_COLS = [col("Current Location","current_location"),col("VIN No.","vin"),col("Model","model"),col("Tally Customer Name","tally_customer_name"),col("Tally Invoice No","bill_no"),col("Tally Done Value","stock_value","money")];
REPORTS["allotment-report"] = {title:"Allotment Report", source:"allotment_report", sort:["allotment_date","desc"], cols:DASH_ALLOTMENT_COLS};
const VEHICLE_STOCK_COLS = [...DASH_PURCHASE_COLS, col("Status","status"), col("Location","location_name"), col("Order Status","order_status"), col("Stock Value","stock_value","money")];
const DASH_SALES_COLS = [col("Tally Invoice Date","bill_date","date"),col("VIN No.","vin"),col("Engine No","engine_no"),col("Tally Customer Name","tally_customer_name"),col("Tally Invoice No","bill_no"),col("Tally Location","sales_location"),col("Model","model"),col("Variant","variant"),col("Color","color"),col("Total Invoice value","total_invoice_value","money")];
const DASH_DELIVERY_KEYS = ["main_dealer","dealer_code","excise_invoice_no","hmi_invoice_no","order_date","order_no","hmi_invoice_date","hmi_invoice_amount","bhilarwadi_in_date","model","variant","color","vin","basic_price","freight_insurance","total_invoice_value","gst","comp_cess","engine_no","finance_company","delivery_date","delivery_location","bill_date","bill_no","tally_customer_name"];
const DASH_DELIVERY_LABELS = {bhilarwadi_in_date:"Bhilarewadi Vehicle IN Date",gst:"GST (IGST + CGST + SGST)",delivery_location:"Delivery Location"};
const DASH_DELIVERY_COLS = DASH_DELIVERY_KEYS.map(key => col(
  DASH_DELIVERY_LABELS[key] || FIELD_HEADING[key],
  key === "delivery_location" ? "dloc" : key,
  FIELD_TYPE[key] || (key === "bhilarwadi_in_date" ? "date" : key === "gst" ? "money" : "")
));
REPORTS["delivery-report"] = {editable:true, title:"Delivery Report", source:"delivery_report", sort:["delivery_date","desc"], cols:DASH_DELIVERY_COLS};
const DASH_TOTAL_COLS = [...DASH_PURCHASE_COLS, ...DASH_SALES_COLS.filter(c => !DASH_PURCHASE_KEYS.includes(c.k))];
REPORTS["stock-report"] = {
  title:"Stock Report",
  source:"vehicle_stock_report",
  dateFilter:true,
  locationFilter:true,
  sort:["order_date","desc"],
  cols:[
    col("Main Dealer","main_dealer"), col("Dealer","dealer_code"), col("Excise Invoice No","excise_invoice_no"),
    col("HMI Invoice No","hmi_invoice_no"), col("Order Date","order_date","date"), col("Order No","order_no"),
    col("HMIL Invoice Date","hmi_invoice_date","date"), col("HMIL Invoice Amount","hmi_invoice_amount","money"),
    col("Bhilarewadi Vehicle IN Date","bhilarwadi_in_date","date"), col("Main Model","main_model"), col("Model","model"),
    col("Variant","variant"), col("Color","color"), col("VIN No.","vin"), col("Basic Price","basic_price","money"),
    col("Freight + Insurance","freight_insurance","money"), col("Total Invoice value","total_invoice_value","money"),
    col("IGST","igst","money"), col("CGST","cgst","money"), col("SGST","sgst","money"),
    col("Comp Cess","comp_cess","money"), col("Engine No","engine_no"), col("Financier Name","finance_company"),
    col("Vehicle Status","stock_status"), col("Current Location","current_location"),
    col("Order Status","order_status"),
    col("QUTY","quantity","num"), col("Tally Invoice Date","bill_date","date"),
    col("Tally Invoice No","bill_no"), col("Tally Customer Name","tally_customer_name"),
    col("Tally Invoice value","tally_invoice_value","money")
  ]
};
const hasSalesReportData = v => !!(v.sales_imported_at || v.bill_date || v.bill_no || v.sales_location);
async function addDeliveryReportFields(rows){
  await getLocations();
  const [deliveries, receiptDates] = await Promise.all([
    fetchAll(() => state.db.from("deliveries").select("*").order("created_at",{ascending:false}), {max:50000}),
    importFetchBhilarewadiInDates(rows)
  ]);
  const deliveryByVehicle = new Map();
  deliveries.forEach(d => {
    const id = String(d.vehicle_id);
    if(!deliveryByVehicle.has(id)) deliveryByVehicle.set(id,d);
  });
  return rows.map(v => {
    const d = deliveryByVehicle.get(String(v.id)) || {};
    const deliveryData = Object.fromEntries(Object.entries(d).filter(([,value]) => value !== null && value !== undefined && value !== ""));
    return {...v,...deliveryData,id:v.id,delivery_record_id:d.id || null,delivery_date:d.delivery_date || v.delivery_date || "",tally_customer_name:v.tally_customer_name || "",bhilarwadi_in_date:importBhilarewadiInDate(receiptDates,v),gst:purchaseGstTotal(v),
      dloc:canonicalLocationName(d.delivery_location || v.delivery_location || "")};
  });
}
function dashboardModalCols(kind, rows, dimension = ""){
  if(kind === "allotment") return DASH_ALLOTMENT_COLS;
  if(kind === "pending") return DASH_ORDER_COLS;
  if(kind === "bill" && dimension === "location") return DASH_LOCATION_TALLY_COLS;
  if(kind === "bill") return DASH_SALES_COLS;
  if(kind === "delivered") return DASH_DELIVERY_COLS;
  const hasSales = rows.some(hasSalesReportData);
  if(["total","order-stock","stock-bill","all"].includes(kind) && hasSales) return DASH_TOTAL_COLS;
  return DASH_PURCHASE_COLS;
}
function currentStatusColumns(rows, selectedStatus){
  const stages = selectedStatus ? [vStage({status:selectedStatus})] : [...new Set(rows.map(vStage))];
  const groups = [];
  stages.forEach(stage => {
    const stageRows = rows.filter(v => vStage(v) === stage);
    if(["pending","cancelled"].includes(stage)) groups.push(DASH_ORDER_COLS);
    else if(["stock","transit","arriving"].includes(stage)) groups.push(DASH_PURCHASE_COLS);
    else if(stage === "bill") groups.push(DASH_SALES_COLS);
    else if(stage === "delivered"){
      const withSales = stageRows.some(hasSalesReportData), withoutSales = stageRows.some(v => !hasSalesReportData(v));
      if(withSales) groups.push(DASH_SALES_COLS);
      if(withoutSales || !withSales) groups.push(DASH_PURCHASE_COLS);
    }
  });
  const columns = [...new Map(groups.flat().map(c => [c.k,c])).values()];
  return [col("Status","status"), col("Location","location_name"), ...columns.filter(c => !["status","location_name"].includes(c.k))];
}
const DASH_KIND = {
  total:{title:"Total Order Stock — Free Stock + Pending Order + In Transit + Tally Done + Allotment (when enabled)", f:v => isAllotmentVehicle(v) ? sysBool("dashboard_show_allotment") : !["delivered","cancelled"].includes(vStage(v))},
  stock:{title:"Free Stock", f:v => vStage(v) === "stock" && !isAllotmentVehicle(v)},
  transit:{title:"In Transit", f:v => vStage(v) === "transit"},
  pending:{title:"Pending Order", f:v => vStage(v) === "pending"},
  bill:{title:"Tally Done", f:v => vStage(v) === "bill"},
  allotment:{title:"Allotment", f:isAllotmentVehicle},
  delivered:{title:"Delivered", f:v => vStage(v) === "delivered"}
};
async function openStatModal(kind){
  const def = DASH_KIND[kind]; if(!def && kind !== "arriving") return;
  if(!state.db){ toast("Connect MySQL first.","error"); return; }
  try {
    if(kind === "arriving"){
      const f = dashboardFilters();
      if(DASHBOARD_ARRIVALS.error) throw DASHBOARD_ARRIVALS.error;
      if(!DASHBOARD_ARRIVALS.rows) throw new Error("Arriving vehicles are not loaded yet. Refresh the dashboard and try again.");
      const rows = dashboardArrivalsForFilters(DASHBOARD_ARRIVALS.rows,f).map(({id, ...row}) => row);
      openVehicleModal("Arriving Vehicles — OUT, awaiting IN", rows,
        [col("OUT Date","movement_time","datetime"),col("VIN No.","vin"),col("Model","model"),col("Type","movement_type"),col("Route","movement_route"),col("Stock Status","vehicle_status"),col("Vehicle Movement Status","movement_status"),col("Value","stock_value","money")],
        "arriving", [], () => openStatModal("arriving"));
      return;
    }
    const all = await allVehicles(); await getLocations();
    const movements = latestGateMovementByVehicle(await gateRowsFallback(all));
    let rows = filterDashboardVehicles(all,movements).filter(def.f)
      .map(v => ({...vRow(v),location_name:dashboardVehicleLocation(v,movements)}));
    if(kind === "delivered") rows = await addDeliveryReportFields(rows);
    // Total Order Stock window: stage-wise breakdown so the totals reconcile (order → delivery)
    const chipStages = STAGES.filter(([k]) => k !== "delivered");
    chipStages.push(["arriving","Arriving"]);
    if(sysBool("dashboard_show_allotment")) chipStages.push(["allotment","Allotment"]);
    const chips = kind === "total" ? chipStages.map(([k,label]) => {
      const l = rows.filter(r => k === "allotment" ? isAllotmentVehicle(r) : vStage(r) === k);
      return `<span class="dm-chip dm-stage">${label}: <b>${l.length.toLocaleString("en-IN")}</b> · ${moneyShort(l.reduce((t,r) => t + vAmt(r), 0))}</span>`;
    }) : [];
    openVehicleModal(def.title, rows, dashboardModalCols(kind,rows), kind, chips, () => openStatModal(kind));
  } catch(err){ toast("Could not load: " + (err.message || err), "error"); }
}
async function openModelStockModal(model){
  try {
    const all = await allVehicles(); await getLocations();
    const movements = latestGateMovementByVehicle(await gateRowsFallback(all));
    const rows = filterDashboardVehicles(all,movements)
      .filter(v => modelIdentity(v.model) === modelIdentity(model) && !["delivered","cancelled"].includes(vStage(v)))
      .map(v => ({...vRow(v),location_name:dashboardVehicleLocation(v,movements)}));
    openVehicleModal(`Model: ${model} — Stock`, rows, DASH_PURCHASE_COLS, "model-stock", [], () => openModelStockModal(model));
  } catch(err){ toast("Could not load: " + (err.message || err), "error"); }
}
const STAGE_TITLE = {stock:"Free Stock", transit:"In Transit", arriving:"Arriving", bill:"Tally Done", "stock-bill":"Free Stock + Tally Done", "stock-transit-bill":"Free Stock + In Transit + Tally Done", "order-stock":"Total Order Stock", delivered:"Delivered", pending:"Pending Order", all:"All vehicles"};
async function openDimModal(dim, key, stage){          // click on a count in a dashboard table / pie
  const d = DIMS[dim]; if(!d) return;
  try {
    const all = await allVehicles(); await getLocations();
    const movementsByVehicle = latestGateMovementByVehicle(await gateRowsFallback(all));
    const rows = all.filter(v => {
      const countState = dim === "location" ? locationStockCountState(v, movementsByVehicle) : null;
      const vehicleStage = isAllotmentVehicle(v) ? "allotment" : countState?.stage || locationStockStage(v, movementsByVehicle);
      const vehicleLocation = dim === "location" ? countState.location : d.of(v);
      const scopeLocation = dashboardVehicleScopeLocation(v,movementsByVehicle);
      const assignedLocations = dashboardAssignedLocations();
      const bucketLocation = dim === "location" && ["transit","arriving","pending","allotment"].includes(vehicleStage) ? scopeLocation : vehicleLocation;
      const matchesDimension = dim === "model" ? modelIdentity(vehicleLocation) === modelIdentity(key) : bucketLocation === key;
      let stageMatches;
      if(stage === "all") stageMatches = true;
      else if(stage === "order-stock") stageMatches = ["stock","transit","arriving","pending","bill"].includes(vehicleStage) ||
        (vehicleStage === "allotment" && sysBool("dashboard_show_allotment"));
      else if(stage === "stock-bill") stageMatches = ["stock","bill"].includes(vehicleStage);
      else if(stage === "stock-transit-bill") stageMatches = ["stock","transit","bill"].includes(vehicleStage);
      else stageMatches = vehicleStage === stage;
      return matchesDimension && (assignedLocations === null || assignedLocations.includes(bucketLocation)) && stageMatches;
    }).map(v => {
      const countState = dim === "location" ? locationStockCountState(v, movementsByVehicle) : null;
      const current = withCurrentGateStatus(v,movementsByVehicle);
      const countedAtPreviousLocation = !!countState && countState.stage !== locationStockStage(v,movementsByVehicle);
      const status = countedAtPreviousLocation && countState.stage === "stock" ? "In Stock"
        : countedAtPreviousLocation && countState.stage === "bill" ? "Tally Done"
        : current.status;
      const row = {...vRow(dim === "location" && key === "Arriving" ? {...current,status:"Arriving"} : {...current,status}),
        ...(dim === "location" ? {location_name:countedAtPreviousLocation ? countState.location : dashboardVehicleLocation(v,movementsByVehicle)} : {})};
      return dim === "location" && stage === "bill"
        ? {...row,current_location:countState.location,stock_value:vAmt(v)}
        : row;
    });
    const stageTitle = dim === "location" && key === "Arriving" && stage === "transit" ? "Arriving" : STAGE_TITLE[stage] || stage;
    const rowCountTitle = dim === "location" && stage === "bill" ? ` (${rows.length.toLocaleString("en-IN")} VINs)` : "";
    openVehicleModal(`${d.label}: ${key} — ${stageTitle}${rowCountTitle}`, rows, dashboardModalCols(stage,rows,dim), "dashboard-" + dim, [], () => openDimModal(dim, key, stage));
  } catch(err){ toast("Could not load: " + (err.message || err), "error"); }
}
async function openAgeModal(model, bucket){
  try {
    const all = await allVehicles(); await getLocations();
    const ageRows = ageInfo(all);
    const rows = (bucket === "Total"
      ? ageRows.filter(model === null ? () => true : a => (a.v.model || "Not Available") === model)
      : ageRows.filter(a => a.b === bucket && (model === null || (a.v.model || "Not Available") === model))).map(a => vRow(a.v));
    openVehicleModal(`${model === null ? "All models" : model} — Ageing ${bucket}`, rows, DASH_PURCHASE_COLS, "ageing", [], () => openAgeModal(model, bucket));
  } catch(err){ toast("Could not load: " + (err.message || err), "error"); }
}
// Window with a filterable, paged vehicle list, summary totals, a Total row and Excel export.
function openVehicleModal(title, rows, cols, fileKey, chips = [], reopen = null){
  const sums = cols.filter(c => c.t === "money"), canEdit = state.isAdmin && rows.some(r => r.id);
  const stageFilter = fileKey === "total" ? `<label>Status<select id="dmStageFilter"><option value="">All statuses</option><option value="stock">Free Stock</option><option value="transit">In Transit</option><option value="arriving">Arriving</option><option value="pending">Pending Order</option><option value="bill">Tally Done</option></select></label>` : "";
  openModal(`<div class="modal-bg" id="dmBg"><div class="modal wide" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="panel-head"><h3>${esc(title)}</h3><div class="report-tools">${filterBtn("dmFilterBox")}<button class="secondary-btn" type="button" id="dmExport">⤓ Export</button><button class="icon-btn" type="button" id="modalClose" aria-label="Close">×</button></div></div>
    ${filterPanel("dmFilterBox", `<div class="filter-grid">${stageFilter}<label>Search rows<input id="dmFilter" type="search" placeholder="VIN, model, order no…" aria-label="Filter rows"></label></div>`)}
    <div id="dmSummary" class="dm-summary"></div><div id="dmTable" class="table-wrap"></div></div></div>`);
  const shown = () => { const q = ($("dmFilter").value || "").trim().toLowerCase(), stage = $("dmStageFilter")?.value || "";
    return rows.filter(r => (!stage || vStage(r) === stage) && (!q || cols.some(c => String(fmtCell(c.t === "days" ? "num" : c.t, r[c.k]) ?? "").toLowerCase().includes(q)))); };
  const draw = () => {
    const list = shown(), tot = c => list.reduce((t, r) => t + Number(r[c.k] || 0), 0), totalValue = list.reduce((t, r) => t + Number(vValue(r) || 0), 0);
    $("dmSummary").innerHTML = `<span class="dm-chip"><b>${list.length.toLocaleString("en-IN")}</b> vehicles</span><span class="dm-chip">Total Value: <b>${money(totalValue)}</b></span>` + (list.length === rows.length ? chips.join("") : "");
    const footer = list.length ? cols.map((c,i) => i === 0 ? raw(`<b>Total (${list.length.toLocaleString("en-IN")})</b>`) : c.t === "money" ? raw(`<b>${money(tot(c))}</b>`) : "") : null;
    mountPaged($("dmTable"), {headers:[...cols.map(c => c.h), ...(canEdit ? [""] : [])], footer: footer && canEdit ? [...footer, ""] : footer,
      rows:list.map((r,index) => [...cols.map(c => fileKey === "arriving" && c.k === "vin"
        ? raw(`<button type="button" class="link-btn" data-dmdetails="${index}" aria-label="View details for ${esc(r[c.k] || "vehicle")}">${esc(r[c.k] || "-")}</button>`)
        : c.k === "status" ? statusBadge(r[c.k]) : fmtCell(c.t === "days" ? "num" : c.t, r[c.k])),
        ...(canEdit ? [raw(`<button type="button" class="table-icon-btn" data-dmedit="${esc(r.id)}" title="Edit">✎ Edit</button>`)] : [])]),
      onDraw:el => {
        el.querySelectorAll("[data-dmedit]").forEach(b => b.addEventListener("click", () => { shut(); editVehicleById(b.dataset.dmedit, () => { if(reopen) reopen(); if(state.page === "dashboard") renderDashboard(); }, reopen); }));
        el.querySelectorAll("[data-dmdetails]").forEach(b => b.addEventListener("click", () => {
          const vehicle = list[Number(b.dataset.dmdetails)];
          if(vehicle){ shut(); void openVehicleDetails(vehicle); }
        }));
      }});
  };
  const shut = () => { closeModal(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if(e.key === "Escape") shut(); };
  document.addEventListener("keydown", onKey);
  $("modalClose").onclick = shut; $("dmBg").addEventListener("mousedown", e => { if(e.target.id === "dmBg") shut(); });
  $("dmFilter").addEventListener("input", draw);
  $("dmStageFilter")?.addEventListener("change", draw);
  $("dmExport").onclick = () => { const l = shown(); if(!l.length){ toast("Nothing to export.","error"); return; }
    const exportCols = hasPerm("value.view") ? cols : cols.filter(c => c.t !== "money");
    exportSheet("dashboard-" + fileKey, exportCols.map(c => c.h), l.map(r => exportCols.map(c => (c.t === "money" || c.t === "num" || c.t === "days") ? Number(r[c.k] || 0) : (r[c.k] ?? "")))); };
  draw();
}

/* --------------------------------------------------------------- Vehicles */
const VEH = {page:0, size:50, total:0, q:"", status:"", view:"TOTAL", pageType:"vehicles", rows:[], filteredRows:[]};
const VEHICLE_VIEWS = {
  TOTAL:{label:"Total Order Stock", cols:DASH_TOTAL_COLS, test:v => isAllotmentVehicle(v) ? sysBool("dashboard_show_allotment") : !["delivered","cancelled"].includes(vStage(v))},
  ALLOTMENT:{label:"Allotment", cols:DASH_TOTAL_COLS, test:v => isAllotmentVehicle(v)},
  FREE:{label:"Free Stock", cols:DASH_PURCHASE_COLS, test:v => vStage(v) === "stock" && !isAllotmentVehicle(v)},
  PENDING:{label:"Pending Order", cols:DASH_ORDER_COLS, test:v => vStage(v) === "pending", countTest:v => vStage(v) === "pending"},
  TRANSIT:{label:"In Transit", cols:DASH_TRANSIT_PURCHASE_COLS, test:v => vStage(v) === "transit"},
  TALLY:{label:"Tally Done", cols:DASH_SALES_COLS, test:v => vStage(v) === "bill"},
  DELIVERY:{label:"Delivery Stock", cols:DASH_DELIVERY_COLS, test:v => vStage(v) === "delivered"},
  ARRIVING:{label:"Arriving", cols:REPORTS["arriving-report"].cols, test:() => false}
};

async function renderVehicles(page){
  VEH.page = 0; VEH.q = ""; VEH.status = ""; VEH.pageType = page; VEH.size = pageSize();
  VEH.view = "TOTAL";
  const useViewDropdown = page === "vehicles", useStatusButtons = page === "status";
  const allotmentOnly = page === "allotment-vehicles";
  $("content").innerHTML = `
  <div class="toolbar">
    <div class="searchbox${["search","vehicles"].includes(page) ? " vehicle-searchbox" : ""}">
      <input id="vehicleSearch" placeholder="Search by VIN, order number, engine number, model or colour" autocomplete="off" aria-label="Search vehicles">
      ${["search","vehicles"].includes(page) ? `<button type="button" id="vehicleScan" class="secondary-btn" title="Scan VIN barcode"><span class="vehicle-scan-icon" aria-hidden="true">📷</span><span>Scan</span></button>` : ""}
      <button type="button" id="vehicleSearchBtn">Search</button>
    </div>
    <div class="toolbar-actions">${useStatusButtons || useViewDropdown || allotmentOnly ? "" : filterBtn("vehFilter")}<button class="secondary-btn" type="button" id="vehicleExport">⤓ Export</button></div>
  </div>
  ${allotmentOnly ? "" : useViewDropdown ? `<div class="vehicle-view-filter"><label for="vehicleViewSelect">STOCK VIEW</label><select id="vehicleViewSelect" aria-label="Filter vehicle stock by view"></select></div>` : useStatusButtons ? `<div class="status-filter-bar" id="vehicleStatusButtons"></div>` : filterPanel("vehFilter", `<div class="filter-grid"><label>Status<select id="vehicleStatus" aria-label="Filter by status"><option value="">All status</option></select></label></div>`)}
  <div class="panel"><div class="table-wrap" id="vehicleResults">${emptyState(page === "search" ? "Enter a VIN No. / model to search." : "Loading vehicles...")}</div><div class="pager" id="vehiclePager"></div></div>
  <div id="modal"></div>`;

  const run = () => { VEH.q = cleanQuery($("vehicleSearch").value); if(!useStatusButtons && !useViewDropdown) VEH.status = $("vehicleStatus").value; VEH.page = 0; queryVehicles(); };
  $("vehicleSearchBtn").addEventListener("click", run);
  $("vehicleSearch").addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); run(); } });
  $("vehicleScan")?.addEventListener("click", () => openScanner(v => {
    $("vehicleSearch").value = v;
    run();
  }));
  $("vehicleStatus")?.addEventListener("change", run);
  $("vehicleExport").addEventListener("click", exportVehicles);
  $("vehicleViewSelect")?.addEventListener("change", event => {
    VEH.view = event.target.value;
    VEH.page = 0;
    queryVehicles();
  });

  if(!state.db) return;
  if(!allotmentOnly && !useViewDropdown) getStatusSummary().then(groups => {
    const statusButtons = $("vehicleStatusButtons");
    if(statusButtons){
      const total = groups.reduce((n,g) => n + g.count, 0);
      statusButtons.innerHTML = `<button type="button" class="tab-btn status-filter-btn active" data-status="">All status (${total.toLocaleString("en-IN")})</button>` + groups.map(g => `<button type="button" class="tab-btn status-filter-btn" data-status="${esc(g.status)}">${esc(statusLabel(g.status))} (${g.count.toLocaleString("en-IN")})</button>`).join("");
      statusButtons.querySelectorAll("[data-status]").forEach(b => b.addEventListener("click", () => {
        VEH.status = b.dataset.status; VEH.page = 0;
        statusButtons.querySelectorAll(".status-filter-btn").forEach(x => x.classList.toggle("active", x === b));
        run();
      }));
    } else $("vehicleStatus")?.insertAdjacentHTML("beforeend", groups.map(g => `<option value="${esc(g.status)}">${esc(statusLabel(g.status))} (${g.count})</option>`).join(""));
  }).catch(() => {});
  if(page !== "search") queryVehicles();
}

async function queryVehicles(){
  const box = $("vehicleResults"); if(!box) return;
  if(!state.db){ box.innerHTML = emptyState("Connect the MySQL backend to load live vehicles."); return; }
  if(VEH.pageType === "vehicles"){
    try {
      const all = await allVehicles();
      const view = VEHICLE_VIEWS[VEH.view], q = VEH.q.toLowerCase();
      const accountLocation = !state.isAdmin && String(state.role || "").trim().toLowerCase() === "accounts" && !state.profile?.all_locations
        ? dashboardAssignedLocation()
        : null;
      const currentGateRows = await dashboardGateRowsFallback(Promise.resolve(all),VEH.view === "ARRIVING");
      const locationMovements = latestGateMovementByVehicle(currentGateRows);
      const currentAll = all.map(vehicle => withCurrentGateStatus(vehicle,locationMovements));
      const scopedAll = accountLocation === null
        ? currentAll
        : currentAll.filter(vehicle => dashboardMatchesVehicle(vehicle, {from:"",to:"",locations:[]}, locationMovements));
      const matchesSearch = v => !q || ["vin","order_no","engine_no","model","color"].some(k => String(v[k] || "").toLowerCase().includes(q));
      let arrivals = null;
      let filtered;
      if(VEH.view === "ARRIVING"){
        arrivals = awaitingArrivalRows(currentGateRows);
        arrivals = arrivals.filter(row => arrivalMatchesAssignedLocation(row));
        const arrivalVehicleById = new Map(all.map(v => [String(v.id),v]));
        const arrivalVehicleByVin = new Map(all.map(v => [String(v.vin || "").toUpperCase(),v]));
        filtered = arrivals.filter(matchesSearch).map(row => {
          const vehicle = arrivalVehicleById.get(String(row.vehicle_id)) || arrivalVehicleByVin.get(String(row.vin || "").toUpperCase());
          return {...vehicle,...row,id:vehicle?.id || null};
        });
      } else {
        filtered = scopedAll.filter(view.test).filter(matchesSearch);
      }
      if(VEH.view === "DELIVERY") filtered = await addDeliveryReportFields(filtered);
      if(VEH.view !== "ARRIVING") filtered.reverse();
      VEH.filteredRows = filtered;
      VEH.total = filtered.length;
      const from = VEH.page * VEH.size;
      VEH.rows = filtered.slice(from,from + VEH.size);
      const views = Object.entries(VEHICLE_VIEWS).filter(([key]) => key !== "ALLOTMENT" || sysBool("dashboard_show_allotment"));
      if(!views.some(([key]) => key === VEH.view)) VEH.view = "TOTAL";
      const options = views.map(([key,tab]) => {
        const count = key === "ARRIVING" ? arrivals?.length : scopedAll.filter(tab.countTest || tab.test).length;
        return `<option value="${key}" ${key === VEH.view ? "selected" : ""}>${tab.label}${count === undefined ? "" : ` (${count.toLocaleString("en-IN")})`}</option>`;
      }).join("");
      $("vehicleViewSelect").innerHTML = options;
      if(!$("vehicleResults")) return;
      const actions = v => v.id ? raw(`<button type="button" class="table-icon-btn" data-vid="${esc(v.id)}">Details</button>` + vehicleStageEntryAction(v) + (state.isAdmin ? `<button type="button" class="table-icon-btn" data-vedit="${esc(v.id)}" title="Edit">✎</button><button type="button" class="table-icon-btn danger" data-vdel="${esc(v.id)}" title="Delete">🗑</button>` : "")) : "";
      const cols = VEH.view === "TRANSIT" ? DASH_TRANSIT_PURCHASE_COLS : view.cols;
      box.innerHTML = table([...cols.map(c => c.h), ""], VEH.rows.map(v => [...cols.map(c => c.k === "location_name" ? dashboardVehicleLocation(v,locationMovements) : fmtCell(c.t, v[c.k])), actions(v)]));
      bindVehicleRowActions(box, queryVehicles);
      renderVehiclePager(from);
    } catch(err){ box.innerHTML = emptyState("Could not load vehicles: " + (err.message || err)); }
    return;
  }
  await getLocations();
  const from = VEH.page * VEH.size;
  let query = state.db.from("vehicles")
    .select("*", {count:"exact"})
    .order("id",{ascending:false}).range(from, from + VEH.size - 1);
  if(VEH.q) query = query.or(["vin","order_no","engine_no","model","color"].map(c => `${c}.ilike.%${VEH.q}%`).join(","));
  if(VEH.pageType === "allotment-vehicles") query = query.ilike("status","%allot%");
  else if(VEH.status) query = query.eq("status", VEH.status);
  const {data, error, count} = await query;
  if(error){ box.innerHTML = emptyState(error.message); return; }
  VEH.rows = data || []; VEH.total = count ?? VEH.rows.length;
  if(!$("vehicleResults")) return;                       // user already moved to another page
  const actions = v => raw(`<button type="button" class="table-icon-btn" data-vid="${esc(v.id)}">Details</button>` + (VEH.pageType === "vehicles" ? vehicleStageEntryAction(v) : "") + (state.isAdmin ? `<button type="button" class="table-icon-btn" data-vedit="${esc(v.id)}" title="Edit">✎</button><button type="button" class="table-icon-btn danger" data-vdel="${esc(v.id)}" title="Delete">🗑</button>` : ""));
  if(VEH.pageType === "status" || (VEH.pageType === "vehicles" && VEH.status && vStage({status:VEH.status}) === "bill")){
    const cols = currentStatusColumns(VEH.rows, VEH.status);
    box.innerHTML = table([...cols.map(c => c.h), ""], VEH.rows.map(v => [...cols.map(c => c.k === "status" ? statusBadge(v.status) : fmtCell(c.t, c.k === "location_name" ? displayVehicleLocation(v) : v[c.k])), actions(v)]));
  } else if(VEH.pageType === "vehicles"){
    box.innerHTML = table([...VEHICLE_STOCK_COLS.map(c => c.h), ""], VEH.rows.map(v => [...VEHICLE_STOCK_COLS.map(c => c.k === "status" ? statusBadge(v.status) : fmtCell(c.t, c.k === "location_name" ? displayVehicleLocation(v) : v[c.k])), actions(v)]));
  } else {
    box.innerHTML = table(["Order No","VIN No.","Engine No","Model","Variant","Color","Dealer","Financier Name","HMI Invoice Date","Status","Location","Order Status","Stock Value",""],
      VEH.rows.map(v => [v.order_no, raw(`<b class="mono">${esc(v.vin)}</b>`), v.engine_no, v.model, v.variant, v.color, v.dealer_code, v.finance_company, fmtD(v.hmi_invoice_date ?? v.purchase_date), statusBadge(v.status), displayVehicleLocation(v), v.order_status, money(v.stock_value), actions(v)]));
  }
  box.querySelectorAll("[data-vid]").forEach(b => b.addEventListener("click", () => showVehicleDetails(b.dataset.vid)));
  const rowOf = id => VEH.rows.find(x => String(x.id) === String(id));
  box.querySelectorAll("[data-vedit]").forEach(b => b.addEventListener("click", () => openVehicleEdit(rowOf(b.dataset.vedit), queryVehicles)));
  box.querySelectorAll("[data-vdel]").forEach(b => b.addEventListener("click", () => deleteVehicles([rowOf(b.dataset.vdel)], queryVehicles)));
  bindVehicleStageEntryActions(box, queryVehicles);
  const pages = Math.max(1, Math.ceil(VEH.total / VEH.size));
  const shownFrom = VEH.total ? from + 1 : 0, shownTo = from + VEH.rows.length;
  $("vehiclePager").innerHTML = `<span>Showing ${shownFrom}–${shownTo} of ${VEH.total.toLocaleString("en-IN")}</span>
    <span><button class="secondary-btn" type="button" id="vehPrev" ${VEH.page === 0 ? "disabled" : ""}>‹ Prev</button>
    <span class="pager-page">Page ${VEH.page + 1} / ${pages}</span>
    <button class="secondary-btn" type="button" id="vehNext" ${VEH.page + 1 >= pages ? "disabled" : ""}>Next ›</button></span>`;
  $("vehPrev").addEventListener("click", () => { VEH.page--; queryVehicles(); });
  $("vehNext").addEventListener("click", () => { VEH.page++; queryVehicles(); });
}

function bindVehicleRowActions(box, reload){
  const rowOf = id => VEH.rows.find(x => String(x.id) === String(id));
  box.querySelectorAll("[data-vid]").forEach(b => b.addEventListener("click", () => showVehicleDetails(b.dataset.vid)));
  box.querySelectorAll("[data-vedit]").forEach(b => b.addEventListener("click", () => openVehicleEdit(rowOf(b.dataset.vedit), reload)));
  box.querySelectorAll("[data-vdel]").forEach(b => b.addEventListener("click", () => deleteVehicles([rowOf(b.dataset.vdel)], reload)));
  bindVehicleStageEntryActions(box, reload);
}
function vehicleStageEntryAction(vehicle){
  if(VEH.view === "DELIVERY" && vStage(vehicle) === "delivered" && hasPerm("delivery.manage"))
    return `<button type="button" class="table-icon-btn" data-vremove-entry="${esc(vehicle.id)}" title="Remove delivery entry">Remove Entry</button>`;
  if(VEH.view === "TALLY" && vStage(vehicle) === "bill" && hasPerm("import.sales"))
    return `<button type="button" class="table-icon-btn" data-vremove-entry="${esc(vehicle.id)}" title="Remove Tally entry">Remove Entry</button>`;
  return "";
}
function bindVehicleStageEntryActions(box, reload){
  const rowOf = id => VEH.rows.find(x => String(x.id) === String(id));
  box.querySelectorAll("[data-vremove-entry]").forEach(button => button.addEventListener("click", async () => {
    const vehicle = rowOf(button.dataset.vremoveEntry);
    if(!vehicle) return;
    if(VEH.view === "DELIVERY"){
      if(!confirm(`Remove the delivery entry for ${vehicle.vin}?\n\nThe vehicle will return to Tally Done. The vehicle record itself is kept.`)) return;
      const result = await deleteDeliveryRecord(vehicle);
      if(result.error) return toast(result.error, "error");
      toast("Delivery entry removed. Vehicle returned to Tally Done.", "success");
      reload();
    } else if(VEH.view === "TALLY"){
      await removeSalesEntries([vehicle], reload);
    }
  }));
}
function renderVehiclePager(from){
  const pages = Math.max(1,Math.ceil(VEH.total / VEH.size));
  const shownFrom = VEH.total ? from + 1 : 0, shownTo = from + VEH.rows.length;
  $("vehiclePager").innerHTML = `<span>Showing ${shownFrom}–${shownTo} of ${VEH.total.toLocaleString("en-IN")}</span>
    <span><button class="secondary-btn" type="button" id="vehPrev" ${VEH.page === 0 ? "disabled" : ""}>‹ Prev</button>
    <span class="pager-page">Page ${VEH.page + 1} / ${pages}</span>
    <button class="secondary-btn" type="button" id="vehNext" ${VEH.page + 1 >= pages ? "disabled" : ""}>Next ›</button></span>`;
  $("vehPrev").addEventListener("click", () => { VEH.page--; queryVehicles(); });
  $("vehNext").addEventListener("click", () => { VEH.page++; queryVehicles(); });
}

const VEHICLE_EXPORT_COLS = [...EXCEL_FIELDS.map(f => f[0]), "stock_value", "purchase_date", "status"];
function vehicleCellValue(k, v){ const x = v[k]; return isBlank(x) ? "" : (FIELD_TYPE[k] === "money" || FIELD_TYPE[k] === "num") ? Number(x) : x; }
function exportVehicles(){
  if(!VEH.rows.length){ toast("Nothing to export — search or load vehicles first.","error"); return; }
  if(VEH.pageType === "vehicles"){
    let cols = VEHICLE_VIEWS[VEH.view].cols;
    if(!hasPerm("value.view")) cols = cols.filter(c => c.t !== "money" && c.t !== "num");
    exportSheet("vehicle-stock-" + VEH.view.toLowerCase(), cols.map(c => c.h), VEH.filteredRows.map(v => cols.map(c => vehicleCellValue(c.k,v))));
    return;
  }
  const cols = hasPerm("value.view") ? VEHICLE_EXPORT_COLS : VEHICLE_EXPORT_COLS.filter(k => FIELD_TYPE[k] !== "money");
  exportSheet("vehicle-stock", cols.map(k => FIELD_HEADING[k]), VEH.rows.map(v => cols.map(k => vehicleCellValue(k, v))));
}
function showVehicleDetails(id){
  const v = VEH.rows.find(x => String(x.id) === String(id)); if(v) openVehicleDetails(v);
}

/* --------------------------------------------------------------- Timeline */
function renderTimeline(){
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Vehicle Timeline</h3>
    <div class="searchbox"><input id="timelineVin" placeholder="Enter VIN (or last 6 digits)" autocomplete="off" aria-label="VIN"><button type="button" id="timelineBtn">Search</button></div></div>
    <div id="timelineResults"></div>
    <section class="timeline-recent"><h3>Recent Vehicle IN</h3><div id="timelineRecentList" class="table-wrap">${emptyState("Loading recent vehicle IN entries...")}</div></section></div>`;
  $("timelineBtn").addEventListener("click", loadTimeline);
  $("timelineVin").addEventListener("keydown", e => { if(e.key === "Enter"){ e.preventDefault(); loadTimeline(); } });
  loadRecentTimelineIns();
}
async function loadRecentTimelineIns(){
  const box = $("timelineRecentList");
  if(!box) return;
  if(!state.db){ box.innerHTML = emptyState("Connect to MySQL to load recent vehicle IN entries."); return; }
  try {
    const r = await state.db.from("gate_movements").select("*")
      .eq("movement_type","IN").order("created_at",{ascending:false}).limit(30);
    if(r.error) throw r.error;
    const rows = r.data || [];
    const ids = [...new Set(rows.map(x => x.vehicle_id).filter(Boolean))];
    const vehicles = {};
    if(ids.length){
      const vr = await state.db.from("vehicles").select("id,vin").in("id",ids);
      if(vr.error) throw vr.error;
      (vr.data || []).forEach(v => { vehicles[String(v.id)] = v; });
    }
    const entries = rows.map(x => ({...x, vin:x.vin || vehicles[String(x.vehicle_id)]?.vin || ""}))
      .filter(x => x.vin);
    box.innerHTML = table(["Date","VIN","Location","Gate","Reason",""], entries.map((x,i) => [
      fmtD(x.receipt_dt || x.created_at),
      raw(`<b class="mono">${esc(x.vin)}</b>`),
      gateLocOf(x) || "-",
      x.gate_name || "-",
      x.movement_reason || "-",
      raw(`<button type="button" class="table-icon-btn" data-recent-timeline="${i}">View Timeline</button>`)
    ])) || emptyState("No recent vehicle IN entries.");
    box.querySelectorAll("[data-recent-timeline]").forEach(button => button.addEventListener("click", () => {
      const entry = entries[Number(button.dataset.recentTimeline)];
      if(!entry) return;
      $("timelineVin").value = entry.vin;
      loadTimeline();
    }));
  } catch(err){
    box.innerHTML = emptyState("Could not load recent vehicle IN entries: " + err.message);
  }
}
async function loadTimeline(){
  const vin = cleanQuery($("timelineVin").value).replace(/\s+/g,"").toUpperCase();
  const out = $("timelineResults");
  if(!vin || !state.db) return;
  out.innerHTML = emptyState("Loading vehicle history...");
  let v = await state.db.from("vehicles").select("*").eq("vin", vin).maybeSingle();
  if(v.error){ out.innerHTML = emptyState(v.error.message); return; }
  if(!v.data && vin.length >= 6){
    const f = await state.db.from("vehicles").select("*").ilike("vin", `%${vin}`).limit(2);
    if(f.error){ out.innerHTML = emptyState(f.error.message); return; }
    if(f.data?.length === 1) v = {data:f.data[0]};
    else if(f.data?.length > 1){ out.innerHTML = emptyState("More than one vehicle ends with these digits — enter more of the VIN."); return; }
  }
  if(!v.data){ out.innerHTML = emptyState("Vehicle not found."); return; }
  const sb = state.db;
  const [history, gateById, gateByVin, deliveries] = await Promise.all([
    sb.from("vehicle_timeline").select("*").eq("vehicle_id", v.data.id),
    sb.from("gate_movements").select("*").eq("vehicle_id", v.data.id),
    sb.from("gate_movements").select("*").eq("vin", v.data.vin),
    sb.from("deliveries").select("*").eq("vehicle_id", v.data.id)
  ]);
  const failed = [history, gateById, gateByVin, deliveries].find(r => r.error);
  if(failed){ out.innerHTML = emptyState(failed.error.message); return; }

  const events = [], representedStages = new Set();
  let order = 0;
  const addEvent = event => events.push({...event, order:order++});
  const noteStage = status => {
    if(!status) return;
    const stage = vStage({status});
    if(stage !== "cancelled") representedStages.add(stage);
  };
  (history.data || []).forEach(x => {
    noteStage(x.old_status); noteStage(x.new_status);
    addEvent({date:x.created_at, title:x.event_type || "Vehicle status updated", description:x.description || "",
      oldStatus:x.old_status, newStatus:x.new_status, kind:"status"});
  });
  const gateRows = new Map();
  [...(gateById.data || []), ...(gateByVin.data || [])].forEach(x => gateRows.set(String(x.id), x));
  [...gateRows.values()].forEach(x => {
    const movement = String(x.movement_type || "").toUpperCase();
    addEvent({date:x.receipt_dt || x.created_at, sortDate:x.receipt_dt || x.created_at,
      title:`Gate ${movement || "movement"} — ${x.location_name || "Location not recorded"}`,
      description:[x.gate_name && `${x.gate_name} gate`, x.movement_reason, x.remarks].filter(Boolean).join(" · "),
      kind:movement === "IN" ? "in" : movement === "OUT" ? "out" : "movement"});
  });
  const delivery = (deliveries.data || []).slice().sort((a,b) => String(a.delivery_date || a.created_at || "").localeCompare(String(b.delivery_date || b.created_at || ""))).pop();
  const gateIns = [...gateRows.values()].filter(x => String(x.movement_type || "").toUpperCase() === "IN")
    .sort((a,b) => String(a.receipt_dt || a.created_at || "").localeCompare(String(b.receipt_dt || b.created_at || "")));
  const stockReceipt = gateIns.find(x => !v.data.sales_imported_at ||
    (Date.parse(x.receipt_dt || x.created_at || "") || 0) <= (Date.parse(v.data.sales_imported_at) || 0));
  const currentStage = v.data.status ? vStage(v.data) : null;
  const milestones = [
    {stage:"pending", status:"Pending Order", date:v.data.order_date || v.data.created_at,
      description:v.data.order_no ? `Order No. ${v.data.order_no}` : "Vehicle order created"},
    {stage:"transit", status:"In Transit", date:v.data.departure_date || v.data.hmi_invoice_date || v.data.purchase_date,
      description:v.data.hmi_invoice_no ? `Invoice No. ${v.data.hmi_invoice_no}` : "Vehicle dispatched"},
    {stage:"stock", status:"Free Stock", date:stockReceipt?.receipt_dt || stockReceipt?.created_at || v.data.grn_date,
      description:stockReceipt?.location_name ? `Received at ${stockReceipt.location_name}` : v.data.location_id && locName(v.data.location_id) !== "-" ? `Current location: ${locName(v.data.location_id)}` : "Vehicle received into stock"},
    {stage:"bill", status:"Tally Done", date:v.data.sales_imported_at,
      description:v.data.sales_location ? `Sales location: ${v.data.sales_location}` : "Sales entry completed"},
    {stage:"delivered", status:"Delivered", date:v.data.delivery_date || delivery?.delivery_date || delivery?.created_at,
      description:v.data.delivery_location || delivery?.delivery_location ? `Delivery location: ${v.data.delivery_location || delivery.delivery_location}` : "Vehicle delivered"}
  ];
  milestones.forEach(m => {
    const hasEvidence = Boolean(m.date) || currentStage === m.stage;
    if(hasEvidence && !representedStages.has(m.stage)){
      addEvent({date:m.date, title:m.status, description:m.description, newStatus:m.status, kind:"status"});
      representedStages.add(m.stage);
    }
  });
  events.sort((a,b) => {
    const aDate = Date.parse(a.sortDate || a.date || "") || Number.MAX_SAFE_INTEGER;
    const bDate = Date.parse(b.sortDate || b.date || "") || Number.MAX_SAFE_INTEGER;
    return aDate - bDate || a.order - b.order;
  });
  const body = events.map((x,i) => `<div class="timeline timeline-event timeline-${esc(x.kind)}"><div class="time">${i + 1}. ${esc(x.date ? (/^\d{4}-\d{2}-\d{2}$/.test(String(x.date)) ? fmtD(x.date) : fmtDT(x.date)) : "Date not recorded")}</div><div><b>${esc(x.title)}</b>${x.description ? `<p>${esc(x.description)}</p>` : ""}${x.oldStatus || x.newStatus ? `<small class="timeline-status-change">${x.oldStatus ? statusBadge(x.oldStatus).html : ""}${x.oldStatus && x.newStatus ? " → " : ""}${x.newStatus ? statusBadge(x.newStatus).html : ""}</small>` : ""}</div></div>`).join("");
  out.innerHTML = `<p class="mono timeline-vin">${esc(v.data.vin)}</p>${body || emptyState("No timeline events.")}`;
}

/* Delivery Entry / Delivered Vehicles / Delivery History: see js/delivery.js */

/* ---------------------------------------------------------------- Reports */
const REPORT = {key:"", rows:[], location:null};
const COMMON_REPORT_FILTERS = new Set(["delivery-report","pending-report","transit-report","arriving-report","gate-report"]);
const REPORT_MOVEMENT_FILTERS = new Set(["arriving-report","gate-report"]);

function reportRows(def, rows, filter){
  const commonFilters = COMMON_REPORT_FILTERS.has(REPORT.key);
  const f = def.dateFilter || commonFilters ? "" : filter.trim().toLowerCase();
  const asOf = def.source === "vehicle_stock_report" ? $("reportAsOfDate")?.value || "" : "";
  const from = (def.dateFilter || commonFilters) && def.source !== "vehicle_stock_report" ? $("reportFromDate")?.value || "" : "";
  const to = def.dateFilter || commonFilters ? $("reportToDate")?.value || "" : "";
  const location = (def.locationFilter || commonFilters) ? $("reportLocation")?.value || "" : "";
  const vin = commonFilters || def.source === "vehicle_stock_report" ? $("reportVin")?.value.trim().toLowerCase().replace(/\s+/g,"") || "" : "";
  const movement = REPORT_MOVEMENT_FILTERS.has(REPORT.key) ? $("reportMovement")?.value || "" : "";
  const reportRows = def.source === "vehicle_stock_report"
    ? stockReportSnapshotRows(REPORT.stockVehicles || [], REPORT.stockMovements || [], asOf, REPORT.allowedLocations)
    : rows;
  return reportRows.filter(r => {
    const dateValue = def.source === "vehicle_stock_report" ? r.stock_report_date
      : REPORT.key === "pending-report" ? r.order_date
      : REPORT.key === "transit-report" ? r.departure_date || r.hmi_invoice_date || r.purchase_date || r.order_date
      : REPORT.key === "delivery-report" ? r.delivery_date
      : REPORT.key === "gate-report" ? r.movement_date || r.receipt_dt || r.movement_time || r.created_at
      : r.movement_time || r.receipt_dt || r.created_at;
    const date = String(dateValue || "").slice(0,10);
    if(def.source !== "vehicle_stock_report" && (from || to) && (!date || (from && date < from) || (to && date > to))) return false;
    if(location){
      const locationValues = REPORT.key === "gate-report" ? [r.location_name,r.from_location,r.to_location]
        : REPORT.key === "arriving-report" ? [r.out_location]
        : [r.dloc,r.location_name,r.current_location_filter,r.current_location,r.delivery_location,r.sales_location,r.location_id ? vLocName(r) : ""];
      if(!locationValues.some(value => String(value || "").trim().toLowerCase() === location.trim().toLowerCase())) return false;
    }
    if(vin && !String(r.vin || r.chassis_no || "").toLowerCase().replace(/\s+/g,"").includes(vin)) return false;
    if(movement && String(r.movement_type || "").toUpperCase() !== movement) return false;
    return !f || def.cols.some(c => String(r[c.k] ?? "").toLowerCase().includes(f));
  });
}
function stockReportMovementKey(row){
  if(row.vehicle_id != null) return `id:${row.vehicle_id}`;
  const vin = String(row.vin || row.chassis_no || row.vehicle_no || "").trim().toUpperCase().replace(/\s+/g,"");
  return vin ? `vin:${vin}` : "";
}
function stockReportDate(value){
  const date = String(value || "").slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
}
function stockReportSnapshotRows(vehicles, movements, asOf, allowedLocations){
  const historyByKey = new Map();
  for(const movement of movements){
    const key = stockReportMovementKey(movement);
    if(!key) continue;
    if(!historyByKey.has(key)) historyByKey.set(key, []);
    historyByKey.get(key).push(movement);
  }
  const allowed = Array.isArray(allowedLocations) ? new Set(allowedLocations.map(name => String(name).trim().toLowerCase())) : null;
  const snapshotRows = [];
  for(const vehicle of vehicles){
    const historyRows = [
      ...(vehicle.id != null ? historyByKey.get(`id:${vehicle.id}`) || [] : []),
      ...(vehicle.vin ? historyByKey.get(`vin:${String(vehicle.vin).trim().toUpperCase().replace(/\s+/g,"")}`) || [] : [])
    ];
    const history = [...new Map(historyRows.map((movement,index) => [
      movement.id || `${movement.movement_type}:${movement.receipt_dt || movement.created_at}:${movement.location_name}:${index}`,
      movement
    ])).values()];
    const bhilarwadiIn = history.filter(movement =>
      isBhilarewadiLocationName(movement.gate_name) &&
      String(movement.movement_type || "").toUpperCase() === "IN" &&
      (!asOf || stockReportDate(movement.receipt_dt || movement.created_at) <= asOf)
    ).sort((a,b) => stockReportDate(b.receipt_dt || b.created_at).localeCompare(stockReportDate(a.receipt_dt || a.created_at)))[0];
    const movementMap = latestGateMovementByVehicle(history);
    let stage = isAllotmentVehicle(vehicle) ? "allotment" : vStage(vehicle), currentLocation = locationStockName(vehicle,movementMap), arrivingTo = "", status = vehicle.status || "In Stock";
    const currentMovement = latestGateMovementForVehicle(vehicle,movementMap);
    if(["pending","transit","stock","bill"].includes(stage) && String(currentMovement?.movement_type || "").toUpperCase() === "OUT"){
      arrivingTo = canonicalLocationName(currentMovement.location_name || "");
      currentLocation = arrivingTo || "Arriving";
      stage = "arriving";
      status = "Arriving";
    }
    if(asOf){
      const events = [];
      const addEvent = (date,type,priority,data = {}) => {
        const eventDate = stockReportDate(date);
        if(eventDate && eventDate <= asOf) events.push({date:eventDate,type,priority,data});
      };
      addEvent(vehicle.order_date,"pending",0);
      addEvent(vehicle.hmi_invoice_date || vehicle.purchase_date,"transit",1);
      for(const movement of history){
        addEvent(movement.receipt_dt || movement.created_at,"gate",2,movement);
      }
      addEvent(vehicle.allotment_date,"allotment",3);
      addEvent(vehicle.bill_date || vehicle.sales_imported_at,"bill",4);
      addEvent(vehicle.delivery_date,"delivered",5);
      if(vStage(vehicle) === "cancelled") addEvent(todayLocal(),"cancelled",6);
      events.sort((a,b) => a.date.localeCompare(b.date) || a.priority - b.priority);
      stage = "";
      currentLocation = "Not Assigned";
      arrivingTo = "";
      status = "—";
      for(const event of events){
        if(event.type === "pending"){ stage = "pending"; status = "Pending Order"; currentLocation = "Not Assigned"; }
        else if(event.type === "transit"){ stage = "transit"; status = "In Transit"; currentLocation = "In Transit"; }
        else if(event.type === "gate" && ["pending","transit","stock","arriving","bill"].includes(stage)){
          if(String(event.data.movement_type || "").toUpperCase() === "OUT"){
            stage = "arriving"; status = "Arriving"; currentLocation = canonicalLocationName(event.data.location_name || "Arriving"); arrivingTo = currentLocation;
          } else if(String(event.data.movement_type || "").toUpperCase() === "IN"){
            stage = "stock"; status = "In Stock"; currentLocation = canonicalLocationName(event.data.location_name || event.data.gate_name || "Not Assigned"); arrivingTo = "";
          }
        } else if(event.type === "allotment"){ stage = "allotment"; status = "Allotment"; arrivingTo = ""; }
        else if(event.type === "bill"){
          stage = "bill"; status = "Tally Done";
          if(!currentLocation || ["Not Assigned","Pending Order","Bhilarewadi Stock Arriving","In Transit"].includes(currentLocation))
            currentLocation = canonicalLocationName(vehicle.sales_location || currentLocation);
          arrivingTo = "";
        }
        else if(event.type === "delivered"){ stage = "delivered"; status = "Delivered"; currentLocation = canonicalLocationName(vehicle.delivery_location || currentLocation); arrivingTo = ""; }
        else if(event.type === "cancelled"){ stage = "cancelled"; status = vehicle.status || "Cancelled"; }
      }
      if(!stage) continue;
    }
    const includedStages = ["pending","transit","stock","arriving","bill"];
    if(!includedStages.includes(stage)) continue;
    if(stage === "stock") status = "Free Stock";
    if(stage === "pending") currentLocation = "Pending Order";
    else if(stage === "transit") currentLocation = "In Transit";
    else if(["stock","bill"].includes(stage) && (!currentLocation || currentLocation === "Not Assigned"))
      currentLocation = "Location not recorded";
    const locationKey = String(currentLocation || "").trim().toLowerCase();
    if(allowed && !allowed.has(locationKey)) continue;
    snapshotRows.push({
      ...vehicle,
      status,
      stock_status:status,
      tally_customer_name:stage === "bill" && hasSalesReportData(vehicle) ? vehicle.tally_customer_name || "" : "",
      bhilarwadi_in_date:bhilarwadiIn ? bhilarwadiIn.receipt_dt || bhilarwadiIn.created_at || "" : "",
      current_location:arrivingTo ? `Arriving to ${arrivingTo}` : displayVehicleLocation({...vehicle,status},currentLocation || "Location not recorded"),
      current_location_filter:currentLocation || "Location not recorded",
      main_model:vehicle.main_model || vehicle.model_name || vehicle.model || "",
      stock_report_date:asOf || vehicle.order_date || vehicle.purchase_date || vehicle.hmi_invoice_date || vehicle.bill_date || "",
      tally_invoice_value:vehicle.total_invoice_value ?? vehicle.hmi_invoice_amount ?? ""
    });
  }
  return snapshotRows;
}
const REPORT_STAGE = {available_count:"stock-bill", stock_count:"stock", in_transit_count:"transit", arriving_count:"arriving", pending_count:"pending", bill_count:"bill", delivered_count:"delivered", vehicle_count:"all", total_count:"stock-transit-bill"};
function reportColumns(page, def, rows){
  if(page !== "location-report" || !rows.some(row => Number(row.arriving_count) > 0)) return def.cols;
  return [
    ...def.cols.slice(0,3),
    col("Arriving","arriving_count","num"),
    col("Arriving Value","arriving_value","money"),
    ...def.cols.slice(3)
  ];
}
function drawReport(){
  const def = REPORTS[REPORT.key]; if(!def || !$("reportTable")) return;
  const rows = reportRows(def, REPORT.rows, $("reportFilter")?.value || ""), edit = def.editable && state.isAdmin;
  const columns = reportColumns(REPORT.key, def, rows);
  let footer = null;
  if(def.totals && rows.length) footer = columns.map((c,i) => {
    if(i === 0) return raw(`<b>${REPORT.key === "location-report" ? "Grand Total" : "Total"}</b>`);
    if(c.t !== "num" && c.t !== "money") return "";
    const total = rows.reduce((sum,row) => sum + Number(row[c.k] || 0), 0);
    return raw(`<b>${REPORT.key === "location-report" && c.t === "money" ? moneyShort(total) : fmtCell(c.t,total)}</b>`);
  });
  if(edit && footer) footer = [...footer, ""];
  const cellOf = (c, r) => (def.dim && REPORT_STAGE[c.k] && Number(r[c.k]) > 0) ? dimNum(r[c.k], def.dim, r.key, def.dim === "location" && c.k === "total_count" ? "stock-bill" : REPORT_STAGE[c.k]) : ["status","vehicle_status","movement_status"].includes(c.k) ? statusBadge(r[c.k]) : c.k === "movement_type" ? movementTypeBadge(r[c.k]) : REPORT.key === "location-report" && c.t === "money" ? moneyShort(r[c.k]) : fmtCell(c.t, r[c.k]);
  mountPaged($("reportTable"), {headers:[...columns.map(c => c.h), ...(edit ? [""] : [])],
    rows:rows.map(r => [...columns.map(c => cellOf(c, r)), ...(edit ? [raw(r.id || r.vehicle_id ? `<button type="button" class="table-icon-btn" data-redit="${esc(r.id || r.vehicle_id)}" title="Edit">✎ Edit</button>` : "")] : [])]), footer,
    onDraw:el => {
      el.querySelectorAll("[data-dim]").forEach(b => b.addEventListener("click", () => openDimModal(b.dataset.dim, b.dataset.key, b.dataset.stage)));
      el.querySelectorAll("[data-redit]").forEach(b => b.addEventListener("click", () => editVehicleById(b.dataset.redit, () => loadReport(REPORT.key))));
    }});
  const scope = REPORT.location ? ` · Assigned location: ${REPORT.location}` : "";
  const from = def.dateFilter || COMMON_REPORT_FILTERS.has(REPORT.key) ? $("reportFromDate")?.value || "" : "";
  const to = def.dateFilter || COMMON_REPORT_FILTERS.has(REPORT.key) ? $("reportToDate")?.value || "" : "";
  const asOf = $("reportAsOfDate")?.value || "";
  const dateScope = asOf ? ` · Status as of: ${fmtD(asOf)}` : from || to ? ` · Date: ${from ? fmtD(from) : "Any"} to ${to ? fmtD(to) : "Any"}` : "";
  const locationFilter = (def.locationFilter || COMMON_REPORT_FILTERS.has(REPORT.key)) && $("reportLocation")?.value ? ` · Location: ${$("reportLocation").value}` : "";
  const dashboardScope = REPORT.dashboardScope;
  const dashboardDateScope = dashboardScope?.from || dashboardScope?.to
    ? ` · Dashboard dates: ${dashboardScope.from ? fmtD(dashboardScope.from) : "Any"} to ${dashboardScope.to ? fmtD(dashboardScope.to) : "Any"}`
    : "";
  const dashboardLocationScope = dashboardScope?.locations?.length
    ? ` · Dashboard locations: ${dashboardScope.locations.join(", ")}`
    : "";
  $("reportMeta").textContent = `${rows.length.toLocaleString("en-IN")} of ${REPORT.rows.length.toLocaleString("en-IN")} rows${dateScope}${locationFilter}${scope}${dashboardDateScope}${dashboardLocationScope}`;
}
// Opens the Edit Vehicle window for a vehicle id (Admin). after() runs after Save, back() after Cancel.
async function editVehicleById(id, after, back){
  const v = (await allVehicles(true)).find(x => String(x.id) === String(id));
  if(!v) return toast("Vehicle not found.", "error");
  openVehicleEdit(v, after, back);
}
async function loadDashboardScopedReport(page, filters, assignedLocations){
  const vehicles = await allVehicles(true);
  const movements = await gateRowsFallback(vehicles);
  const movementByVehicle = latestGateMovementByVehicle(movements);
  const scopedVehicles = vehicles.filter(vehicle => dashboardMatchesVehicle(vehicle,filters,movementByVehicle))
    .map(vehicle => withCurrentGateStatus(vehicle,movementByVehicle));
  const stageRows = keyOf => stageGroup(scopedVehicles,keyOf);
  if(page === "location-report"){
    const locations = filters.locations.length ? filters.locations : assignedLocations;
    return locationRows(scopedVehicles,movements,locations).map(row => ({
      ...row,total_count:row.stock_count + row.bill_count,total_value:row.stock_value + row.bill_value
    }));
  }
  if(page === "finance-report"){
    return stageRows(DIMS.finance.of).map(row => ({
      ...row,
      stock_count:row.n.stock,stock_value:row.v.stock,
      in_transit_count:row.n.transit,in_transit_value:row.v.transit,
      bill_count:row.n.bill,bill_value:row.v.bill,
      stock_transit_count:row.n.stock + row.n.transit,
      stock_transit_value:row.v.stock + row.v.transit,
      total_count:row.n.stock + row.n.transit + row.n.bill,
      total_value:row.v.stock + row.v.transit + row.v.bill
    })).filter(row => row.total_count > 0)
      .sort((a,b) => b.total_count - a.total_count);
  }
  if(page === "dealer-report" || page === "model-report"){
    const modelNames = page === "model-report" ? modelDisplayNames(scopedVehicles) : null;
    const keyOf = page === "dealer-report" ? DIMS.dealer.of : vehicle => modelNames.get(modelIdentity(vehicle.model)) || "Not Available";
    const rows = stageRows(keyOf).map(row => ({
      ...(page === "dealer-report" ? {dealer_code:row.key} : {model:row.key}),
      stock_count:row.n.stock,stock_value:row.v.stock,
      bill_count:row.n.bill,bill_value:row.v.bill,
      in_transit_count:row.n.transit,in_transit_value:row.v.transit,
      total_count:row.n.stock + row.n.transit + row.n.bill,
      total_value:row.v.stock + row.v.transit + row.v.bill,
      vehicle_count:row.n.stock + row.n.transit + row.n.pending + row.n.bill
    })).filter(row => row.total_count > 0)
      .sort((a,b) => b.total_count - a.total_count);
    if(page === "dealer-report"){
      const priority = new Map(["W2203","W2230","W2A08","W2281","W2283"].map((name,index) => [name,index]));
      rows.sort((a,b) => {
        const ai = priority.get(a.dealer_code), bi = priority.get(b.dealer_code);
        if(ai !== undefined || bi !== undefined) return (ai ?? Infinity) - (bi ?? Infinity);
        return b.stock_count - a.stock_count || b.in_transit_count - a.in_transit_count;
      });
    }
    return rows;
  }
  if(page === "delivery-report"){
    const delivered = scopedVehicles.filter(vehicle => vStage(vehicle) === "delivered")
      .map(vehicle => ({...vRow(vehicle),location_name:dashboardVehicleLocation(vehicle,movementByVehicle)}));
    return addDeliveryReportFields(delivered);
  }
  if(page === "gate-report"){
    const locations = dashboardFilterLocations(filters);
    return recentGateMovementRows(movements).filter(row => {
      const day = String(row.movement_time || "").slice(0,10);
      return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to) &&
        (!locations.length || [row.from_location,row.to_location].some(location =>
          locations.includes(canonicalLocationName(location).trim().toLowerCase())
        ));
    }).map(row => ({
      ...row,
      movement_date:row.receipt_dt || row.movement_time || row.created_at || "",
      movement_location:row.location_name || row.to_location || row.from_location || "-",
      model:row.model || "-",
      movement_route:gateMovementRoute(row),
      status:row.vehicle_status || row.status || (row.to_location ? "In Transit" : "-")
    }));
  }
  if(page === "arriving-report"){
    return dashboardArrivalsForFilters(awaitingArrivalRows(movements),filters)
      .map(row => ({...row,stock_value:Number(row.stock_value || 0)}));
  }
  return null;
}
async function renderReport(page){
  const def = REPORTS[page];
  if(!def){ $("content").innerHTML = `<div class="panel">${emptyState("Unknown report.")}</div>`; return; }
  const commonFilters = COMMON_REPORT_FILTERS.has(page);
  REPORT.key = page; REPORT.rows = [];
  REPORT.dashboardScope = dashboardReportScope;
  dashboardReportScope = null;
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>${esc(def.title)}</h3>
    <div class="report-tools">${filterBtn("repFilter")}<button class="secondary-btn" type="button" id="reportExport">⤓ Export</button></div></div>
    ${filterPanel("repFilter", commonFilters
      ? `<div class="filter-grid"><label>VIN / LAST 6 DIGITS<input id="reportVin" type="search" placeholder="VIN" aria-label="Filter by VIN"></label><label>LOCATION<select id="reportLocation"><option value="">All Locations</option></select></label>${REPORT_MOVEMENT_FILTERS.has(page) ? `<label>MOVEMENT<select id="reportMovement"><option value="">All</option><option value="IN">IN</option><option value="OUT">OUT</option></select></label>` : ""}<label>${REPORT_MOVEMENT_FILTERS.has(page) ? "FROM MOVEMENT DATE" : "FROM DATE"}<input id="reportFromDate" type="date" aria-label="Filter report from date"></label><label>${REPORT_MOVEMENT_FILTERS.has(page) ? "TO MOVEMENT DATE" : "TO DATE"}<input id="reportToDate" type="date" aria-label="Filter report to date"></label></div><div class="form-actions"><button class="secondary-btn" type="button" id="reportClearFilters">Clear</button><button class="primary-btn" type="button" id="reportApplyFilters">Apply</button></div>`
      : `<div class="filter-grid">${def.source === "vehicle_stock_report" ? `<label>AS OF DATE<input id="reportAsOfDate" type="date" aria-label="Show vehicle stock status as of date"></label><label>VIN / LAST 6 DIGITS<input id="reportVin" type="search" placeholder="VIN" aria-label="Filter stock by VIN"></label>` : def.dateFilter ? `<label>FROM DATE<input id="reportFromDate" type="date" aria-label="Filter report from date"></label><label>TO DATE<input id="reportToDate" type="date" aria-label="Filter report to date"></label>` : `<label>Search rows<input id="reportFilter" type="search" placeholder="Type to filter…" aria-label="Filter rows"></label>`}${def.locationFilter ? `<label>LOCATION<select id="reportLocation"><option value="">All Locations</option></select></label>` : ""}</div>${def.source === "vehicle_stock_report" ? `<div class="form-actions"><button class="secondary-btn" type="button" id="reportClearFilters">Clear</button></div><p class="form-help">Choose a date to view each vehicle’s recorded status and location on that day. Historical results use Order, Purchase, Tally, Delivery and Gate movement dates.</p>` : ""}`)}
    <p id="reportMeta" class="form-help"></p>
    <div class="table-wrap${page === "finance-report" ? " finance-report-table" : page === "location-report" ? " location-report-table" : page === "gate-report" ? " gate-report-table" : ""}" id="reportTable">${emptyState("Loading live report...")}</div></div>`;
  $("reportFilter")?.addEventListener("input", drawReport);
  $("reportFromDate")?.addEventListener("change", drawReport);
  $("reportToDate")?.addEventListener("change", drawReport);
  $("reportAsOfDate")?.addEventListener("change", drawReport);
  $("reportLocation")?.addEventListener("change", drawReport);
  $("reportMovement")?.addEventListener("change", drawReport);
  $("reportVin")?.addEventListener("input", drawReport);
  $("reportApplyFilters")?.addEventListener("click", drawReport);
  $("reportClearFilters")?.addEventListener("click", () => {
    ["reportVin","reportLocation","reportMovement","reportFromDate","reportToDate","reportAsOfDate"].forEach(id => { if($(id)) $(id).value = ""; });
    filterBadge($("repFilter"));
    drawReport();
  });
  $("reportExport").addEventListener("click", () => {
    const rows = reportRows(def, REPORT.rows, $("reportFilter")?.value || "");
    if(!rows.length){ toast("Nothing to export.","error"); return; }
    const reportCols = reportColumns(page, def, rows);
    const cols = hasPerm("value.view") ? reportCols : reportCols.filter(c => c.t !== "money");
    exportSheet(page, cols.map(c => c.h), rows.map(r => cols.map(c => (c.t === "num" || c.t === "money") ? Number(r[c.k] || 0) : (r[c.k] ?? ""))));
  });
  await loadReport(page);
}
async function loadReport(page){
  const def = REPORTS[page]; if(!def) return;
  if(!state.db){ $("reportTable").innerHTML = emptyState("Connect MySQL to load live report."); return; }
  try {
    await getLocations();
    let assignedLocation = null, assignedLocations = null;
    const viewerStockReport = page === "stock-report" && String(state.role || "").trim().toLowerCase() === "viewer";
    if(!state.isAdmin && !viewerStockReport && !state.profile?.all_locations){
      assignedLocations = profileLocationNames();
      assignedLocation = assignedLocations.length === 1 ? assignedLocations[0] : assignedLocations.length ? null : "";
    }
    if(assignedLocation === ""){
      REPORT.rows = [];
      $("reportTable").innerHTML = emptyState("No assigned location is available for this user.");
      $("reportMeta").textContent = "No assigned location is available for this user.";
      return;
    }
    REPORT.location = assignedLocations?.length > 1 ? "" : assignedLocation;
    const locationSelect = $("reportLocation");
    if(locationSelect){
      const locations = (state.locations || []).filter(location => location.active !== false);
      locationSelect.innerHTML = assignedLocations === null
        ? `<option value="">All Locations</option>` + sortLocationNames(locations.map(location => location.location_name)).map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join("")
        : assignedLocations.length > 1
        ? `<option value="">All Assigned Locations</option>` + sortLocationNames(assignedLocations).map(name => `<option value="${esc(name)}">${esc(name)}</option>`).join("")
          : `<option value="${esc(assignedLocation)}">${esc(assignedLocation)}</option>`;
      locationSelect.value = REPORT.location || "";
      locationSelect.disabled = assignedLocations !== null && assignedLocations.length <= 1;
    }
    if(page === "stock-report"){
      REPORT.stockVehicles = await allVehicles(true);
      REPORT.stockMovements = await dashboardGateRowsFallback(REPORT.stockVehicles);
      REPORT.allowedLocations = assignedLocations;
      REPORT.rows = stockReportSnapshotRows(REPORT.stockVehicles,REPORT.stockMovements,"",assignedLocations);
      drawReport();
      return;
    }
    if(REPORT.dashboardScope){
      const scopedRows = await loadDashboardScopedReport(page,REPORT.dashboardScope,assignedLocations);
      if(scopedRows){
        REPORT.rows = scopedRows;
        drawReport();
        return;
      }
    }
    let rows = await computedRows(def.source, assignedLocations);
    if(page === "delivery-report") rows = await addDeliveryReportFields(rows);
    if(page === "finance-report"){
      rows = rows.map(r => ({
        ...r,
        stock_transit_count:r.stock_count + r.in_transit_count,
        stock_transit_value:r.stock_value + r.in_transit_value
      }));
      REPORT.rows = rows.filter(r => r.stock_count + r.in_transit_count + r.bill_count > 0)
        .sort((a,b) => (b.stock_count + b.in_transit_count + b.bill_count) - (a.stock_count + a.in_transit_count + a.bill_count));
      drawReport();
      return;
    }
    if(page === "gate-report") rows = rows.map(r => ({
      ...r,
      movement_date:r.receipt_dt || r.movement_time || r.created_at || "",
      movement_location:r.location_name || r.to_location || r.from_location || "-"
    }));
    if(def.dim === "location"){
      rows = rows.map(r => ({
        ...r,
        total_count:r.stock_count + r.bill_count,
        total_value:r.stock_value + r.bill_value
      }));
      rows.sort((a,b) => compareLocationStockNames(a.location_name,b.location_name));
    }
    else if(def.sort){ const [k,dir] = def.sort; rows.sort((a,b) => { const x = a[k], y = b[k];
      const c = (typeof x === "number" && typeof y === "number") ? x - y : String(x ?? "").localeCompare(String(y ?? "")); return dir === "desc" ? -c : c; }); }
    REPORT.rows = page === "gate-report"
      ? rows.map(r => ({
        ...r,
        model:r.model || "-",
        movement_route:gateMovementRoute(r),
        status:r.vehicle_status || r.status || (r.to_location ? "In Transit" : "-")
      }))
      : rows;
    drawReport();
  } catch(err){
    const message = err.message || String(err);
    $("reportTable").innerHTML = `<div class="notice"><b>Report could not load</b><p>${esc(message)}</p><button class="primary-btn" type="button" id="reportRetry">Retry</button></div>`;
    $("reportRetry")?.addEventListener("click", () => loadReport(page));
  }
}
