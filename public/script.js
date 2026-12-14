/* =========================================================
   SOFTBOYS.NG — storefront
   Products, newsletter, checkout and order tracking all go
   through the Express API, which is backed by PostgreSQL.
========================================================= */

const $ = id => document.getElementById(id);
const money = amount => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(amount);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let products = [];
let delivery = { threshold: 150000, fee: 3500 };
let activeFilter = "all";
let searchTerm = "";
let selected = { id: null, size: null };

/* ---------- API ---------- */
async function api(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON response */ }
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

/* ---------- Cart (kept in the browser, priced on the server) ---------- */
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem("softboysCart.v2") || "[]");
    return Array.isArray(saved)
      ? saved.filter(i => i && Number.isInteger(i.id)).map(i => ({ id: i.id, size: String(i.size || ""), qty: Math.min(10, Math.max(1, Number(i.qty) || 1)) }))
      : [];
  } catch { return []; }
}
let cart = loadCart();

const productById = id => products.find(p => p.id === id);
const cartCount = () => cart.reduce((n, i) => n + i.qty, 0);
const cartSubtotal = () => cart.reduce((sum, i) => sum + (productById(i.id)?.price || 0) * i.qty, 0);
const deliveryFor = subtotal => (subtotal >= delivery.threshold ? 0 : delivery.fee);

function saveCart() {
  try { localStorage.setItem("softboysCart.v2", JSON.stringify(cart)); } catch { /* storage full or blocked */ }
  renderCart();
}

function addToCart(id, size, sourceImg) {
  const product = productById(id);
  if (!product) return;
  size = size || product.sizes[0] || "";
  const inBag = cart.filter(i => i.id === id).reduce((n, i) => n + i.qty, 0);
  if (inBag >= product.stock) return showToast(product.stock ? `Only ${product.stock} left — they're all in your bag.` : `${product.name} is sold out.`);
  const line = cart.find(i => i.id === id && i.size === size);
  if (line) line.qty = Math.min(10, line.qty + 1);
  else cart.push({ id, size, qty: 1 });
  saveCart();
  if (sourceImg && window.SBMotion) window.SBMotion.fly(sourceImg, bumpBag);
  else bumpBag();
  showToast(`${product.name}${size && size !== "ONE SIZE" ? ` (${size})` : ""} added to your bag`);
}

function changeQty(index, delta) {
  const line = cart[index];
  if (!line) return;
  const product = productById(line.id);
  if (delta > 0 && product) {
    const inBag = cart.filter(i => i.id === line.id).reduce((n, i) => n + i.qty, 0);
    if (inBag >= product.stock) return showToast(`Only ${product.stock} in stock.`);
  }
  line.qty += delta;
  if (line.qty <= 0) cart.splice(index, 1);
  saveCart();
}

function bumpBag() {
  const el = $("cartCount");
  el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
}

/* ---------- Rendering ---------- */
function stockNote(p) {
  if (p.stock <= 0) return "Sold out";
  if (p.stock <= 10) return `Only ${p.stock} left`;
  return "In stock";
}

function skeletons(n = 8) {
  return Array.from({ length: n }, () => `<div class="product-card skeleton"><div class="product-image-wrap"></div><div class="sk-line"></div><div class="sk-line short"></div></div>`).join("");
}

function visibleProducts() {
  const term = searchTerm;
  let list = products.filter(p =>
    (activeFilter === "all" || p.category === activeFilter) &&
    (!term || p.name.toLowerCase().includes(term) || p.category.includes(term) || p.description.toLowerCase().includes(term))
  );
  const sort = $("sortSelect").value;
  if (sort === "low") list = [...list].sort((a, b) => a.price - b.price);
  if (sort === "high") list = [...list].sort((a, b) => b.price - a.price);
  return list;
}

function renderProducts() {
  const grid = $("productGrid");
  const list = visibleProducts();
  $("resultCount").textContent = products.length ? `${list.length} ${list.length === 1 ? "piece" : "pieces"}` : "";
  grid.innerHTML = list.length ? list.map((p, i) => `
    <article class="product-card ${p.stock <= 0 ? "sold-out" : ""}" style="--i:${i}">
      <div class="product-image-wrap" data-view="${p.id}" data-cursor="View" role="button" tabindex="0" aria-label="View ${esc(p.name)}">
        <img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">
        ${hoverImage(p) ? `<img class="img-hover" src="${esc(hoverImage(p))}" alt="" loading="lazy">` : ""}
        ${p.stock <= 0 ? `<span class="product-tag dark">SOLD OUT</span>` : p.label ? `<span class="product-tag">${esc(p.label)}</span>` : ""}
        ${p.stock > 0 && p.stock <= 10 ? `<span class="low-stock">${p.stock} left</span>` : ""}
        <button class="quick-add" type="button" data-add="${p.id}" ${p.stock <= 0 ? "disabled" : ""}>
          ${p.sizes.length > 1 ? "Choose size" : "Quick add"} <span>+</span>
        </button>
      </div>
      <div class="product-info">
        <div><div class="product-name">${esc(p.name)}</div><div class="product-category">${esc(p.category)} · ${p.sizes.length > 1 ? `${p.sizes.length} sizes` : "One size"}</div></div>
        <div class="product-price">${money(p.price)}</div>
      </div>
    </article>`).join("")
    : `<div class="no-results"><strong>No pieces found.</strong><span>Try another search or filter.</span></div>`;
}

function renderCart() {
  const count = cartCount();
  const subtotal = cartSubtotal();
  $("cartCount").textContent = count;
  $("cartCount").classList.toggle("has-items", count > 0);
  $("drawerCount").textContent = `(${count})`;
  $("cartSubtotal").textContent = money(subtotal);
  $("checkoutButton").disabled = !count;

  const remaining = Math.max(0, delivery.threshold - subtotal);
  $("deliveryMeter").hidden = !count;
  $("deliveryText").innerHTML = remaining
    ? `You're <strong>${money(remaining)}</strong> away from free delivery.`
    : `<strong>You've unlocked free delivery.</strong>`;
  $("deliveryBar").style.width = `${Math.min(100, (subtotal / delivery.threshold) * 100)}%`;

  $("cartItems").innerHTML = cart.length ? cart.map((line, index) => {
    const p = productById(line.id);
    if (!p) return "";
    return `
      <div class="cart-line">
        <img src="${esc(p.image)}" alt="${esc(p.name)}">
        <div>
          <strong>${esc(p.name)}</strong>
          <small>${line.size && line.size !== "ONE SIZE" ? `Size ${esc(line.size)} · ` : ""}${money(p.price)}</small>
          <div class="quantity">
            <button type="button" data-qty="${index}" data-delta="-1" aria-label="Decrease quantity">−</button>
            <span>${line.qty}</span>
            <button type="button" data-qty="${index}" data-delta="1" aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div class="cart-line-price">${money(p.price * line.qty)}</div>
      </div>`;
  }).join("") : `<div class="empty-cart"><svg viewBox="0 0 24 24"><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></svg><p>Your bag is taking a breather.</p><a href="#shop" class="text-link" data-close-panels>Find something you love ↗</a></div>`;
}

/* ---------- Panels & modals ---------- */
function openCart() {
  $("cartDrawer").classList.add("open");
  $("overlay").classList.add("show");
  $("cartDrawer").setAttribute("aria-hidden", "false");
  document.body.classList.add("locked");
}

function closePanels() {
  $("cartDrawer").classList.remove("open");
  $("cartDrawer").setAttribute("aria-hidden", "true");
  $("searchPanel").classList.remove("open");
  $("overlay").classList.remove("show");
  if (!document.querySelector(".modal.open")) document.body.classList.remove("locked");
}

function openModal(id) {
  closePanels();
  const modal = $(id);
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("locked");
  setTimeout(() => modal.querySelector("input, button:not(.modal-close)")?.focus({ preventScroll: true }), 250);
}

function closeModal(modal) {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  if (!document.querySelector(".modal.open") && !$("cartDrawer").classList.contains("open")) document.body.classList.remove("locked");
}

document.querySelectorAll(".modal").forEach(modal => {
  modal.addEventListener("click", event => {
    if (event.target === modal || event.target.closest("[data-close]")) closeModal(modal);
  });
});

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

/* ---------- Product details ---------- */
const photosOf = p => [...new Set([p.image, ...(p.gallery || [])])];
const hoverImage = p => photosOf(p)[1] || null;

function showPhoto(src) {
  $("modalProductImage").src = src;
  $("modalThumbs").querySelectorAll("[data-photo]").forEach(t => t.classList.toggle("active", t.dataset.photo === src));
}

function openProductDetails(id) {
  const p = productById(id);
  if (!p) return;
  selected = { id, size: p.sizes.length === 1 ? p.sizes[0] : null };
  const photos = photosOf(p);
  $("modalThumbs").innerHTML = photos.length > 1
    ? photos.map((src, i) => `<button type="button" class="thumb" data-photo="${esc(src)}" aria-label="Photo ${i + 1} of ${photos.length}"><img src="${esc(src)}" alt=""></button>`).join("")
    : "";
  showPhoto(p.image);
  $("modalProductImage").alt = p.name;
  setupSpin(p);
  $("modalProductName").textContent = p.name;
  $("modalProductCategory").textContent = `SOFTBOYS.NG / ${p.category.toUpperCase()}${p.label ? ` / ${p.label}` : ""}`;
  $("modalProductPrice").textContent = money(p.price);
  $("modalProductDescription").textContent = p.description;
  $("modalStock").textContent = stockNote(p);
  $("modalStock").classList.toggle("low", p.stock <= 10);
  $("sizeOptions").innerHTML = p.sizes.map(s => `<button type="button" class="size ${selected.size === s ? "active" : ""}" data-size="${esc(s)}" ${p.stock <= 0 ? "disabled" : ""}>${esc(s)}</button>`).join("");
  updateModalButton();
  openModal("productModal");
}

/* ---------- 3D view (jackets): drag to turn front <-> back ---------- */
const spin = { angle: 0, dragging: false, lastX: 0, velocity: 0, raf: 0, on: false };

function spinFaces(p) {
  const photos = photosOf(p);
  if (p.category !== "jackets" || photos.length < 2) return null;
  const front = photos.find(src => /front/i.test(src)) || photos[0];
  const back = photos.find(src => /back/i.test(src)) || photos[photos.length - 1];
  return front === back ? null : { front, back };
}

function setSpinAngle(a) {
  spin.angle = a;
  $("spinCard").style.transform = `rotateY(${a}deg)`;
}

function show3d(on) {
  spin.on = on;
  $("spinStage").hidden = !on;
  $("modalProductImage").hidden = on;
  $("modalThumbs").hidden = on;
  $("view3dBtn").textContent = on ? "Photos" : "3D view";
  $("view3dBtn").setAttribute("aria-pressed", String(on));
  if (on) { setSpinAngle(-15); $("spinHint").classList.remove("gone"); }
}

function setupSpin(p) {
  const faces = spinFaces(p);
  $("view3dBtn").hidden = !faces;
  show3d(false);
  if (!faces) return;
  $("spinFront").src = faces.front;
  $("spinBack").src = faces.back;
  $("spinFront").alt = `${p.name}, front`;
  $("spinBack").alt = `${p.name}, back`;
}

$("view3dBtn").addEventListener("click", () => show3d(!spin.on));

function spinCoast() {
  if (spin.dragging) return;
  spin.velocity *= 0.94;
  if (Math.abs(spin.velocity) < 0.05) return;
  setSpinAngle(spin.angle + spin.velocity);
  spin.raf = requestAnimationFrame(spinCoast);
}

$("spinStage").addEventListener("pointerdown", event => {
  spin.dragging = true;
  spin.lastX = event.clientX;
  spin.velocity = 0;
  cancelAnimationFrame(spin.raf);
  $("spinStage").setPointerCapture(event.pointerId);
  $("spinHint").classList.add("gone");
});
$("spinStage").addEventListener("pointermove", event => {
  if (!spin.dragging) return;
  const dx = event.clientX - spin.lastX;
  spin.lastX = event.clientX;
  spin.velocity = dx * 0.5;
  setSpinAngle(spin.angle + dx * 0.5);
});
["pointerup", "pointercancel"].forEach(type => $("spinStage").addEventListener(type, () => {
  spin.dragging = false;
  spin.raf = requestAnimationFrame(spinCoast);
}));
$("spinStage").tabIndex = 0;
$("spinStage").addEventListener("keydown", event => {
  if (event.key === "ArrowLeft") setSpinAngle(spin.angle - 15);
  if (event.key === "ArrowRight") setSpinAngle(spin.angle + 15);
});

function updateModalButton() {
  const p = productById(selected.id);
  const btn = $("modalAddToCart");
  if (!p) return;
  btn.disabled = p.stock <= 0;
  btn.innerHTML = p.stock <= 0 ? "Sold out" : selected.size ? `Add to bag — ${money(p.price)} <span>↗</span>` : "Select a size";
}

$("modalThumbs").addEventListener("click", event => {
  const thumb = event.target.closest("[data-photo]");
  if (thumb) showPhoto(thumb.dataset.photo);
});

$("sizeOptions").addEventListener("click", event => {
  const btn = event.target.closest("[data-size]");
  if (!btn) return;
  selected.size = btn.dataset.size;
  $("sizeOptions").querySelectorAll(".size").forEach(b => b.classList.toggle("active", b === btn));
  updateModalButton();
});

$("modalAddToCart").addEventListener("click", () => {
  if (!selected.size) {
    $("sizeOptions").classList.remove("shake"); void $("sizeOptions").offsetWidth; $("sizeOptions").classList.add("shake");
    return;
  }
  addToCart(selected.id, selected.size, $("modalProductImage"));
  closeModal($("productModal"));
  setTimeout(openCart, window.SBMotion?.enabled ? 750 : 0);
});

/* ---------- Checkout ---------- */
function openCheckout() {
  if (!cart.length) return showToast("Your bag is empty. Add a piece first.");
  const subtotal = cartSubtotal();
  const fee = deliveryFor(subtotal);
  $("checkoutLines").innerHTML = cart.map(line => {
    const p = productById(line.id);
    return p ? `<div class="summary-line"><img src="${esc(p.image)}" alt=""><div><strong>${esc(p.name)}</strong><small>${line.size && line.size !== "ONE SIZE" ? `Size ${esc(line.size)} · ` : ""}Qty ${line.qty}</small></div><span>${money(p.price * line.qty)}</span></div>` : "";
  }).join("");
  $("checkoutSubtotal").textContent = money(subtotal);
  $("checkoutDeliveryFee").textContent = fee ? money(fee) : "Free";
  $("checkoutTotal").textContent = money(subtotal + fee);
  $("checkoutPayBtnAmount").textContent = money(subtotal + fee);
  $("checkoutFeedback").textContent = "";
  $("checkoutFeedback").className = "feedback";
  try {
    const saved = JSON.parse(localStorage.getItem("softboysCustomer") || "{}");
    ["Email", "Name", "Phone", "Delivery"].forEach(k => { if (saved[k] && !$(`checkout${k}`).value) $(`checkout${k}`).value = saved[k]; });
  } catch { /* ignore */ }
  openModal("checkoutModal");
}

$("checkoutForm").addEventListener("submit", async event => {
  event.preventDefault();
  const fields = { email: $("checkoutEmail"), name: $("checkoutName"), phone: $("checkoutPhone"), address: $("checkoutDelivery") };
  const values = Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value.trim()]));
  const feedback = $("checkoutFeedback");
  const payBtn = $("checkoutPayBtn");

  Object.values(fields).forEach(el => el.classList.remove("invalid"));
  const problems = [];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) problems.push(fields.email);
  if (!values.name) problems.push(fields.name);
  if (values.address.length < 8) problems.push(fields.address);
  if (problems.length) {
    problems.forEach(el => el.classList.add("invalid"));
    problems[0].focus();
    feedback.textContent = "Please complete the highlighted fields.";
    feedback.className = "feedback error";
    return;
  }

  try { localStorage.setItem("softboysCustomer", JSON.stringify({ Email: values.email, Name: values.name, Phone: values.phone, Delivery: values.address })); } catch { /* ignore */ }

  const original = payBtn.innerHTML;
  payBtn.disabled = true;
  payBtn.innerHTML = `<span class="spinner"></span> Connecting to Paystack…`;
  feedback.textContent = "Reserving your pieces and opening a secure checkout…";
  feedback.className = "feedback";

  try {
    const data = await api("/api/checkout", { method: "POST", body: { ...values, items: cart } });
    feedback.textContent = "Redirecting to Paystack…";
    feedback.className = "feedback success";
    window.location.href = data.authorization_url;
  } catch (error) {
    feedback.textContent = error.message || "Unable to start payment. Please try again.";
    feedback.className = "feedback error";
    payBtn.disabled = false;
    payBtn.innerHTML = original;
    loadProducts(); // refresh stock in case that was the problem
  }
});

/* ---------- Order display (confirmation + tracking) ---------- */
const STATUS_LABEL = { paid: "Paid — preparing", pending: "Awaiting payment", failed: "Payment failed", abandoned: "Abandoned" };

function orderHtml(order) {
  return `
    <div class="order-row"><span>Reference</span><strong class="mono">${esc(order.reference)}</strong></div>
    <div class="order-row"><span>Status</span><strong class="status ${esc(order.status)}">${STATUS_LABEL[order.status] || esc(order.status)}</strong></div>
    ${order.estimated_delivery ? `<div class="order-row"><span>Estimated delivery</span><strong>${new Date(order.estimated_delivery + "T12:00:00").toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" })}</strong></div>` : ""}
    ${order.items.map(i => `<div class="order-item"><img src="${esc(i.image)}" alt=""><span>${esc(i.name)}${i.size && i.size !== "ONE SIZE" ? ` · ${esc(i.size)}` : ""} × ${i.qty}</span><strong>${money(i.unit_price * i.qty)}</strong></div>`).join("")}
    <div class="order-row"><span>Delivery</span><strong>${order.delivery_fee ? money(order.delivery_fee) : "Free"}</strong></div>
    <div class="order-row total"><span>Total</span><strong>${money(order.total)}</strong></div>
    <div class="order-row"><span>Ship to</span><strong class="wrap">${esc(order.delivery_address)}</strong></div>`;
}

async function checkPaymentCallback() {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get("reference") || params.get("trxref");
  if (!reference) return;
  window.history.replaceState({}, document.title, window.location.pathname);
  showToast("Verifying your payment…");
  try {
    const { order } = await api(`/api/paystack/verify/${encodeURIComponent(reference)}`);
    cart = [];
    saveCart();
    $("confirmationDetails").innerHTML = orderHtml(order);
    const tn = order.tracking_number;
    $("confirmTracking").hidden = !tn;
    $("confirmTrackBtn").hidden = !tn;
    if (tn) {
      $("confirmTrackingNumber").textContent = window.SBTrack.format(tn);
      $("confirmTrackingNumber").dataset.copy = tn;
      window.SBTrack.remember(tn);
    }
    openModal("confirmationModal");
    loadProducts();
  } catch (error) {
    showToast(error.message || "We couldn't verify that payment.");
  }
}

$("confirmTrackBtn").addEventListener("click", () => {
  closeModal($("confirmationModal"));
  window.SBTrack.open($("confirmTrackingNumber").dataset.copy);
});
$("confirmTrackingNumber").addEventListener("click", event => window.SBTrack.copy(event.currentTarget.dataset.copy));

/* ---------- Newsletter ---------- */
$("newsletterForm").addEventListener("submit", async event => {
  event.preventDefault();
  const input = $("newsletterEmail");
  const message = $("newsletterMessage");
  const email = input.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    message.textContent = "Please enter a valid email address.";
    message.className = "error";
    return;
  }
  message.textContent = "Subscribing…";
  message.className = "";
  try {
    const data = await api("/api/newsletter", { method: "POST", body: { email } });
    message.textContent = data.message;
    message.className = "ok";
    event.target.reset();
  } catch (error) {
    message.textContent = error.message || "Unable to connect. Please try again later.";
    message.className = "error";
  }
});

/* ---------- Search ---------- */
function renderSearchResults() {
  const box = $("searchResults");
  if (!searchTerm) { box.innerHTML = ""; return; }
  const hits = products.filter(p => p.name.toLowerCase().includes(searchTerm) || p.category.includes(searchTerm)).slice(0, 4);
  box.innerHTML = hits.length
    ? hits.map(p => `<button type="button" class="search-hit" data-view="${p.id}"><img src="${esc(p.image)}" alt=""><span><strong>${esc(p.name)}</strong><small>${money(p.price)}</small></span></button>`).join("")
    : `<p class="muted">No matches for “${esc(searchTerm)}”.</p>`;
}

/* ---------- Event wiring ---------- */
$("productGrid").addEventListener("click", event => {
  const add = event.target.closest("[data-add]");
  if (add) {
    event.stopPropagation();
    const p = productById(Number(add.dataset.add));
    if (p && p.sizes.length > 1) openProductDetails(p.id);
    else if (p) addToCart(p.id, null, add.closest(".product-card")?.querySelector("img"));
    return;
  }
  const view = event.target.closest("[data-view]");
  if (view) openProductDetails(Number(view.dataset.view));
});
$("productGrid").addEventListener("keydown", event => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-view]")) {
    event.preventDefault();
    openProductDetails(Number(event.target.dataset.view));
  }
});

$("cartItems").addEventListener("click", event => {
  const btn = event.target.closest("[data-qty]");
  if (btn) changeQty(Number(btn.dataset.qty), Number(btn.dataset.delta));
  if (event.target.closest("[data-close-panels]")) closePanels();
});

$("cartToggle").addEventListener("click", openCart);
$("closeCart").addEventListener("click", closePanels);
$("overlay").addEventListener("click", closePanels);
$("checkoutButton").addEventListener("click", openCheckout);

function setFilter(filter) {
  activeFilter = filter;
  document.querySelectorAll(".filter").forEach(tab => tab.classList.toggle("active", tab.dataset.filter === filter));
  renderProducts();
}
$("filterTabs").addEventListener("click", event => {
  const btn = event.target.closest("[data-filter]");
  if (btn) setFilter(btn.dataset.filter);
});
document.querySelectorAll("[data-filter-link]").forEach(link => link.addEventListener("click", () => setFilter(link.dataset.filterLink)));
$("sortSelect").addEventListener("change", renderProducts);

$("searchToggle").addEventListener("click", () => {
  $("searchPanel").classList.add("open");
  $("overlay").classList.add("show");
  setTimeout(() => $("searchInput").focus(), 200);
});
$("closeSearch").addEventListener("click", closePanels);
$("searchInput").addEventListener("input", event => {
  searchTerm = event.target.value.toLowerCase().trim();
  setFilter("all");
  renderSearchResults();
});
$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    closePanels();
    $("shop").scrollIntoView({ behavior: "smooth" });
  }
});
$("searchResults").addEventListener("click", event => {
  const hit = event.target.closest("[data-view]");
  if (hit) openProductDetails(Number(hit.dataset.view));
});

$("menuToggle").addEventListener("click", () => {
  const open = $("mobileMenu").classList.toggle("open");
  $("menuToggle").setAttribute("aria-expanded", String(open));
  $("menuToggle").classList.toggle("open", open);
});
document.querySelectorAll(".mobile-menu a").forEach(link => link.addEventListener("click", () => {
  $("mobileMenu").classList.remove("open");
  $("menuToggle").classList.remove("open");
  $("menuToggle").setAttribute("aria-expanded", "false");
}));

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  closePanels();
  document.querySelectorAll(".modal.open").forEach(closeModal);
});

// Header turns solid once you scroll past the top
const header = $("siteHeader");
const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

// Scroll-reveal
const revealer = "IntersectionObserver" in window
  ? new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); revealer.unobserve(e.target); } }), { threshold: 0.15 })
  : null;
document.querySelectorAll(".reveal").forEach(el => revealer ? revealer.observe(el) : el.classList.add("in"));

/* ---------- Boot ---------- */
async function loadProducts() {
  try {
    const data = await api("/api/products");
    products = data.products;
    delivery = data.delivery || delivery;
    // Drop bag lines for products that no longer exist
    cart = cart.filter(line => productById(line.id));
    saveCart();
    renderProducts();
    const lowest = products.filter(p => p.stock > 0 && p.stock <= 10).sort((a, b) => a.stock - b.stock)[0];
    if (lowest) $("heroStock").textContent = `${lowest.name} — only ${lowest.stock} left`;
  } catch (error) {
    $("productGrid").innerHTML = `<div class="no-results"><strong>We couldn't load the collection.</strong><span>${esc(error.message)}</span><button class="button button-dark" type="button" onclick="loadProducts()">Try again</button></div>`;
  }
}

$("year").textContent = new Date().getFullYear();
$("productGrid").innerHTML = skeletons();
renderCart();
loadProducts().then(checkPaymentCallback);
