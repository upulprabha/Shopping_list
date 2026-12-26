window.SL_SYNC = (function () {
  "use strict";
  const SRC = { css: "", data: "", sync: "", app: "" };
  const escScript = (s) => String(s).replace(/<\/script/gi, "<\\/script");

  function preloadAssets() {
    const map = { css: "inl-css", data: "inl-data", sync: "inl-sync", app: "inl-app" };
    Object.keys(map).forEach((k) => {
      const inl = document.getElementById(map[k]);
      if (inl && inl.textContent) SRC[k] = inl.textContent;
      else if (location.protocol.startsWith("http")) {
        const el = document.querySelector(`[data-asset="${k}"]`);
        const url = el ? (el.getAttribute("href") || el.getAttribute("src")) : "";
        if (url) fetch(url).then((r) => r.ok ? r.text() : "").then((tx) => { if (tx) SRC[k] = tx; }).catch(() => {});
      }
    });
  }

  function makeStamp() {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }
  function utf8ToB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function extractEmbeddedFromDoc(doc, normItems, prune) {
    try {
      const el = doc.getElementById("embedded-list-data");
      if (!el) return null;
      const d = JSON.parse(el.textContent || "null");
      if (d && Array.isArray(d.items)) {
        return { lang: d.lang === "en" ? "en" : "si", savedAt: Number(d.savedAt) || 0, by: String(d.by || ""), items: normItems(d.items), deleted: prune(d.deleted) };
      }
    } catch (e) {}
    return null;
  }

  function makeSnap(state, prune) {
    const now = Math.max(Date.now(), (state.lastSavedAt || 0) + 1);
    state.lastSavedAt = now;
    state.lastSavedBy = state.userName || state.lastSavedBy;
    state.hasUnsent = false;
    return { v: 2, lang: state.lang, savedAt: now, by: state.userName || "", items: state.items, deleted: prune(state.deleted) };
  }

  function buildJsonBundle(state, prune) {
    const snap = makeSnap(state, prune);
    return { filename: `badu-update-${makeStamp()}.json`, blob: new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" }) };
  }

  function buildHtmlBundle(state, prune) {
    if (!SRC.css || !SRC.data || !SRC.sync || !SRC.app) return null;
    const snap = makeSnap(state, prune);
    const safeJson = JSON.stringify(snap).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    const clone = document.documentElement.cloneNode(true);
    clone.setAttribute("lang", state.lang);

    const cssEl = clone.querySelector('[data-asset="css"], #inl-css');
    if (cssEl) {
      const st = clone.ownerDocument.createElement("style");
      st.id = "inl-css";
      st.textContent = SRC.css;
      cssEl.replaceWith(st);
    }
    [["data","inl-data"],["sync","inl-sync"],["app","inl-app"]].forEach(([k, id]) => {
      const old = clone.querySelector(`[data-asset="${k}"], #${id}`);
      if (old) {
        const sc = clone.ownerDocument.createElement("script");
        sc.id = id;
        sc.textContent = escScript(SRC[k]);
        old.replaceWith(sc);
      }
    });

    const dataNode = clone.querySelector("#embedded-list-data");
    if (dataNode) dataNode.textContent = safeJson;

    ["#unboughtList","#boughtList","#missList","#filterRow","#summaryBar","#itemCategory","#editCategory","#addQtyPicker","#editQtyPicker","#reasonChips"].forEach((s) => {
      const el = clone.querySelector(s); if (el) el.innerHTML = "";
    });
    ["#storageWarn","#embeddedBanner","#unsentBanner"].forEach((s) => {
      const el = clone.querySelector(s);
      if (el) { el.className = s === "#storageWarn" ? "banner danger" : s === "#embeddedBanner" ? "banner info" : "banner"; el.innerHTML = ""; }
    });
    const dot = clone.querySelector("#unsentDot"); if (dot) dot.className = "dot-badge";
    clone.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.remove("show"));
    const toast = clone.querySelector("#toast"); if (toast) { toast.className = "toast"; toast.textContent = ""; }
    clone.querySelectorAll("input[type='text'], textarea").forEach((i) => { i.setAttribute("value",""); i.value=""; if (i.tagName === "TEXTAREA") i.textContent = ""; });
    clone.querySelectorAll("input[type='checkbox']").forEach((c) => { if (c.id !== "includeReadable" && c.id !== "includeCode") { c.removeAttribute("checked"); c.checked = false; } });
    const er = clone.querySelector("#extraRow"); if (er) er.classList.remove("show");
    const ub = clone.querySelector("#urgentToggleBtn"); if (ub) ub.classList.remove("active");

    return { filename: `badu-list-${makeStamp()}.html`, blob: new Blob(["<!DOCTYPE html>\n" + clone.outerHTML], { type: "text/html;charset=utf-8" }) };
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = filename; a.rel = "noopener"; a.style.display = "none";
    document.body.appendChild(a); a.click();
    setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 10000);
  }

  function canShareMime(filename, mime) {
    try {
      if (!navigator.share || !navigator.canShare || typeof File === "undefined") return false;
      return navigator.canShare({ files: [new File(["{}"], filename, { type: mime })] });
    } catch (e) { return false; }
  }

  function handleShareBundle(bundle, mime, tr, count, toast) {
    try {
      const file = new File([bundle.blob], bundle.filename, { type: mime });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        const p = navigator.share({ files: [file], title: tr.title, text: `${tr.title} (${count})` });
        if (p && p.catch) p.catch((err) => {
          if (err && err.name === "AbortError") return;
          triggerDownload(bundle.blob, bundle.filename);
          toast(tr.downloadedToast(bundle.filename, count));
        });
        return;
      }
      triggerDownload(bundle.blob, bundle.filename);
      toast(tr.downloadedToast(bundle.filename, count));
    } catch (e) { toast(tr.downloadErr); }
  }

  function encodePayload(state, catIds, prune) {
    const stNum = (s) => s === "bought" ? 1 : s === "unavailable" ? 2 : 0;
    const data = {
      v: 2, t: Date.now(), by: state.userName || "",
      i: state.items.map((x) => [String(x.id), String(x.name||""), String(x.qty||""), catIds.includes(x.cat)?x.cat:"o", String(x.note||""), x.urgent?1:0, stNum(x.status), Number(x.updatedAt)||Date.now(), String(x.updatedBy||""), x.status==="unavailable"?String(x.reason||""):""]),
      d: prune(state.deleted)
    };
    return "#SL2:" + utf8ToB64(JSON.stringify(data)) + "#";
  }

  function decodePayloadText(raw, catIds, genId, prune) {
    if (!raw || typeof raw !== "string") return { ok: false, error: "empty" };
    const m2 = raw.match(/#SL2:([\s\S]*?)#/);
    const m1 = raw.match(/#SL1:([\s\S]*?)#/);
    const m = m2 || m1;
    if (!m) return { ok: false, error: "no_code" };
    try {
      const isV2 = Boolean(m2), cleaned = m[1].replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) return { ok: false, error: "bad_code" };
      const data = JSON.parse(b64ToUtf8(cleaned));
      if (!data || !Array.isArray(data.i)) return { ok: false, error: "bad_code" };
      const items = data.i.filter((a) => Array.isArray(a) && a.length >= 2 && String(a[1]||"").trim()).map((a) => {
        const n = Number(a[6]) || 0;
        const status = isV2 ? (n===1?"bought":n===2?"unavailable":"pending") : (a[6]?"bought":"pending");
        return { id: String(a[0]||genId()), name: String(a[1]).trim().slice(0,80), qty: String(a[2]||"").slice(0,40), cat: catIds.includes(a[3])?a[3]:"o", note: String(a[4]||"").slice(0,120), urgent: Boolean(a[5]), status, reason: isV2 && status==="unavailable" ? String(a[9]||"").slice(0,160) : "", updatedAt: Number(a[7])||Number(data.t)||Date.now(), updatedBy: String(a[8]||data.by||"").slice(0,24) };
      });
      return { ok: true, source: "code", at: Number(data.t)||Date.now(), by: String(data.by||"").slice(0,24), items, deleted: prune(data.d) };
    } catch (e) { return { ok: false, error: "bad_code" }; }
  }

  function buildWaMsg(state, tr, fmtTime, catIds, prune, incRead, incCode) {
    const tm = fmtTime(Date.now()), parts = [];
    if (incRead) {
      parts.push(tr.waHeader(state.userName, tm));
      const p = state.items.filter((i) => i.status === "pending");
      const b = state.items.filter((i) => i.status === "bought");
      const m = state.items.filter((i) => i.status === "unavailable");
      if (p.length) {
        parts.push("", tr.waToBuyHead);
        p.forEach((i, x) => parts.push(`${x+1}. ${i.urgent?"⚡ ":""}${i.name}${i.qty?` (${i.qty})`:""}${i.note?` [${i.note}]`:""}`));
      }
      if (b.length) {
        parts.push("", tr.waBoughtHead(b.length));
        b.forEach((i) => parts.push(`• ${i.name}${i.qty?` (${i.qty})`:""}`));
      }
      if (m.length) {
        parts.push("", tr.waMissHead(m.length));
        m.forEach((i) => parts.push(`• ${i.name}${i.qty?` (${i.qty})`:""} — ${i.reason||tr.defaultMissReason}`));
      }
    }
    if (incCode) {
      if (parts.length) parts.push(""); else parts.push(tr.waHeader(state.userName, tm));
      parts.push(tr.waFooter, encodePayload(state, catIds, prune));
    }
    return parts.join("\n").trim();
  }

  function mergeLists(state, incoming, prune) {
    let added = 0, updated = 0, removed = 0;
    const delMap = new Map();
    prune(state.deleted).forEach(([id, ts]) => delMap.set(id, ts));
    prune(incoming.deleted).forEach(([id, ts]) => { if (!delMap.has(id) || ts > delMap.get(id)) delMap.set(id, ts); });
    const itemMap = new Map();
    state.items.forEach((it) => { if (!itemMap.has(it.id) || (it.updatedAt||0) > (itemMap.get(it.id).updatedAt||0)) itemMap.set(it.id, { ...it }); });
    incoming.items.forEach((inc) => {
      if (!itemMap.has(inc.id)) { itemMap.set(inc.id, { ...inc }); added++; }
      else if ((inc.updatedAt||0) > (itemMap.get(inc.id).updatedAt||0)) { itemMap.set(inc.id, { ...inc }); updated++; }
    });
    delMap.forEach((ts, id) => {
      if (itemMap.has(id)) {
        if (ts >= (itemMap.get(id).updatedAt||0)) { itemMap.delete(id); removed++; }
        else delMap.delete(id);
      }
    });
    return { mergedItems: Array.from(itemMap.values()), mergedDeleted: prune(Array.from(delMap.entries())), added, updated, removed };
  }

  return { preloadAssets, extractEmbeddedFromDoc, buildJsonBundle, buildHtmlBundle, triggerDownload, canShareMime, handleShareBundle, decodePayloadText, buildWaMsg, mergeLists };
})();
