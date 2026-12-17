/* PorchRun customer orders.
   Stores live in stores.json. Submits through FormSubmit.
   Card payment is not charged on this page.
   ORDER_CHECKOUT_URL: set a Stripe Payment Link or Checkout URL when payments are ready.
   The thank-you screen shows that link after FormSubmit redirects back with ?ordered=1. */
(function () {
  "use strict";

  var ORDER_CHECKOUT_URL = "";

  var ordered = /[?&]ordered=1(?:&|$)/.test(location.search);
  if (ordered) {
    var payLink = document.getElementById("pay-link");
    if (ORDER_CHECKOUT_URL && payLink) {
      payLink.href = ORDER_CHECKOUT_URL;
      payLink.hidden = false;
    }
    return;
  }

  var catalog = null;
  var activeMatch = null;
  var activeSig = "";
  var selectedMode = "";
  var visibleStores = [];
  var otherDraft = {name: "", town: "", website: "", townDirty: false};

  var form = document.getElementById("order-form");
  var placeInput = document.getElementById("place-query");
  var placeMessage = document.getElementById("place-message");
  var placeStatus = document.getElementById("place-status");
  var pills = document.getElementById("town-pills");
  var storeHeading = document.getElementById("store-heading");
  var storeLead = document.getElementById("store-lead");
  var storeNote = document.getElementById("store-note");
  var storeList = document.getElementById("store-list");
  var storeError = document.getElementById("store-error");
  var details = document.getElementById("details");
  var orderFrom = document.getElementById("order-from");
  var modeNote = document.getElementById("mode-note");
  var itemList = document.getElementById("item-list");
  var addItemBtn = document.getElementById("add-item");
  var paymentTitle = document.getElementById("payment-title");
  var paymentBody = document.getElementById("payment-body");

  function norm(value) {
    return String(value || "").toLowerCase().replace(/\./g, "").replace(/,/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
  }

  function zipOf(value) {
    var match = String(value || "").replace(/^\s+|\s+$/g, "").match(/^(\d{5})(?:-\d{4})?$/);
    return match ? match[1] : "";
  }

  function httpUrl(value) {
    var v = String(value || "").replace(/^\s+|\s+$/g, "");
    if (!/^https?:\/\/[^\s]+\.[^\s]+$/.test(v)) return "";
    return v;
  }

  function modeLabel(mode) {
    switch (mode) {
      case "pickup":
        return "Pickup & Deliver";
      case "shop":
        return "Shop & Deliver";
      default: {
        var unexpected = mode;
        throw new Error("Unknown order mode: " + unexpected);
      }
    }
  }

  function substituteLabel(value, detail) {
    switch (value) {
      case "any-similar":
        return "Any similar brand";
      case "specific":
        return "Specific substitute: " + detail;
      case "size-swap":
        return "Next size up/down";
      case "skip":
        return "Skip if out of stock";
      default: {
        var unexpected = value;
        throw new Error("Unknown substitute: " + unexpected);
      }
    }
  }

  function groupRank(group) {
    if (group === "dollar-general") return 0;
    if (group === "dollar-tree") return 1;
    if (group === "hardware") return 2;
    return 5;
  }

  function stateName(code) {
    if (code === "WI") return "wisconsin";
    if (code === "MN") return "minnesota";
    return "";
  }

  function areaKeys(area) {
    var raw = [area.label, area.pill, area.town, area.town + " " + area.state, area.town + " " + stateName(area.state)];
    if (area.aliases) raw = raw.concat(area.aliases);
    var out = [];
    var i;
    for (i = 0; i < raw.length; i++) {
      var key = norm(raw[i]);
      if (key && out.indexOf(key) === -1) out.push(key);
    }
    return out;
  }

  function areaMatch(area) {
    return {type: "area", area: area, label: area.label};
  }

  function matchSignature(match) {
    if (match.type === "area") return "area:" + match.area.id;
    if (match.type === "region") return "region";
    if (match.type === "fallback") return "fallback:" + norm(match.label);
    var unexpected = match.type;
    throw new Error("Unknown place match: " + unexpected);
  }

  function isRegion(key) {
    var list = catalog.regionQueries || [];
    return list.indexOf(key) !== -1;
  }

  function resolvePlace(raw, explicit) {
    var query = String(raw || "").replace(/^\s+|\s+$/g, "");
    var key = norm(query);
    if (!key) return {kind: "empty"};
    var zip = zipOf(query);
    var i;
    if (zip) {
      for (i = 0; i < catalog.areas.length; i++) {
        if (catalog.areas[i].zips.indexOf(zip) !== -1) {
          return {kind: "match", match: areaMatch(catalog.areas[i])};
        }
      }
      return {kind: "match", match: {type: "fallback", label: zip, query: query}};
    }
    if (isRegion(key)) {
      return {kind: "match", match: {type: "region", label: "Buffalo County and nearby", query: query}};
    }
    var exact = [];
    var prefix = [];
    for (i = 0; i < catalog.areas.length; i++) {
      var area = catalog.areas[i];
      var names = areaKeys(area);
      var foundExact = false;
      var foundPrefix = false;
      var n;
      for (n = 0; n < names.length; n++) {
        if (names[n] === key) foundExact = true;
        else if (key.length >= 4 && names[n].indexOf(key) === 0) foundPrefix = true;
      }
      if (foundExact) exact.push(area);
      else if (foundPrefix) prefix.push(area);
    }
    if (exact.length === 1) return {kind: "match", match: areaMatch(exact[0])};
    if (exact.length > 1) return {kind: "ambiguous", areas: exact};
    if (prefix.length === 1) return {kind: "match", match: areaMatch(prefix[0])};
    if (prefix.length > 1 && explicit) return {kind: "ambiguous", areas: prefix};
    if (explicit) {
      if (key.length < 2) return {kind: "short"};
      return {kind: "match", match: {type: "fallback", label: query, query: query}};
    }
    return {kind: "partial"};
  }

  function setError(anchor, text) {
    if (!anchor) return;
    var msg = null;
    var i;
    for (i = 0; i < anchor.children.length; i++) {
      if (anchor.children[i].classList.contains("field-error")) msg = anchor.children[i];
    }
    var controls = anchor.querySelectorAll("input, select, textarea");
    if (!text) {
      if (msg) anchor.removeChild(msg);
      anchor.classList.remove("is-invalid");
      for (i = 0; i < controls.length; i++) controls[i].removeAttribute("aria-invalid");
      return;
    }
    if (!msg) {
      msg = document.createElement("p");
      msg.className = "field-error";
      msg.setAttribute("role", "alert");
      anchor.appendChild(msg);
    }
    msg.textContent = text;
    anchor.classList.add("is-invalid");
    for (i = 0; i < controls.length; i++) controls[i].setAttribute("aria-invalid", "true");
  }

  function setStoreError(text) {
    storeError.hidden = !text;
    storeError.textContent = text || "";
  }

  function sanitizeStore(store) {
    if (!store || !store.id || !store.name || !store.website) return null;
    var modes = [];
    var raw = store.modes || [];
    var i;
    for (i = 0; i < raw.length; i++) {
      if ((raw[i] === "pickup" || raw[i] === "shop") && modes.indexOf(raw[i]) === -1) modes.push(raw[i]);
    }
    if (!modes.length) return null;
    store.modes = modes;
    store.defaultMode = modes.indexOf(store.defaultMode) === -1 ? modes[0] : store.defaultMode;
    store.address = store.address || "";
    return store;
  }

  function presentStore(store, match) {
    var inTown = match.type === "area" && store.townId === match.area.id;
    var view = {
      id: store.id,
      name: store.name,
      category: store.category,
      group: store.group || "",
      modes: store.modes.slice(),
      defaultMode: store.defaultMode,
      website: store.website || "",
      other: false,
      fallback: false,
      proximityIn: inTown,
      sortIn: inTown ? 0 : 1,
      blurb: "",
      town: store.town || "",
      state: store.state || "",
      address: store.address || "",
      cardTown: store.town ? store.town + ", " + store.state : "",
      cardAddress: store.address || "",
      proximity: inTown ? "In town" : "Nearby"
    };
    if (match.type === "region") view.proximity = "Launch list";
    if (match.type === "fallback") {
      view.fallback = true;
      view.cardTown = match.label;
      view.cardAddress = "";
      view.address = "";
      view.town = "";
      view.state = "";
      view.cardTown = "Find one on their site";
      view.proximity = "Confirm on their site";
      view.proximityIn = false;
      view.blurb = "Not in the launch list. Open their site, pick the store near you, and check what's in stock.";
    }
    return view;
  }

  function storesFor(match) {
    var list = [];
    var i;
    if (match.type === "fallback") {
      for (i = 0; i < catalog.fallbackStores.length; i++) list.push(presentStore(catalog.fallbackStores[i], match));
      return list;
    }
    for (i = 0; i < catalog.stores.length; i++) {
      var store = catalog.stores[i];
      if (match.type === "region" || (store.serves && store.serves.indexOf(match.area.id) !== -1)) {
        list.push(presentStore(store, match));
      }
    }
    list.sort(function (a, b) {
      if (a.sortIn !== b.sortIn) return a.sortIn - b.sortIn;
      if (groupRank(a.group) !== groupRank(b.group)) return groupRank(a.group) - groupRank(b.group);
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      if (a.cardTown !== b.cardTown) return a.cardTown < b.cardTown ? -1 : 1;
      return 0;
    });
    return list;
  }

  function missingNote(area) {
    var shown = storesFor(areaMatch(area));
    var present = {};
    var i;
    for (i = 0; i < shown.length; i++) present[shown[i].group] = true;
    var groups = [
      ["dollar-general", "Dollar General"],
      ["dollar-tree", "Dollar Tree"],
      ["hardware", "hardware store"]
    ];
    var sentences = [];
    var g;
    for (g = 0; g < groups.length; g++) {
      if (present[groups[g][0]]) continue;
      var towns = [];
      var s;
      for (s = 0; s < catalog.stores.length; s++) {
        var store = catalog.stores[s];
        if (store.group !== groups[g][0]) continue;
        var label = store.town + ", " + store.state;
        if (towns.indexOf(label) === -1) towns.push(label);
      }
      if (towns.length) sentences.push("No " + groups[g][1] + " is listed for " + area.label + ". Listed in " + towns.join("; ") + ".");
      else sentences.push("No " + groups[g][1] + " is listed for " + area.label + ".");
    }
    if (sentences.length) sentences.push("Use Other store for a shop that isn't on this list.");
    return sentences.join(" ");
  }

  function headingFor(match) {
    if (match.type === "area") return "Stores for " + match.label;
    if (match.type === "region") return "Stores around Buffalo County";
    if (match.type === "fallback") return "Stores for " + match.label;
    var unexpected = match.type;
    throw new Error("Unknown place match: " + unexpected);
  }

  function leadFor(match, count) {
    var noun = count === 1 ? "store" : "stores";
    if (match.type === "area") {
      return count + " saved " + noun + " for " + match.label + ". Open the store site to check stock and the exact item name.";
    }
    if (match.type === "region") {
      return "Saved stores around Buffalo County and nearby towns. Each card shows the town the store is actually in.";
    }
    if (match.type === "fallback") {
      return "No saved store for " + match.label + ". Pick a chain and confirm the location on their site, or add any local store.";
    }
    var unexpected = match.type;
    throw new Error("Unknown place match: " + unexpected);
  }

  function checkedRadio() {
    return storeList.querySelector("input[name=store_id]:checked");
  }

  function otherRecord() {
    var nameEl = document.getElementById("other-name");
    var townEl = document.getElementById("other-town");
    var siteEl = document.getElementById("other-website");
    var name = nameEl ? nameEl.value.replace(/^\s+|\s+$/g, "") : "";
    var town = townEl ? townEl.value.replace(/^\s+|\s+$/g, "") : "";
    var website = httpUrl(siteEl ? siteEl.value : "");
    return {
      id: "other",
      other: true,
      name: name,
      town: town,
      state: "",
      category: "Local store",
      group: "other",
      modes: ["pickup", "shop"],
      defaultMode: "shop",
      website: website,
      address: "",
      cardTown: town || "Any town you choose",
      fallback: false
    };
  }

  function selectedStoreRecord() {
    var selected = checkedRadio();
    if (!selected) return null;
    if (selected.value === "other") return otherRecord();
    var i;
    for (i = 0; i < visibleStores.length; i++) {
      if (visibleStores[i].id === selected.value) return visibleStores[i];
    }
    return null;
  }

  function paintSelection() {
    var cards = storeList.querySelectorAll(".store-card");
    var i;
    for (i = 0; i < cards.length; i++) {
      var input = cards[i].querySelector("input[type=radio]");
      if (input && input.checked) cards[i].classList.add("is-selected");
      else cards[i].classList.remove("is-selected");
    }
  }

  function paintPills() {
    var id = activeMatch && activeMatch.type === "area" ? activeMatch.area.id : "";
    var buttons = pills.querySelectorAll(".pill-btn");
    var i;
    for (i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute("aria-pressed", buttons[i].getAttribute("data-area") === id ? "true" : "false");
    }
  }

  function townLine(store) {
    if (store.other) return store.town;
    if (store.fallback) return activeMatch ? activeMatch.label : "";
    if (store.town && store.state) return store.town + ", " + store.state;
    return store.cardTown || store.town || "";
  }

  function paymentCopy(mode) {
    switch (mode) {
      case "pickup":
        return {
          title: "What you pay",
          body: "You pay the store for the items when you place the pickup order. PorchRun's charge is the delivery fee plus an optional tip. Card checkout isn't connected on this page yet, so sending this form does not charge you.",
          email: "Customer pays the store for items. PorchRun charges the delivery fee plus an optional tip. Stripe is not connected."
        };
      case "shop":
        return {
          title: "What you pay",
          body: "Shop & Deliver uses a temporary card hold for the estimated item total, a small buffer, and the delivery fee. After the driver shops, the final charge matches the store receipt, the delivery fee, and any tip. Stripe isn't connected yet, so this form only sends the order.",
          email: "Temporary hold for the estimated total plus a buffer plus the delivery fee. Final charge equals the store receipt plus the delivery fee plus any tip. Stripe is not connected."
        };
      default: {
        var unexpected = mode;
        throw new Error("Unknown order mode: " + unexpected);
      }
    }
  }

  function modeNoteText(mode, store) {
    switch (mode) {
      case "pickup":
        return "You order and pay on the store site. PorchRun picks up that paid order and delivers it.";
      case "shop":
        if (store.modes.length > 1) return "A driver shops this list at the store. Choose a substitute for each item in case the brand is gone.";
        return "This store is set up for Shop & Deliver. A driver shops this list. Choose a substitute for each item in case the brand is gone.";
      default: {
        var unexpected = mode;
        throw new Error("Unknown order mode: " + unexpected);
      }
    }
  }

  function updateOrderFrom(store) {
    var bits = [store.name || "Other store"];
    var where = townLine(store);
    if (where) bits.push(where);
    if (selectedMode === "pickup" || selectedMode === "shop") bits.push(modeLabel(selectedMode));
    orderFrom.textContent = bits.join(" · ");
  }

  function updateBrowse(store) {
    var url = store.website || "";
    var links = [document.getElementById("pickup-browse"), document.getElementById("shop-browse")];
    var i;
    for (i = 0; i < links.length; i++) {
      if (!url) {
        links[i].hidden = true;
        links[i].removeAttribute("href");
      } else {
        links[i].hidden = false;
        links[i].href = url;
      }
    }
    document.getElementById("shop-browse-missing").hidden = !!url;
  }

  function setMode(mode, store) {
    selectedMode = mode;
    var modes = ["pickup", "shop"];
    var i;
    for (i = 0; i < modes.length; i++) {
      var key = modes[i];
      var on = key === mode;
      var supported = store.modes.indexOf(key) !== -1;
      var tab = document.getElementById("tab-" + key);
      var panel = document.getElementById("panel-" + key);
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
      tab.disabled = !supported;
      panel.hidden = !on;
      panel.disabled = !on;
    }
    if (mode === "shop") ensureItemRow();
    syncSubstituteFields();
    var copy = paymentCopy(mode);
    paymentTitle.textContent = copy.title;
    paymentBody.textContent = copy.body;
    modeNote.textContent = modeNoteText(mode, store);
    updateBrowse(store);
    updateOrderFrom(store);
  }

  function onStorePicked(scroll) {
    paintSelection();
    var store = selectedStoreRecord();
    if (!store) {
      details.hidden = true;
      return;
    }
    setStoreError("");
    var mode = (selectedMode === "pickup" || selectedMode === "shop") && store.modes.indexOf(selectedMode) !== -1
      ? selectedMode
      : store.defaultMode;
    details.hidden = false;
    setMode(mode, store);
    if (scroll && details.scrollIntoView) details.scrollIntoView({block: "start"});
  }

  function browseLink(url, radio) {
    var link = document.createElement("a");
    link.className = "btn btn-ghost btn-sm store-browse";
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.appendChild(document.createTextNode("Browse store site"));
    var sr = document.createElement("span");
    sr.className = "sr-only";
    sr.textContent = " (opens in a new tab)";
    link.appendChild(sr);
    link.addEventListener("click", function () {
      if (!radio.checked) {
        radio.checked = true;
        onStorePicked(true);
      }
    });
    return link;
  }

  function labeledInput(id, labelText, type, placeholder, value) {
    var wrap = document.createElement("div");
    wrap.className = "field";
    var label = document.createElement("label");
    label.setAttribute("for", id);
    label.textContent = labelText;
    var input = document.createElement("input");
    input.id = id;
    input.type = type;
    input.placeholder = placeholder;
    input.value = value || "";
    wrap.appendChild(label);
    wrap.appendChild(input);
    return wrap;
  }

  function syncOtherCard(event) {
    var name = document.getElementById("other-name");
    var town = document.getElementById("other-town");
    var website = document.getElementById("other-website");
    if (!name || !town || !website) return;
    otherDraft.name = name.value;
    otherDraft.town = town.value;
    otherDraft.website = website.value;
    if (event && event.target === town) otherDraft.townDirty = true;
    var selected = checkedRadio();
    if (!selected || selected.value !== "other") return;
    var record = otherRecord();
    updateBrowse(record);
    if (selectedMode === "pickup" || selectedMode === "shop") updateOrderFrom(record);
    var card = document.getElementById("store-card-other");
    var link = card.querySelector(".store-browse");
    var url = httpUrl(website.value);
    if (url && !link) card.appendChild(browseLink(url, selected));
    else if (url && link) link.href = url;
    else if (!url && link) card.removeChild(link);
  }

  function otherFields() {
    var box = document.createElement("div");
    box.className = "other-fields";
    box.id = "other-fields";
    box.appendChild(labeledInput("other-name", "Store name", "text", "Village Market", otherDraft.name));
    box.appendChild(labeledInput("other-town", "Town", "text", "Alma", otherDraft.town));
    var site = labeledInput("other-website", "Store website", "url", "https://", otherDraft.website);
    var opt = document.createElement("span");
    opt.className = "opt";
    opt.textContent = " optional";
    site.querySelector("label").appendChild(opt);
    box.appendChild(site);
    var name = box.querySelector("#other-name");
    var town = box.querySelector("#other-town");
    var website = box.querySelector("#other-website");
    name.maxLength = 80;
    town.maxLength = 60;
    website.maxLength = 200;
    name.autocomplete = "organization";
    town.autocomplete = "address-level2";
    website.setAttribute("autocapitalize", "none");
    website.spellcheck = false;
    name.addEventListener("input", syncOtherCard);
    town.addEventListener("input", syncOtherCard);
    website.addEventListener("input", syncOtherCard);
    return box;
  }

  function storeCard(store) {
    var card = document.createElement("article");
    card.className = "store-card" + (store.other ? " is-other" : "");
    card.id = "store-card-" + store.id;
    var label = document.createElement("label");
    var radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "store_id";
    radio.value = store.id;
    radio.className = "store-radio";
    var main = document.createElement("span");
    main.className = "store-main";
    var top = document.createElement("span");
    top.className = "store-top";
    var kicker = document.createElement("span");
    kicker.className = "store-kicker";
    kicker.textContent = store.category;
    var prox = document.createElement("span");
    prox.className = "store-prox" + (store.proximityIn ? " in" : "");
    prox.textContent = store.proximity;
    top.appendChild(kicker);
    top.appendChild(prox);
    var name = document.createElement("span");
    name.className = "store-name";
    name.textContent = store.name;
    var town = document.createElement("span");
    town.className = "store-town";
    town.textContent = store.cardTown;
    main.appendChild(top);
    main.appendChild(name);
    main.appendChild(town);
    if (store.cardAddress) {
      var addr = document.createElement("span");
      addr.className = "store-address";
      addr.textContent = store.cardAddress;
      main.appendChild(addr);
    }
    var modes = document.createElement("span");
    modes.className = "mode-row";
    var i;
    for (i = 0; i < store.modes.length; i++) {
      var chip = document.createElement("span");
      chip.className = "mode-chip";
      chip.textContent = modeLabel(store.modes[i]);
      modes.appendChild(chip);
    }
    main.appendChild(modes);
    if (store.blurb) {
      var blurb = document.createElement("span");
      blurb.className = "store-blurb";
      blurb.textContent = store.blurb;
      main.appendChild(blurb);
    }
    label.appendChild(radio);
    label.appendChild(main);
    card.appendChild(label);
    if (store.other) card.appendChild(otherFields());
    if (store.website) card.appendChild(browseLink(store.website, radio));
    radio.addEventListener("change", function () {
      if (radio.checked) onStorePicked(true);
    });
    return card;
  }

  function otherTemplate() {
    return {
      id: "other",
      other: true,
      name: "Other store",
      category: "Any local shop",
      modes: ["pickup", "shop"],
      defaultMode: "shop",
      website: httpUrl(otherDraft.website),
      proximity: "You name it",
      proximityIn: false,
      cardTown: "Any town you choose",
      cardAddress: "",
      blurb: "Type the store and town. You can place a pickup order on their site, or have a driver shop your list."
    };
  }

  function renderStores() {
    var previous = checkedRadio();
    var previousId = previous ? previous.value : "";
    var stores = storesFor(activeMatch);
    visibleStores = stores;
    storeHeading.textContent = headingFor(activeMatch);
    storeLead.textContent = leadFor(activeMatch, stores.length);
    var note = activeMatch.type === "area" ? missingNote(activeMatch.area) : "";
    storeNote.hidden = !note;
    storeNote.textContent = note;
    setStoreError("");
    while (storeList.firstChild) storeList.removeChild(storeList.firstChild);
    var i;
    for (i = 0; i < stores.length; i++) storeList.appendChild(storeCard(stores[i]));
    storeList.appendChild(storeCard(otherTemplate()));
    if (!previousId) {
      details.hidden = true;
      return;
    }
    var radios = storeList.querySelectorAll("input[name=store_id]");
    var again = null;
    for (i = 0; i < radios.length; i++) {
      if (radios[i].value === previousId) again = radios[i];
    }
    if (!again) {
      details.hidden = true;
      selectedMode = "";
      return;
    }
    again.checked = true;
    onStorePicked(false);
  }

  function clearResults() {
    activeMatch = null;
    activeSig = "";
    visibleStores = [];
    selectedMode = "";
    details.hidden = true;
    paintPills();
    storeHeading.textContent = "Choose a store";
    storeLead.textContent = "Pick a town or ZIP to see Dollar General, Dollar Tree, hardware stores, and a card for any other shop.";
    storeNote.hidden = true;
    storeNote.textContent = "";
    setStoreError("");
    while (storeList.firstChild) storeList.removeChild(storeList.firstChild);
  }

  function applyMatch(match) {
    var sig = matchSignature(match);
    if (sig === activeSig) {
      placeMessage.textContent = "";
      placeMessage.classList.remove("is-error");
      paintPills();
      return;
    }
    activeMatch = match;
    activeSig = sig;
    if (!otherDraft.townDirty) {
      otherDraft.town = match.type === "area" ? match.area.town : match.label;
    }
    placeMessage.textContent = "";
    placeMessage.classList.remove("is-error");
    paintPills();
    renderStores();
  }

  function areaNames(areas) {
    var names = [];
    var i;
    for (i = 0; i < areas.length; i++) names.push(areas[i].label);
    return names.join(", ");
  }

  function showResolve(result) {
    if (result.kind === "empty") {
      clearResults();
      placeMessage.textContent = "";
      placeMessage.classList.remove("is-error");
      return;
    }
    if (result.kind === "short") {
      clearResults();
      placeMessage.textContent = "Enter a ZIP code or town.";
      placeMessage.classList.add("is-error");
      return;
    }
    if (result.kind === "ambiguous") {
      clearResults();
      placeMessage.textContent = "Which town? " + areaNames(result.areas) + ".";
      placeMessage.classList.add("is-error");
      return;
    }
    if (result.kind === "partial") {
      placeMessage.classList.remove("is-error");
      if (activeMatch) {
        var again = resolvePlace(placeInput.value, false);
        if (again.kind !== "match" || matchSignature(again.match) !== activeSig) {
          clearResults();
          placeMessage.textContent = "Tap Show stores to search.";
        }
      }
      return;
    }
    if (result.kind === "match") {
      applyMatch(result.match);
      return;
    }
    var unexpected = result.kind;
    throw new Error("Unknown search result: " + unexpected);
  }

  function renderPills() {
    var i;
    for (i = 0; i < catalog.areas.length; i++) {
      (function (area) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "pill-btn";
        button.textContent = area.pill;
        button.setAttribute("data-area", area.id);
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", function () {
          placeInput.value = area.label;
          applyMatch(areaMatch(area));
          scrollStores();
        });
        pills.appendChild(button);
      })(catalog.areas[i]);
    }
  }

  function wireControl(row, selector, id) {
    var control = row.querySelector(selector);
    var label = control.parentNode.querySelector("label");
    control.id = id;
    if (label) label.setAttribute("for", id);
  }

  function reindexItems() {
    var rows = itemList.querySelectorAll(".item-row");
    var i;
    for (i = 0; i < rows.length; i++) {
      var n = String(i + 1);
      var row = rows[i];
      row.querySelector(".item-title").textContent = "Item " + n;
      var remove = row.querySelector(".item-remove");
      remove.setAttribute("aria-label", "Remove item " + n);
      remove.hidden = rows.length === 1;
      wireControl(row, ".item-name", "item-name-" + n);
      wireControl(row, ".item-qty", "item-qty-" + n);
      wireControl(row, ".item-brand", "item-brand-" + n);
      wireControl(row, ".item-sub", "item-sub-" + n);
      wireControl(row, ".item-sub-detail", "item-sub-detail-" + n);
    }
    addItemBtn.disabled = rows.length >= 25;
  }

  function syncSubstituteFields() {
    var rows = itemList.querySelectorAll(".item-row");
    var shopOff = document.getElementById("panel-shop").disabled;
    var i;
    for (i = 0; i < rows.length; i++) {
      var select = rows[i].querySelector(".item-sub");
      var detailWrap = rows[i].querySelector(".sub-detail");
      var detail = rows[i].querySelector(".item-sub-detail");
      var specific = select.value === "specific";
      detailWrap.hidden = !specific;
      detail.disabled = shopOff || !specific;
    }
  }

  function textField(labelText, className, placeholder, maxLength) {
    var wrap = document.createElement("div");
    wrap.className = "field";
    var label = document.createElement("label");
    label.textContent = labelText;
    var input = document.createElement("input");
    input.type = "text";
    input.className = className;
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.autocomplete = "off";
    wrap.appendChild(label);
    wrap.appendChild(input);
    return wrap;
  }

  function addItem(shouldFocus) {
    if (itemList.children.length >= 25) {
      addItemBtn.disabled = true;
      return;
    }
    var row = document.createElement("div");
    row.className = "item-row";
    var head = document.createElement("div");
    head.className = "item-head";
    var title = document.createElement("p");
    title.className = "item-title";
    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "item-remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", function () {
      if (itemList.children.length === 1) return;
      row.parentNode.removeChild(row);
      reindexItems();
    });
    head.appendChild(title);
    head.appendChild(remove);

    var nameField = textField("Item name or product link", "item-name", "Whole milk, or a product link", 180);
    var split = document.createElement("div");
    split.className = "item-split";
    var qtyWrap = document.createElement("div");
    qtyWrap.className = "field";
    var qtyLabel = document.createElement("label");
    qtyLabel.textContent = "Qty";
    var qty = document.createElement("input");
    qty.type = "number";
    qty.className = "item-qty";
    qty.min = "1";
    qty.max = "99";
    qty.value = "1";
    qty.setAttribute("inputmode", "numeric");
    qtyWrap.appendChild(qtyLabel);
    qtyWrap.appendChild(qty);
    var brandField = textField("Brand / size", "item-brand", "Optional", 80);
    var opt = document.createElement("span");
    opt.className = "opt";
    opt.textContent = " optional";
    brandField.querySelector("label").appendChild(opt);
    split.appendChild(qtyWrap);
    split.appendChild(brandField);

    var subField = document.createElement("div");
    subField.className = "field";
    var subLabel = document.createElement("label");
    subLabel.textContent = "If it's out of stock";
    var sub = document.createElement("select");
    sub.className = "item-sub";
    var options = [
      ["any-similar", "Any similar brand"],
      ["specific", "Specific substitute"],
      ["size-swap", "Next size up/down"],
      ["skip", "Skip if out of stock"]
    ];
    var i;
    for (i = 0; i < options.length; i++) {
      var option = document.createElement("option");
      option.value = options[i][0];
      option.textContent = options[i][1];
      sub.appendChild(option);
    }
    sub.addEventListener("change", function () {
      syncSubstituteFields();
      setError(subField, "");
    });
    subField.appendChild(subLabel);
    subField.appendChild(sub);

    var detailField = document.createElement("div");
    detailField.className = "field sub-detail";
    detailField.hidden = true;
    var detailLabel = document.createElement("label");
    detailLabel.textContent = "Substitute to get instead";
    var detail = document.createElement("input");
    detail.type = "text";
    detail.className = "item-sub-detail";
    detail.placeholder = "Brand, size, or product";
    detail.maxLength = 120;
    detail.disabled = true;
    detail.autocomplete = "off";
    detailField.appendChild(detailLabel);
    detailField.appendChild(detail);

    row.appendChild(head);
    row.appendChild(nameField);
    row.appendChild(split);
    row.appendChild(subField);
    row.appendChild(detailField);
    itemList.appendChild(row);
    reindexItems();
    if (shouldFocus) nameField.querySelector("input").focus();
  }

  function ensureItemRow() {
    if (!itemList.children.length) addItem(false);
  }

  function readItems() {
    var nodes = itemList.querySelectorAll(".item-row");
    var rows = [];
    var i;
    for (i = 0; i < nodes.length; i++) {
      var row = nodes[i];
      rows.push({
        name: row.querySelector(".item-name").value.replace(/^\s+|\s+$/g, ""),
        qty: row.querySelector(".item-qty").value.replace(/^\s+|\s+$/g, ""),
        brand: row.querySelector(".item-brand").value.replace(/^\s+|\s+$/g, ""),
        sub: row.querySelector(".item-sub").value,
        detail: row.querySelector(".item-sub-detail").value.replace(/^\s+|\s+$/g, ""),
        nameField: row.querySelector(".item-name").parentNode,
        qtyField: row.querySelector(".item-qty").parentNode,
        detailField: row.querySelector(".sub-detail")
      });
    }
    return rows;
  }

  function itemsSummary(rows) {
    var lines = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      var brand = rows[i].brand || "none";
      lines.push((i + 1) + ". " + rows[i].name + " — qty " + rows[i].qty + " — brand/size: " + brand + " — substitute: " + substituteLabel(rows[i].sub, rows[i].detail));
    }
    return lines.join("\n");
  }

  function validateOther() {
    var name = document.getElementById("other-name");
    var town = document.getElementById("other-town");
    var site = document.getElementById("other-website");
    var first = null;
    var nameText = name.value.replace(/^\s+|\s+$/g, "");
    var townText = town.value.replace(/^\s+|\s+$/g, "");
    var siteText = site.value.replace(/^\s+|\s+$/g, "");
    setError(name.parentNode, nameText ? "" : "Enter the store name");
    setError(town.parentNode, townText ? "" : "Enter the town");
    setError(site.parentNode, siteText && !httpUrl(siteText) ? "Enter a full link starting with https://" : "");
    if (!nameText) first = name;
    else if (!townText) first = town;
    else if (siteText && !httpUrl(siteText)) first = site;
    return first;
  }

  function validatePickup() {
    var number = document.getElementById("pickup-number");
    var name = document.getElementById("pickup-name");
    var numberText = number.value.replace(/^\s+|\s+$/g, "");
    var nameText = name.value.replace(/^\s+|\s+$/g, "");
    setError(number.parentNode, numberText ? "" : "Enter the pickup order number");
    setError(name.parentNode, nameText ? "" : "Enter the name on the order");
    if (!numberText) return number;
    if (!nameText) return name;
    return null;
  }

  function validateItems() {
    var rows = readItems();
    var first = null;
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      var nameMessage = row.name ? "" : (rows.length === 1 ? "Enter an item name" : "Enter an item or remove this row");
      var qtyOk = /^\d+$/.test(row.qty) && Number(row.qty) >= 1 && Number(row.qty) <= 99;
      var detailMessage = row.sub === "specific" && !row.detail ? "Enter the substitute" : "";
      setError(row.nameField, nameMessage);
      setError(row.qtyField, qtyOk ? "" : "Enter a quantity from 1 to 99");
      setError(row.detailField, detailMessage);
      if (!first && nameMessage) first = row.nameField.querySelector("input");
      if (!first && !qtyOk) first = row.qtyField.querySelector("input");
      if (!first && detailMessage) first = row.detailField.querySelector("input");
    }
    if (!rows.length) {
      ensureItemRow();
      return itemList.querySelector(".item-name");
    }
    return first;
  }

  function checkField(id, ok, message, first) {
    var input = document.getElementById(id);
    setError(input.parentNode, ok ? "" : message);
    if (!ok && !first.node) first.node = input;
  }

  function validateDelivery() {
    var first = {node: null};
    var email = document.getElementById("cust-email");
    var emailText = email.value.replace(/^\s+|\s+$/g, "");
    var phone = document.getElementById("cust-phone").value.replace(/\D/g, "");
    checkField("cust-name", !!document.getElementById("cust-name").value.replace(/^\s+|\s+$/g, ""), "Enter your name", first);
    checkField("cust-email", !!emailText && !email.validity.typeMismatch && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailText), "Enter a valid email", first);
    checkField("cust-phone", phone.length >= 10, "Enter a phone number", first);
    checkField("cust-address", !!document.getElementById("cust-address").value.replace(/^\s+|\s+$/g, ""), "Enter the delivery address", first);
    checkField("cust-city", !!document.getElementById("cust-city").value.replace(/^\s+|\s+$/g, ""), "Enter the city", first);
    checkField("cust-state", !!document.getElementById("cust-state").value, "Pick a state", first);
    checkField("cust-zip", /^\d{5}$/.test(document.getElementById("cust-zip").value.replace(/^\s+|\s+$/g, "")), "Enter a 5-digit ZIP", first);
    var picked = document.querySelector("input[name=delivery_window]:checked");
    setError(document.getElementById("window-field"), picked ? "" : "Choose a delivery window");
    if (!picked && !first.node) first.node = document.querySelector("#window-field input");
    return first.node;
  }

  function focusProblem(node) {
    if (!node) return;
    var anchor = node.classList && node.classList.contains("field") ? node : node.parentNode;
    if (anchor && anchor.scrollIntoView) anchor.scrollIntoView({block: "center"});
    if (node.focus) node.focus({preventScroll: true});
  }

  function fillHidden(store, mode, itemRows) {
    document.getElementById("field-place").value = activeMatch.label;
    document.getElementById("field-store-name").value = store.name;
    document.getElementById("field-store-town").value = townLine(store);
    document.getElementById("field-store-category").value = store.category;
    document.getElementById("field-store-address").value = store.address || "";
    document.getElementById("field-store-website").value = store.website || "";
    document.getElementById("field-order-mode").value = modeLabel(mode);
    document.getElementById("field-payment").value = paymentCopy(mode).email;
    var summary = mode === "shop" ? itemsSummary(itemRows) : "";
    document.getElementById("items-field").value = summary;
    document.getElementById("field-item-count").value = mode === "shop" ? String(itemRows.length) : "0";
    var subject = "PorchRun order: " + modeLabel(mode) + " — " + store.name;
    var where = townLine(store);
    if (where) subject += " (" + where + ")";
    document.getElementById("field-subject").value = subject;
  }

  function onEdited(event) {
    var target = event.target;
    if (!target || !target.parentNode) return;
    if (target.name === "delivery_window") {
      setError(document.getElementById("window-field"), "");
      return;
    }
    if (target.parentNode.classList && target.parentNode.classList.contains("field")) {
      setError(target.parentNode, "");
    }
  }

  placeInput.addEventListener("input", function () {
    showResolve(resolvePlace(placeInput.value, false));
  });
  placeInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      showResolve(resolvePlace(placeInput.value, true));
    }
  });
  document.getElementById("place-go").addEventListener("click", function () {
    showResolve(resolvePlace(placeInput.value, true));
    scrollStores();
  });
  function scrollStores() {
    var section = document.getElementById("store-section");
    if (storeList.children.length && section.scrollIntoView) section.scrollIntoView({block: "nearest"});
  }

  var tabButtons = [document.getElementById("tab-pickup"), document.getElementById("tab-shop")];
  tabButtons.forEach(function (tab, index) {
    tab.addEventListener("click", function () {
      if (tab.disabled) return;
      var store = selectedStoreRecord();
      if (!store) return;
      setMode(tab.getAttribute("data-mode"), store);
    });
    tab.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      var next = tabButtons[(index + 1) % tabButtons.length];
      if (next.disabled) return;
      next.focus();
      next.click();
    });
  });

  addItemBtn.addEventListener("click", function () { addItem(true); });
  form.addEventListener("input", onEdited);
  form.addEventListener("change", onEdited);
  form.addEventListener("submit", function (event) {
    var button = document.getElementById("submit-order");
    if (button.getAttribute("aria-disabled") === "true") {
      event.preventDefault();
      return;
    }
    if (details.hidden || !activeMatch) {
      event.preventDefault();
      setStoreError("Choose a store.");
      if (!activeMatch) {
        placeMessage.textContent = "Choose a town or ZIP first.";
        placeMessage.classList.add("is-error");
        focusProblem(placeInput);
      } else {
        document.getElementById("store-section").scrollIntoView({block: "start"});
      }
      return;
    }
    var store = selectedStoreRecord();
    var first = null;
    if (selectedMode !== "pickup" && selectedMode !== "shop") {
      event.preventDefault();
      setStoreError("Choose a store.");
      return;
    }
    if (!store) {
      setStoreError("Choose a store.");
      first = placeInput;
    } else if (store.other) {
      first = validateOther();
    }
    if (store && selectedMode === "pickup") {
      var pickupProblem = validatePickup();
      if (!first) first = pickupProblem;
    }
    var itemRows = [];
    if (store && selectedMode === "shop") {
      var itemProblem = validateItems();
      itemRows = readItems();
      if (!first) first = itemProblem;
    }
    var deliveryProblem = validateDelivery();
    if (!first) first = deliveryProblem;
    if (first) {
      event.preventDefault();
      focusProblem(first);
      return;
    }
    fillHidden(store, selectedMode, itemRows);
    button.textContent = "Sending…";
    button.setAttribute("aria-disabled", "true");
    window.setTimeout(function () { button.disabled = true; }, 0);
  });

  fetch("stores.json").then(function (res) {
    if (!res.ok) throw new Error("status");
    return res.json();
  }).then(function (data) {
    if (!data || !data.areas || !data.stores || !data.fallbackStores) throw new Error("shape");
    var stores = [];
    var fallbacks = [];
    var i;
    for (i = 0; i < data.stores.length; i++) {
      var clean = sanitizeStore(data.stores[i]);
      if (clean) stores.push(clean);
    }
    for (i = 0; i < data.fallbackStores.length; i++) {
      var fallback = sanitizeStore(data.fallbackStores[i]);
      if (fallback) fallbacks.push(fallback);
    }
    data.stores = stores;
    data.fallbackStores = fallbacks;
    catalog = data;
    renderPills();
    placeStatus.hidden = true;
  }).catch(function () {
    placeStatus.textContent = "The store list didn't load. Refresh the page and try again.";
  });
})();
