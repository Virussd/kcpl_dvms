"use strict";
(function(){
  const API = "api.php";
  const REQUEST_TIMEOUT_MS = 30000;
  const post = async (action, payload={}) => {
    if (window.location.protocol === "file:") {
      return {data:null,error:{message:"Open this app through its PHP web server or cPanel website URL. The MySQL API cannot run from a local file."},count:null};
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const r = await fetch(`${API}?action=${encodeURIComponent(action)}`, {
        method:"POST", headers:{"Content-Type":"application/json"}, credentials:"same-origin",
        body:JSON.stringify(payload), signal:controller.signal
      });
      const text = await r.text();
      let j;
      try {
        j = JSON.parse(text);
      } catch {
        const preview = text.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,180);
        return {data:null,error:{message:`Invalid server response${r.status ? ` (HTTP ${r.status})` : ""}${preview ? `: ${preview}` : ""}`},count:null};
      }
      if(!r.ok){
        return {data:j.data ?? null,error:j.error ?? {message:`Server request failed (HTTP ${r.status})`},count:j.count ?? null};
      }
      if(r.status === 401 && action !== "login" && action !== "session" && action !== "logout"){
        window.dispatchEvent(new Event("mysql-auth-expired"));
      }
      return {data:j.data,error:j.error,count:j.count};
    } catch(err) {
      if(controller.signal.aborted) throw new Error(`MySQL request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. Check the server connection and try again.`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };
  const canWrite = table => table === "audit_logs" || typeof window.dvmsCanChange !== "function" || window.dvmsCanChange();
  const changeDenied = () => ({data:null,error:{message:"Change access is not enabled for this option. Contact Admin."},count:null});
  const mutatingRpcs = new Set(["delete_gate_movements","remove_delivery_entry","delete_user_account","reset_gate_movements"]);
  function Builder(table){
    this.table=table; this.q={table,select:"*",filters:[],or:[],order:[]};
  }
  Builder.prototype.select=function(sel="*",opts={}){this.q.select=sel;this.q.want_count=opts.count==="exact";return this;};
  Builder.prototype.eq=function(c,v){this.q.filters.push([c,"eq",v]);return this};
  Builder.prototype.neq=function(c,v){this.q.filters.push([c,"neq",v]);return this};
  Builder.prototype.ilike=function(c,v){this.q.filters.push([c,"ilike",v]);return this};
  Builder.prototype.like=function(c,v){this.q.filters.push([c,"like",v]);return this};
  Builder.prototype.gte=function(c,v){this.q.filters.push([c,"gte",v]);return this};
  Builder.prototype.lte=function(c,v){this.q.filters.push([c,"lte",v]);return this};
  Builder.prototype.in=function(c,v){this.q.filters.push([c,"in",v]);return this};
  Builder.prototype.is=function(c,v){this.q.filters.push([c,"is",v]);return this};
  Builder.prototype.not=function(c,op,v){ if(op==="is")this.q.filters.push([c,"not_is",v]); else this.q.filters.push([c,op,v]); return this; };
  Builder.prototype.or=function(expr){
    String(expr||"").split(",").forEach(x=>{let m=x.match(/^([A-Za-z0-9_]+)\.(?:ilike|like)\.(.*)$/);if(m)this.q.or.push([m[1],m[2]]);});
    return this;
  };
  Builder.prototype.order=function(c,opts={}){this.q.order.push([c,opts.ascending===false]);return this};
  Builder.prototype.limit=function(n){this.q.limit=n;return this};
  Builder.prototype.range=function(a,b){this.q.range=[a,b];return this};
  Builder.prototype.single=function(){this.q.single=true;return this};
  Builder.prototype.maybeSingle=function(){this.q.single=true;this.q.maybe=true;return this};
  Builder.prototype.insert=function(rows){this.q.action="insert";this._rows=rows;return this};
  Builder.prototype.gateBulk=function(){this.q.gate_bulk=true;return this};
  Builder.prototype.update=function(patch){this._patch=patch;this.q.action="update";return this};
  Builder.prototype.delete=function(){this.q.action="delete";return this};
  Builder.prototype.upsert=function(rows, opts = {}){return canWrite(this.table) ? post("upsert",{table:this.table,rows,onConflict:opts.onConflict || opts.conflict || null}) : Promise.resolve(changeDenied())};
  Builder.prototype.then=function(resolve,reject){
    const action=this.q.action||"query";
    if(action!=="query" && !canWrite(this.table)) return Promise.resolve(changeDenied()).then(resolve,reject);
    const promise=post(action,{...this.q,rows:this._rows,patch:this._patch});
    return promise.then(x=>{
      if(this.q.single && this.q.maybe && x.error && x.error.message==="No rows returned") return {data:null,error:null,count:x.count};
      return x;
    }).then(resolve,reject);
  };
  Builder.prototype.catch=function(fn){return this.then(x=>x).catch(fn)};

  const auth={
    async getSession(){const r=await post("session");return {data:{session:r.data?.session||null},error:r.error};},
    async signInWithPassword({username,password}){const u=String(username||document.getElementById("username")?.value||"").trim();return post("login",{username:u,password});},
    async setSession(session){return {data:{session},error:null};},
    async signOut(){return post("logout");},
    onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}};},
    async updateUser({password}){return post("update_self_password",{new_password:password});}
  };
  window.mysqlClient={createClient(){return {
    from(t){return new Builder(t)},
    rpc(fn,args){return mutatingRpcs.has(fn) && !canWrite(fn) ? Promise.resolve(changeDenied()) : post("rpc",{fn,args})},
    auth
  }}};
})();