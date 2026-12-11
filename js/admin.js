"use strict";
/* ADMIN: users, permissions, roles, status, audit, settings */
async function renderAdmin(page){
  const sb = state.db, c = $("content");
  const head = t => `<div class="panel-head"><h3>${esc(t)}</h3></div>`;
  if(page === "users"){
    c.innerHTML = `<div class="panel">${head("Create User")}<form id="createUserForm" class="form-grid">
      <div><label>USERNAME</label><input name="username" required></div>
      <div><label>FULL NAME</label><input name="full_name" required></div>
      <div><label>EMAIL ADDRESS</label><input name="email" type="email" required autocomplete="email"></div>
      <div><label>PASSWORD</label><div class="password-field"><input id="newUserPassword" name="password" required type="password" minlength="6" maxlength="12" placeholder="6 to 12 characters"><button type="button" class="password-eye" data-password-toggle="newUserPassword" aria-label="Show password" title="Show password">👁</button></div></div>
      <div><label>ROLE</label><select name="role_id" id="newUserRole" required></select></div>
      <div class="full"><label>LOCATION ACCESS</label><div id="newUserLocation"></div></div>
      <div><label>STATUS</label><select name="active"><option value="true">Active</option><option value="false">Inactive</option></select></div>
      <div class="full form-actions"><button class="primary-btn" type="submit">Create User</button></div></form><div id="createUserMessage" class="message"></div></div>
      <div class="panel"><div class="panel-head"><h3>Users</h3></div><div id="usersTable" class="table-wrap"></div></div>
      <div class="panel" id="rolesPanel"></div><div id="modal"></div>`;
    const [roles, locs] = await Promise.all([sb.from("roles").select("id,name").order("name"), getLocations()]);
    $("newUserRole").innerHTML = `<option value="">Select role</option>` + (roles.data||[]).map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("");
    $("newUserLocation").innerHTML = locationAccessMarkup(locs.filter(l => l.active !== false));
    bindLocationAccessControls($("newUserLocation"));
    $("createUserForm").addEventListener("submit", createUser);
    renderRolesPanel();
    return loadUsers();
  }
  if(page === "assign-roles" || page === "user-status") return renderUserEditor(page);
  if(page === "permissions") return renderPermissions();
  if(page === "audit"){
    const r = await sb.from("audit_logs").select("*").order("created_at",{ascending:false}).limit(200);
    c.innerHTML = `<div class="panel"><div class="panel-head"><h3>Audit Logs</h3><button type="button" class="secondary-btn" id="clearAuditLogs" ${r.error ? "disabled" : ""}>Clear Logs</button></div><div class="table-wrap">${r.error ? emptyState(r.error.message) :
      table(["Time","User","Action","Module","Entity","Details"], (r.data||[]).map(x => [fmtDT(x.created_at),x.actor_username,x.action,x.module,x.entity_type,x.details]))}</div></div>`;
    $("clearAuditLogs").addEventListener("click", async event => {
      if(!confirm("Clear all Audit Logs? This permanently deletes every log entry and cannot be undone.")) return;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const deleted = await sb.from("audit_logs").delete().not("id","is",null).select("id");
        if(deleted.error) throw deleted.error;
        toast(`${deleted.data?.length || 0} audit log entries cleared.`,"success");
        await renderAdmin("audit");
      } catch(err){
        button.disabled = false;
        toast("Could not clear Audit Logs: " + (err.message || err),"error");
      }
    });
    return;
  }
  if(page === "locations") return renderLocationsAdmin();
  if(page === "data-manage") return renderDataManage();
  if(page === "backup-restore") return renderBackupRestore();
  if(["company","import-config","system-settings"].includes(page)) return renderSettingsPage(page);
  const t = {company:"Company","import-config":"Import Configuration","system-settings":"System Settings"}[page] || "Settings";
  c.innerHTML = `<div class="panel">${head(t)}<div class="notice"><b>Kothari Hyundai</b><p>No configurable options are defined for this section yet.</p></div></div>`;
}
async function createUser(e){
  e.preventDefault();
  const fd = new FormData(e.target), f = Object.fromEntries(fd.entries()), msg = $("createUserMessage");
  const say = (t, cls) => { msg.textContent = t; msg.className = "message " + (cls||""); };
  if(f.password.length < 6 || f.password.length > 12) return say("Password must be 6 to 12 characters.","error");
  const allLocations = fd.get("all_locations") === "true";
  const locationIds = allLocations ? [] : [...new Set(fd.getAll("location_ids").map(String).filter(Boolean))];
  const requestedDefault = String(fd.get("default_location_id") || "");
  const locationId = locationIds.includes(requestedDefault) ? requestedDefault : locationIds[0] || null;
  const {data:{session}} = await state.db.auth.getSession();
  if(!session) return say("Session expired. Please login again.","error");
  say("Creating user…");
  try {
    const res = await fetch(`api.php?action=create_user`, {method:"POST",
      headers:{"Content-Type":"application/json", "Authorization":`Bearer ${session.access_token}`},
      body:JSON.stringify({username:normalizeUsername(f.username), full_name:f.full_name.trim(), email:f.email.trim().toLowerCase(), password:f.password, role_id:f.role_id, location_id:locationId, location_ids:locationIds, all_locations:allLocations, active:f.active==="true"})});
    const responseText = await res.text();
    let out = {};
    try { out = responseText ? JSON.parse(responseText) : {}; }
    catch { out = {}; }
    if(!res.ok){
      const detail = out.error || out.message || responseText.trim();
      const safeDetail = String(detail || res.statusText || "No error details returned.").slice(0,500);
      return say(`User creation failed (HTTP ${res.status}): ${safeDetail}`,"error");
    }
    
    const createdId = out.user?.id;
    if(createdId){
      const savePwd = await state.db.from("user_profiles").update({password_display:f.password}).eq("id", createdId).select("id");
      if(savePwd.error) console.warn("Password display could not be saved:", savePwd.error.message);
    }
    say(`User ${out.user?.username || f.username} created.`,"success"); toast("User created.","success"); e.target.reset(); logAudit("CREATE_USER","users","user",out.user?.id,{username:f.username}); loadUsers();
  } catch(err){
    say("Cannot reach the create-user function: " + (err.message || err) + ". Check that it is deployed and that the network is available.","error");
  }
}
async function loadUsers(){
  if(!$("usersTable")) return;
  await getLocations();
  const [r, rl] = await Promise.all([state.db.from("user_profiles").select("id,username,full_name,email,password_display,active,created_at,role_id,roles(name),location_id,location_ids,all_locations").order("created_at",{ascending:false}),
    state.db.from("roles").select("id,name").order("name")]);
  const ad = state.isAdmin, list = r.data || [], roles = rl.data || [];
  const roleSel = x => raw(`<select class="inline-sel" data-u-role="${esc(x.id)}" ${ad ? "" : "disabled"}>${roles.map(o => `<option value="${esc(o.id)}" ${o.id === x.role_id ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>`);
  const statSel = x => raw(`<select class="inline-sel" data-u-active="${esc(x.id)}" ${ad ? "" : "disabled"}><option value="true" ${x.active === false ? "" : "selected"}>Active</option><option value="false" ${x.active === false ? "selected" : ""}>Inactive</option></select>`);
  const pwdCell = x => raw(`<div class="password-field table-password"><input id="pwd_${esc(x.id)}" type="password" value="${esc(x.password_display || "")}" placeholder="Not available" readonly autocomplete="new-password"><button type="button" class="password-eye" data-password-toggle="pwd_${esc(x.id)}" aria-label="Show password" aria-pressed="false" title="Show password">👁</button></div>`);
  $("usersTable").innerHTML = r.error ? emptyState(r.error.message) :
    table(["Username","Name","Email","Password","Role","Location","Status","Created",...(ad ? ["Action"] : [])], list.map((x,i) => [x.username,x.full_name,x.email||"-",pwdCell(x),roleSel(x),x.all_locations ? "All Locations" : profileLocationIds(x).length ? profileLocationIds(x).map(locName).join(", ") : "No location access",statSel(x),fmtDT(x.created_at),
      ...(ad ? [raw(`<button class="table-icon-btn" type="button" data-user-edit="${i}" title="Edit">✎</button><button class="table-icon-btn" type="button" data-user-reset="${i}" title="Reset password">↻</button><button class="table-icon-btn danger" type="button" data-user-del="${i}" title="Delete user">🗑</button>`)] : [])]));
  const box = $("usersTable");
  box.querySelectorAll("[data-user-edit]").forEach(b => b.addEventListener("click", () => openUserEdit(list[+b.dataset.userEdit])));
  box.querySelectorAll("[data-user-reset]").forEach(b => b.addEventListener("click", () => openUserPasswordReset(list[+b.dataset.userReset])));
  box.querySelectorAll("[data-user-del]").forEach(b => b.addEventListener("click", () => deleteUser(list[+b.dataset.userDel])));
  // Assign role / user status right in the list (saves instantly)
  const quick = (sel, mk) => box.querySelectorAll(sel).forEach(s => s.addEventListener("change", async () => {
    const id = s.dataset.uRole || s.dataset.uActive, patch = mk(s.value);
    if(state.user?.id === id && patch.active === false){ toast("You cannot deactivate yourself.","error"); return loadUsers(); }
    const x = await state.db.from("user_profiles").update(patch).eq("id", id).select("id");
    if(x.error || !x.data?.length){ toast(x.error ? x.error.message : "Not saved — only Admin can edit users.","error"); return loadUsers(); }
    logAudit("UPDATE_USER","users","user",id,patch); toast("Saved.","success");
  }));
  quick("[data-u-role]", v => ({role_id:v}));
  quick("[data-u-active]", v => ({active:v === "true"}));
}
async function updateUserCredentials(payload){
  const {data:{session}} = await state.db.auth.getSession();
  if(!session) return {error:"Session expired. Please login again."};
  const response = await fetch(`api.php?action=update_user_credentials`, {method:"POST",
    headers:{"Content-Type":"application/json","Authorization":`Bearer ${session.access_token}`},
    body:JSON.stringify(payload)});
  const result = await response.json().catch(() => ({}));
  return response.ok ? {data:result} : {error:result.error || "Unable to update user credentials."};
}
function openUserPasswordReset(user){
  if(!user || !state.isAdmin) return;
  openModal(`<div class="modal-bg"><div class="modal"><div class="panel-head"><h3>Reset Password — ${esc(user.username)}</h3><button class="icon-btn" type="button" id="modalClose" aria-label="Close">×</button></div>
    <form id="resetUserPasswordForm" class="form-grid"><div class="full"><label>NEW PASSWORD</label><div class="password-field"><input id="resetUserPassword" name="password" type="password" minlength="6" maxlength="12" required autocomplete="new-password"><button type="button" class="password-eye" data-password-toggle="resetUserPassword" aria-label="Show password" title="Show password">👁</button></div></div>
    <div class="full"><label>CONFIRM NEW PASSWORD</label><input name="confirm_password" type="password" minlength="6" maxlength="12" required autocomplete="new-password"></div>
    <div id="resetUserPasswordMessage" class="message full"></div><div class="full form-actions"><button class="secondary-btn" type="button" id="resetUserPasswordCancel">Cancel</button><button class="primary-btn" type="submit">Reset Password</button></div></form></div></div>`);
  const close = () => closeModal();
  $("modalClose").onclick = close; $("resetUserPasswordCancel").onclick = close;
  $("resetUserPasswordForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target).entries()), message = $("resetUserPasswordMessage"), button = event.target.querySelector("button[type=submit]");
    if(form.password.length < 6 || form.password.length > 12){ message.textContent = "Password must be 6 to 12 characters."; message.className = "message error full"; return; }
    if(form.password !== form.confirm_password){ message.textContent = "Passwords do not match."; message.className = "message error full"; return; }
    button.disabled = true; button.textContent = "Resetting…";
    try {
      const result = await updateUserCredentials({user_id:user.id,password:form.password});
      if(result.error){ message.textContent = result.error; message.className = "message error full"; return; }
      logAudit("RESET_USER_PASSWORD","users","user",user.id,{username:user.username});
      toast("Password reset successfully. Use the eye button to reveal the new password.","success"); close(); loadUsers();
    } catch(err){ message.textContent = err.message || "Unable to reset password. Is update-user-credentials deployed?"; message.className = "message error full"; }
    finally { button.disabled = false; button.textContent = "Reset Password"; }
  });
}
async function deleteUser(u){
  if(!u) return;
  if(state.user?.id === u.id) return toast("You cannot delete yourself.","error");
  if(!confirm(`Delete user "${u.username}"?\n\nThe login is removed permanently. This cannot be undone.\n(To stop access but keep the user, set Status to Inactive instead.)`)) return;
  const {data:{session}} = await state.db.auth.getSession();
  if(!session) return toast("Session expired. Please login again.","error");
  try {
    // Delete the MySQL Auth account through the admin-only database RPC.
    // This removes auth.users and cascades to public.user_profiles.
    const {data, error} = await state.db.rpc("delete_user_account", {target_user_id: u.id});
    if(error) return toast(error.message || "Unable to delete user.","error");
    if(data !== true) return toast("User was not deleted. Only Admin can delete users.","error");
  } catch (err) {
    return toast("Unable to delete user: " + (err?.message || "unknown error"),"error");
  }
  logAudit("DELETE_USER","users","user",u.id,{username:u.username}); toast(`User ${u.username} deleted.`,"success"); loadUsers();
}
async function renderUserEditor(page){
  const sb = state.db, byRole = page === "assign-roles";
  const [u, roles] = await Promise.all([sb.from("user_profiles").select("id,username,full_name,active,role_id,roles(name)").order("username"), sb.from("roles").select("id,name").order("name")]);
  if(u.error) { $("content").innerHTML = `<div class="panel">${emptyState(u.error.message)}</div>`; return; }
  const opts = id => (roles.data||[]).map(r => `<option value="${esc(r.id)}" ${r.id===id?"selected":""}>${esc(r.name)}</option>`).join("");
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>${byRole?"Assign Roles":"User Status"}</h3></div><div class="table-wrap"><table><thead><tr><th>Username</th><th>Name</th><th>${byRole?"Role":"Status"}</th></tr></thead><tbody>${
    (u.data||[]).map(x => `<tr><td>${esc(x.username)}</td><td>${esc(x.full_name||"-")}</td><td>${byRole ?
      `<select data-uid="${esc(x.id)}">${opts(x.role_id)}</select>` :
      `<select data-uid="${esc(x.id)}"><option value="true" ${x.active!==false?"selected":""}>Active</option><option value="false" ${x.active===false?"selected":""}>Inactive</option></select>`}</td></tr>`).join("")}</tbody></table></div></div>`;
  $("content").querySelectorAll("select[data-uid]").forEach(s => s.addEventListener("change", async () => {
    const patch = byRole ? {role_id:s.value} : {active:s.value==="true"};
    if(state.user?.id === s.dataset.uid && !byRole && !patch.active){ toast("You cannot deactivate yourself.","error"); return renderUserEditor(page); }
    const {error} = await sb.from("user_profiles").update(patch).eq("id", s.dataset.uid);
    if(error) toast(error.message,"error"); else { toast("Saved.","success"); logAudit("UPDATE_USER","users","user",s.dataset.uid,patch); }
  }));
}

async function renderUserPermissionOverrides(){
  const sb = state.db, host = $("userPermissionOverrides"); if(!host) return;
  const [users, permissions, overrides, roleGrants] = await Promise.all([
    sb.from("user_profiles").select("id,username,full_name,role_id,roles(name)").order("username"),
    sb.from("permissions").select("id,code,name,description").order("code"),
    sb.from("user_permissions").select("user_id,permission_id,allowed"),
    sb.from("role_permissions").select("role_id,permission_id,allowed")
  ]);
  const err=users.error||permissions.error||overrides.error||roleGrants.error;
  if(err){host.innerHTML=emptyState(err.message);return;}
  const list=users.data||[], rows=overrides.data||[], roleRows=roleGrants.data||[];
  const pageOrder=new Map(PAGE_PERMISSION_OPTIONS.map((option,index)=>[`page.${option.page}`,index]));
  const sectionOrder=new Map([...new Set(PAGE_PERMISSION_OPTIONS.map(option=>option.section))].map((section,index)=>[section,index]));
  const perms=(permissions.data||[]).slice().sort((a,b)=>{
    const aPageCode=a.code.match(/^page\.(.+)\.(?:view|change)$/)?.[1];
    const bPageCode=b.code.match(/^page\.(.+)\.(?:view|change)$/)?.[1];
    const aIndex=pageOrder.get(aPageCode?`page.${aPageCode}`:a.code), bIndex=pageOrder.get(bPageCode?`page.${bPageCode}`:b.code);
    if(aIndex===undefined&&bIndex!==undefined)return -1;
    if(aIndex!==undefined&&bIndex===undefined)return 1;
    if(aIndex===undefined&&bIndex===undefined)return String(a.name||a.code).localeCompare(String(b.name||b.code));
    const aOption=PAGE_PERMISSION_OPTIONS[aIndex], bOption=PAGE_PERMISSION_OPTIONS[bIndex];
    return (sectionOrder.get(aOption.section)-sectionOrder.get(bOption.section)) || (aIndex-bIndex) || String(a.code).localeCompare(String(b.code));
  });
  const pagePermissionCount=perms.filter(p=>p.code.startsWith("page.")).length;
  const pagePermissionNotice=pagePermissionCount===PAGE_PERMISSION_OPTIONS.length?"":`<div class="notice"><b>Page-wise permissions need a database upgrade.</b><p>Import sql/upgrade_user_permissions.sql to enable individual access for every menu option. Installed ${pagePermissionCount} of ${PAGE_PERMISSION_OPTIONS.length} page permissions.</p></div>`;
  host.innerHTML=`${pagePermissionNotice}<div class="form-grid"><div><label for="permissionUserSelect">User</label><select id="permissionUserSelect"><option value="">Select user</option>${list.filter(u=>String(u.roles?.name||"").toLowerCase()!=="admin").map(u=>`<option value="${esc(u.id)}">${esc(u.full_name||u.username)} (${esc(u.username)})</option>`).join("")}</select></div></div><p class="form-help">Choose access for each menu option. Role permissions apply to everyone in that role; user-specific settings override Role defaults. Admin always has access. Use Reset to Default to remove individual overrides.</p><div id="userPermissionChecks"></div><div class="form-actions"><button class="primary-btn" type="button" id="saveUserPermissions">Save User Permissions</button><button class="secondary-btn" type="button" id="resetUserPermissions">Reset to Default</button></div>`;
  const sel=$("permissionUserSelect"), checks=$("userPermissionChecks");
  const roleDefaultCode=(user,code)=>{const name=String(user?.roles?.name||"").toLowerCase();if(name==="admin")return true;const permission=perms.find(x=>x.code===code);if(!permission)return false;const grants=roleRows.filter(x=>x.role_id===user?.role_id&&!perms.find(p=>p.id===x.permission_id)?.code.startsWith("page."));if(grants.length){const row=grants.find(x=>x.permission_id===permission.id);return !!row&&(row.allowed===true||Number(row.allowed)===1)||(name==="gate operator"&&code==="dashboard.view");}return (DEFAULT_PERMS[name]||DEFAULT_PERMS.viewer).includes(code)||(name==="gate operator"&&code==="dashboard.view");};
  const roleDefault=(user,p)=>{
    if(!p.code.startsWith("page."))return roleDefaultCode(user,p.code);
    const match=p.code.match(/^page\.(.+)\.(view|change)$/), page=match?.[1], action=match?.[2];
    const option=PAGE_PERMISSION_OPTIONS.find(x=>x.page===page);
    const explicit=roleRows.find(x=>x.role_id===user?.role_id&&x.permission_id===p.id);
    if(explicit)return explicit.allowed===true||Number(explicit.allowed)===1;
    if(action==="change"){
      const required=PAGE_CHANGE_PERM[page];
      return (Array.isArray(required)?required:required?[required]:[]).some(code=>roleDefaultCode(user,code));
    }
    if(option){
      const legacy=permissions.data?.find(item=>item.code===`page.${page}`);
      const legacyGrant=legacy&&roleRows.find(x=>x.role_id===user?.role_id&&x.permission_id===legacy.id);
      if(legacyGrant)return legacyGrant.allowed===true||Number(legacyGrant.allowed)===1;
      const required=PAGE_PERM[page];
      return (Array.isArray(required)?required:required?[required]:[]).some(code=>roleDefaultCode(user,code));
    }
    const legacyOption=PAGE_PERMISSION_OPTIONS.find(x=>`page.${x.page}`===p.code);
    const required=legacyOption&&PAGE_PERM[legacyOption.page];
    return (Array.isArray(required)?required:required?[required]:[]).some(code=>roleDefaultCode(user,code));
  };
  const displayPermission=p=>{
    const match=p.code.match(/^page\.(.+)\.(view|change)$/), page=match?.[1];
    const option=PAGE_PERMISSION_OPTIONS.find(x=>x.page===page) || (p.code.startsWith("page.")?PAGE_PERMISSION_OPTIONS.find(x=>`page.${x.page}`===p.code):null);
    const action=match?.[2];
    return {section:option?.section||"General Permissions",label:option?`${action?`${action==="view"?"View":"Change"} — `:""}${option.label}`:p.name||p.code};
  };
  const draw=()=>{const uid=sel.value;if(!uid){checks.innerHTML=emptyState("Select a user to manage individual permissions.");return;}const user=list.find(u=>u.id===uid);const own=new Map(rows.filter(x=>x.user_id===uid).map(x=>[x.permission_id,Number(x.allowed)===1]));checks.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Section</th><th>Option</th><th>Role Default</th><th>User Access</th></tr></thead><tbody>${perms.map(p=>{const def=roleDefault(user,p),allowed=own.has(p.id)?own.get(p.id):def,display=displayPermission(p);return `<tr><td>${esc(display.section)}</td><td title="${esc(p.description||p.code)}">${esc(display.label)}</td><td>${def?"Allowed":"Denied"}</td><td><input type="checkbox" data-user-perm="${esc(p.id)}" aria-label="${esc(display.label)}" ${allowed?"checked":""}></td></tr>`;}).join("")}</tbody></table></div>`;};
  sel.addEventListener("change",draw);draw();
  $("saveUserPermissions").addEventListener("click",async()=>{const uid=sel.value;if(!uid)return toast("Select a user first.","error");const user=list.find(u=>u.id===uid);if(String(user?.roles?.name||"").toLowerCase()==="admin")return toast("Admin always has full access.","error");for(const cb of checks.querySelectorAll("input[data-user-perm]")){const p=perms.find(x=>x.id===cb.dataset.userPerm);if(!p)continue;const def=roleDefault(user,p),old=rows.find(x=>x.user_id===uid&&x.permission_id===p.id),allowed=cb.checked?1:0;if(cb.checked===def){if(old){const r=await sb.from("user_permissions").delete().eq("user_id",uid).eq("permission_id",p.id);if(r.error)return toast(r.error.message,"error");logAudit("USER_PERMISSION","permissions","user",uid,{permission:p.code,allowed:cb.checked});}}else if(!old||Number(old.allowed)!==allowed){const r=await sb.from("user_permissions").upsert({user_id:uid,permission_id:p.id,allowed});if(r.error)return toast(r.error.message,"error");logAudit("USER_PERMISSION","permissions","user",uid,{permission:p.code,allowed:cb.checked});}}toast("User permissions saved.","success");await renderUserPermissionOverrides();});
  $("resetUserPermissions").addEventListener("click",async()=>{const uid=sel.value;if(!uid)return toast("Select a user first.","error");const r=await sb.from("user_permissions").delete().eq("user_id",uid);if(r.error)return toast(r.error.message,"error");toast("User permissions reset to Role defaults.","success");await renderUserPermissionOverrides();});
}

async function renderPermissions(){
  const sb = state.db;
  const [roles, perms, rp] = await Promise.all([sb.from("roles").select("id,name").order("name"), sb.from("permissions").select("id,code,name,description").order("code"), sb.from("role_permissions").select("role_id,permission_id,allowed")]);
  const err = roles.error || perms.error || rp.error;
  if(err){ $("content").innerHTML = `<div class="panel">${emptyState(err.message)}</div>`; return; }
  const allPermissions = perms.data || [];
  const permissionById = new Map(allPermissions.map(p => [p.id,p]));
  const permissionByCode = new Map(allPermissions.map(p => [p.code,p]));
  const generalPermissions = allPermissions.filter(p => !p.code.startsWith("page.")).sort((a,b) => String(a.name || a.code).localeCompare(String(b.name || b.code)));
  const rowsByRole = new Map();
  (rp.data || []).forEach(row => {
    if(!rowsByRole.has(row.role_id)) rowsByRole.set(row.role_id,[]);
    rowsByRole.get(row.role_id).push(row);
  });
  const allRoles = roles.data || [];
  const visibleRoles = allRoles.filter(r => String(r.name).trim().toLowerCase() !== "admin");
  const defaultsForRole = role => DEFAULT_PERMS[String(role.name).toLowerCase()] || DEFAULT_PERMS.viewer;
  const roleHasGeneralPermission = (role, permission) => {
    if(String(role.name).trim().toLowerCase() === "gate operator" && permission.code === "dashboard.view") return true;
    const generalRows = (rowsByRole.get(role.id) || []).filter(row => !permissionById.get(row.permission_id)?.code.startsWith("page."));
    if(generalRows.length){
      const row = generalRows.find(item => item.permission_id === permission.id);
      return !!row && (row.allowed === true || Number(row.allowed) === 1);
    }
    return defaultsForRole(role).includes(permission.code);
  };
  const inheritedPagePermission = (role, page) => {
    const need = PAGE_PERM[page], codes = Array.isArray(need) ? need : need ? [need] : [];
    return codes.some(code => {
      const permission = permissionByCode.get(code);
      return permission && roleHasGeneralPermission(role,permission);
    });
  };
  const roleGrant = (role,page,action) => {
    const permission = permissionByCode.get(`page.${page}.${action}`);
    const row = permission && (rowsByRole.get(role.id) || []).find(item => item.permission_id === permission.id);
    if(row) return row.allowed === true || Number(row.allowed) === 1;
    if(action === "view"){
      const legacy = permissionByCode.get(`page.${page}`);
      const legacyRow = legacy && (rowsByRole.get(role.id) || []).find(item => item.permission_id === legacy.id);
      return legacyRow ? legacyRow.allowed === true || Number(legacyRow.allowed) === 1 : inheritedPagePermission(role,page);
    }
    const required = PAGE_CHANGE_PERM[page];
    return (Array.isArray(required) ? required : required ? [required] : []).some(code => {
      const general = permissionByCode.get(code);
      return general && roleHasGeneralPermission(role,general);
    });
  };
  const pagePermissionCount = PAGE_PERMISSION_OPTIONS.reduce((count,option) =>
    count + Number(permissionByCode.has(`page.${option.page}.view`)) + Number(permissionByCode.has(`page.${option.page}.change`)),0);
  const missingPagePermissions = PAGE_PERMISSION_OPTIONS.length * 2 - pagePermissionCount;
  const pagePermissionNotice = missingPagePermissions
    ? `<div class="notice"><b>View/Change permissions are missing from the database.</b><p>Run sql/upgrade_user_permissions.sql to add them, then reload this screen. Missing ${missingPagePermissions} of ${PAGE_PERMISSION_OPTIONS.length * 2} permissions.</p></div>` : "";
  const generalRows = generalPermissions.map(permission => `<tr><td title="${esc(permission.description||permission.code)}">General Permissions — ${esc(permission.name||permission.code)}</td>${visibleRoles.map(role => `<td colspan="2"><input type="checkbox" data-r="${esc(role.id)}" data-p="${esc(permission.id)}" aria-label="${esc(role.name)}: ${esc(permission.name||permission.code)}" ${roleHasGeneralPermission(role,permission)?"checked":""}></td>`).join("")}</tr>`).join("");
  const pageRows = PAGE_PERMISSION_OPTIONS.map(option => {
    const viewAvailable = permissionByCode.has(`page.${option.page}.view`), changeAvailable = permissionByCode.has(`page.${option.page}.change`);
    const changeSupported = !!PAGE_CHANGE_PERM[option.page];
    return `<tr><td title="${esc(option.page)}">${esc(option.section)} — ${esc(option.label)}</td>${visibleRoles.map(role => {
      const viewAllowed = roleGrant(role,option.page,"view") || roleGrant(role,option.page,"change");
      const changeAllowed = roleGrant(role,option.page,"change");
      const viewDisabled = viewAvailable ? "" : 'disabled title="Run the permissions database upgrade."';
      const changeDisabled = !changeSupported || !changeAvailable ? 'disabled title="Change access is not available for this option or requires the database upgrade."' : "";
      return `<td><input type="checkbox" data-page-role="${esc(role.id)}" data-page="${esc(option.page)}" data-page-action="view" aria-label="${esc(role.name)} — ${esc(option.label)}: View" ${viewAllowed?"checked":""} ${viewDisabled}></td><td><input type="checkbox" data-page-role="${esc(role.id)}" data-page="${esc(option.page)}" data-page-action="change" aria-label="${esc(role.name)} — ${esc(option.label)}: Change" ${changeAllowed?"checked":""} ${changeDisabled}></td>`;
    }).join("")}</tr>`;
  }).join("");
  $("content").innerHTML = `<div class="panel"><div class="panel-head"><h3>Permissions</h3></div><p class="form-help">Admin always has full access. Set View and Change separately for every option. Change includes create, edit, delete, movement, and delivery saves. Change access also grants View. General permissions remain as feature-wide access; user-wise settings override role access.</p>${pagePermissionNotice}<div class="table-wrap"><table><thead><tr><th rowspan="2">Permission / Page Option</th>${visibleRoles.map(role => `<th colspan="2">${esc(role.name)}</th>`).join("")}</tr><tr>${visibleRoles.map(() => "<th>View</th><th>Change</th>").join("")}</tr></thead><tbody>${generalRows}${pageRows}</tbody></table></div><div class="panel-head" style="margin-top:24px"><h3>User-wise Permissions</h3></div><div id="userPermissionOverrides"></div></div>`;
  $("content").querySelectorAll("input[data-r]").forEach(cb => cb.addEventListener("change", async () => {
    const role = visibleRoles.find(item => item.id === cb.dataset.r), permission = generalPermissions.find(item => item.id === cb.dataset.p);
    if(!role || !permission) return;
    cb.disabled = true;
    const allRows = rowsByRole.get(role.id) || [], existing = allRows.find(row => row.permission_id === permission.id);
    let result;
    const generalRowsForRole = allRows.filter(row => !permissionById.get(row.permission_id)?.code.startsWith("page."));
    if(!generalRowsForRole.length){
      const effective = new Set(defaultsForRole(role));
      if(String(role.name).trim().toLowerCase() === "gate operator") effective.add("dashboard.view");
      const rows = generalPermissions.map(item => ({
        role_id:role.id, permission_id:item.id,
        allowed:(item.code === permission.code ? cb.checked : effective.has(item.code)) ? 1 : 0
      }));
      result = await sb.from("role_permissions").insert(rows).select("permission_id");
      if(!result.error) rowsByRole.set(role.id,[...allRows,...rows]);
    } else {
      result = existing
        ? await sb.from("role_permissions").update({allowed:cb.checked ? 1 : 0}).eq("role_id",role.id).eq("permission_id",permission.id).select("permission_id")
        : await sb.from("role_permissions").insert({role_id:role.id,permission_id:permission.id,allowed:cb.checked ? 1 : 0}).select("permission_id");
    }
    if(result.error){ toast(result.error.message,"error"); cb.checked = !cb.checked; }
    else {
      const updatedRows = rowsByRole.get(role.id) || [];
      const updated = updatedRows.find(row => row.permission_id === permission.id);
      if(updated) updated.allowed = cb.checked ? 1 : 0;
      else updatedRows.push({role_id:role.id,permission_id:permission.id,allowed:cb.checked ? 1 : 0});
      rowsByRole.set(role.id,updatedRows);
      logAudit("PERMISSION","permissions","role",role.id,{permission:permission.code, allowed:cb.checked});
      toast("Permission saved.","success");
    }
    cb.disabled = false;
  }));
  $("content").querySelectorAll("input[data-page-role]").forEach(cb => cb.addEventListener("change", async () => {
    const role = visibleRoles.find(item => item.id === cb.dataset.pageRole), action = cb.dataset.pageAction;
    const permission = permissionByCode.get(`page.${cb.dataset.page}.${action}`);
    if(!role || !permission) return;
    const allRows = rowsByRole.get(role.id) || [];
    const existing = allRows.find(row => row.permission_id === permission.id);
    if(action === "view" && !cb.checked && roleGrant(role,cb.dataset.page,"change")){
      cb.checked = true;
      return toast("Turn off Change access before turning off View.","error");
    }
    cb.disabled = true;
    const result = existing
      ? await sb.from("role_permissions").update({allowed:cb.checked ? 1 : 0}).eq("role_id",role.id).eq("permission_id",permission.id).select("permission_id")
      : await sb.from("role_permissions").insert({role_id:role.id,permission_id:permission.id,allowed:cb.checked ? 1 : 0}).select("permission_id");
    if(result.error){ toast(result.error.message,"error"); cb.checked = !cb.checked; }
    else {
      if(existing) existing.allowed = cb.checked ? 1 : 0;
      else allRows.push({role_id:role.id,permission_id:permission.id,allowed:cb.checked ? 1 : 0});
      rowsByRole.set(role.id,allRows);
      logAudit("PERMISSION","permissions","role",role.id,{permission:permission.code,allowed:cb.checked});
      toast("Permission saved.","success");
      await renderPermissions();
      return;
    }
    cb.disabled = false;
  }));
  await renderUserPermissionOverrides();
}
