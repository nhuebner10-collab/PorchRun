/* PorchRun Driver prototype.
   Trip progress lives in localStorage so a refresh, or a return from Google
   Maps, resumes the same step. Offers come from PorchRunDriverData, which a
   backend can replace later. */
(function () {
  var STORAGE_KEY = "porchrun-driver-v1";
  var OFFER_ARRIVE_MS = 3500;
  var OFFER_AFTER_PASS_MS = 5000;
  var OFFER_WINDOW_MS = 60000;
  var TRIP_PHASES = ["to-store", "pickup", "to-customer", "dropoff", "summary"];
  var PHASES = {
    offline: true,
    waiting: true,
    offer: true,
    "to-store": true,
    pickup: true,
    "to-customer": true,
    dropoff: true,
    summary: true
  };

  var shell = document.getElementById("shell");
  var view = document.getElementById("view");
  var source = null;
  var timer = null;
  var bound = false;
  var state = null;

  function roundMoney(n) {
    return Math.round(n * 100) / 100;
  }

  function money(n) {
    return "$" + roundMoney(n).toFixed(2);
  }

  function payTotal(offer) {
    return roundMoney(offer.basePay + offer.tip);
  }

  function milesLabel(n) {
    var rounded = Math.round(n * 10) / 10;
    var text = rounded.toFixed(1).replace(/\.0$/, "");
    return text + " mi";
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function freshState() {
    return {
      online: false,
      tab: "home",
      phase: "offline",
      nextOfferAt: 0,
      offerExpiresAt: 0,
      offer: null,
      checklist: {},
      photo: "",
      recorded: false,
      cursor: 0,
      geo: null,
      notice: "",
      today: { date: todayKey(), earnings: 0, trips: [] }
    };
  }

  function load() {
    state = freshState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;
      state.online = !!saved.online;
      state.tab = saved.tab === "earnings" ? "earnings" : "home";
      state.phase = PHASES[saved.phase] ? saved.phase : "offline";
      state.nextOfferAt = Number(saved.nextOfferAt) || 0;
      state.offerExpiresAt = Number(saved.offerExpiresAt) || 0;
      state.offer = saved.offer || null;
      state.checklist = saved.checklist || {};
      state.photo = saved.photo || "";
      state.recorded = !!saved.recorded;
      state.cursor = Number(saved.cursor) || 0;
      state.geo = saved.geo || null;
      state.notice = saved.notice || "";
      if (saved.today && saved.today.date) state.today = saved.today;
    } catch (err) {
      state = freshState();
    }
  }

  function save() {
    var snapshot = state.photo;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      state.photo = "";
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err2) {
        /* Storage is full. The in-memory trip step still stands. */
      }
      state.photo = snapshot;
    }
  }

  function ensureToday() {
    var key = todayKey();
    if (!state.today || state.today.date !== key) {
      state.today = { date: key, earnings: 0, trips: [] };
    }
    if (!state.today.trips) state.today.trips = [];
  }

  function inTrip(phase) {
    return TRIP_PHASES.indexOf(phase) !== -1;
  }

  function getSource() {
    if (!source) {
      source = window.PorchRunDriverData.createDemoOfferSource(state.cursor);
    }
    return source;
  }

  function normalize() {
    ensureToday();
    if (!PHASES[state.phase]) state.phase = state.online ? "waiting" : "offline";
    if ((state.phase === "offer" || inTrip(state.phase)) && !state.offer) {
      state.phase = state.online ? "waiting" : "offline";
      state.nextOfferAt = state.online ? Date.now() + OFFER_ARRIVE_MS : 0;
    }
    if (state.phase === "offer" && (!state.offerExpiresAt || state.offerExpiresAt <= Date.now())) {
      passOffer("timeout");
    }
  }

  function mapsUrl(address) {
    var url = "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(address) + "&travelmode=driving";
    if (state.geo && typeof state.geo.lat === "number" && typeof state.geo.lng === "number") {
      url += "&origin=" + encodeURIComponent(state.geo.lat + "," + state.geo.lng);
    }
    return url;
  }

  function watchGeo() {
    if (state.geo || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      state.geo = {
        lat: Math.round(pos.coords.latitude * 1e5) / 1e5,
        lng: Math.round(pos.coords.longitude * 1e5) / 1e5
      };
      save();
      var links = view.querySelectorAll("a.navigate");
      for (var i = 0; i < links.length; i++) {
        var address = links[i].getAttribute("data-maps");
        if (address) links[i].setAttribute("href", mapsUrl(address));
      }
    }, function () {}, { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 });
  }

  function setOnline(on) {
    state.online = on;
    if (on) {
      watchGeo();
      if (!inTrip(state.phase) && state.phase !== "offer") {
        state.phase = "waiting";
        state.notice = "";
        state.nextOfferAt = Date.now() + OFFER_ARRIVE_MS;
        state.tab = "home";
      }
    } else if (!inTrip(state.phase)) {
      state.phase = "offline";
      state.offer = null;
      state.offerExpiresAt = 0;
      state.nextOfferAt = 0;
      state.notice = "";
    }
    save();
    render();
  }

  function presentOffer() {
    var offer = getSource().next();
    state.cursor = getSource().index();
    state.offer = offer;
    state.checklist = {};
    state.photo = "";
    state.recorded = false;
    state.notice = "";
    state.phase = "offer";
    state.tab = "home";
    state.offerExpiresAt = Date.now() + OFFER_WINDOW_MS;
    state.nextOfferAt = 0;
    save();
    render();
  }

  function passOffer(reason) {
    state.offer = null;
    state.checklist = {};
    state.photo = "";
    state.recorded = false;
    state.offerExpiresAt = 0;
    state.notice = reason === "timeout" ? "That offer timed out." : "You passed on that offer.";
    state.phase = state.online ? "waiting" : "offline";
    state.nextOfferAt = state.online ? Date.now() + OFFER_AFTER_PASS_MS : 0;
    state.tab = "home";
    save();
    render();
  }

  function acceptOffer() {
    if (!state.offer) return;
    state.phase = "to-store";
    state.offerExpiresAt = 0;
    state.checklist = {};
    state.tab = "home";
    save();
    render();
  }

  function pickupRows(offer) {
    var bags = offer.bags === 1 ? "1 bag is in the car" : "All " + offer.bags + " bags are in the car";
    return offer.items.concat([{ id: "bags", name: bags }]);
  }

  function allChecked(offer) {
    var rows = pickupRows(offer);
    for (var i = 0; i < rows.length; i++) {
      if (!state.checklist[rows[i].id]) return false;
    }
    return true;
  }

  function goPickup() {
    state.phase = "pickup";
    save();
    render();
  }

  function confirmPickup() {
    if (!state.offer || !allChecked(state.offer)) {
      var err = document.getElementById("pickup-error");
      if (err) err.hidden = false;
      return;
    }
    state.phase = "to-customer";
    save();
    render();
  }

  function goDropoff() {
    state.phase = "dropoff";
    save();
    render();
  }

  function completeTrip() {
    if (!state.offer || !state.photo) {
      var err = document.getElementById("photo-error");
      if (err) err.hidden = false;
      return;
    }
    if (!state.recorded) {
      ensureToday();
      state.today.trips.unshift({
        id: state.offer.id + "-" + Date.now(),
        offerId: state.offer.id,
        storeName: state.offer.storeName,
        area: state.offer.dropoffArea,
        customerFirst: state.offer.customerFirst,
        pay: payTotal(state.offer),
        miles: state.offer.miles,
        minutes: state.offer.minutes,
        at: Date.now()
      });
      state.today.earnings = roundMoney(state.today.earnings + payTotal(state.offer));
      state.recorded = true;
    }
    state.phase = "summary";
    state.tab = "home";
    save();
    render();
  }

  function finishSummary() {
    state.offer = null;
    state.checklist = {};
    state.photo = "";
    state.recorded = false;
    state.notice = "";
    state.phase = state.online ? "waiting" : "offline";
    state.nextOfferAt = state.online ? Date.now() + OFFER_ARRIVE_MS : 0;
    state.tab = "home";
    save();
    render();
  }

  function clock(ms) {
    var seconds = Math.max(0, Math.ceil(ms / 1000));
    var mins = Math.floor(seconds / 60);
    var rest = seconds % 60;
    return mins + ":" + (rest < 10 ? "0" : "") + rest;
  }

  function pinSvg() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  }

  function navigateLink(address, label) {
    return '<a class="btn btn-primary btn-block navigate" data-maps="' + esc(address) + '" href="' + esc(mapsUrl(address)) + '">' + label + "</a>" +
      '<p class="maps-note">Opens Google Maps driving directions.</p>';
  }

  function homeHtml() {
    var online = state.online;
    var trips = state.today.trips.length;
    var html = "";
    html += '<section class="week-card" aria-label="Today">';
    html += '<div class="week-head"><span>Today</span></div>';
    html += '<div class="week-amt">' + esc(money(state.today.earnings)) + "</div>";
    html += '<p class="sub">' + trips + (trips === 1 ? " trip completed" : " trips completed") + "</p>";
    html += "</section>";
    html += '<div class="status"><div class="l">';
    if (online) html += '<span class="online-dot"></span>';
    html += "<div>" + (online ? "Online" : "Offline");
    html += "<small>" + (online ? "Demo offers can arrive" : "You will not receive offers") + "</small></div></div>";
    html += '<button type="button" class="switch-btn" role="switch" aria-checked="' + (online ? "true" : "false") + '" aria-label="' + (online ? "Go offline" : "Go online") + '" data-action="toggle"><i></i></button>';
    html += "</div>";
    html += '<section class="wait-card">';
    html += '<div class="wait-mark">' + pinSvg() + "</div>";
    if (online) {
      html += "<h1>Waiting for offers</h1>";
      html += "<p>Stay on this screen. A demo trip around Alma, Wisconsin and nearby towns will show up here. No map until you accept and choose Navigate.</p>";
      if (state.notice) html += '<p class="notice">' + esc(state.notice) + "</p>";
    } else if (inTrip(state.phase)) {
      html += "<h1>Trip still open</h1>";
      html += "<p>You are offline for new offers. Finish the trip you already accepted.</p>";
    } else {
      html += "<h1>You're offline</h1>";
      html += "<p>Go online when you want demo offers. Nothing is dispatched while you are offline.</p>";
    }
    html += "</section>";
    return html;
  }

  function offerHtml() {
    var offer = state.offer;
    var left = Math.max(0, state.offerExpiresAt - Date.now());
    var pct = Math.max(0, Math.min(100, (left / OFFER_WINDOW_MS) * 100));
    var html = '<article class="offer-card">';
    html += '<div class="offer-head"><span class="kicker-live">New offer</span>';
    html += '<span class="count" id="count" role="timer">' + clock(left) + "</span></div>";
    html += '<div class="count-track" aria-hidden="true"><div class="count-bar" id="countbar" style="width:' + pct + '%"></div></div>';
    html += '<div class="place"><span class="k">Store</span><strong>' + esc(offer.storeName) + '</strong>';
    html += '<span class="addr">' + esc(offer.storeAddress) + "</span></div>";
    html += '<div class="place"><span class="k">Drop-off area</span><strong>' + esc(offer.dropoffArea) + "</strong></div>";
    html += '<div class="pay-block"><div class="amt">' + esc(money(payTotal(offer))) + "</div>";
    html += '<p class="split">Base ' + esc(money(offer.basePay)) + " + tip " + esc(money(offer.tip)) + "</p></div>";
    html += '<div class="chips"><span>' + esc(milesLabel(offer.miles)) + "</span><span>~" + offer.minutes + " min</span>";
    html += "<span>" + offer.items.length + " items</span><span>" + offer.bags + (offer.bags === 1 ? " bag" : " bags") + "</span></div>";
    html += '<div class="choice">';
    html += '<button type="button" class="btn btn-ghost" data-action="decline">Decline</button>';
    html += '<button type="button" class="btn btn-primary" data-action="accept">Accept</button>';
    html += "</div></article>";
    return html;
  }

  function tripHtml() {
    var offer = state.offer;
    var stepNo = { "to-store": 1, pickup: 2, "to-customer": 3, dropoff: 4 }[state.phase];
    var html = '<p class="step-label">Step ' + stepNo + " of 4</p>";
    if (state.phase === "to-store") {
      html += '<section class="panel"><h1>Head to store</h1>';
      html += '<p class="lede">Shop this order, then head to the porch.</p>';
      html += '<div class="place"><span class="k">Store</span><strong>' + esc(offer.storeName) + '</strong>';
      html += '<span class="addr">' + esc(offer.storeAddress) + "</span></div>";
      html += '<div class="stack">' + navigateLink(offer.storeAddress, "Navigate") + "</div>";
      html += '<div class="stack"><button type="button" class="btn btn-ghost btn-block" data-action="arrived-store">I\'ve arrived</button></div>';
      html += "</section>";
      return html;
    }
    if (state.phase === "pickup") {
      var rows = pickupRows(offer);
      html += '<section class="panel"><h1>Pick up the order</h1>';
      html += '<p class="lede">' + offer.items.length + " items · " + offer.bags + (offer.bags === 1 ? " bag" : " bags") + " from " + esc(offer.storeName) + ".</p>";
      html += '<ul class="check-list">';
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var checked = state.checklist[row.id] ? " checked" : "";
        html += '<li><label><input type="checkbox" data-action="check" data-id="' + esc(row.id) + '"' + checked + "><span>" + esc(row.name) + "</span></label></li>";
      }
      html += "</ul>";
      html += '<p class="field-error" id="pickup-error" hidden>Confirm every item and the bags.</p>';
      html += '<div class="stack"><button type="button" class="btn btn-primary btn-block" id="confirm-pickup" data-action="confirm-pickup"' + (allChecked(offer) ? "" : " disabled") + ">Confirm pickup</button></div>";
      html += "</section>";
      return html;
    }
    if (state.phase === "to-customer") {
      html += '<section class="panel"><h1>Delivery</h1>';
      html += '<p class="lede">Head to the customer\'s porch.</p>';
      html += '<div class="place"><span class="k">Customer</span><strong>' + esc(offer.customerFirst) + '</strong>';
      html += '<span class="addr">' + esc(offer.customerAddress) + "</span></div>";
      html += '<div class="note"><b>Delivery notes</b>' + esc(offer.notes) + "</div>";
      html += '<div class="stack">' + navigateLink(offer.customerAddress, "Navigate") + "</div>";
      html += '<div class="stack"><button type="button" class="btn btn-ghost btn-block" data-action="arrived-customer">I\'ve arrived</button></div>';
      html += "</section>";
      return html;
    }
    html += '<section class="panel"><h1>Drop-off</h1>';
    html += '<p class="lede">Photograph the order at ' + esc(offer.customerFirst) + '\'s porch, then complete the trip.</p>';
    html += '<label class="photo-input">Take or attach a photo<input type="file" accept="image/*" capture="environment" data-action="photo"></label>';
    if (state.photo) {
      html += '<img class="photo-preview" alt="Drop-off photo preview" src="' + esc(state.photo) + '">';
    }
    html += '<p class="field-error" id="photo-error" hidden>Add a photo of the drop-off.</p>';
    html += '<div class="stack"><button type="button" class="btn btn-primary btn-block" data-action="complete"' + (state.photo ? "" : " disabled") + ">Complete delivery</button></div>";
    html += "</section>";
    return html;
  }

  function summaryHtml() {
    var offer = state.offer;
    var html = '<section class="summary-card">';
    html += '<p class="step-label">Trip complete</p>';
    html += "<h1>Nice work</h1>";
    html += '<p class="lede">Delivered to ' + esc(offer.customerFirst) + " in " + esc(offer.dropoffArea) + ".</p>";
    html += '<div class="amt">' + esc(money(payTotal(offer))) + "</div>";
    html += '<ul class="sum-stats">';
    html += "<li><b>" + esc(String(Math.round(offer.miles * 10) / 10)) + "</b><span>miles</span></li>";
    html += "<li><b>" + offer.minutes + "</b><span>minutes</span></li>";
    html += "<li><b>" + offer.items.length + "</b><span>items</span></li>";
    html += "</ul>";
    html += '<button type="button" class="btn btn-primary btn-block" data-action="done">Back to home</button>';
    html += "</section>";
    return html;
  }

  function earningsHtml() {
    ensureToday();
    var trips = state.today.trips;
    var html = "";
    if (inTrip(state.phase)) {
      html += '<div class="trip-banner"><span>Trip in progress</span><button type="button" data-action="back-trip">Back to trip</button></div>';
    }
    html += '<section class="week-card" aria-label="Today\'s earnings">';
    html += '<div class="week-head"><span>Today</span></div>';
    html += '<div class="week-amt">' + esc(money(state.today.earnings)) + "</div>";
    html += '<p class="sub">' + trips.length + (trips.length === 1 ? " trip" : " trips") + "</p>";
    html += "</section>";
    if (!trips.length) {
      html += '<p class="empty-earn">No trips yet today. Completed demo trips will list here.</p>';
      return html;
    }
    html += '<ul class="trip-list">';
    for (var i = 0; i < trips.length; i++) {
      var trip = trips[i];
      html += "<li><div><strong>" + esc(trip.storeName) + "</strong><span>" + esc(trip.area) + " · " + esc(milesLabel(trip.miles)) + " · " + trip.minutes + " min</span></div>";
      html += "<b>" + esc(money(trip.pay)) + "</b></li>";
    }
    html += "</ul>";
    return html;
  }

  function viewHtml() {
    if (state.phase === "offer" && state.offer) return offerHtml();
    if (state.tab === "earnings") return earningsHtml();
    if (state.phase === "summary" && state.offer) return summaryHtml();
    if (inTrip(state.phase) && state.phase !== "summary" && state.offer) return tripHtml();
    return homeHtml();
  }

  function renderTabs() {
    var buttons = shell.querySelectorAll(".tabbar button");
    var active = state.phase === "offer" ? "home" : state.tab;
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute("data-tab") === active;
      if (on) buttons[i].setAttribute("aria-current", "page");
      else buttons[i].removeAttribute("aria-current");
    }
  }

  function render() {
    shell.setAttribute("data-phase", state.phase);
    view.innerHTML = viewHtml();
    renderTabs();
  }

  function tick() {
    if (state.phase === "offer") {
      var left = state.offerExpiresAt - Date.now();
      if (left <= 0) {
        passOffer("timeout");
        return;
      }
      var count = document.getElementById("count");
      var bar = document.getElementById("countbar");
      if (count) count.textContent = clock(left);
      if (bar) bar.style.width = Math.max(0, (left / OFFER_WINDOW_MS) * 100) + "%";
      return;
    }
    if (state.phase === "waiting" && state.online && state.nextOfferAt && Date.now() >= state.nextOfferAt) {
      presentOffer();
    }
  }

  function onClick(event) {
    var node = event.target;
    var actionEl = null;
    while (node && node !== shell) {
      if (node.getAttribute && node.getAttribute("data-action")) {
        actionEl = node;
        break;
      }
      node = node.parentElement;
    }
    if (!actionEl) return;
    var action = actionEl.getAttribute("data-action");
    if (action === "toggle") setOnline(!state.online);
    else if (action === "accept") acceptOffer();
    else if (action === "decline") passOffer("decline");
    else if (action === "arrived-store") goPickup();
    else if (action === "confirm-pickup") confirmPickup();
    else if (action === "arrived-customer") goDropoff();
    else if (action === "complete") completeTrip();
    else if (action === "done") finishSummary();
    else if (action === "back-trip") {
      state.tab = "home";
      save();
      render();
    } else if (action === "tab") {
      var tab = actionEl.getAttribute("data-tab");
      if (tab !== "home" && tab !== "earnings") return;
      if (state.phase === "offer" && tab === "earnings") return;
      state.tab = tab;
      save();
      render();
    }
  }

  function onChange(event) {
    var el = event.target;
    if (!el || !el.getAttribute) return;
    var action = el.getAttribute("data-action");
    if (action === "check") {
      state.checklist[el.getAttribute("data-id")] = el.checked;
      save();
      var button = document.getElementById("confirm-pickup");
      var ready = state.offer && allChecked(state.offer);
      if (button) button.disabled = !ready;
      var err = document.getElementById("pickup-error");
      if (err && ready) err.hidden = true;
      return;
    }
    if (action === "photo" && el.files && el.files[0]) {
      readPhoto(el.files[0]);
    }
  }

  function readPhoto(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 960;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        state.photo = canvas.toDataURL("image/jpeg", 0.72);
        save();
        render();
      };
      img.onerror = function () {
        state.photo = String(reader.result || "");
        save();
        render();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    var secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!secure) return;
    navigator.serviceWorker.register(new URL("sw.js", window.location.href)).catch(function () {});
  }

  function boot() {
    load();
    normalize();
    if (!bound) {
      bound = true;
      shell.addEventListener("click", onClick);
      shell.addEventListener("change", onChange);
      timer = window.setInterval(tick, 250);
      registerSW();
    }
    save();
    render();
  }

  boot();
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) boot();
  });
})();
