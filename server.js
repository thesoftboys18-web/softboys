require("dotenv").config();

const crypto = require("crypto");
const path = require("path");
const express = require("express");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN;

// Delivery rules (Naira)
const FREE_DELIVERY_THRESHOLD = 150000;
const DELIVERY_FEE = 3500;
const MAX_QTY_PER_LINE = 10;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (value, max = 300) => String(value ?? "").trim().slice(0, max);
const deliveryFor = subtotal => (subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE);

/* ---------- Delivery tracking ---------- */
const { EventEmitter } = require("events");
const trackingBus = new EventEmitter(); // tells open tracking pages when an order moves
trackingBus.setMaxListeners(0);

const STAGES = ["confirmed", "packed", "shipped", "out_for_delivery", "delivered"];
const STAGE_COPY = {
  confirmed: { title: "Order confirmed", note: "Payment received. Your order is in the queue at the studio." },
  packed: { title: "Packed & sealed", note: "Your pieces have been checked, folded and sealed in SOFTBOYS packaging." },
  shipped: { title: "With our courier", note: "Your parcel has left the studio and is with our delivery partner." },
  out_for_delivery: { title: "Out for delivery", note: "A rider has your parcel and is on the way to you." },
  delivered: { title: "Delivered", note: "Your parcel has been delivered. Wear it well." }
};
const TRACKING_RE = /^SB\d{10}NG$/;
const LAGOS_RE = /lagos|lekki|ikeja|ikoyi|victoria island|\bv\.?i\b|yaba|surulere|ajah|maryland|gbagada|magodo|festac|ikorodu|oshodi|apapa|ogudu|ojota|anthony/i;

const isLagos = address => LAGOS_RE.test(address || "");
function destinationOf(address) {
  if (isLagos(address)) return "Lagos";
  const parts = String(address || "").split(",").map(s => s.trim()).filter(Boolean);
  return (parts[parts.length - 1] || "Nigeria").slice(0, 40);
}
function locationFor(stage, address) {
  if (stage === "confirmed" || stage === "packed") return "SOFTBOYS Studio, Lekki";
  if (stage === "shipped") return isLagos(address) ? "Lagos Dispatch Hub" : `Lagos Hub → ${destinationOf(address)}`;
  return destinationOf(address);
}
function newTrackingNumber() {
  return `SB${Array.from(crypto.randomBytes(10), b => b % 10).join("")}NG`;
}
function etaFor(address) {
  const d = new Date();
  d.setDate(d.getDate() + (isLagos(address) ? 2 : 5));
  if (d.getDay() === 0) d.setDate(d.getDate() + 1); // no Sunday deliveries
  return d.toISOString().slice(0, 10);
}

async function trackingView(trackingNumber) {
  const { rows } = await db.query(
    `SELECT id, customer_name, delivery_address, tracking_number, fulfillment_status,
            to_char(estimated_delivery, 'YYYY-MM-DD') AS estimated_delivery, created_at
     FROM orders WHERE tracking_number = $1 AND status = 'paid'`, [trackingNumber]
  );
  if (!rows.length) return null;
  const o = rows[0];
  const [events, items] = await Promise.all([
    db.query(`SELECT status, title, note, location, created_at FROM order_events WHERE order_id = $1 ORDER BY created_at, id`, [o.id]),
    db.query(`SELECT oi.name, oi.size, oi.qty, p.image FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY oi.id`, [o.id])
  ]);
  return {
    tracking_number: o.tracking_number,
    status: o.fulfillment_status,
    stage: STAGES.indexOf(o.fulfillment_status),
    stages: STAGES.map(key => ({ key, title: STAGE_COPY[key].title })),
    estimated_delivery: o.estimated_delivery,
    destination: destinationOf(o.delivery_address),
    first_name: (o.customer_name || "").split(" ")[0],
    placed_at: o.created_at,
    events: events.rows,
    items: items.rows
  };
}

// Behind Vercel's (or any) proxy, trust it so req.protocol is "https".
app.set("trust proxy", 1);

// Every API request waits for the database (connects once, then reuses it).
app.use("/api", (req, res, next) => {
  db.connect().then(() => next(), error => {
    console.error("Database unavailable:", error.message);
    res.status(503).json({ success: false, message: "The store is temporarily unavailable. Please try again shortly." });
  });
});

/* ---------- Paystack webhook needs the raw body, so it is registered first ---------- */
app.post("/api/paystack/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  if (!PAYSTACK_SECRET_KEY) return res.sendStatus(503);
  const signature = req.get("x-paystack-signature") || "";
  const expected = crypto.createHmac("sha512", PAYSTACK_SECRET_KEY).update(req.body).digest("hex");
  if (signature.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return res.sendStatus(401);
  }
  res.sendStatus(200); // acknowledge quickly; Paystack retries otherwise

  try {
    const event = JSON.parse(req.body.toString("utf8"));
    if (event.event === "charge.success" && event.data?.reference) {
      await confirmPayment(event.data.reference, event.data);
    }
  } catch (error) {
    console.error("[Webhook] Could not process event:", error.message);
  }
});

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

/* ---------- Health ---------- */
app.get("/api/health", async (req, res) => {
  try {
    const latency = await db.ping();
    const { rows } = await db.query(
      `SELECT (SELECT COUNT(*) FROM products WHERE is_active)::int AS products,
              (SELECT COUNT(*) FROM orders)::int AS orders,
              (SELECT COUNT(*) FROM newsletter_subscribers)::int AS subscribers`
    );
    res.json({
      status: "healthy",
      database: { driver: db.driver, latencyMs: latency, ...rows[0] },
      paystackConfigured: Boolean(PAYSTACK_SECRET_KEY),
      uptime: Math.round(process.uptime())
    });
  } catch (error) {
    res.status(503).json({ status: "unhealthy", message: error.message });
  }
});
app.get("/api/test", (req, res) => res.redirect("/api/health"));

/* ---------- Products ---------- */
const PRODUCT_COLUMNS = "id, slug, name, category, label, price, image, gallery, description, sizes, stock";

app.get("/api/products", async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT ${PRODUCT_COLUMNS} FROM products WHERE is_active ORDER BY featured_rank, id`
    );
    res.json({ success: true, products: rows, delivery: { threshold: FREE_DELIVERY_THRESHOLD, fee: DELIVERY_FEE } });
  } catch (error) {
    console.error("[Products]", error.message);
    res.status(500).json({ success: false, message: "Could not load the collection." });
  }
});

app.get("/api/products/:slug", async (req, res) => {
  const { rows } = await db.query(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE slug = $1 AND is_active`, [req.params.slug]
  );
  if (!rows.length) return res.status(404).json({ success: false, message: "Product not found." });
  res.json({ success: true, product: rows[0] });
});

/* ---------- Newsletter ---------- */
app.post("/api/newsletter", async (req, res) => {
  const email = clean(req.body?.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ success: false, message: "Please provide a valid email address." });
  }
  try {
    const { rows } = await db.query(
      `INSERT INTO newsletter_subscribers (email) VALUES ($1)
       ON CONFLICT (email) DO NOTHING RETURNING id`, [email]
    );
    res.json({
      success: true,
      message: rows.length
        ? "Welcome to the SOFTBOYS.NG inner circle. First access to every drop is yours."
        : "You're already on the list. We'll be in touch."
    });
  } catch (error) {
    console.error("[Newsletter]", error.message);
    res.status(500).json({ success: false, message: "Subscription failed. Please try again." });
  }
});

/* ---------- Checkout: price the cart on the server, save the order, start Paystack ---------- */
app.post("/api/checkout", async (req, res) => {
  const email = clean(req.body?.email, 254).toLowerCase();
  const name = clean(req.body?.name, 120);
  const phone = clean(req.body?.phone, 30);
  const address = clean(req.body?.address, 400);
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];

  if (!EMAIL_RE.test(email)) return res.status(400).json({ success: false, message: "Please provide a valid email address." });
  if (!name) return res.status(400).json({ success: false, message: "Please tell us your full name." });
  if (address.length < 8) return res.status(400).json({ success: false, message: "Please enter a full delivery address." });
  if (!items.length) return res.status(400).json({ success: false, message: "Your bag is empty." });
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ success: false, message: "Payments are not configured on the server yet." });

  try {
    const ids = [...new Set(items.map(i => Number(i.id)).filter(Number.isInteger))];
    const { rows: products } = await db.query(
      `SELECT id, name, price, sizes, stock FROM products WHERE is_active AND id = ANY($1::int[])`, [ids]
    );
    const byId = new Map(products.map(p => [p.id, p]));

    const lines = [];
    for (const item of items) {
      const product = byId.get(Number(item.id));
      if (!product) return res.status(409).json({ success: false, message: "One of the pieces in your bag is no longer available." });
      const qty = Math.min(MAX_QTY_PER_LINE, Math.max(1, Math.floor(Number(item.qty) || 1)));
      const size = clean(item.size, 20) || product.sizes[0] || "";
      if (product.sizes.length && !product.sizes.includes(size)) {
        return res.status(400).json({ success: false, message: `Please choose a valid size for ${product.name}.` });
      }
      lines.push({ product, qty, size });
    }

    // Check stock across lines of the same product (different sizes)
    const wanted = new Map();
    for (const l of lines) wanted.set(l.product.id, (wanted.get(l.product.id) || 0) + l.qty);
    for (const [id, qty] of wanted) {
      const p = byId.get(id);
      if (qty > p.stock) {
        return res.status(409).json({ success: false, message: p.stock ? `Only ${p.stock} of ${p.name} left in stock.` : `${p.name} is sold out.` });
      }
    }

    const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
    const deliveryFee = deliveryFor(subtotal);
    const total = subtotal + deliveryFee;
    const reference = `SB-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`.toUpperCase();

    await db.transaction(async tx => {
      const { rows } = await tx.query(
        `INSERT INTO orders (reference, email, customer_name, phone, delivery_address, subtotal, delivery_fee, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [reference, email, name, phone, address, subtotal, deliveryFee, total]
      );
      for (const l of lines) {
        await tx.query(
          `INSERT INTO order_items (order_id, product_id, name, size, unit_price, qty) VALUES ($1,$2,$3,$4,$5,$6)`,
          [rows[0].id, l.product.id, l.product.name, l.size, l.product.price, l.qty]
        );
      }
    });

    const siteUrl = (process.env.SITE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        amount: total * 100, // kobo
        currency: "NGN",
        reference,
        callback_url: `${siteUrl}/?payment_status=check`,
        metadata: { customer_name: name, phone, delivery_address: address, order_reference: reference }
      })
    });
    const result = await response.json();

    if (!response.ok || !result.status) {
      await db.query(`UPDATE orders SET status = 'failed', paystack_status = $2 WHERE reference = $1`, [reference, "init_failed"]);
      console.error("[Paystack] init failed:", result.message);
      return res.status(502).json({ success: false, message: result.message || "Unable to start payment." });
    }

    console.log(`[Order] ${reference} created for ${email} — ₦${total.toLocaleString()}`);
    res.json({ success: true, reference, total, authorization_url: result.data.authorization_url });
  } catch (error) {
    console.error("[Checkout]", error);
    res.status(500).json({ success: false, message: "Checkout failed. Please try again." });
  }
});

/* ---------- Payment confirmation (shared by verify endpoint and webhook) ---------- */
async function confirmPayment(reference, transaction) {
  const { rows } = await db.query(`SELECT id, total, status, delivery_address FROM orders WHERE reference = $1`, [reference]);
  const order = rows[0];
  if (!order) return { ok: false, message: "Order not found." };
  if (order.status === "paid") return { ok: true };

  const amountMatches = Number(transaction.amount) === order.total * 100 && transaction.currency === "NGN";
  if (transaction.status !== "success" || !amountMatches) {
    await db.query(`UPDATE orders SET paystack_status = $2 WHERE id = $1`, [order.id, String(transaction.status)]);
    return { ok: false, message: amountMatches ? `Payment status is ${transaction.status}.` : "Payment amount did not match the order." };
  }

  const trackingNumber = newTrackingNumber();
  const confirmed = await db.transaction(async tx => {
    const updated = await tx.query(
      `UPDATE orders SET status = 'paid', paystack_status = 'success', paid_at = NOW(),
              tracking_number = $2, fulfillment_status = 'confirmed', estimated_delivery = $3
       WHERE id = $1 AND status <> 'paid' RETURNING id, created_at`, [order.id, trackingNumber, etaFor(order.delivery_address)]
    );
    if (!updated.rows.length) return false; // already confirmed by the other path
    await tx.query(
      `UPDATE products p SET stock = GREATEST(p.stock - s.qty, 0)
       FROM (SELECT product_id, SUM(qty)::int AS qty FROM order_items WHERE order_id = $1 GROUP BY product_id) s
       WHERE p.id = s.product_id`, [order.id]
    );
    await tx.query(
      `INSERT INTO order_events (order_id, status, title, note, location, created_at) VALUES
         ($1, 'placed', 'Order placed', 'We received your order and sent you to secure checkout.', 'SOFTBOYS.NG', $2),
         ($1, 'confirmed', $3, $4, $5, NOW())`,
      [order.id, updated.rows[0].created_at, STAGE_COPY.confirmed.title, STAGE_COPY.confirmed.note, locationFor("confirmed", order.delivery_address)]
    );
    return true;
  });
  if (confirmed) {
    console.log(`[Order] ${reference} PAID — tracking ${trackingNumber}`);
    trackingBus.emit("update", trackingNumber);
  }
  return { ok: true };
}

async function orderSummary(reference) {
  const { rows } = await db.query(
    `SELECT id, reference, email, customer_name, delivery_address, subtotal, delivery_fee, total, status, created_at, paid_at,
            tracking_number, fulfillment_status, to_char(estimated_delivery, 'YYYY-MM-DD') AS estimated_delivery
     FROM orders WHERE reference = $1`, [reference]
  );
  if (!rows.length) return null;
  const order = rows[0];
  const items = await db.query(
    `SELECT oi.name, oi.size, oi.unit_price, oi.qty, p.image
     FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY oi.id`, [order.id]
  );
  delete order.id;
  return { ...order, items: items.rows };
}

app.get("/api/paystack/verify/:reference", async (req, res) => {
  const { reference } = req.params;
  if (!/^[A-Za-z0-9._-]{4,80}$/.test(reference)) {
    return res.status(400).json({ success: false, message: "Invalid payment reference." });
  }
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ success: false, message: "Payments are not configured on the server." });

  try {
    const existing = await orderSummary(reference);
    if (!existing) return res.status(404).json({ success: false, message: "We couldn't find that order." });

    if (existing.status !== "paid") {
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` }
      });
      const result = await response.json();
      if (!response.ok || !result.status) {
        return res.status(400).json({ success: false, message: result.message || "Payment verification failed." });
      }
      const outcome = await confirmPayment(reference, result.data);
      if (!outcome.ok) return res.status(400).json({ success: false, message: outcome.message });
    }

    res.json({ success: true, order: await orderSummary(reference) });
  } catch (error) {
    console.error("[Verify]", error.message);
    res.status(500).json({ success: false, message: "Unable to verify payment right now." });
  }
});

/* ---------- Order tracking (needs reference + matching email) ---------- */
app.post("/api/orders/track", async (req, res) => {
  const reference = clean(req.body?.reference, 80).toUpperCase();
  const email = clean(req.body?.email, 254).toLowerCase();
  const order = reference ? await orderSummary(reference) : null;
  if (!order || order.email !== email) {
    return res.status(404).json({ success: false, message: "No order matches that reference and email." });
  }
  res.json({ success: true, order });
});

/* ---------- Live tracking by tracking number ---------- */
const normaliseTracking = value => String(value || "").replace(/\s+/g, "").toUpperCase();

app.get("/api/track/:tn", async (req, res) => {
  const tn = normaliseTracking(req.params.tn);
  if (!TRACKING_RE.test(tn)) return res.status(400).json({ success: false, message: "Tracking numbers look like SB 1234 5678 90 NG." });
  try {
    const tracking = await trackingView(tn);
    if (!tracking) return res.status(404).json({ success: false, message: "We couldn't find that tracking number." });
    res.json({ success: true, tracking });
  } catch (error) {
    console.error("[Track]", error.message);
    res.status(500).json({ success: false, message: "Tracking is unavailable right now." });
  }
});

// Server-Sent Events: the page keeps this open and gets every update the moment it happens.
app.get("/api/track/:tn/stream", async (req, res) => {
  const tn = normaliseTracking(req.params.tn);
  if (!TRACKING_RE.test(tn) || !(await trackingView(tn))) return res.sendStatus(404);
  // Serverless functions can't hold a connection open or share events between
  // instances, so on Vercel tell the browser to poll instead (204 = don't reconnect).
  if (process.env.VERCEL) return res.sendStatus(204);

  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const send = async () => {
    try { res.write(`data: ${JSON.stringify(await trackingView(tn))}\n\n`); } catch { /* client gone */ }
  };
  const onUpdate = updated => { if (updated === tn) send(); };
  trackingBus.on("update", onUpdate);
  const ping = setInterval(() => res.write(": ping\n\n"), 25000);
  req.on("close", () => { trackingBus.off("update", onUpdate); clearInterval(ping); });
  send();
});

/* ---------- Admin (set ADMIN_TOKEN in .env; send it as the x-admin-token header) ---------- */
function requireAdmin(req, res, next) {
  const token = req.get("x-admin-token") || "";
  if (!ADMIN_TOKEN || token.length !== ADMIN_TOKEN.length ||
      !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(ADMIN_TOKEN))) {
    return res.status(401).json({ success: false, message: "Unauthorized." });
  }
  next();
}

app.get("/api/admin/orders", requireAdmin, async (req, res) => {
  const { rows } = await db.query(
    `SELECT o.reference, o.email, o.customer_name, o.phone, o.delivery_address, o.total, o.status, o.created_at, o.paid_at,
            o.tracking_number, o.fulfillment_status, to_char(o.estimated_delivery, 'YYYY-MM-DD') AS estimated_delivery,
            COALESCE(json_agg(json_build_object('name', oi.name, 'size', oi.size, 'qty', oi.qty)) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
     FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
     GROUP BY o.id ORDER BY o.created_at DESC LIMIT 200`
  );
  res.json({ success: true, orders: rows, stages: STAGES.map(key => ({ key, title: STAGE_COPY[key].title })) });
});

// Move a paid order to its next delivery stage (or a named later stage).
app.post("/api/admin/orders/:reference/advance", requireAdmin, async (req, res) => {
  const { rows } = await db.query(
    `SELECT id, status, tracking_number, fulfillment_status, delivery_address FROM orders WHERE reference = $1`,
    [clean(req.params.reference, 80).toUpperCase()]
  );
  const order = rows[0];
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });
  if (order.status !== "paid" || !order.tracking_number) {
    return res.status(409).json({ success: false, message: "Only paid orders can be moved along." });
  }
  const current = STAGES.indexOf(order.fulfillment_status);
  const target = req.body?.status ? STAGES.indexOf(req.body.status) : current + 1;
  if (target <= current || target >= STAGES.length) {
    return res.status(400).json({ success: false, message: target >= STAGES.length ? "This order is already delivered." : "That stage is not ahead of the current one." });
  }
  const key = STAGES[target];
  await db.transaction(async tx => {
    await tx.query(`UPDATE orders SET fulfillment_status = $2 WHERE id = $1`, [order.id, key]);
    await tx.query(
      `INSERT INTO order_events (order_id, status, title, note, location) VALUES ($1, $2, $3, $4, $5)`,
      [order.id, key, STAGE_COPY[key].title, clean(req.body?.note, 300) || STAGE_COPY[key].note,
       clean(req.body?.location, 80) || locationFor(key, order.delivery_address)]
    );
  });
  console.log(`[Tracking] ${order.tracking_number} → ${key}`);
  trackingBus.emit("update", order.tracking_number);
  res.json({ success: true, tracking: await trackingView(order.tracking_number) });
});

app.get("/api/admin/subscribers", requireAdmin, async (req, res) => {
  const { rows } = await db.query(`SELECT email, created_at FROM newsletter_subscribers ORDER BY created_at DESC`);
  res.json({ success: true, subscribers: rows });
});

/* ---------- Fallbacks ---------- */
app.use("/api", (req, res) => res.status(404).json({ success: false, message: "Not found." }));
app.use((req, res) => res.sendFile(path.join(__dirname, "public", "index.html"), error => {
  if (error && !res.headersSent) res.redirect("/");
}));

/* ---------- Start ---------- */
// On Vercel the app is exported and run as a function; locally it listens on PORT.
module.exports = app;

if (require.main === module) {
  db.connect()
    .then(driver => {
      app.listen(PORT, () => {
        console.log(`Softboys server running on http://localhost:${PORT}`);
        console.log(`Database: ${driver === "postgres" ? "PostgreSQL (DATABASE_URL)" : "embedded PostgreSQL (PGlite, ./data/pgdata)"}`);
        console.log(`Paystack configured: ${Boolean(PAYSTACK_SECRET_KEY)}`);
      });
    })
    .catch(error => {
      console.error("Could not connect to the database:", error.message);
      process.exit(1);
    });

  process.on("SIGINT", async () => { await db.close().catch(() => {}); process.exit(0); });
}
