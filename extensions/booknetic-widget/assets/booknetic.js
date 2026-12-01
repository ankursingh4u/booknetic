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
    not_linked: "No booking is available for this product option.",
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

  var BUY_BUTTON_SELECTOR = 'button[type="submit"], input[type="submit"], [name="add"], .shopify-payment-button, [data-shopify="payment-button"]';

  function toArray(nodeList) {
    return Array.prototype.slice.call(nodeList);
  }

  // A section can carry more than one form[action*="/cart/add"] — Dawn-family themes add a
  // separate Shop Pay Installments form alongside the real add-to-cart form, and BOTH keep their
  // own variant-id input in sync with the selected variant, so id alone can't tell them apart.
  // The real one is whichever actually contains Buy/Add-to-cart controls to take over.
  function productForm(root, productVariants) {
    var section = root.closest(".shopify-section");
    var inSection = toArray(section ? section.querySelectorAll('form[action*="/cart/add"]') : []);
    var inDoc = toArray(document.querySelectorAll('form[action*="/cart/add"]'));
    var candidates = inSection.concat(inDoc.filter(function (form) { return inSection.indexOf(form) === -1; }));
    var matching = candidates.filter(function (form) {
      var value = String((form.querySelector('[name="id"]') || {}).value || "");
      return value && productVariants.indexOf(value) !== -1;
    });
    var withButtons = matching.filter(function (form) { return form.querySelector(BUY_BUTTON_SELECTOR); });
    return withButtons[0] || matching[0] || candidates[0] || null;
  }

  // Which of the product's variant ids is currently selected — checked in the same order a
  // shopper's intent is clearest: the native form's own hidden input, then the URL (deep links
  // and back/forward navigation), then whatever the block was rendered with server-side.
  function currentVariant(root, productVariants) {
    var form = productForm(root, productVariants);
    var formVariant = form ? (form.querySelector('[name="id"]') || {}).value : null;
    var urlVariant = new URL(window.location.href).searchParams.get("variant");
    var candidates = [formVariant, urlVariant, root.getAttribute("data-variant-id")];
    for (var i = 0; i < candidates.length; i++) {
      var value = String(candidates[i] || "");
      if (value && productVariants.indexOf(value) !== -1) return value;
    }
    return "";
  }

  function initRoot(root) {
    if (root.dataset.bknInitialized) return;
    root.dataset.bknInitialized = "true";
    var explicitOfferingId = root.getAttribute("data-offering-id");
    var productVariants = (root.getAttribute("data-product-variants") || root.getAttribute("data-variant-id") || "").split(",").filter(Boolean);
    var mode = root.getAttribute("data-mode") || "popup";
    var accent = root.getAttribute("data-accent");
    var buttonLabel = root.getAttribute("data-button-label") || "Book now";
    if (accent) root.style.setProperty("--bkn-accent", accent);

    var panel = document.createElement("div");
    panel.className = "bkn-panel";
    panel.innerHTML = '<p class="bkn-status" role="status">' + STRINGS.loading + "</p>";

    var trigger = null;
    var overlay = null;
    function showPanel() {
      if (mode === "popup") {
        if (overlay) return;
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
      }
    }
    if (mode === "popup") {
      trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "bkn-trigger";
      trigger.textContent = buttonLabel;
      trigger.addEventListener("click", function () {
        if (overlay) { overlay.remove(); overlay = null; return; }
        showPanel();
      });
    }

    // Takeover state for the native Buy/Add-to-cart buttons on the product's own form: once this
    // product's selected variant is linked to an offering, buying it directly would skip picking
    // a time entirely, so the native controls are hidden and our own control takes their place.
    var nativeForm = null;
    var nativeHidden = [];
    var ourControl = mode === "popup" ? trigger : panel;

    function restoreNative() {
      nativeHidden.forEach(function (entry) {
        entry.button.hidden = entry.wasHidden;
        if (entry.display) entry.button.style.setProperty("display", entry.display, entry.priority);
        else entry.button.style.removeProperty("display");
      });
      nativeHidden = [];
      if (ourControl.parentNode) ourControl.parentNode.removeChild(ourControl);
      resetControlStyle(ourControl);
      nativeForm = null;
    }

    // Matches the trigger's size/shape to whatever button it's replacing, so it reads as part of
    // the theme's own buy box instead of a visibly different widget — themes vary this a lot
    // (full-width blocks, pill shapes, uppercase labels, etc.), so copying computed values beats
    // hardcoding one look. The accent color/background stays ours; only layout/typography match.
    function matchNativeStyle(target, source) {
      var computed = window.getComputedStyle(source);
      target.style.display = "block";
      target.style.width = "100%";
      target.style.boxSizing = "border-box";
      target.style.minHeight = computed.minHeight !== "0px" ? computed.minHeight : computed.height;
      target.style.fontSize = computed.fontSize;
      target.style.fontWeight = computed.fontWeight;
      target.style.letterSpacing = computed.letterSpacing;
      target.style.textTransform = computed.textTransform;
      target.style.borderRadius = computed.borderRadius;
      target.style.padding = computed.paddingTop + " " + computed.paddingRight;
    }

    function resetControlStyle(target) {
      ["display", "width", "boxSizing", "minHeight", "fontSize", "fontWeight", "letterSpacing", "textTransform", "borderRadius", "padding"]
        .forEach(function (property) { target.style.removeProperty(property.replace(/[A-Z]/g, function (c) { return "-" + c.toLowerCase(); })); });
    }

    function takeoverNative(form) {
      if (nativeForm === form) return;
      restoreNative();
      nativeForm = form;
      var buttons = form.querySelectorAll(BUY_BUTTON_SELECTOR);
      var anchor = null;
      buttons.forEach(function (button) {
        nativeHidden.push({ button: button, wasHidden: button.hidden, display: button.style.getPropertyValue("display"), priority: button.style.getPropertyPriority("display") });
        if (!anchor) anchor = button;
        button.hidden = true;
        button.style.setProperty("display", "none", "important");
      });
      if (anchor && mode === "popup") matchNativeStyle(ourControl, anchor);
      if (anchor) anchor.before(ourControl); else form.appendChild(ourControl);
    }

    // takeover=true only when we've confirmed the shopper's selected variant is the one linked
    // to this offering — explicit/manual placements fall back to the block's own position, since
    // a merchant may have dropped the widget somewhere with no related cart form at all.
    function render(hidden, takeover) {
      root.textContent = "";
      if (hidden) { root.hidden = true; restoreNative(); return; }
      // root itself carries no visible box (see booknetic.css) when empty, so it's safe to leave
      // visible even in takeover mode — the overlay/panel it hosts on open still needs to render.
      root.hidden = false;
      var form = takeover ? productForm(root, productVariants) : null;
      if (form) { takeoverNative(form); return; }
      restoreNative();
      root.appendChild(ourControl);
    }

    function loadOffering(offeringId, variantId, takeover) {
      render(false, takeover);
      panel.innerHTML = '<p class="bkn-status" role="status">' + STRINGS.loading + "</p>";
      fetch(proxyUrl("slots?offeringId=" + encodeURIComponent(offeringId) + "&days=14"))
        .then(function (res) { if (!res.ok) throw new Error("slots"); return res.json(); })
        .then(function (data) { renderSlots(panel, data, offeringId, variantId); })
        .catch(function () { panel.innerHTML = '<p class="bkn-status" role="alert">' + STRINGS.error + "</p>"; });
    }

    var catalogCache = null;
    var lastResolvedVariant = null;

    function resolveAndLoad() {
      if (explicitOfferingId) { loadOffering(explicitOfferingId, root.getAttribute("data-variant-id") || productVariants[0], false); return; }
      if (!productVariants.length) { render(true); return; }
      var variant = currentVariant(root, productVariants);
      if (variant === lastResolvedVariant && catalogCache) return;
      lastResolvedVariant = variant;
      var ready = catalogCache ? Promise.resolve(catalogCache) : fetch(proxyUrl("catalog?variantIds=" + productVariants.join(",")))
        .then(function (res) { if (!res.ok) throw new Error("catalog"); return res.json(); })
        .then(function (data) { catalogCache = data; return data; });
      ready.then(function (data) {
        var match = (data.services || []).find(function (service) {
          return service.variantId && String(service.variantId).split("/").pop() === variant;
        });
        if (!match) { render(true); return; }
        loadOffering(match.id, variant, true);
      }).catch(function () {
        panel.innerHTML = '<p class="bkn-status" role="alert">' + STRINGS.error + "</p>";
        render(false, false);
      });
    }

    resolveAndLoad();

    if (!explicitOfferingId && productVariants.length > 1) {
      // Themes signal a variant change in different ways — cover native selects/radios and the
      // common custom-element events, falling back to light polling for themes that update a
      // hidden input without dispatching anything at all.
      document.addEventListener("change", function (event) {
        if (event.target && event.target.closest && event.target.closest('form[action*="/cart/add"], variant-selects, variant-radios, [data-variant-picker]')) resolveAndLoad();
      });
      ["variant:change", "variant-change", "variantChanged", "product:variant-change"].forEach(function (name) {
        document.addEventListener(name, resolveAndLoad);
      });
      window.addEventListener("popstate", resolveAndLoad);
      var monitor = setInterval(function () {
        if (!root.isConnected) { clearInterval(monitor); return; }
        resolveAndLoad();
      }, 1000);
    }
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
  document.addEventListener("shopify:section:load", init);
})();
