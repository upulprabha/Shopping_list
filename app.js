(function () {
  "use strict";
  const { CATEGORIES, UNITS, REASONS, I18N } = window.SL_DATA;
  const SYNC = window.SL_SYNC;
  const CAT_IDS = CATEGORIES.map((c) => c.id);
  const STORE_KEY = "family_shoplist_v3", LEGACY_KEY = "family_shoplist_v2", BACKUP_KEY = "family_shoplist_backup_v3";
  const TTL = 14 * 24 * 60 * 60 * 1000, MAX_DEL = 100;

  let storageOk = true;
  const safeGet = (k) => { try { return localStorage.getItem(k); } catch (e) { storageOk = false; return null; } };
  const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { storageOk = false; } };
  const $ = (id) => document.getElementById(id);
  const t = () => I18N[state.lang];
  const getCat = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
  const getUnit = (id) => UNITS.find((u) => u.id === id) || null;
  const genId = () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const fmtTime = (ms) => ms ? new Date(ms).toLocaleString([], { month:"short", day:"numeric", hour:"numeric", minute:"2-digit" }) : "";
  const fmtShort = (ms) => ms ? new Date(ms).toLocaleTimeString([], { hour:"numeric", minute:"2-digit" }) : "";

  function prune(arr) {
    const cut = Date.now() - TTL, m = new Map();
    (arr || []).forEach((p) => { if (Array.isArray(p) && p.length >= 2) { const id = String(p[0]), ts = Number(p[1]) || 0; if (ts >= cut && (!m.has(id) || ts > m.get(id))) m.set(id, ts); } });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, MAX_DEL);
  }
  const normStatus = (x) => (x.status==="bought"||x.status==="unavailable"||x.status==="pending") ? x.status : (x.status===1||x.bought===true||x.bought===1) ? "bought" : x.status===2 ? "unavailable" : "pending";
  const normItems = (arr) => Array.isArray(arr) ? arr.filter((x) => x && String(x.name||"").trim()).map((x) => {
    const st = normStatus(x);
    return { id: String(x.id||genId()), name: String(x.name).trim().slice(0,80), qty: String(x.qty||"").slice(0,40), cat: CAT_IDS.includes(x.cat)?x.cat:"g", note: String(x.note||"").slice(0,120), urgent: Boolean(x.urgent), status: st, reason: st==="unavailable"?String(x.reason||"").slice(0,160):"", updatedAt: Number(x.updatedAt)||Date.now(), updatedBy: String(x.updatedBy||"").slice(0,24) };
  }) : [];

  const embeddedSnap = SYNC.extractEmbeddedFromDoc(document, normItems, prune);
  const localRaw = (() => { try { return JSON.parse(safeGet(STORE_KEY) || safeGet(LEGACY_KEY) || "null"); } catch (e) { return null; } })();
  let showEmb = false, autoEmb = false;
  const state = { lang:"si", mode:"plan", shopSub:"pending", userName: localRaw?String(localRaw.userName||""):"", items:[], deleted:[], hasUnsent:false, lastSavedBy:"", lastSavedAt:0, filter:"all", urgentAdd:false, showBought:false, showMiss:true };
  const lAt = localRaw ? (Number(localRaw.lastSavedAt)||0) : 0, eAt = embeddedSnap ? embeddedSnap.savedAt : 0;

  if (!localRaw && embeddedSnap) {
    Object.assign(state, { lang: embeddedSnap.lang, items: embeddedSnap.items, deleted: embeddedSnap.deleted, lastSavedBy: embeddedSnap.by, lastSavedAt: eAt });
    if (eAt > 0) autoEmb = true;
  } else if (embeddedSnap && eAt > lAt) {
    safeSet(BACKUP_KEY, JSON.stringify({ labelKey:"labelEmbedded", at:Date.now(), items:normItems(localRaw.items), deleted:prune(localRaw.deleted) }));
    Object.assign(state, { lang: embeddedSnap.lang, items: embeddedSnap.items, deleted: embeddedSnap.deleted, lastSavedBy: embeddedSnap.by, lastSavedAt: eAt });
    autoEmb = true;
  } else if (localRaw) {
    Object.assign(state, { lang: localRaw.lang==="en"?"en":"si", mode: localRaw.mode==="shop"?"shop":"plan", items: normItems(localRaw.items), deleted: prune(localRaw.deleted), hasUnsent: Boolean(localRaw.hasUnsent), lastSavedBy: String(localRaw.lastSavedBy||""), lastSavedAt: lAt });
    if (embeddedSnap && eAt > 0 && eAt < lAt && embeddedSnap.items.length > 0) showEmb = true;
  }

  const pickers = { add:{ unit:"", amt:"", custom:"", showCustom:false, elId:"addQtyPicker" }, edit:{ unit:"", amt:"", custom:"", showCustom:false, elId:"editQtyPicker" } };
  let parsedInc = null, reasonId = null, confirmCb = null, toastTm = null;

  const persist = () => { state.deleted = prune(state.deleted); safeSet(STORE_KEY, JSON.stringify({ lang:state.lang, mode:state.mode, userName:state.userName, items:state.items, deleted:state.deleted, hasUnsent:state.hasUnsent, lastSavedBy:state.lastSavedBy, lastSavedAt:state.lastSavedAt })); };
  if (autoEmb) persist();
  const saveUndo = (k) => safeSet(BACKUP_KEY, JSON.stringify({ labelKey:k||"labelReplace", at:Date.now(), items:state.items, deleted:state.deleted }));
  const loadUndo = () => { try { const b = JSON.parse(safeGet(BACKUP_KEY)||"null"); return b && Array.isArray(b.items) ? b : null; } catch (e) { return null; } };
  const toast = (m) => { const el = $("toast"); el.textContent = m; el.classList.add("show"); clearTimeout(toastTm); toastTm = setTimeout(() => el.classList.remove("show"), 2600); };
  const ask = (msg, yes) => { $("confirmMessage").textContent = msg; $("confirmNoBtn").textContent = t().cancel; $("confirmYesBtn").textContent = t().okYes; confirmCb = yes; $("confirmModal").classList.add("show"); };

  function copyText(txt, msg) {
    const fb = () => { const ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly",""); ta.style.cssText="position:fixed;top:-9999px;opacity:0"; document.body.appendChild(ta); ta.focus(); ta.select(); let ok=false; try { ok = document.execCommand("copy"); } catch (e) {} document.body.removeChild(ta); ok ? toast(msg) : prompt(t().manualCopyPrompt, txt); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(() => toast(msg)).catch(fb); else fb();
  }

  function getQty(k) { const p = pickers[k]; if (p.custom.trim()) return p.custom.trim().slice(0,40); if (!p.unit) return ""; const u = getUnit(p.unit), ul = u ? u[state.lang] : p.unit; return p.amt ? `${p.amt} ${ul}` : ul; }
  function parseQty(k, s) {
    const p = pickers[k]; p.unit=""; p.amt=""; p.custom=""; p.showCustom=false; const raw = String(s||"").trim(); if (!raw) return;
    const m = raw.match(/^(¼|½|\d+(?:\.\d+)?)\s+(.+)$/);
    if (m) { const u = UNITS.find((x) => x.si.toLowerCase()===m[2].trim().toLowerCase() || x.en.toLowerCase()===m[2].trim().toLowerCase()); if (u) { p.unit=u.id; p.amt=m[1]; return; } }
    const uo = UNITS.find((x) => x.si.toLowerCase()===raw.toLowerCase() || x.en.toLowerCase()===raw.toLowerCase());
    if (uo) { p.unit=uo.id; return; }
    p.custom=raw; p.showCustom=true;
  }
  const a2n = (s) => s==="¼"?0.25:s==="½"?0.5:(parseFloat(s)||1);
  const n2a = (n) => Math.abs(n-0.25)<.001?"¼":Math.abs(n-0.5)<.001?"½":String(Math.round(n*100)/100);
  function stepQty(k, dir) {
    const p = pickers[k]; if (!p.unit) p.unit = "kg"; const u = getUnit(p.unit); p.custom = "";
    if (!p.amt) { p.amt = u.def; renderQty(k); return; }
    const cur = a2n(p.amt);
    if (u.fam === "small") { const st=[50,100,150,200,250,300,400,500,600,750,800,900,1000]; let i=st.findIndex((v)=>v>=cur); if(i<0)i=st.length-1; p.amt=String(dir>0?(st[i]===cur?st[Math.min(i+1,st.length-1)]:st[i]):st[Math.max(i-1,0)]); }
    else if (u.fam === "big") { const st=[.25,.5,1,1.5,2,2.5,3,4,5,6,8,10,15,20,25]; let i=st.findIndex((v)=>v>=cur); if(i<0)i=st.length-1; p.amt=n2a(dir>0?(cur>=25?25:st[i]===cur?st[Math.min(i+1,st.length-1)]:st[i]):(cur<=.25?.25:st[Math.max(i-1,0)])); }
    else p.amt = String(Math.max(1, Math.min(99, Math.round(cur) + dir)));
    renderQty(k);
  }
  function renderQty(k) {
    const p = pickers[k], el = $(p.elId); if (!el) return;
    const tr = t(), au = getUnit(p.unit) || UNITS[0], ds = getQty(k);
    el.innerHTML = `<div class="qty-head"><div class="qty-display"><span>${tr.qtyLabel}</span>${ds?`<span class="qty-pill">${esc(ds)} <button type="button" class="qty-clear" data-clr="1">×</button></span>`:`<span style="font-weight:500;">${tr.qtyTapHint}</span>`}</div><div class="stepper"><button type="button" class="step-btn" data-st="-1">−</button><button type="button" class="step-btn" data-st="1">+</button></div></div><div class="chip-strip scroll">${UNITS.map((u)=>`<button type="button" class="qchip ${p.unit===u.id&&!p.custom?"active":""}" data-u="${u.id}">${u[state.lang]}</button>`).join("")}</div><div class="chip-strip">${au.amts.map((a)=>`<button type="button" class="qchip amt ${p.unit===au.id&&p.amt===a&&!p.custom?"active":""}" data-a="${a}">${a}</button>`).join("")}</div><div style="margin-top:6px;"><button type="button" class="note-link" data-tc="1">${p.showCustom?tr.qtyCustomHide:tr.qtyCustomToggle}</button></div><div class="extra-row ${p.showCustom?"show":""}"><input type="text" data-ci="1" maxlength="40" placeholder="${tr.qtyCustomPh}" value="${esc(p.custom)}" /></div>`;
    el.querySelectorAll("[data-u]").forEach((b) => b.addEventListener("click", () => { const id=b.dataset.u, pr=getUnit(p.unit), nx=getUnit(id); p.custom=""; if(p.unit===id){p.unit="";p.amt="";}else{p.unit=id;if(!pr||pr.fam!==nx.fam||!p.amt)p.amt=nx.def;} renderQty(k); }));
    el.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => { p.custom=""; if(!p.unit)p.unit=au.id; p.amt=p.amt===b.dataset.a?"":b.dataset.a; renderQty(k); }));
    el.querySelectorAll("[data-st]").forEach((b) => b.addEventListener("click", () => stepQty(k, Number(b.dataset.st))));
    const clr = el.querySelector("[data-clr]"); if (clr) clr.addEventListener("click", () => { p.unit="";p.amt="";p.custom="";renderQty(k); });
    const tc = el.querySelector("[data-tc]"); if (tc) tc.addEventListener("click", () => { p.showCustom=!p.showCustom; renderQty(k); });
    const ci = el.querySelector("[data-ci]"); if (ci) ci.addEventListener("input", () => { p.custom=ci.value; const w=el.querySelector(".qty-display"), d=getQty(k); if(w) w.innerHTML=`<span>${tr.qtyLabel}</span>${d?`<span class="qty-pill">${esc(d)}</span>`:`<span style="font-weight:500;">${tr.qtyTapHint}</span>`}`; });
  }

  function populateCats() {
    const opts = CATEGORIES.map((c) => `<option value="${c.id}">${c.icon} ${c[state.lang]}</option>`).join("");
    const av = $("itemCategory").value || "g", ev = $("editCategory").value || "g";
    $("itemCategory").innerHTML = opts; $("editCategory").innerHTML = opts;
    $("itemCategory").value = CAT_IDS.includes(av)?av:"g"; $("editCategory").value = CAT_IDS.includes(ev)?ev:"g";
  }
  function applyLang() {
    const tr = t(); document.documentElement.setAttribute("lang", state.lang);
    const tx = { appTitle:tr.title, langBtn:state.lang==="si"?"EN":"සිං", lblQuickName:tr.lblQuickName, quickNameSaveBtn:tr.save, modePlanBtn:tr.tabPlan, modeShopLabel:tr.tabShop, urgentToggleBtn:"⚡ "+tr.urgent, requeueAllBtn:tr.requeueAll, clearBoughtBtn:tr.clearBought, openImportBtn:tr.openImport, openSendBtn:tr.openSend, syncTitle:tr.syncTitle, tabSend:tr.tabSend, tabImport:tr.tabImport, grpJsonTitle:tr.grpJsonTitle, grpJsonHint:tr.grpJsonHint, shareJsonBtn:tr.shareJsonBtn, downloadJsonBtn:tr.downloadJsonBtn, grpHtmlTitle:tr.grpHtmlTitle, grpHtmlHint:tr.grpHtmlHint, shareHtmlBtn:tr.shareHtmlBtn, downloadHtmlBtn:tr.downloadHtmlBtn, grpWaTitle:tr.grpWaTitle, lblIncludeReadable:tr.lblIncludeReadable, lblIncludeCode:tr.lblIncludeCode, longUrlWarn:tr.longUrlWarn, waSendLink:tr.waSendBtn, copyMsgBtn:tr.copyMsgBtn, syncCloseBtn:tr.close, grpFileImportTitle:tr.grpFileImportTitle, grpFileImportHint:tr.grpFileImportHint, pickImportFileBtn:tr.pickImportFileBtn, grpCodeImportTitle:tr.grpCodeImportTitle, importHint:tr.importHint, pasteBtn:tr.pasteBtn, replaceBtn:tr.replaceBtn, mergeBtn:tr.mergeBtn, reasonModalTitle:tr.reasonModalTitle, lblCommonReasons:tr.lblCommonReasons, lblCustomReason:tr.lblCustomReason, reasonToPendingBtn:tr.reasonToPending, reasonCancelBtn:tr.cancel, reasonSaveBtn:tr.reasonSave, editModalTitle:tr.editTitle, lblEditName:tr.lblItemName, lblEditCategory:tr.lblCat, lblEditNote:tr.lblNote, lblEditUrgent:tr.lblUrgent, editCancelBtn:tr.cancel, editSaveBtn:tr.save, settingsTitle:tr.settingsTitle, lblSettingsName:tr.lblSettingsName, settingsSaveNameBtn:tr.save, undoBtn:tr.undoBtn, clearAllBtn:tr.clearAllBtn, settingsCloseBtn:tr.close };
    Object.keys(tx).forEach((id) => { $(id).textContent = tx[id]; });
    $("quickNameInput").placeholder = tr.quickNamePh; $("itemName").placeholder = tr.itemPh; $("itemNote").placeholder = tr.notePh;
    $("extraToggleBtn").textContent = $("extraRow").classList.contains("show") ? tr.hideNote : tr.addNote;
    $("importText").placeholder = tr.importPh; $("customReasonInput").placeholder = tr.customReasonPh;
    populateCats(); renderQty("add"); renderQty("edit"); render();
  }

  const markChanged = () => { state.hasUnsent=true; state.lastSavedAt=Date.now(); state.lastSavedBy=state.userName||state.lastSavedBy; persist(); render(); };

  function renderCard(it, n, isShop) {
    const tr = t(), c = getCat(it.cat), isP = it.status==="pending", isB = it.status==="bought", isM = it.status==="unavailable";
    const meta = [it.updatedBy && esc(it.updatedBy), it.updatedAt && fmtShort(it.updatedAt)].filter(Boolean).join(" • ");
    const miniBtns = `${isP?`<button class="mini-btn ${it.urgent?"urgent-on":""}" data-a="urgent" type="button">⚡</button>`:""}<button class="mini-btn" data-a="${isM?"miss":"edit"}" type="button">✏️</button><button class="mini-btn" data-a="del" type="button">🗑️</button>`;
    let actionRow = "";
    if (isShop) {
      actionRow = isP
        ? `<div class="shop-btns"><button class="shop-act buy" data-a="buy" type="button">${tr.btnGotIt}</button><button class="shop-act miss" data-a="miss" type="button">${tr.btnMissed}</button></div>`
        : isM
        ? `<div class="shop-btns"><button class="shop-act back" data-a="pending" type="button">${tr.btnBackToBuy}</button><button class="shop-act buy" data-a="buy" type="button">${tr.btnGotIt}</button></div>`
        : `<div class="shop-btns one"><button class="shop-act back" data-a="pending" type="button">${tr.btnBackToBuy}</button></div>`;
    } else if (!isP) {
      actionRow = `<div class="shop-btns one"><button class="shop-act back" data-a="pending" type="button">${tr.btnBackToBuy}</button></div>`;
    }
    return `<article class="item-card ${it.urgent&&isP?"urgent":""} ${isB?"bought":""} ${isM?"unavailable":""}" data-id="${esc(it.id)}"><div class="card-top"><div class="item-body"><div class="item-title-row"><span class="num-pill">#${n}</span><span class="item-name">${esc(it.name)}</span>${it.qty?`<span class="badge badge-qty">${esc(it.qty)}</span>`:""}${it.urgent&&isP?`<span class="badge badge-urgent">⚡ ${tr.urgent}</span>`:""}<span class="badge badge-cat">${c.icon} ${c[state.lang]}</span></div>${isM?`<div class="reason-pill">⚠️ ${esc(it.reason||tr.defaultMissReason)}</div>`:""}${it.note?`<div class="item-note">${esc(it.note)}</div>`:""}${meta?`<div class="item-meta">${meta}</div>`:""}</div><div class="item-actions ${isShop?"col":""}">${miniBtns}</div></div>${actionRow}</article>`;
  }

  function bindCards(el) {
    el.querySelectorAll(".item-card").forEach((card) => {
      const it = state.items.find((x) => x.id === card.dataset.id); if (!it) return;
      card.querySelectorAll("[data-a]").forEach((b) => b.addEventListener("click", () => {
        const a = b.dataset.a;
        if (a==="buy") { it.status="bought"; it.reason=""; it.updatedAt=Date.now(); it.updatedBy=state.userName; if(state.mode==="shop") toast(t().boughtToast(it.name)); markChanged(); }
        else if (a==="pending") { it.status="pending"; it.reason=""; it.updatedAt=Date.now(); it.updatedBy=state.userName; if(state.mode==="shop") toast(t().requeuedToast(it.name)); markChanged(); }
        else if (a==="miss") openReason(it);
        else if (a==="urgent") { it.urgent=!it.urgent; it.updatedAt=Date.now(); it.updatedBy=state.userName; markChanged(); }
        else if (a==="edit") { $("editId").value=it.id; $("editName").value=it.name||""; $("editCategory").value=CAT_IDS.includes(it.cat)?it.cat:"g"; $("editNote").value=it.note||""; $("editUrgent").checked=Boolean(it.urgent); parseQty("edit",it.qty||""); renderQty("edit"); $("editModal").classList.add("show"); }
        else if (a==="del") ask(t().confirmDel, () => { state.items=state.items.filter((x)=>x.id!==it.id); state.deleted.push([it.id,Date.now()]); markChanged(); });
      }));
    });
  }

  function render() {
    const tr = t(), isShop = state.mode === "shop";
    $("syncPill").textContent = state.lastSavedAt ? tr.lastSaved(state.lastSavedBy, fmtTime(state.lastSavedAt)) : tr.offlineReady;
    $("storageWarn").textContent = tr.storageWarn; $("storageWarn").classList.toggle("show", !storageOk);
    if (showEmb && embeddedSnap) {
      $("embeddedBanner").innerHTML = `<span>${esc(tr.embeddedFound(embeddedSnap.items.length, fmtTime(embeddedSnap.savedAt)))}</span><button id="loadEmbBtn" class="btn btn-blue btn-sm" type="button">${esc(tr.loadEmbedded)}</button>`;
      $("embeddedBanner").classList.add("show");
      $("loadEmbBtn").addEventListener("click", () => ask(t().confirmLoadEmbedded, () => { saveUndo("labelEmbedded"); state.items=embeddedSnap.items.map((x)=>({...x})); state.deleted=prune(embeddedSnap.deleted); state.lastSavedBy=embeddedSnap.by; state.lastSavedAt=embeddedSnap.savedAt; state.hasUnsent=false; showEmb=false; persist(); render(); toast(t().loadedEmbeddedToast(state.items.length)); }));
    } else $("embeddedBanner").classList.remove("show");

    $("nameCard").classList.toggle("hidden", Boolean(state.userName));
    $("unsentDot").classList.toggle("show", state.hasUnsent);

    const pending = state.items.filter((i)=>i.status==="pending").sort((a,b)=>(Boolean(a.urgent)!==Boolean(b.urgent)?(a.urgent?-1:1):(b.updatedAt||0)-(a.updatedAt||0)));
    const missed = state.items.filter((i)=>i.status==="unavailable").sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
    const bought = state.items.filter((i)=>i.status==="bought").sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));

    $("modePlanBtn").classList.toggle("active", !isShop);
    $("modeShopBtn").classList.toggle("active", isShop);
    $("shopBadge").textContent = pending.length;
    $("shopBadge").classList.toggle("zero", pending.length === 0);

    if (state.hasUnsent && state.items.length > 0) {
      $("unsentBanner").innerHTML = `<span>${esc(tr.unsentSummary(bought.length, missed.length))}</span><button id="bSendBtn" class="btn btn-primary btn-sm" type="button">${esc(tr.sendNow)}</button>`;
      $("unsentBanner").classList.add("show");
      $("bSendBtn").addEventListener("click", () => { setTab("send"); $("syncModal").classList.add("show"); });
    } else $("unsentBanner").classList.remove("show");

    // Toggle Plan vs Shop headers
    $("summaryBar").classList.toggle("hidden", isShop);
    $("addForm").classList.toggle("hidden", isShop);
    $("shopHeader").classList.toggle("hidden", !isShop);

    $("summaryBar").innerHTML = `<div class="stat-card left"><div class="stat-label">${tr.statLeft}</div><div class="stat-value">${pending.length}</div></div><div class="stat-card bought"><div class="stat-label">${tr.statBought}</div><div class="stat-value">${bought.length}</div></div><div class="stat-card miss"><div class="stat-label">${tr.statMiss}</div><div class="stat-value">${missed.length}</div></div><div class="stat-card"><div class="stat-label">${tr.statTotal}</div><div class="stat-value">${state.items.length}</div></div>`;

    const tot = state.items.length, pct = tot ? Math.round(((bought.length + missed.length) / tot) * 100) : 0;
    $("shopProgressText").textContent = tr.shopProg(bought.length, missed.length, tot);
    $("shopProgressMeta").textContent = tr.shopProgPct(pct, pending.length);
    $("shopProgressFill").style.width = `${pct}%`;
    $("subPendingBtn").textContent = tr.subPending(pending.length); $("subPendingBtn").classList.toggle("active", state.shopSub==="pending");
    $("subBoughtBtn").textContent = tr.subBought(bought.length); $("subBoughtBtn").classList.toggle("active", state.shopSub==="bought");
    $("subMissBtn").textContent = tr.subMiss(missed.length); $("subMissBtn").classList.toggle("active", state.shopSub==="miss");

    const showFilters = !isShop || state.shopSub === "pending";
    $("filterRow").classList.toggle("hidden", !showFilters);
    if (showFilters) {
      const uc = pending.filter((i)=>i.urgent).length, cnt = {}; pending.forEach((i)=>{ cnt[i.cat]=(cnt[i.cat]||0)+1; });
      let fh = `<button class="chip ${state.filter==="all"?"active":""}" data-f="all">${tr.all} (${pending.length})</button>`;
      if (uc>0||state.filter==="urgent") fh += `<button class="chip urgent-chip ${state.filter==="urgent"?"active":""}" data-f="urgent">⚡ ${tr.urgent} (${uc})</button>`;
      CATEGORIES.forEach((c) => { if (cnt[c.id]||state.filter===c.id) fh += `<button class="chip ${state.filter===c.id?"active":""}" data-f="${c.id}">${c.icon} ${c[state.lang]} (${cnt[c.id]||0})</button>`; });
      $("filterRow").innerHTML = fh;
      $("filterRow").querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => { state.filter=b.dataset.f; render(); }));
    }

    const vis = pending.filter((i) => state.filter==="all" ? true : state.filter==="urgent" ? Boolean(i.urgent) : i.cat===state.filter);
    const showPending = !isShop || state.shopSub === "pending";
    $("unboughtList").classList.toggle("hidden", !showPending);
    $("unboughtList").innerHTML = showPending ? vis.map((it, idx) => renderCard(it, idx+1, isShop)).join("") : "";
    if (showPending) bindCards($("unboughtList"));

    const showMissSec = isShop ? (state.shopSub==="miss" && missed.length>0) : (missed.length>0);
    const openMiss = isShop ? true : state.showMiss;
    $("missSection").classList.toggle("hidden", !showMissSec);
    $("missSection").classList.toggle("shop-flat", isShop);
    $("missToggleBtn").textContent = `${isShop?"":(state.showMiss?"▼ ":"▶ ")}⚠️ ${tr.missTitle} (${missed.length})`;
    $("missList").classList.toggle("hidden", !openMiss);
    $("missList").innerHTML = showMissSec && openMiss ? missed.map((it,idx)=>renderCard(it,idx+1,isShop)).join("") : "";
    if (showMissSec && openMiss) bindCards($("missList"));

    const showBoughtSec = isShop ? (state.shopSub==="bought" && bought.length>0) : (bought.length>0);
    const openBought = isShop ? true : state.showBought;
    $("boughtSection").classList.toggle("hidden", !showBoughtSec);
    $("boughtSection").classList.toggle("shop-flat", isShop);
    $("boughtToggleBtn").textContent = `${isShop?"":(state.showBought?"▼ ":"▶ ")}✅ ${tr.boughtTitle} (${bought.length})`;
    $("boughtList").classList.toggle("hidden", !openBought);
    $("boughtList").innerHTML = showBoughtSec && openBought ? bought.map((it,idx)=>renderCard(it,idx+1,isShop)).join("") : "";
    if (showBoughtSec && openBought) bindCards($("boughtList"));

    // Empty state per mode/tab
    let showEmpty = false, eIcon = "🧺", eText = tr.empty;
    if (!isShop) {
      showEmpty = vis.length === 0 && !(state.filter==="all" && (bought.length>0 || missed.length>0));
    } else if (state.shopSub === "pending") {
      showEmpty = vis.length === 0;
      if (pending.length === 0 && (bought.length>0 || missed.length>0)) { eIcon="🎉"; eText=tr.shopDone; }
      else { eIcon="🧺"; eText=tr.shopEmpty; }
    } else if (state.shopSub === "bought") {
      showEmpty = bought.length === 0; eIcon="✅"; eText=tr.emptyBought;
    } else {
      showEmpty = missed.length === 0; eIcon="👍"; eText=tr.emptyMiss;
    }
    $("emptyIcon").textContent = eIcon;
    $("emptyText").textContent = eText;
    $("emptyState").classList.toggle("hidden", !showEmpty);
  }

  function openReason(it) { reasonId=it.id; $("reasonItemLabel").textContent=`${it.name}${it.qty?` (${it.qty})`:""}`; $("customReasonInput").value=it.status==="unavailable"?(it.reason||""):""; $("reasonToPendingBtn").classList.toggle("hidden",it.status!=="unavailable"); renderReasons(); $("reasonModal").classList.add("show"); }
  function renderReasons() {
    const cur = $("customReasonInput").value.trim();
    $("reasonChips").innerHTML = REASONS.map((r) => `<button type="button" class="qchip reason ${cur===r[state.lang]?"active":""}" data-r="${esc(r[state.lang])}">${esc(r[state.lang])}</button>`).join("");
    $("reasonChips").querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => { $("customReasonInput").value=b.dataset.r; renderReasons(); }));
  }

  function setTab(tab) {
    $("tabSend").classList.toggle("active", tab==="send"); $("tabImport").classList.toggle("active", tab==="import");
    $("sendPane").classList.toggle("hidden", tab!=="send"); $("importPane").classList.toggle("hidden", tab!=="import");
    tab==="send" ? refreshSend() : showInc();
  }
  function refreshSend() {
    const tr = t();
    $("sendSummary").textContent = tr.sendSummary(state.items.filter((i)=>i.status==="pending").length, state.items.filter((i)=>i.status==="bought").length, state.items.filter((i)=>i.status==="unavailable").length);
    const msg = SYNC.buildWaMsg(state, tr, fmtTime, CAT_IDS, prune, $("includeReadable").checked, $("includeCode").checked);
    $("sendPreview").textContent = msg || tr.errEmptyReport;
    const url = "https://wa.me/?text=" + encodeURIComponent(msg);
    $("waSendLink").href = msg ? url : "#"; $("waSendLink").style.pointerEvents = msg?"auto":"none"; $("waSendLink").style.opacity = msg?"1":"0.5";
    $("longUrlWarn").classList.toggle("show", Boolean(msg && url.length > 7500));
    $("shareJsonBtn").classList.toggle("hidden", !SYNC.canShareMime("update.json","application/json"));
    $("shareHtmlBtn").classList.toggle("hidden", !SYNC.canShareMime("list.html","text/html"));
  }
  function showInc() {
    const fb = $("importFeedback"); if (!parsedInc) { fb.classList.add("hidden"); $("replaceBtn").disabled=true; $("mergeBtn").disabled=true; return; }
    const tr = t();
    if (!parsedInc.ok) { fb.className="import-card err"; fb.textContent=parsedInc.error==="no_code"?tr.errNoCode:tr.errBadCode; fb.classList.remove("hidden"); $("replaceBtn").disabled=true; $("mergeBtn").disabled=true; return; }
    fb.className="import-card"; fb.textContent=tr.importDetected(parsedInc.source==="file"?tr.srcFile:tr.srcCode, parsedInc.by, fmtTime(parsedInc.at), parsedInc.items.filter((i)=>i.status==="pending").length, parsedInc.items.filter((i)=>i.status==="bought").length, parsedInc.items.filter((i)=>i.status==="unavailable").length, state.items.length);
    fb.classList.remove("hidden"); $("replaceBtn").disabled=false; $("mergeBtn").disabled=false;
  }

  document.querySelectorAll(".modal-backdrop").forEach((bd) => bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.remove("show"); }));
  $("confirmNoBtn").addEventListener("click", () => { confirmCb=null; $("confirmModal").classList.remove("show"); });
  $("confirmYesBtn").addEventListener("click", () => { const c=confirmCb; confirmCb=null; $("confirmModal").classList.remove("show"); if(c)c(); });
  $("langBtn").addEventListener("click", () => { state.lang=state.lang==="si"?"en":"si"; persist(); applyLang(); });
  $("quickNameSaveBtn").addEventListener("click", () => { const n=$("quickNameInput").value.trim(); if(!n)return; state.userName=n; persist(); render(); toast(t().savedName); });

  $("modePlanBtn").addEventListener("click", () => { state.mode="plan"; persist(); render(); });
  $("modeShopBtn").addEventListener("click", () => { state.mode="shop"; persist(); render(); });
  $("subPendingBtn").addEventListener("click", () => { state.shopSub="pending"; render(); });
  $("subBoughtBtn").addEventListener("click", () => { state.shopSub="bought"; render(); });
  $("subMissBtn").addEventListener("click", () => { state.shopSub="miss"; render(); });

  $("urgentToggleBtn").addEventListener("click", () => { state.urgentAdd=!state.urgentAdd; $("urgentToggleBtn").classList.toggle("active", state.urgentAdd); });
  $("extraToggleBtn").addEventListener("click", () => { const o=$("extraRow").classList.toggle("show"); $("extraToggleBtn").textContent=o?t().hideNote:t().addNote; });

  $("addForm").addEventListener("submit", (e) => {
    e.preventDefault(); const n=$("itemName").value.trim(); if(!n)return;
    state.items.unshift({ id:genId(), name:n, qty:getQty("add"), cat:$("itemCategory").value||"g", note:$("itemNote").value.trim(), urgent:state.urgentAdd, status:"pending", reason:"", updatedAt:Date.now(), updatedBy:state.userName });
    $("itemName").value=""; $("itemNote").value=""; Object.assign(pickers.add,{unit:"",amt:"",custom:"",showCustom:false}); state.urgentAdd=false; $("urgentToggleBtn").classList.remove("active"); renderQty("add"); $("itemName").focus(); markChanged();
  });

  $("missToggleBtn").addEventListener("click", () => { if(state.mode==="shop")return; state.showMiss=!state.showMiss; render(); });
  $("requeueAllBtn").addEventListener("click", () => { const c=state.items.filter((i)=>i.status==="unavailable").length; if(!c)return; ask(t().confirmRequeueAll, () => { saveUndo("labelRequeue"); const now=Date.now(); state.items.forEach((i)=>{if(i.status==="unavailable"){i.status="pending";i.reason="";i.updatedAt=now;i.updatedBy=state.userName;}}); if(state.mode==="shop") state.shopSub="pending"; markChanged(); toast(t().requeuedAllToast(c)); }); });
  $("boughtToggleBtn").addEventListener("click", () => { if(state.mode==="shop")return; state.showBought=!state.showBought; render(); });
  $("clearBoughtBtn").addEventListener("click", () => ask(t().confirmClearBought, () => { saveUndo("labelClearBought"); const now=Date.now(); state.items.filter((i)=>i.status==="bought").forEach((i)=>state.deleted.push([i.id,now])); state.items=state.items.filter((i)=>i.status!=="bought"); markChanged(); }));

  $("customReasonInput").addEventListener("input", renderReasons);
  $("reasonCancelBtn").addEventListener("click", () => { reasonId=null; $("reasonModal").classList.remove("show"); });
  $("reasonToPendingBtn").addEventListener("click", () => { const it=state.items.find((x)=>x.id===reasonId); if(it){it.status="pending";it.reason="";it.updatedAt=Date.now();it.updatedBy=state.userName;markChanged();} reasonId=null; $("reasonModal").classList.remove("show"); });
  $("reasonSaveBtn").addEventListener("click", () => { const it=state.items.find((x)=>x.id===reasonId); if(it){it.status="unavailable";it.reason=$("customReasonInput").value.trim()||t().defaultMissReason;it.updatedAt=Date.now();it.updatedBy=state.userName;if(state.mode==="plan")state.showMiss=true;markChanged();toast(t().savedMissToast);} reasonId=null; $("reasonModal").classList.remove("show"); });

  $("openSendBtn").addEventListener("click", () => { setTab("send"); $("syncModal").classList.add("show"); });
  $("openImportBtn").addEventListener("click", () => { $("importText").value=""; parsedInc=null; setTab("import"); $("syncModal").classList.add("show"); });
  $("tabSend").addEventListener("click", () => setTab("send"));
  $("tabImport").addEventListener("click", () => setTab("import"));
  $("syncCloseBtn").addEventListener("click", () => $("syncModal").classList.remove("show"));

  $("shareJsonBtn").addEventListener("click", () => { const b=SYNC.buildJsonBundle(state,prune); showEmb=false; persist(); render(); SYNC.handleShareBundle(b,"application/json",t(),state.items.length,toast); });
  $("downloadJsonBtn").addEventListener("click", () => { const b=SYNC.buildJsonBundle(state,prune); showEmb=false; persist(); SYNC.triggerDownload(b.blob,b.filename); render(); toast(t().downloadedToast(b.filename,state.items.length)); });
  $("shareHtmlBtn").addEventListener("click", () => { const b=SYNC.buildHtmlBundle(state,prune); if(!b){toast(t().htmlCacheWait);return;} showEmb=false; persist(); render(); SYNC.handleShareBundle(b,"text/html",t(),state.items.length,toast); });
  $("downloadHtmlBtn").addEventListener("click", () => { const b=SYNC.buildHtmlBundle(state,prune); if(!b){toast(t().htmlCacheWait);return;} showEmb=false; persist(); SYNC.triggerDownload(b.blob,b.filename); render(); toast(t().downloadedToast(b.filename,state.items.length)); });

  $("includeReadable").addEventListener("change", refreshSend);
  $("includeCode").addEventListener("change", refreshSend);
  $("copyMsgBtn").addEventListener("click", () => { const m=SYNC.buildWaMsg(state,t(),fmtTime,CAT_IDS,prune,$("includeReadable").checked,$("includeCode").checked); if(!m)return; copyText(m,t().copied); if($("includeCode").checked){state.hasUnsent=false;persist();render();} });
  $("waSendLink").addEventListener("click", () => { if($("includeCode").checked){state.hasUnsent=false;persist();render();} });

  $("pickImportFileBtn").addEventListener("click", () => $("importFileInput").click());
  $("importFileInput").addEventListener("change", (e) => {
    const f=e.target.files[0]; if(!f)return; const r=new FileReader();
    r.onload = () => {
      const tx=String(r.result||"").trim(); let res=null;
      if(tx.startsWith("{")){ try{ const d=JSON.parse(tx); if(d&&Array.isArray(d.items)) res={ok:true,source:"file",at:Number(d.savedAt||d.at)||Date.now(),by:String(d.by||"").slice(0,24),items:normItems(d.items),deleted:prune(d.deleted)}; }catch(err){} }
      if(!res&&tx.includes("embedded-list-data")){ try{ const s=SYNC.extractEmbeddedFromDoc(new DOMParser().parseFromString(tx,"text/html"),normItems,prune); if(s) res={ok:true,source:"file",at:s.savedAt||Date.now(),by:s.by.slice(0,24),items:s.items,deleted:s.deleted}; }catch(err){} }
      if(!res){ const c=SYNC.decodePayloadText(tx,CAT_IDS,genId,prune); if(c.ok){c.source="file";res=c;} }
      parsedInc = res || {ok:false,error:"bad_code"}; showInc();
    };
    r.readAsText(f); e.target.value="";
  });
  $("importText").addEventListener("input", () => { const raw=$("importText").value.trim(); parsedInc=raw?SYNC.decodePayloadText(raw,CAT_IDS,genId,prune):null; showInc(); });
  $("pasteBtn").addEventListener("click", () => {
    if(navigator.clipboard&&navigator.clipboard.readText&&window.isSecureContext) navigator.clipboard.readText().then((tx)=>{$("importText").value=tx;parsedInc=tx.trim()?SYNC.decodePayloadText(tx.trim(),CAT_IDS,genId,prune):null;showInc();}).catch(()=>{$("importText").focus();toast(t().pasteBlocked);});
    else {$("importText").focus();toast(t().pasteBlocked);}
  });
  $("replaceBtn").addEventListener("click", () => { if(!parsedInc||!parsedInc.ok)return; ask(t().confirmReplace, () => { saveUndo("labelReplace"); state.items=parsedInc.items; state.deleted=parsedInc.deleted; state.hasUnsent=false; state.lastSavedBy=parsedInc.by||"Partner"; state.lastSavedAt=Math.max(Date.now(),parsedInc.at||0); state.filter="all"; state.showMiss=true; persist(); $("syncModal").classList.remove("show"); render(); toast(t().replacedToast(state.items.length)); }); });
  $("mergeBtn").addEventListener("click", () => { if(!parsedInc||!parsedInc.ok)return; saveUndo("labelMerge"); const r=SYNC.mergeLists(state,parsedInc,prune); state.items=r.mergedItems; state.deleted=r.mergedDeleted; state.hasUnsent=true; state.lastSavedBy=parsedInc.by||"Partner"; state.lastSavedAt=Date.now(); state.showMiss=true; persist(); $("syncModal").classList.remove("show"); render(); toast(t().mergedToast(r.added,r.updated,r.removed)); });

  $("editCancelBtn").addEventListener("click", () => $("editModal").classList.remove("show"));
  $("editForm").addEventListener("submit", (e) => { e.preventDefault(); const it=state.items.find((x)=>x.id===$("editId").value), n=$("editName").value.trim(); if(!it||!n)return; it.name=n; it.qty=getQty("edit"); it.cat=$("editCategory").value||"g"; it.note=$("editNote").value.trim(); it.urgent=$("editUrgent").checked; it.updatedAt=Date.now(); it.updatedBy=state.userName; $("editModal").classList.remove("show"); markChanged(); });

  $("settingsBtn").addEventListener("click", () => { $("settingsName").value=state.userName; const b=loadUndo(); $("undoSection").classList.toggle("hidden",!b); if(b) $("undoInfo").textContent=t().undoInfo(t()[b.labelKey]||b.labelKey,b.items.length,fmtTime(b.at)); $("settingsModal").classList.add("show"); });
  $("settingsCloseBtn").addEventListener("click", () => $("settingsModal").classList.remove("show"));
  $("settingsSaveNameBtn").addEventListener("click", () => { state.userName=$("settingsName").value.trim(); persist(); render(); toast(t().savedName); });
  $("undoBtn").addEventListener("click", () => { const b=loadUndo(); if(!b)return; state.items=normItems(b.items); state.deleted=prune(b.deleted); state.hasUnsent=true; state.lastSavedAt=Date.now(); persist(); $("settingsModal").classList.remove("show"); render(); toast(t().undoDone); });
  $("clearAllBtn").addEventListener("click", () => ask(t().confirmClearAll, () => { saveUndo("labelClearAll"); const now=Date.now(); state.items.forEach((i)=>state.deleted.push([i.id,now])); state.items=[]; state.filter="all"; $("settingsModal").classList.remove("show"); markChanged(); }));

  SYNC.preloadAssets();
  applyLang();
  if (autoEmb) toast(t().loadedEmbeddedToast(state.items.length));
})();
