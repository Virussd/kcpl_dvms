"use strict";
/* =====================================================================
   CORE: menu, permissions, helpers, auth, navigation, page routing
   ===================================================================== */

const MENU = [
  {section:"MAIN", items:[["dashboard","Dashboard","▦"]], collapsible:false},
  {section:"VEHICLE MANAGEMENT", items:[
    ["vehicles","Vehicle Stock","▤"],["search","Search by VIN No.","⌕"],
    ["timeline","View Timeline","◷"]
  ]},
  {section:"DATA IMPORT", items:[
    ["data-import","Data Import","⇧"],["manual-purchase","Manual Purchase Entry","＋"],
    ["import-data","Imported Data","☰"],["import-history","Import History","≡"]
  ]},
  {section:"GATE MANAGEMENT", items:[
    ["bhilarwadi","Bhilarewadi Vehicle In","⇄"],["gate","Vehicle In/ Out","⇄"],
    ["register","In-Out Register","☷"]
  ]},
  {section:"ALLOTMENT", items:[
    ["allotment-entry","Allotment Entry","＋"],["allotment-vehicles","Allotment Vehicles","▤"]
  ]},
  {section:"DELIVERY", items:[
    ["delivery-entry","Manual Delivery","✓"],["bulk-delivery","Bulk Delivery","▤"],["delivered","Delivered Vehicles","✓"]
  ]},
  {section:"REPORTS", items:[
    ["stock-report","Stock Report","▤"],["location-report","Location wise Stock","▥"],["model-report","Model wise Stock","▥"],
    ["finance-report","Finance wise Free Stock","₹"],["aging-report","Aging Report","◴"],["delivery-report","Delivery Report","✓"],
    ["pending-report","Pending Order Report","!"],["transit-report","In Transit Report","→"],["arriving-report","Arriving Vehicles","↗"],["gate-report","Gate Movement Report","⇄"],
    ["dealer-report","Dealer-wise Free Stock","▥"],["allotment-report","Allotment Report","◆"],
    ["bhilarwadi-documents","Bhilarewadi Documents","▣"]
  ]},
  {section:"ADMINISTRATION", items:[
    ["users","Users & Roles","♙"],["permissions","Permissions","⚿"],
    ["audit","Audit Logs","⌁"],
    ["data-manage","Data Management","⛁"],["backup-restore","Backup & Restore","⇅"]
  ]},
  {section:"SETTINGS", items:[
    ["company","Company","⌂"],["locations","Locations","⌖"],
    ["import-config","Import Configuration","⚙"],["system-settings","System Settings","⚙"]
  ]}
];

/* ---- Permissions -------------------------------------------------------
   Codes match public.permissions (ADMIN_FEATURES.sql). Admin always has all.
   If a role has NO rows in role_permissions, DEFAULT_PERMS below is used, so
   nobody is locked out before the Permissions screen is configured.        */
const ALL_PERMS = ["dashboard.view","vehicle.view","vehicle.update","import.order","import.purchase","import.sales",
  "gate.inout","gate.pass","delivery.manage","delivery.bulk","reports.view","value.view","users.manage","permissions.manage","settings.manage"];

const PAGE_PERM = {
  dashboard:"dashboard.view",
  vehicles:"vehicle.view", search:"vehicle.view", status:"vehicle.view", timeline:"vehicle.view", documents:"vehicle.view", "bhilarwadi-documents":"reports.view",
  "data-import":["import.order","import.purchase","vehicle.update","import.sales"],
  "order-import":"import.order", "purchase-import":"import.purchase", "manual-purchase":"import.purchase", "allotment-import":"vehicle.update", "sales-import":"import.sales", "delivery-import":"delivery.manage",
  "import-history":["import.order","import.purchase","vehicle.update","import.sales"], "import-data":["import.order","import.purchase","vehicle.update","import.sales"],
  bhilarwadi:"gate.inout", gate:"gate.inout", register:"gate.inout", "gate-pass":"gate.pass",
  "allotment-entry":"vehicle.update", "allotment-vehicles":"vehicle.view",
  "delivery-entry":"delivery.manage", "bulk-delivery":"delivery.bulk", delivered:"delivery.manage",
  users:"users.manage", "assign-roles":"users.manage", "user-status":"users.manage", audit:"users.manage",
  permissions:"permissions.manage",
  company:"settings.manage", locations:"settings.manage", "import-config":"settings.manage", "system-settings":"settings.manage"
};
MENU.find(g => g.section === "REPORTS").items.forEach(([id]) => { PAGE_PERM[id] = "reports.view"; });

const PAGE_CHANGE_PERM = {
  vehicles:"vehicle.update",
  "data-import":["import.order","import.purchase","import.sales","vehicle.update"],
  "order-import":"import.order", "purchase-import":"import.purchase",
  "sales-import":"import.sales", "delivery-import":"delivery.manage",
  "allotment-import":"vehicle.update", "gate-pass":"gate.pass",
  "manual-purchase":"import.purchase",
  "import-data":["import.order","import.purchase","import.sales","vehicle.update"],
  "import-history":["import.order","import.purchase","import.sales","vehicle.update"],
  bhilarwadi:"gate.inout", "bhilarwadi-bulk":"gate.inout",
  gate:"gate.inout", "gate-bulk":"gate.inout", register:"gate.inout",
  "allotment-entry":"vehicle.update", "allotment-vehicles":"vehicle.update",
  "delivery-entry":"delivery.manage", "bulk-delivery":"delivery.bulk", delivered:"delivery.manage",
  users:"users.manage", "assign-roles":"users.manage", "user-status":"users.manage",
  permissions:"permissions.manage",
  company:"settings.manage", locations:"settings.manage",
  "import-config":"settings.manage", "system-settings":"settings.manage"
};

const DEFAULT_PERMS = {
  accounts: ["dashboard.view","vehicle.view","vehicle.update","import.order","import.purchase","import.sales",
             "gate.inout","gate.pass","delivery.manage","reports.view","value.view"],
  "gate operator": ["dashboard.view","gate.inout","gate.pass"],
  "security guard": ["gate.inout"],
  viewer: ["dashboard.view","reports.view"],
  owner: ["dashboard.view","reports.view","value.view"]
};

const state = {
  page:"dashboard", user:null, profile:null, role:"", isAdmin:false, perms:new Set(), userPagePermissions:new Map(), rolePagePermissions:new Map(),
  userPageChangePermissions:new Map(), rolePageChangePermissions:new Map(),
  db:null, connected:false, locations:null, gateSelectedVehicleId:null, loadingPage:null, loadingPagePromise:null, pageRequestId:0
};
let appRenderRequestId = 0;

const ADMIN_ONLY = new Set(["data-manage","backup-restore"]);          // Destructive and backup tools: Admin role only
const USER_ASSIGNED_PAGE_OPTIONS = new Set([
  "data-import","order-import","purchase-import","manual-purchase","allotment-import",
  "sales-import","delivery-import","import-history","import-data","bhilarwadi-bulk","gate-bulk"
]);
const PAGE_PERMISSION_OPTIONS = MENU.flatMap(group => group.items
  .filter(([id]) => !ADMIN_ONLY.has(id))
  .flatMap(([id,label]) => [
    {page:id,label,section:group.section},
    ...(id === "bhilarwadi" ? [{page:"bhilarwadi-bulk",label:"Bhilarewadi Vehicle In — Bulk",section:group.section}] : []),
    ...(id === "gate" ? [{page:"gate-bulk",label:"Vehicle In/ Out — Bulk",section:group.section}] : [])
  ])
);
function allotmentMenuEnabled(){ return typeof sysBool !== "undefined" ? sysBool("dashboard_show_allotment") : true; }
function isBhilarewadiLocationName(value){
  return ["bhilarewadi","bhilarwadi"].includes(String(value || "").trim().toLowerCase());
}
function isBhilarewadiAssignedUser(){
  if(state.isAdmin) return true;
  return profileLocationNames().some(isBhilarewadiLocationName);
}
function can(page){
  if(["allotment-entry","allotment-vehicles","allotment-import","allotment-report"].includes(page) && !allotmentMenuEnabled()) return false;
  if(page === "bhilarwadi" || page === "gate"){
    const bulkPage = page === "bhilarwadi" ? "bhilarwadi-bulk" : "gate-bulk";
    return canDirectPage(page) || canDirectPage(bulkPage);
  }
  if(page === "bhilarwadi-documents" && !state.isAdmin && !isBhilarewadiAssignedUser()) return false;
  return canDirectPage(page);
}
function canDirectPage(page){
  if(["bhilarwadi","bhilarwadi-bulk"].includes(page) && !state.isAdmin && !isBhilarewadiAssignedUser()) return false;
  if(state.isAdmin) return true;
  if(ADMIN_ONLY.has(page)) return false;
  if(state.userPageChangePermissions.get(page) === true) return true;
  if(state.userPagePermissions.has(page)) return state.userPagePermissions.get(page);
  if(state.rolePageChangePermissions.get(page) === true) return true;
  if(state.rolePagePermissions.has(page)) return state.rolePagePermissions.get(page);
  if(page === "bulk-delivery") return hasPerm("delivery.bulk") || canChange(page);
  const need = PAGE_PERM[page];
  if(!need) return false;
  return (Array.isArray(need) ? need : [need]).some(c => state.perms.has(c));
}
function hasPerm(code){ return state.isAdmin || state.perms.has(code); }
function canChange(page){
  if(state.isAdmin) return true;
  if(state.userPageChangePermissions.has(page)) return state.userPageChangePermissions.get(page);
  if(state.rolePageChangePermissions.has(page)) return state.rolePageChangePermissions.get(page);
  const need = PAGE_CHANGE_PERM[page];
  if(!need) return false;
  return (Array.isArray(need) ? need : [need]).some(code => hasPerm(code));
}
window.dvmsCanChange = () => canChange(state.page);

/* ---- Small helpers ------------------------------------------------------ */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));
let deferredInstallPrompt = null;

function showInstallHelp(){
  const isAppleMobile = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instructions = isAppleMobile
    ? `<p>iPhone / iPad वर App म्हणून वापरण्यासाठी:</p><ol><li>ही website <b>Safari</b> मध्ये उघडा.</li><li>खालील <b>Share</b> बटण (चौकोनातून वर जाणारा बाण) टॅप करा.</li><li><b>Add to Home Screen</b> निवडा. पर्याय दिसत नसेल तर Share menu खाली scroll करा.</li><li><b>Add</b> टॅप करा. KCPL DVMS चे icon Home Screen वर दिसेल; तेथून App उघडा.</li></ol>`
    : `<ol><li>Open this website in Chrome or your browser's menu.</li><li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Confirm the installation prompt.</li></ol>`;
  openModal(`<div class="modal-bg" id="pwaInstallBg"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="pwaInstallTitle">
    <div class="panel-head"><h3 id="pwaInstallTitle">${isAppleMobile ? "iPhone / iPad वर App Install करा" : "Install KCPL DVMS"}</h3><button class="icon-btn" type="button" id="pwaInstallClose" aria-label="Close">×</button></div>
    <p>${isAppleMobile ? "ही सुविधा वापरण्यासाठी website Safari मध्ये आणि HTTPS पत्त्यावर उघडा." : "For installation, open the secure website address (HTTPS) in a supported browser."}</p>${instructions}
    <button class="primary-btn" type="button" id="pwaInstallDone">${isAppleMobile ? "समजले" : "Done"}</button></div></div>`);
  const close = () => closeModal();
  $("pwaInstallClose").addEventListener("click", close);
  $("pwaInstallDone").addEventListener("click", close);
  $("pwaInstallBg").addEventListener("click", event => { if(event.target.id === "pwaInstallBg") close(); });
}

function initPwaInstall(){
  const buttons = [...document.querySelectorAll("[data-pwa-install]")];
  const installed = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const updateButtons = () => buttons.forEach(button => { button.hidden = installed(); });
  buttons.forEach(button => button.addEventListener("click", async () => {
    if(!deferredInstallPrompt){ showInstallHelp(); return; }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if(choice.outcome === "accepted") buttons.forEach(item => { item.hidden = true; });
    } catch(error) {
      console.warn("The app install prompt could not be opened.", error);
      showInstallHelp();
    }
  }));
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateButtons();
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    buttons.forEach(button => { button.hidden = true; });
  });
  updateButtons();
}
class Raw { constructor(html){ this.html = html; } }
const raw = html => new Raw(html);                 // mark trusted HTML for table cells
const isBlank = v => v === null || v === undefined || v === "";
const store = {
  get(k){ try { return localStorage.getItem(k); } catch { return null; } },
  set(k,v){ try { localStorage.setItem(k,v); } catch { /* private mode */ } }
};

function cell(v){ return v instanceof Raw ? v.html : (isBlank(v) ? "-" : esc(v)); }
function table(headers, rows, footer){
  if(!rows.length) return emptyState("No records found.");
  const foot = footer ? `<tfoot><tr>${footer.map(c => `<td>${cell(c)}</td>`).join("")}</tr></tfoot>` : "";
  return `<table><thead><tr>${headers.map((h,i) => `<th scope="col" ${String(h).trim() && !["✓","Edit","Action"].includes(String(h).trim()) ? `data-sort-index="${i}" tabindex="0" aria-sort="none"` : ""}>${esc(h)}</th>`).join("")}</tr></thead><tbody>${
    rows.map(r => `<tr>${r.map(c => `<td>${cell(c)}</td>`).join("")}</tr>`).join("")}</tbody>${foot}</table>`;
}
const PAGED_TABLE_SORT = new WeakMap();
const tableSortCollator = new Intl.Collator("en", {numeric:true, sensitivity:"base"});
function tableSortText(value){
  if(value instanceof Raw){ const t = document.createElement("template"); t.innerHTML = value.html; return t.content.textContent.trim(); }
  return String(value ?? "").trim();
}
function tableSortValue(value, heading){
  const text = tableSortText(value);
  if(!text || text === "-") return {type:0, value:""};
  if(/date|time/i.test(heading)){
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*(\d{1,2}):(\d{2})\s*(am|pm))?$/i.exec(text);
    if(m){ let hour = Number(m[4] || 0); const period = (m[6] || "").toLowerCase();
      if(period === "pm" && hour < 12) hour += 12; if(period === "am" && hour === 12) hour = 0;
      const d = new Date(Number(m[3]),Number(m[2])-1,Number(m[1]),hour,Number(m[5] || 0));
      if(d.getFullYear() === Number(m[3]) && d.getMonth() === Number(m[2])-1 && d.getDate() === Number(m[1])) return {type:1, value:d.getTime()}; }
    const d = Date.parse(text); if(!Number.isNaN(d)) return {type:1, value:d};
  }
  const m = /^(-?\d+(?:\.\d+)?)\s*(Cr|L|K)?%?$/i.exec(text.replace(/[₹,\s]/g,""));
  if(m){ const scale = {cr:1e7,l:1e5,k:1e3}; return {type:2, value:Number(m[1]) * (scale[(m[2] || "").toLowerCase()] || 1)}; }
  return {type:3, value:text};
}
function compareTableValues(a,b,heading,direction){
  const x = tableSortValue(a,heading), y = tableSortValue(b,heading);
  if(x.type !== y.type) return (x.type - y.type) * direction;
  const cmp = x.type === 3 ? tableSortCollator.compare(x.value,y.value) : x.value < y.value ? -1 : x.value > y.value ? 1 : 0;
  return cmp * direction;
}
function tableHeaderIndex(th){
  const explicit = Number(th.dataset.sortIndex); if(th.dataset.sortIndex !== undefined && Number.isInteger(explicit)) return explicit;
  const head = th.closest("thead"); if(!head) return th.cellIndex;
  const occupied = [];
  for(let r=0;r<head.rows.length;r++){
    occupied[r] ||= []; let c=0;
    for(const cell of head.rows[r].cells){
      while(occupied[r][c]) c++;
      const start=c, rs=cell.rowSpan || 1, cs=cell.colSpan || 1;
      for(let rr=r;rr<Math.min(head.rows.length,r+rs);rr++){ occupied[rr] ||= []; for(let cc=start;cc<start+cs;cc++) occupied[rr][cc]=true; }
      if(cell === th) return start;
      c += cs;
    }
  }
  return th.cellIndex;
}
function sortTableByHeader(th){
  const tableEl = th.closest("table"), heading = th.textContent.trim(); if(!tableEl || !heading || ["✓","edit","action"].includes(heading.toLowerCase())) return;
  const index = tableHeaderIndex(th), direction = th.dataset.sortDirection === "asc" ? "desc" : "asc", sign = direction === "asc" ? 1 : -1;
  tableEl.querySelectorAll("thead th").forEach(h => { h.removeAttribute("data-sort-direction"); h.setAttribute("aria-sort","none"); });
  th.dataset.sortIndex = String(index); th.dataset.sortDirection = direction; th.setAttribute("aria-sort", direction === "asc" ? "ascending" : "descending");
  const paged = PAGED_TABLE_SORT.get(tableEl);
  if(paged){ paged.setSort(index, sign); return; }
  const body = tableEl.tBodies[0]; if(!body) return;
  [...body.rows].map((row,i) => ({row,i})).sort((a,b) => compareTableValues(a.row.cells[index]?.textContent,b.row.cells[index]?.textContent,heading,sign) || a.i-b.i).forEach(x => body.appendChild(x.row));
}
document.addEventListener("click", e => { const th=e.target.closest?.("th"); if(th) sortTableByHeader(th); });
document.addEventListener("keydown", e => { const th=e.target.closest?.("th"); if(th && (e.key === "Enter" || e.key === " ")){ e.preventDefault(); sortTableByHeader(th); } });
function emptyState(text){ return `<div class="empty-state"><div class="empty-icon">⌁</div><p>${esc(text)}</p></div>`; }
// Short Indian format for dashboard cards: 22,06,743.96 -> ₹ 22.07 L, 1,25,00,000 -> ₹ 1.25 Cr
function moneyShort(v){
  if(!hasPerm("value.view")) return "—";
  const n = Number(v || 0), a = Math.abs(n), s = n < 0 ? "-" : "", f = (x, u) => `${s}₹ ${Number(x.toFixed(2))} ${u}`;
  if(a >= 1e7) return f(a / 1e7, "Cr"); if(a >= 1e5) return f(a / 1e5, "L"); if(a >= 1e3) return f(a / 1e3, "K");
  return `${s}₹ ${Math.round(a).toLocaleString("en-IN")}`;
}
function money(v){ return hasPerm("value.view") ? "₹ " + Number(v || 0).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2}) : "—"; }
function fmtDT(v){
  if(!v) return "-";
  const d = new Date(v); if(isNaN(d)) return String(v);
  return `${fmtD(d)}, ${d.toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true})}`;
}
function fmtD(v){
  if(!v) return "-";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  const d = m ? new Date(+m[1], +m[2]-1, +m[3]) : new Date(v);   // date-only values must not shift with timezone
  return isNaN(d) ? String(v) : `${String(d.getDate()).padStart(2,"0")}/${String(d.getMonth()+1).padStart(2,"0")}/${d.getFullYear()}`;
}
function todayLocal(){
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function fmtCell(type, v){
  if(isBlank(v)) return "-";
  switch(type){
    case "money": return money(v);
    case "num": return Number(v).toLocaleString("en-IN");
    case "date": return fmtD(v);
    case "datetime": return fmtDT(v);
    default: return v;
  }
}
function statusClass(s){
  const k = String(s || "").toLowerCase();
  if(k.includes("cancel")) return "cancelled";
  if(k.includes("allot")) return "allotment";
  if(k.includes("pending")) return "warn";
  if(k.includes("transit")) return "info";
  if(k.includes("tally") || /not[\s\-_\/]*deliver|undeliver/.test(k) || k.includes("bill") || k.includes("sales") || k.includes("sold")) return "purple";   // Tally Done
  if(k.includes("deliver")) return "ok";
  if(k.includes("stock") || k.includes("available")) return "stock";
  return "neutral";
}
function statusLabel(s){ return String(s || "-").toLowerCase() === "in stock" ? "Free Stock" : String(s || "-"); }
function statusBadge(s){ return !String(s || "").trim() || String(s).trim() === "-" ? raw("-") : raw(`<span class="badge ${statusClass(s)}">${esc(statusLabel(s))}</span>`); }
function movementTypeBadge(s){ const type = String(s || "").trim().toUpperCase(); return ["IN","OUT"].includes(type) ? raw(`<span class="badge dashboard-movement-${type.toLowerCase()}">${type}</span>`) : type || "-"; }
// PostgREST .or()/.ilike values: remove characters that break the filter grammar
function cleanQuery(q){ return String(q || "").replace(/[,()%*\\:"']/g," ").replace(/\s+/g," ").trim(); }

/* A successful save briefly confirms itself on the button that started the operation. */
let lastSaveBtn = null, lastSaveAt = 0;
const SAVE_ACTION = /\b(save|import|done|update|apply|create|complete|add)\b/i;
function rememberSaveButton(b){
  if(b && SAVE_ACTION.test(b.textContent || "")){ lastSaveBtn = b; lastSaveAt = Date.now(); }
}
document.addEventListener("click", e => {
  lastSaveBtn = null;
  rememberSaveButton(e.target.closest?.("button"));
}, true);
document.addEventListener("submit", e => {
  lastSaveBtn = null;
  rememberSaveButton(e.submitter || e.target.querySelector?.('button[type="submit"],button:not([type])'));
}, true);
function markSaved(){
  const b = lastSaveBtn;
  if(!b || Date.now() - lastSaveAt > 60000 || b.dataset.savedShown) return;
  setTimeout(() => {                                   // after the handler's own "finally" has restored the label
    if(!b.isConnected || b.dataset.savedShown) return;
    const orig = b.textContent; b.dataset.savedShown = "1"; b.textContent = /import/i.test(orig) ? "✓ Imported" : "✓ Saved"; b.classList.add("is-saved");
    setTimeout(() => { if(b.isConnected){ b.textContent = orig; b.classList.remove("is-saved"); } delete b.dataset.savedShown; }, 2500);
  }, 80);
  lastSaveBtn = null;
}
function toast(msg, type = "info"){
  if(type === "error") lastSaveBtn = null;
  if(type === "success") markSaved();
  let box = $("toastBox");
  if(!box){
    box = document.createElement("div");
    box.id = "toastBox"; box.setAttribute("role","status"); box.setAttribute("aria-live","polite");
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = "toast " + type; t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), type === "error" ? 7000 : 3500);
}

async function fetchAll(build, {page = 2000, max = 20000} = {}){
  if(max <= 0) return [];
  const out = [];
  const first = await build().range(0, Math.min(page - 1, max - 1));
  if(first.error) throw first.error;
  out.push(...(first.data || []));
  if(!first.data || first.data.length < page) return out;
  const batchSize = page * 6;
  for(let batchFrom = page; batchFrom < max; batchFrom += batchSize){
    const pages = [];
    for(let from = batchFrom; from < Math.min(batchFrom + batchSize, max); from += page){
      pages.push(build().range(from, Math.min(from + page - 1, max - 1)));
    }
    const results = await Promise.all(pages);
    let reachedEnd = false;
    for(const {data, error} of results){
      if(error) throw error;
      out.push(...(data || []));
      if(!data || data.length < page){ reachedEnd = true; break; }
    }
    if(reachedEnd) break;
  }
  return out;
}
async function getLocations(force = false){
  if(state.locations && !force) return state.locations;
  const r = await state.db.from("locations").select("id,location_name,location_code,active").order("location_name");
  if(r.error) throw r.error;
  state.locations = (r.data || []).sort((a,b) => compareLocationNames(a.location_name,b.location_name));
  return state.locations;
}
const LOCATION_PRIORITY = ["Bhilarewadi","SSRD","Kharadi","Aundh","Khedshivapur","Shirur","Fatimanagar","Kondhwa","Bhosari","Hadapsar","Talegaon"];
const LOCATION_RANK = new Map(LOCATION_PRIORITY.map((name,index) => [name.toLowerCase(),index]));
function compareLocationNames(a,b){
  const x = String(a || "").trim(), y = String(b || "").trim(), xi = LOCATION_RANK.get(x.toLowerCase()), yi = LOCATION_RANK.get(y.toLowerCase());
  if(x.toLowerCase() === "bopodi" || y.toLowerCase() === "bopodi")
    return x.toLowerCase() === "bopodi" ? (y.toLowerCase() === "bopodi" ? 0 : 1) : -1;
  if(xi !== undefined || yi !== undefined) return (xi ?? Infinity) - (yi ?? Infinity);
  return x.localeCompare(y);
}
const sortLocationNames = names => [...names].sort(compareLocationNames);
const locationDisplayName = value => String(value || "").trim().replace(/\s+/g," ");
function matchLocationName(value){
  const name = locationDisplayName(value);
  if(!name) return null;
  const match = (state.locations || []).find(location =>
    locationDisplayName(location.location_name).toLowerCase() === name.toLowerCase()
  );
  return match ? locationDisplayName(match.location_name) : null;
}
function canonicalLocationName(value){
  if(isBhilarewadiLocationName(value)) return "Bhilarewadi";
  return matchLocationName(value) || locationDisplayName(value);
}
function locationOptionsMarkup(selected = "", blankLabel = "— Select location —"){
  const locations = (state.locations || []).filter(location => location.active !== false)
    .sort((a,b) => compareLocationNames(a.location_name,b.location_name));
  const current = canonicalLocationName(selected);
  const names = [...new Map(locations.map(location => {
    const name = locationDisplayName(location.location_name);
    return [name.toLowerCase(),name];
  })).values()];
  if(current && !names.some(name => name.toLowerCase() === current.toLowerCase())) names.push(current);
  return `<option value="">${esc(blankLabel)}</option>` + sortLocationNames(new Set(names)).map(name =>
    `<option value="${esc(name)}" ${name === current ? "selected" : ""}>${esc(name)}</option>`
  ).join("");
}
function locName(id){ return state.locations?.find(l => l.id === id)?.location_name || "-"; }
function profileLocationIds(profile = state.profile){
  let ids = profile?.location_ids;
  if(typeof ids === "string"){
    try { ids = JSON.parse(ids); } catch { ids = []; }
  }
  if(!Array.isArray(ids)) ids = [];
  if(profile?.location_id && !ids.includes(profile.location_id)) ids.unshift(profile.location_id);
  return [...new Set(ids.filter(Boolean).map(String))];
}
function profileLocationNames(profile = state.profile){
  const ids = new Set(profileLocationIds(profile));
  return sortLocationNames((state.locations || []).filter(location => ids.has(String(location.id))).map(location => location.location_name));
}
function locationAccessMarkup(locations, selectedIds = [], allLocations = false, primaryLocationId = null){
  const selected = new Set((Array.isArray(selectedIds) ? selectedIds : []).map(String));
  const initialDefault = selected.has(String(primaryLocationId || "")) ? String(primaryLocationId) : [...selected][0] || (allLocations ? String(locations[0]?.id || "") : "");
  return `<div class="location-access-options"><label class="check-row"><input type="checkbox" name="all_locations" value="true" data-all-locations ${allLocations ? "checked" : ""}> All Locations</label>
    <p class="form-help">Select multiple locations as needed. The default location is used for dashboard defaults; leave all unchecked for no location access.</p>
    <div class="location-access-list">${locations.map(location => `<label class="check-row"><input type="checkbox" name="location_ids" value="${esc(location.id)}" ${allLocations || selected.has(String(location.id)) ? "checked" : ""}> ${esc(location.location_name)}</label>`).join("")}</div>
    <label class="location-default-label">Default dashboard location<select name="default_location_id" data-default-location><option value="">Select default location</option>${locations.filter(location => allLocations || selected.has(String(location.id))).map(location => `<option value="${esc(location.id)}" ${String(location.id) === initialDefault ? "selected" : ""}>${esc(location.location_name)}</option>`).join("")}</select></label></div>`;
}
function bindLocationAccessControls(root){
  const all = root.querySelector("[data-all-locations]");
  const locations = [...root.querySelectorAll('input[name="location_ids"]')];
  const defaultSelect = root.querySelector("[data-default-location]");
  if(!all) return;
  const updateDefaults = () => {
    const selected = locations.filter(input => input.checked);
    all.checked = selected.length > 0 && selected.length === locations.length;
    const current = defaultSelect.value;
    defaultSelect.innerHTML = `<option value="">Select default location</option>` + selected.map(input => {
      const label = input.closest("label")?.textContent.trim() || input.value;
      return `<option value="${esc(input.value)}">${esc(label)}</option>`;
    }).join("");
    if(selected.some(input => input.value === current)) defaultSelect.value = current;
    else if(selected.length) defaultSelect.value = selected[0].value;
  };
  locations.forEach(input => input.addEventListener("change", updateDefaults));
  all.addEventListener("change", () => {
    locations.forEach(input => { input.checked = all.checked; });
    updateDefaults();
  });
}
function userDefaultLocationName(){
  if(state.isAdmin || state.profile?.all_locations) return "";
  const id = state.profile?.location_id || profileLocationIds()[0];
  return id ? state.locations?.find(location => String(location.id) === String(id))?.location_name || "" : "";
}

const VENDOR_LIBRARY_URLS = {
  xlsx:"https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
  exceljs:"https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js"
};
const VENDOR_LIBRARY_PROMISES = new Map();
function ensureVendorLibrary(name){
  const globalName = name === "xlsx" ? "XLSX" : name === "exceljs" ? "ExcelJS" : null;
  const url = VENDOR_LIBRARY_URLS[name];
  if(!globalName || !url) return Promise.reject(new Error(`Unknown external library: ${name}`));
  if(window[globalName]) return Promise.resolve(window[globalName]);
  if(VENDOR_LIBRARY_PROMISES.has(name)) return VENDOR_LIBRARY_PROMISES.get(name);
  const promise = new Promise((resolve,reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => window[globalName]
      ? resolve(window[globalName])
      : reject(new Error(`${name} library loaded without its expected API.`));
    script.onerror = () => reject(new Error(`Could not load ${name} library. Check your internet connection and try again.`));
    document.head.appendChild(script);
  }).catch(error => {
    VENDOR_LIBRARY_PROMISES.delete(name);
    throw error;
  });
  VENDOR_LIBRARY_PROMISES.set(name,promise);
  return promise;
}
async function exportSheet(filename, headers, rows){
  try {
    await ensureVendorLibrary("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Data");
    sheet.addRows([headers,...rows]);
    sheet.getRow(1).height = 22;
    sheet.getRow(1).eachCell(cell => {
      cell.font = {name:"Arial",size:10,bold:true,color:{argb:"FF17365D"}};
      cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FFD9E5F0"}};
      cell.alignment = {vertical:"middle"};
    });
    sheet.eachRow((row,rowNumber) => {
      if(rowNumber === 1) return;
      row.eachCell(cell => {
        cell.font = {name:"Arial",size:10,color:{argb:"FF1F2937"}};
      });
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}-${todayLocal()}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch(err){
    console.error("Could not export formatted spreadsheet.",err);
    toast("Could not export spreadsheet: " + (err.message || err),"error");
  }
}
// Shared by dashboard windows, gate edit dialogs, IN-details. Creates #modal if the page has none.
function openModal(html){ let m = $("modal"); if(!m){ m = document.createElement("div"); m.id = "modal"; document.body.appendChild(m); } m.innerHTML = html; }
function closeModal(){ const m = $("modal"); if(m) m.innerHTML = ""; }
async function logAudit(action, module, entityType, entityId, details){   // best effort; only Admin can insert (RLS)
  try {
    await state.db.from("audit_logs").insert({
      actor_id: state.user?.id, actor_username: state.profile?.username || null, action, module,
      entity_type: entityType || null, entity_id: entityId ? String(entityId) : null,
      details: details ? JSON.stringify(details) : null
    });
  } catch { /* ignore */ }
}

/* ---- Auth ---------------------------------------------------------------- */
function mysqlReady(){
  return !!(window.mysqlClient && window.APP_CONFIG && window.APP_CONFIG.backend === "mysql");
}
function normalizeUsername(v){ return String(v || "").trim().toLowerCase().replace(/\s+/g,""); }
function usernameToAuthEmail(username){
  const u = normalizeUsername(username);
  const map = (window.APP_CONFIG && window.APP_CONFIG.usernameEmailMap) || {};
  if(map[u]) return map[u];                              // bootstrap Admin account
  return `${u}@login.kotharihyundai.local`;              // users created by the create-user Edge Function
}
function setConnection(ok){
  $("connectionDot").className = "dot " + (ok ? "online" : "offline");
  $("connectionText").textContent = ok ? "MySQL connected" : "MySQL not configured";
}
function setLoginMessage(text, type){ const el = $("loginMessage"); el.textContent = text; el.className = "message" + (type ? " " + type : ""); }
async function init(){
  initPwaInstall();
  // Bind UI first: a slow getSession() must never leave the form unbound (form would reload the page).
  $("loginForm").addEventListener("submit", login);
  $("logoutBtn").addEventListener("click", logout);
  window.addEventListener("mysql-auth-expired", () => {
    if(!state.user) return;
    showLogin();
    setLoginMessage("Your session expired. Please sign in again.","error");
  });
  $("refreshBtn").addEventListener("click", async event => {
    const button = event.currentTarget;
    if(button.disabled) return;
    button.disabled = true;
    button.setAttribute("aria-busy","true");
    try {
      if(state.page === "dashboard" && typeof refreshDashboardLiveData === "function")
        await refreshDashboardLiveData(true);
      else {
        invalidateVehicleCache();
        invalidateGateMovementCache();
        await loadPage(state.page);
      }
    } finally {
      button.removeAttribute("aria-busy");
      button.disabled = false;
    }
  });
  $("mobileMenu").addEventListener("click", () => document.querySelector(".sidebar").classList.toggle("open"));
  document.addEventListener("click", e => {
    const sb = document.querySelector(".sidebar");
    if(sb.classList.contains("open") && !e.target.closest(".sidebar, #mobileMenu")) sb.classList.remove("open");
  });

  if(!mysqlReady()){ setConnection(false); return; }
  state.db = window.mysqlClient.createClient();
  state.connected = true;
  setConnection(true);

  // Do NOT await MySQL calls inside this callback (PHP API requests can be delayed) — defer with setTimeout.
  state.db.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if(event === "SIGNED_OUT") { showLogin(); return; }
      if(session && (event === "SIGNED_IN" || event === "INITIAL_SESSION") && state.user?.id !== session.user.id) showApp(session.user);
      // TOKEN_REFRESHED / USER_UPDATED intentionally do nothing: they must not reset the current page.
    }, 0);
  });
  const {data:{session}} = await state.db.auth.getSession();
  if(session && state.user?.id !== session.user.id) showApp(session.user);
}

async function login(e){
  e.preventDefault();
  const username = normalizeUsername($("username").value);
  const password = $("password").value;
  const btn = e.target.querySelector("button[type=submit]");
  if(!state.db){ setLoginMessage("MySQL backend is not configured.","error"); return; }
  if(!username || !password){ setLoginMessage("Enter username and password.","error"); return; }
  btn.disabled = true;
  setLoginMessage("Signing in...");
  try {
    const {data,error} = await state.db.auth.signInWithPassword({username,password});
    if(error){ setLoginMessage(error.message || "Invalid username or password.","error"); return; }
    if(!data?.user){ setLoginMessage("Login session could not be created.","error"); return; }
    $("password").value = "";
    await showApp(data.user);
  } catch(err){
    console.error(err);
    setLoginMessage("Cannot reach the server. Check the PHP/MySQL setup.","error");
  } finally { btn.disabled = false; }
}
async function logout(){
  if(state.db) await state.db.auth.signOut({scope:"local"});
  showLogin();
}
function showLogin(){
  appRenderRequestId++;
  state.pageRequestId++;
  invalidateVehicleCache();
  invalidateGateMovementCache();
  state.page = null;
  state.loadingPage = null;
  state.loadingPagePromise = null;
  state.user = null; state.profile = null; state.role = ""; state.isAdmin = false; state.perms = new Set(); state.userPagePermissions = new Map(); state.rolePagePermissions = new Map(); state.locations = null; state.settings = null;
  $("loginView").classList.remove("hidden");
  $("appView").classList.add("hidden");
  $("content").innerHTML = "";
}

async function showApp(user){
  const renderRequestId = ++appRenderRequestId;
  if(state.user?.id !== user.id){
    invalidateVehicleCache();
    invalidateGateMovementCache();
  }
  state.pageRequestId++;
  state.page = null;
  state.loadingPage = null;
  state.loadingPagePromise = null;
  state.user = user;
  $("loginView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("content").innerHTML = `<div class="panel dashboard-loading">${emptyState("Loading dashboard…")}</div>`;
  const displayName = user.user_metadata?.full_name || user.user_metadata?.username || "User";
  let p;
  try {
    p = await state.db.from("user_profiles")
      .select("username,full_name,active,role_id,location_id,location_ids,all_locations,roles(name)").eq("id", user.id).maybeSingle();
  } catch(err){
    if(renderRequestId !== appRenderRequestId || state.user?.id !== user.id) return;
    console.error("Could not load the signed-in user's profile.", err);
    await state.db.auth.signOut({scope:"local"});
    showLogin();
    setLoginMessage("Could not load your user profile. Check the database connection and profile permissions, then contact Admin.","error");
    return;
  }
  if(renderRequestId !== appRenderRequestId || state.user?.id !== user.id) return;
  if(p.error || !p.data){
    if(p.error) console.error("Could not load the signed-in user's profile:", p.error.message);
    await state.db.auth.signOut({scope:"local"});
    showLogin();
    setLoginMessage(p.error
      ? "Could not load your user profile. Check the database connection and profile permissions, then contact Admin."
      : "No user profile is linked to this login. Ask Admin to run the database setup and link your account.","error");
    return;
  }
  if(p.data.active === false){
    await state.db.auth.signOut({scope:"local"});
    showLogin();
    setLoginMessage("This user is inactive. Contact Admin.","error");
    return;
  }
  state.profile = p.data;
  state.role = p.data.roles?.name || "";
  if(!state.role){
    await state.db.auth.signOut({scope:"local"});
    showLogin();
    setLoginMessage("No role is assigned to this user. Ask Admin to assign a role.","error");
    return;
  }
  const userName = p.data.full_name || p.data.username || displayName;

  const prepareApp = async () => {
    const startupTasks = [getLocations(true), loadPermissions()];
    if(typeof loadSettings === "function") startupTasks.push(loadSettings());
    await Promise.all(startupTasks);
    if(can("dashboard")){
      const vehicles = dashboardVehicles();
      void dashboardGateRowsFallback(vehicles, false);
    }
  };
  try {
    await prepareApp();
  } catch(firstError) {
    if(renderRequestId !== appRenderRequestId || state.user?.id !== user.id) return;
    console.warn("App startup data load failed; retrying once.", firstError);
    await new Promise(resolve => setTimeout(resolve, 500));
    try {
      await prepareApp();
    } catch(retryError) {
      if(renderRequestId !== appRenderRequestId || state.user?.id !== user.id) return;
      console.error("Could not prepare the signed-in app.", retryError);
      $("content").innerHTML = `<div class="panel"><div class="notice"><b>Dashboard could not start</b><p>${esc(retryError.message || retryError)}</p><button class="primary-btn" type="button" id="appStartupRetry">Retry</button></div></div>`;
      $("appStartupRetry").addEventListener("click", () => showApp(user));
      return;
    }
  }
  if(renderRequestId !== appRenderRequestId || state.user?.id !== user.id) return;
  $("userName").textContent = userName;
  $("userName").title = state.role || "No role";
  renderNav();
  const first = can("dashboard") ? "dashboard" : firstAllowedPage();
  if(first){
    await navigate(first);
    if(first === "dashboard" && $("content").textContent.includes("Could not load this page")){
      await new Promise(resolve => setTimeout(resolve, 500));
      if(renderRequestId === appRenderRequestId && state.user?.id === user.id){
        state.page = null;
        await navigate("dashboard");
      }
    }
  }
  else $("content").innerHTML = `<div class="panel"><div class="notice"><b>No access</b><p>Your account has no role or permissions yet. Contact Admin.</p></div></div>`;
}

async function loadPermissions(){
  const role = String(state.role || "").trim().toLowerCase();
  state.isAdmin = role === "admin";
  state.userPagePermissions = new Map();
  state.rolePagePermissions = new Map();
  state.userPageChangePermissions = new Map();
  state.rolePageChangePermissions = new Map();
  if(state.isAdmin){ state.perms = new Set(ALL_PERMS); return; }
  let codes = [], roleRows = [];
  if(state.profile?.role_id){
    const r = await state.db.from("role_permissions").select("permission_id,allowed,permissions(code)").eq("role_id", state.profile.role_id);
    if(!r.error){
      roleRows = r.data || [];
      roleRows.forEach(row => {
        const code = row.permissions?.code;
        const pagePermission = code?.match(/^page\.(.+)\.(view|change)$/);
        if(pagePermission){
          const target = pagePermission[2] === "change" ? state.rolePageChangePermissions : state.rolePagePermissions;
          target.set(pagePermission[1], row.allowed === true || Number(row.allowed) === 1);
        } else if(code?.startsWith("page.")) state.rolePagePermissions.set(code.slice(5), row.allowed === true || Number(row.allowed) === 1);
      });
      codes = roleRows.filter(row => row.allowed === undefined || row.allowed === true || Number(row.allowed) === 1)
        .map(x => x.permissions?.code).filter(code => code && !code.startsWith("page."));
    }
  }
  if(!roleRows.some(row => !row.permissions?.code?.startsWith("page."))) codes = DEFAULT_PERMS[role] || DEFAULT_PERMS.viewer;
  if(role === "gate operator" && !codes.includes("dashboard.view")) codes.push("dashboard.view");
  const base = new Set(codes);
  if(state.user?.id){
    const overrides = await state.db.from("user_permissions").select("permission_id,allowed,permissions(code)").eq("user_id", state.user.id);
    if(!overrides.error) (overrides.data || []).forEach(row => {
      const code = row.permissions?.code;
      if(!code) return;
      const allowed = row.allowed === true || Number(row.allowed) === 1;
      const pagePermission = code.match(/^page\.(.+)\.(view|change)$/);
      if(pagePermission){
        const target = pagePermission[2] === "change" ? state.userPageChangePermissions : state.userPagePermissions;
        target.set(pagePermission[1], allowed);
      } else if(code.startsWith("page.")){
        state.userPagePermissions.set(code.slice(5), allowed);
      } else if(allowed){
        base.add(code);
      } else {
        base.delete(code);
      }
    });
  }
  state.perms = base;
}
function firstAllowedPage(){
  for(const g of MENU) for(const [id] of g.items) if(can(id)) return id;
  return null;
}

/* ---- Navigation ---------------------------------------------------------- */
function renderNav(){
  const groups = MENU.map(g => ({...g, items:g.items.filter(([id]) => can(id))})).filter(g => g.items.length);
  $("nav").innerHTML = groups.map((group, gi) => {
    const key = "nav-open-" + group.section.replace(/\W+/g,"-").toLowerCase();
    const collapsible = group.collapsible !== false && group.items.length > 0;
    return `<div class="nav-group ${collapsible ? "nav-collapsible" : ""}" data-nav-group="${key}">
      <button class="nav-label nav-label-btn ${collapsible ? "" : "main-direct"}" type="button" data-nav-toggle="${key}" ${collapsible ? 'aria-expanded="false"' : "disabled"}>
        <span class="nav-section-title">${esc(group.section)}</span>${collapsible ? '<span class="nav-chevron">⌄</span>' : ""}
      </button>
      <div class="nav-submenu" data-nav-submenu="${key}">
        ${group.items.map(([id,label,icon]) => `<button class="nav-item" type="button" data-page="${id}" title="${esc(label)}"><span class="nav-item-icon">${icon}</span><span class="nav-item-text">${esc(label)}</span></button>`).join("")}
      </div></div>`;
  }).join("");

  const collapsibles = [...document.querySelectorAll(".nav-collapsible")];
  const setOpen = (g, open) => {
    g.classList.toggle("collapsed", !open);
    g.querySelector("[data-nav-toggle]")?.setAttribute("aria-expanded", String(open));
  };
  collapsibles.forEach(g => setOpen(g, store.get(g.dataset.navGroup) === "1"));
  collapsibles.forEach(g => g.querySelector("[data-nav-toggle]").addEventListener("click", () => {
    const willOpen = g.classList.contains("collapsed");
    collapsibles.forEach(x => { setOpen(x, x === g ? willOpen : false); store.set(x.dataset.navGroup, x === g && willOpen ? "1" : "0"); });
  }));
  document.querySelectorAll(".nav-item").forEach(btn => btn.addEventListener("click", () => navigate(btn.dataset.page)));
}
function navActive(){
  document.querySelectorAll(".nav-item").forEach(x => x.classList.toggle("active", x.dataset.page === state.page));
}
// Use navigate() (not loadPage) from buttons/links: it also syncs the sidebar highlight and open section.
function navigate(page){
  if(!page || !can(page)){ renderDenied(); return; }
  if(state.loadingPage === page && state.loadingPagePromise) return state.loadingPagePromise;
  if(state.page === page && document.querySelector(`.nav-item[data-page="${page}"]`) && $("content").childElementCount) return;
  state.page = page;
  const btn = document.querySelector(`.nav-item[data-page="${page}"]`);
  const parent = btn?.closest(".nav-collapsible");
  if(btn){                                   // Dashboard (no parent group) closes every section
    document.querySelectorAll(".nav-collapsible").forEach(g => {
      const open = g === parent;
      g.classList.toggle("collapsed", !open);
      g.querySelector("[data-nav-toggle]")?.setAttribute("aria-expanded", String(open));
      store.set(g.dataset.navGroup, open ? "1" : "0");
    });
  }
  document.querySelector(".sidebar")?.classList.remove("open");
  state.loadingPage = page;
  const requestId = ++state.pageRequestId;
  const promise = loadPage(page, requestId).finally(() => {
    if(state.pageRequestId === requestId){
      state.loadingPage = null;
      state.loadingPagePromise = null;
    }
  });
  state.loadingPagePromise = promise;
  return promise;
}
function renderDenied(){
  $("content").innerHTML = `<div class="panel"><div class="notice"><b>Access denied</b><p>Your role does not have permission for this page.</p></div></div>`;
}

async function loadPage(page, requestId = state.pageRequestId){
  if(requestId !== state.pageRequestId) return;
  state.page = page;
  navActive();
  if(!can(page)){ renderDenied(); return; }
  const item = MENU.flatMap(x => x.items).find(x => x[0] === page);
  $("pageTitle").textContent = item?.[1] || "Dashboard";
  $("pageSubtitle").textContent = "Digital Vehicle Management System";
  $("content").scrollTop = 0; window.scrollTo(0, 0);
  try {
    if(page !== "dashboard" && typeof stopDashboardAutoRefresh === "function") stopDashboardAutoRefresh();
    if(page === "dashboard") return await renderDashboard();
    if(["vehicles","search","status","allotment-vehicles"].includes(page)) return await renderVehicles(page);
    if(page === "timeline") return await renderTimeline();
    if(page === "documents" || page === "bhilarwadi-documents") return await renderDocuments();
    if(["data-import","order-import","purchase-import","manual-purchase","allotment-import","sales-import","delivery-import","import-history","import-data"].includes(page)) return await renderImport(page);
    if(["bhilarwadi","gate","gate-pass","register","allotment-entry"].includes(page)) return await renderGate(page);
    if(["delivery-entry","bulk-delivery","delivered"].includes(page)) return await renderDelivery(page);
    if(page.endsWith("-report")) return await renderReport(page);
    return await renderAdmin(page);
  } catch(err){
    console.error(err);
    $("content").innerHTML = `<div class="panel"><div class="notice"><b>Could not load this page</b><p>${esc(err.message || err)}</p><button class="primary-btn" type="button" id="pageRetryBtn">Retry</button></div></div>`;
    $("pageRetryBtn").addEventListener("click", () => {
      state.page = null;
      navigate(page);
    });
  }
}

function initPasswordEyes(){
  document.getElementById("profileBtn")?.addEventListener("click", openProfileMenu);
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-password-toggle]");
    if(!b) return;
    const input = document.getElementById(b.dataset.passwordToggle);
    if(!input) return;
    input.type = input.type === "password" ? "text" : "password";
    b.setAttribute("aria-label", input.type === "password" ? "Show password" : "Hide password");
    b.setAttribute("aria-pressed", String(input.type === "text"));
    b.textContent = input.type === "password" ? "👁" : "🙈";
    b.title = input.type === "password" ? "Show password" : "Hide password";
  });
}

function openProfileMenu(){
  const wrap = document.createElement("div");
  wrap.id = "profileMenuModal";
  const username = state.profile?.username || state.user?.user_metadata?.username || "";
  const name = state.profile?.full_name || "";
  wrap.innerHTML = `<div class="modal-bg"><div class="modal profile-menu"><div class="panel-head"><h3>Profile</h3><button class="icon-btn" type="button" id="profileClose">×</button></div><div class="profile-meta">${esc(username)}${state.role ? " • " + esc(state.role) : ""}</div><button type="button" class="profile-option" id="openProfileEdit">👤 Profile</button><button type="button" class="profile-option" id="openProfilePassword">🔒 Change Password</button></div></div>`;
  document.body.appendChild(wrap);
  const close=()=>wrap.remove();
  $("profileClose").onclick=close;
  $("openProfileEdit").onclick=()=>{ close(); openProfileEdit(); };
  $("openProfilePassword").onclick=()=>{ close(); openChangePassword(); };
}
async function openProfileEdit(){
  const wrap=document.createElement("div"); wrap.id="profileEditModal";
  const username=state.profile?.username || "", name=state.profile?.full_name || "";
  wrap.innerHTML=`<div class="modal-bg"><div class="modal"><div class="panel-head"><h3>Edit Profile</h3><button class="icon-btn" type="button" id="peClose">×</button></div><form id="peForm" class="form-grid"><div><label>USERNAME</label><input id="peUsername" value="${esc(username)}" required></div><div><label>NAME</label><input id="peName" value="${esc(name)}" required></div><div id="peMsg" class="message full"></div><div class="full form-actions"><button type="button" class="secondary-btn" id="peCancel">Cancel</button><button class="primary-btn" type="submit">Save Profile</button></div></form></div></div>`;
  document.body.appendChild(wrap);
  const close=()=>wrap.remove(); $("peClose").onclick=close; $("peCancel").onclick=close;
  $("peForm").onsubmit=async e=>{
    e.preventDefault(); const msg=$("peMsg"); const u=normalizeUsername($("peUsername").value), n=$("peName").value.trim();
    if(!u || !n){msg.textContent="Username and name are required.";msg.className="message error full";return;}
    const {data,error}=await state.db.rpc("update_my_profile",{p_username:u,p_full_name:n});
    if(error){msg.textContent=error.message;msg.className="message error full";return;}
    state.profile={...(state.profile||{}),username:data?.username||u,full_name:data?.full_name||n};
    $("userName").textContent=state.profile.full_name || state.profile.username;
    msg.textContent="Profile updated successfully.";msg.className="message success full";
    toast("Profile updated.","success");
    setTimeout(close,500);
  };
}

async function openChangePassword(){
  const wrap = document.createElement("div");
  wrap.id = "changePasswordModal";
  wrap.innerHTML = `<div class="modal-bg"><div class="modal"><div class="panel-head"><h3>Change Password</h3><button class="icon-btn" type="button" id="cpClose">×</button></div><form id="cpForm" class="form-grid"><div class="full"><label>NEW PASSWORD</label><div class="password-field"><input id="cpNew" type="password" minlength="6" required><button type="button" class="password-eye" data-password-toggle="cpNew">👁</button></div></div><div class="full"><label>CONFIRM PASSWORD</label><div class="password-field"><input id="cpConfirm" type="password" minlength="6" required><button type="button" class="password-eye" data-password-toggle="cpConfirm">👁</button></div></div><div id="cpMsg" class="message full"></div><div class="full form-actions"><button type="button" class="secondary-btn" id="cpCancel">Cancel</button><button class="primary-btn" type="submit">Change Password</button></div></form></div></div>`;
  document.body.appendChild(wrap);
  const close=()=>wrap.remove(); $("cpClose").onclick=close; $("cpCancel").onclick=close;
  $("cpForm").onsubmit=async e=>{ e.preventDefault(); const a=$("cpNew").value,b=$("cpConfirm").value,msg=$("cpMsg"); if(a.length<6){msg.textContent="Password must be at least 6 characters.";msg.className="message error full";return;} if(a!==b){msg.textContent="Passwords do not match.";msg.className="message error full";return;} const {error}=await state.db.auth.updateUser({password:a}); if(error){msg.textContent=error.message;msg.className="message error full";return;} msg.textContent="Password changed successfully. Please login again with your new password.";msg.className="message success full"; toast("Password updated.","success"); setTimeout(async()=>{ try{ await state.db.auth.signOut({scope:"global"}); }catch(_){} close(); showLogin(); setLoginMessage("Password changed successfully. Login with your new password.","success"); },900); };
}

document.addEventListener("DOMContentLoaded", () => { initPasswordEyes(); init(); });
