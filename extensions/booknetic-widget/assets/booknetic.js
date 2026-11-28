(function () {
  "use strict";

  var STRINGS = {
    loading: "Loading available times…",
    no_slots: "No times available right now — check back soon.",
    error: "Something went wrong. Please try again.",
    confirm_title: "Confirm your time",
    cta_close: "Close",
    cta_book: "Book",
    held: "Held for 15 minutes — complete checkout to confirm.",
    need_product: "This offering isn't linked to a product yet — contact the store to complete your booking.",
  };

  function proxyUrl(path) {
    return "/apps/booknetic/" + path;
  }

  function idempotencyKeyFor(offeringId) {
    var storageKey = "bkn-key-" + offeringId;
    var existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
    var fresh = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : String(Date.now()) + Math.random();
    window.sessionStorage.setItem(storageKey, fresh);
    return fresh;
  }

  function formatSlot(iso) {
    try {
      return new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (e) {
      return iso;
    }
  }

  function initRoot(root) {
    var offeringId = root.getAttribute("data-offering-id");
    var variantId = root.getAttribute("data-variant-id");
    var mode = root.getAttribute("data-mode") || "popup";
    var accent = root.getAttribute("data-accent");
    var buttonLabel = root.getAttribute("data-button-label") || "Book now";
    if (accent) root.style.setProperty("--bkn-accent", accent);
    if (!offeringId) return;

    var panel = document.createElement("div");
    panel.className = "bkn-panel";
    panel.innerHTML = '<p class="bkn-status" role="status">' + STRINGS.loading + "</p>";

    var trigger = null;
    var overlay = null;
    if (mode === "popup") {
      trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "bkn-trigger";
      trigger.textContent = buttonLabel;
      root.textContent = "";
      root.appendChild(trigger);
      trigger.addEventListener("click", function () {
        if (overlay) { overlay.remove(); overlay = null; return; }
        overlay = document.createElement("div");
        overlay.className = "bkn-overlay";
        var close = document.createElement("button");
        close.type = "button";
        close.className = "bkn-close";
        close.setAttribute("aria-label", STRINGS.cta_close);
        close.textContent = "×";
        close.addEventListener("click", function () { overlay.remove(); overlay = null; });
        overlay.appendChild(panel);
        panel.insertBefore(close, panel.firstChild);
        root.appendChild(overlay);
      });
    } else {
      root.textContent = "";
      root.appendChild(panel);
    }

    fetch(proxyUrl("slots?offeringId=" + encodeURIComponent(offeringId) + "&days=14"))
      .then(function (res) { if (!res.ok) throw new Error("slots"); return res.json(); })
      .then(function (data) { renderSlots(panel, data, offeringId, variantId); })
      .catch(function () { panel.innerHTML = '<p class="bkn-status" role="alert">' + STRINGS.error + "</p>"; });
  }

  function renderSlots(panel, data, offeringId, variantId) {
    var slots = data.slots || [];
    if (!slots.length) { panel.innerHTML = '<p class="bkn-status">' + STRINGS.no_slots + "</p>"; return; }
    var list = document.createElement("div");
    list.className = "bkn-slot-list";
    slots.forEach(function (slot) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "bkn-slot";
      button.setAttribute("aria-pressed", "false");
      button.innerHTML = "<span>" + formatSlot(slot.startAt) + "</span><span>" + slot.remaining + " open</span>";
      button.addEventListener("click", function () { holdSlot(panel, slot, offeringId, variantId, data.siteId, data.priceCents); });
      list.appendChild(button);
    });
    panel.innerHTML = "";
    panel.appendChild(list);
  }

  function holdSlot(panel, slot, offeringId, variantId, siteId, priceCents) {
    panel.innerHTML = '<p class="bkn-status" role="status">' + STRINGS.loading + "</p>";
    fetch(proxyUrl("holds"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offeringId: offeringId, professionalId: slot.professionalId, siteId: siteId,
        startAt: slot.startAt, endAt: slot.endAt, priceCents: priceCents || 0,
        idempotencyKey: idempotencyKeyFor(offeringId),
      }),
    })
      .then(function (res) { if (!res.ok) return res.json().then(function (body) { throw new Error(body.error || "hold"); }); return res.json(); })
      .then(function (hold) {
        if (!variantId) { panel.innerHTML = '<p class="bkn-status" role="alert">' + STRINGS.need_product + "</p>"; return; }
        return addToCart(variantId, hold.lineItemProperty).then(function () {
          panel.innerHTML = '<p class="bkn-status" role="status">' + STRINGS.held + "</p>";
          window.location.href = "/cart";
        });
      })
      .catch(function (error) {
        panel.innerHTML = '<p class="bkn-status" role="alert">' + (error && error.message ? error.message : STRINGS.error) + "</p>";
      });
  }

  function addToCart(variantId, lineItemProperty) {
    var properties = {};
    properties[lineItemProperty.name] = lineItemProperty.value;
    return fetch("/cart/add.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ id: variantId, quantity: 1, properties: properties }] }),
    }).then(function (res) { if (!res.ok) throw new Error(STRINGS.error); return res.json(); });
  }

  function init() {
    document.querySelectorAll("[data-booknetic]").forEach(initRoot);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
