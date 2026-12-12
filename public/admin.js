/* SOFTBOYS.NG — order control room (moves orders through delivery stages) */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(n);
const when = s => new Date(s).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const fmtTn = tn => String(tn).replace(/^SB(\d{4})(\d{4})(\d{2})NG$/, "SB $1 $2 $3 NG");
const TOKEN_KEY = "sbAdminToken";

let orders = [];
let stages = [];
let filter = "active";

function toast(message) {
  const t = $("toast");
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
}

async function adminApi(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", "x-admin-token": sessionStorage.getItem(TOKEN_KEY) || "" },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { signOut("That token wasn't accepted."); throw new Error("Unauthorized"); }
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

function signOut(message = "") {
  sessionStorage.removeItem(TOKEN_KEY);
  $("adminApp").hidden = true;
  $("adminLogin").hidden = false;
  $("adminLogout").hidden = true;
  $("adminLoginError").textContent = message;
}

async function refresh() {
  const data = await adminApi("/api/admin/orders");
  orders = data.orders;
  stages = data.stages;
  $("adminLogin").hidden = true;
  $("adminApp").hidden = false;
  $("adminLogout").hidden = false;
  $("adminSync").textContent = `Updated ${new Date().toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
  render();
}

function stageIndex(o) { return stages.findIndex(s => s.key === o.fulfillment_status); }

function render() {
  const paid = orders.filter(o => o.status === "paid");
  const active = paid.filter(o => o.fulfillment_status !== "delivered");
  const revenue = paid.reduce((n, o) => n + o.total, 0);
  $("adminStats").innerHTML = `
    <div><span>Revenue</span><strong>${money(revenue)}</strong></div>
    <div><span>Paid orders</span><strong>${paid.length}</strong></div>
    <div><span>To fulfil</span><strong>${active.length}</strong></div>
    <div><span>Delivered</span><strong>${paid.length - active.length}</strong></div>`;

  const list = orders.filter(o =>
    filter === "all" ? true :
    filter === "pending" ? o.status !== "paid" :
    filter === "delivered" ? o.fulfillment_status === "delivered" :
    o.status === "paid" && o.fulfillment_status !== "delivered");

  $("adminOrders").innerHTML = list.length ? list.map(o => {
    const idx = stageIndex(o);
    const next = o.status === "paid" ? stages[idx + 1] : null;
    return `
      <article class="admin-order ${o.status !== "paid" ? "unpaid" : ""}">
        <div class="ao-head">
          <div>
            <strong class="mono">${esc(o.reference)}</strong>
            <span class="status ${esc(o.status)}">${o.status === "paid" ? esc(stages[idx]?.title || "Paid") : esc(o.status)}</span>
          </div>
          <span class="ao-total">${money(o.total)}</span>
        </div>
        <div class="ao-grid">
          <div><span>Customer</span><p>${esc(o.customer_name)}<br><a href="mailto:${esc(o.email)}">${esc(o.email)}</a>${o.phone ? `<br>${esc(o.phone)}` : ""}</p></div>
          <div><span>Deliver to</span><p>${esc(o.delivery_address)}</p></div>
          <div><span>Items</span><p>${o.items.map(i => `${esc(i.name)}${i.size && i.size !== "ONE SIZE" ? ` (${esc(i.size)})` : ""} × ${i.qty}`).join("<br>")}</p></div>
          <div><span>Placed</span><p>${when(o.created_at)}${o.estimated_delivery ? `<br>ETA ${esc(o.estimated_delivery)}` : ""}</p></div>
        </div>
        ${o.status === "paid" ? `
          <div class="ao-track">
            <a class="mono" href="/?track=${esc(o.tracking_number)}" target="_blank" rel="noopener">${esc(fmtTn(o.tracking_number))} ↗</a>
            <ol class="ao-steps">${stages.map((s, i) => `<li class="${i < idx ? "done" : i === idx ? "now" : ""}"><i></i>${esc(s.title)}</li>`).join("")}</ol>
          </div>
          ${next ? `
            <form class="ao-advance" data-ref="${esc(o.reference)}">
              <input name="note" placeholder="Note for the customer (optional)" maxlength="300">
              <input name="location" placeholder="Location (optional)" maxlength="80">
              <button class="button button-dark" type="submit">Mark as ${esc(next.title)} <span>→</span></button>
            </form>` : `<p class="ao-done">✓ Delivered — nothing left to do.</p>`}
        ` : `<p class="ao-done muted">Not paid, so there's nothing to ship.</p>`}
      </article>`;
  }).join("") : `<div class="no-results"><strong>Nothing here.</strong><span>Orders show up as soon as customers check out.</span></div>`;
}

$("adminLoginForm").addEventListener("submit", async event => {
  event.preventDefault();
  sessionStorage.setItem(TOKEN_KEY, $("adminToken").value.trim());
  $("adminLoginError").textContent = "";
  try { await refresh(); } catch { /* signOut already shows the message */ }
});
$("adminLogout").addEventListener("click", () => signOut());

$("adminFilters").addEventListener("click", event => {
  const btn = event.target.closest("[data-f]");
  if (!btn) return;
  filter = btn.dataset.f;
  document.querySelectorAll("#adminFilters .filter").forEach(b => b.classList.toggle("active", b === btn));
  render();
});

$("adminOrders").addEventListener("submit", async event => {
  const form = event.target.closest(".ao-advance");
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const { tracking } = await adminApi(`/api/admin/orders/${encodeURIComponent(form.dataset.ref)}/advance`, {
      method: "POST",
      body: { note: form.note.value.trim(), location: form.location.value.trim() }
    });
    toast(`${form.dataset.ref} → ${tracking.stages[tracking.stage].title}. The customer sees it now.`);
    await refresh();
  } catch (error) {
    if (error.message !== "Unauthorized") toast(error.message);
    button.disabled = false;
  }
});

if (sessionStorage.getItem(TOKEN_KEY)) refresh().catch(() => {});
setInterval(() => { if (!$("adminApp").hidden && !document.activeElement?.closest?.(".ao-advance")) refresh().catch(() => {}); }, 20000);
