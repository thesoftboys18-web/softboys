/* =========================================================
   SOFTBOYS.NG — live order tracking side panel
   Looks up a tracking number, draws the parcel's journey and keeps
   a live connection open (Server-Sent Events) so every status change
   made in /admin.html appears instantly.
========================================================= */
(() => {
  const panel = $("trackPanel");
  const STORE_KEY = "softboysTracking";
  const TN_RE = /^SB\d{10}NG$/;
  const ROUTE = "M24 100 C 90 100, 100 34, 170 42 S 270 112, 322 72 S 366 34, 378 34";

  const ICONS = {
    confirmed: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    packed: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9Z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
    shipped: '<path d="M2 6h12v10H2zM14 9h4.5L22 12.5V16h-8"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="18" cy="17.5" r="1.8"/>',
    out_for_delivery: '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17 9 10h5l4.5 7M8 10h3M14 10l-1-3h3"/>',
    delivered: '<path d="M3 11 12 4l9 7v9H3v-9Z"/><path d="M9 20v-6h6v6"/>'
  };
  const VAN = '<rect x="-11" y="-8" width="14" height="11" rx="2"/><path d="M3 -5h4.5l3.5 4v4H3z"/><circle cx="-5" cy="4" r="2.4"/><circle cx="6" cy="4" r="2.4"/>';

  let current = null;     // latest tracking data shown
  let source = null;      // EventSource for live updates
  let sourceFor = null;
  let routeAt = 0;        // where the van is on the route, 0..1

  const normalise = v => String(v || "").replace(/\s+/g, "").toUpperCase();
  const format = tn => String(tn).replace(/^SB(\d{4})(\d{4})(\d{2})NG$/, "SB $1 $2 $3 NG");
  const fmtWhen = s => new Date(s).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const fmtDay = d => new Date(d + "T12:00:00").toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long" });

  /* ---------- Panel open / close ---------- */
  function open(tn) {
    $("mobileMenu")?.classList.remove("open");
    closePanels();
    document.querySelectorAll(".modal.open").forEach(closeModal);
    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    $("overlay").classList.add("show");
    document.body.classList.add("locked", "tracking-open");
    const wanted = tn || (current ? null : localStorage.getItem(STORE_KEY));
    if (wanted) { $("trackInput").value = format(wanted); load(wanted); }
    else setTimeout(() => $("trackInput").focus(), 350);
  }

  function close() {
    if (!panel.classList.contains("open")) return;
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    $("overlay").classList.remove("show");
    document.body.classList.remove("tracking-open");
    if (!document.querySelector(".modal.open")) document.body.classList.remove("locked");
  }

  /* ---------- Data ---------- */
  async function load(input) {
    const tn = normalise(input);
    const result = $("trackResult");
    if (!TN_RE.test(tn)) {
      result.innerHTML = `<p class="tp-error">Tracking numbers look like <b>SB 1234 5678 90 NG</b>. Check your order confirmation.</p>`;
      return;
    }
    if (!current || current.tracking_number !== tn) {
      routeAt = 0;
      result.innerHTML = `<div class="tp-loading"><span></span><span></span><span></span><p>Locating your parcel…</p></div>`;
    }
    try {
      const { tracking } = await api(`/api/track/${tn}`);
      render(tracking);
      remember(tn);
      connect(tn);
    } catch (error) {
      result.innerHTML = `<p class="tp-error">${esc(error.message)}</p>`;
    }
  }

  let pollTimer = null;

  function handleUpdate(next) {
    if (!next) return;
    const prev = current;
    if (prev && prev.tracking_number === next.tracking_number && next.stage > prev.stage) {
      showToast(`Order update — ${next.stages[next.stage].title}`);
      tab.classList.remove("ping"); void tab.offsetWidth; tab.classList.add("ping");
    }
    if (!prev || prev.tracking_number !== next.tracking_number || next.events.length !== prev.events.length) render(next);
    setLive(true);
  }

  // Fallback when the server can't stream (e.g. on Vercel): check every 10 seconds.
  function startPolling(tn) {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (sourceFor !== tn || document.hidden) return;
      api(`/api/track/${tn}`).then(({ tracking }) => handleUpdate(tracking), () => setLive(false));
    }, 10000);
    setLive(true);
  }

  function connect(tn) {
    if (sourceFor === tn && (source || pollTimer)) return;
    source?.close();
    source = null;
    clearInterval(pollTimer);
    pollTimer = null;
    sourceFor = tn;
    if (!("EventSource" in window)) return startPolling(tn);
    source = new EventSource(`/api/track/${tn}/stream`);
    source.onopen = () => setLive(true);
    source.onerror = () => {
      if (source && source.readyState === EventSource.CLOSED) { source = null; startPolling(tn); }
      else setLive(false);
    };
    source.onmessage = event => handleUpdate(JSON.parse(event.data));
  }

  function setLive(on) {
    $("tpLive")?.classList.toggle("off", !on);
    const label = $("tpLive")?.querySelector("b");
    if (label) label.textContent = on ? "Live" : "Reconnecting";
  }

  function remember(tn) {
    try { localStorage.setItem(STORE_KEY, tn); } catch { /* ignore */ }
    if (!current || current.tracking_number !== tn) {
      api(`/api/track/${tn}`)
        .then(({ tracking }) => { if (!current) { current = tracking; updateTab(); } connect(tn); })
        .catch(() => { if (localStorage.getItem(STORE_KEY) === tn) localStorage.removeItem(STORE_KEY); });
    }
  }

  /* ---------- Rendering ---------- */
  function render(t) {
    const fresh = !current || current.tracking_number !== t.tracking_number;
    const changed = !fresh && t.stage !== current.stage;
    current = t;
    const last = t.stages.length - 1;
    const delivered = t.stage === last;
    const now = t.stages[t.stage];

    $("trackResult").innerHTML = `
      <div class="tp-card ${delivered ? "is-delivered" : ""}">
        <div class="tp-top">
          <span class="tp-live" id="tpLive"><i></i><b>Live</b></span>
          <button class="tp-number" type="button" data-copy="${esc(t.tracking_number)}" title="Copy tracking number">${esc(format(t.tracking_number))}<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg></button>
        </div>
        <p class="tp-kicker">${t.first_name ? `Hey ${esc(t.first_name)} — ` : ""}${delivered ? "your parcel has arrived" : "your parcel is"}</p>
        <h4 class="tp-status ${changed ? "flip" : ""}">${esc(now.title)}</h4>
        <p class="tp-eta">${delivered
          ? `Delivered to <strong>${esc(t.destination)}</strong>`
          : `Estimated delivery <strong>${t.estimated_delivery ? fmtDay(t.estimated_delivery) : "soon"}</strong> · ${esc(t.destination)}`}</p>

        <div class="tp-route">
          <svg viewBox="0 0 400 130" aria-hidden="true">
            <path class="tp-route-bg" d="${ROUTE}"/>
            <path class="tp-route-fg" id="tpProgress" d="${ROUTE}"/>
            <path class="tp-route-measure" id="tpRoute" d="${ROUTE}"/>
            <g transform="translate(24 100)" class="tp-node"><circle r="9"/><circle r="3.5" class="core"/></g>
            <g transform="translate(378 34)" class="tp-node dest ${delivered ? "reached" : ""}"><circle r="9"/><circle r="3.5" class="core"/></g>
            <g id="tpVan" class="tp-van" transform="translate(24 100)"><circle class="pulse" r="18"/><circle class="body" r="14"/><g class="glyph">${delivered ? '<path d="M-6 0l4 4 8-8"/>' : VAN}</g></g>
          </svg>
          <span class="tp-from">Studio · Lekki</span><span class="tp-to">${esc(t.destination)}</span>
        </div>

        <ol class="tp-steps">
          ${t.stages.map((s, i) => `
            <li class="${i < t.stage ? "done" : i === t.stage ? "now" : ""}" style="--i:${i}">
              <span class="ico"><svg viewBox="0 0 24 24">${ICONS[s.key] || ""}</svg></span>
              <small>${esc(s.title)}</small>
            </li>`).join("")}
        </ol>
      </div>

      <div class="tp-section">
        <p class="eyebrow">THE JOURNEY</p>
        <ol class="tp-timeline">
          ${[...t.events].reverse().map((e, i) => `
            <li class="${i === 0 ? "latest" : ""}" style="--i:${i}">
              <time>${fmtWhen(e.created_at)}</time>
              <strong>${esc(e.title)}</strong>
              <p>${esc(e.note)}</p>
              ${e.location ? `<span class="loc"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>${esc(e.location)}</span>` : ""}
            </li>`).join("")}
        </ol>
      </div>

      <div class="tp-section">
        <p class="eyebrow">IN THIS PARCEL</p>
        <div class="tp-items">
          ${t.items.map(i => `<div class="tp-item"><img src="${esc(i.image)}" alt=""><span>${esc(i.name)}<small>${i.size && i.size !== "ONE SIZE" ? `Size ${esc(i.size)} · ` : ""}Qty ${i.qty}</small></span></div>`).join("")}
        </div>
      </div>`;

    driveVan(t.stage / last);
    updateTab();
  }

  // Animate the van and the lit-up part of the route to the current stage.
  function driveVan(target) {
    const measure = $("tpRoute"), lit = $("tpProgress"), van = $("tpVan");
    if (!measure || !lit || !van) return;
    const length = measure.getTotalLength();
    lit.style.strokeDasharray = `${length}`;
    const from = routeAt;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 0 : 1600;
    const started = performance.now();
    const place = f => {
      const pt = measure.getPointAtLength(f * length);
      van.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
      lit.style.strokeDashoffset = `${length * (1 - f)}`;
    };
    place(from);
    const step = now => {
      const k = duration ? Math.min(1, (now - started) / duration) : 1;
      const eased = 1 - Math.pow(1 - k, 4);
      routeAt = from + (target - from) * eased;
      place(routeAt);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    if (!duration) { routeAt = target; place(target); }
  }

  /* ---------- Floating side tab ---------- */
  const tab = $("trackTab");
  function updateTab() {
    if (!current) return;
    const stage = current.stages[current.stage];
    tab.classList.add("active");
    tab.classList.toggle("delivered", current.stage === current.stages.length - 1);
    $("trackTabLabel").textContent = stage.title;
  }

  function copy(tn) {
    navigator.clipboard?.writeText(tn).then(() => showToast("Tracking number copied"), () => showToast(format(tn)));
  }

  /* ---------- Events ---------- */
  document.querySelectorAll("[data-open='track']").forEach(el => el.addEventListener("click", event => {
    event.preventDefault();
    open();
  }));
  $("closeTrack").addEventListener("click", close);
  $("overlay").addEventListener("click", close);
  document.addEventListener("keydown", event => { if (event.key === "Escape") close(); });

  $("trackForm").addEventListener("submit", event => {
    event.preventDefault();
    load($("trackInput").value);
  });
  $("trackInput").addEventListener("input", event => {
    const raw = normalise(event.target.value);
    if (TN_RE.test(raw)) event.target.value = format(raw);
  });

  $("trackAltToggle").addEventListener("click", () => {
    $("trackAltForm").hidden = !$("trackAltForm").hidden;
    if (!$("trackAltForm").hidden) $("trackRef").focus();
  });
  $("trackAltForm").addEventListener("submit", async event => {
    event.preventDefault();
    try {
      const { order } = await api("/api/orders/track", { method: "POST", body: { reference: $("trackRef").value, email: $("trackEmail").value } });
      if (!order.tracking_number) {
        $("trackResult").innerHTML = `<p class="tp-error">We found order ${esc(order.reference)}, but it hasn't been paid yet, so it has no tracking number.</p>`;
        return;
      }
      $("trackAltForm").hidden = true;
      $("trackInput").value = format(order.tracking_number);
      load(order.tracking_number);
    } catch (error) {
      $("trackResult").innerHTML = `<p class="tp-error">${esc(error.message)}</p>`;
    }
  });

  $("trackResult").addEventListener("click", event => {
    const btn = event.target.closest("[data-copy]");
    if (btn) copy(btn.dataset.copy);
  });

  window.SBTrack = { open, close, load, remember, format, copy };

  // Deep link: /?track=SB1234567890NG opens the panel straight away.
  const linked = new URLSearchParams(location.search).get("track");
  if (linked) {
    history.replaceState({}, document.title, location.pathname);
    setTimeout(() => open(linked), 400);
  } else {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) remember(saved);
  }
})();
