/* =========================================================
   SOFTBOYS.NG — motion layer
   Intro loader · split-text reveals · custom cursor · magnetic buttons
   3D tilt cards · parallax · scroll-velocity marquees · expanding
   statement · counters · fly-to-bag. Everything switches off for
   people who ask their device for reduced motion.
========================================================= */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const root = document.documentElement;
  const body = document.body;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  root.classList.add("motion-ready");
  if (reduce) root.classList.add("reduced");

  /* ---------- Split headings into words that rise out of a mask ---------- */
  function split(el) {
    let n = 0;
    const walk = node => {
      [...node.childNodes].forEach(child => {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach(part => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(" ")); return; }
            const outer = document.createElement("span");
            outer.className = "w";
            const inner = document.createElement("span");
            inner.className = "wi";
            inner.textContent = part;
            inner.style.setProperty("--d", `${(n++ * 0.07).toFixed(2)}s`);
            outer.appendChild(inner);
            frag.appendChild(outer);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== "BR") {
          walk(child);
        }
      });
    };
    walk(el);
    el.classList.add("split");
  }
  document.querySelectorAll("[data-split]").forEach(split);

  /* ---------- Reveal on scroll ---------- */
  const seen = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      if (el.closest(".hero") && !body.classList.contains("loaded")) return; // hero waits for the intro
      el.classList.add("in");
      if (el.dataset.count) countUp(el);
      seen.unobserve(el);
    });
  }, { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });

  document.querySelectorAll(".split, [data-count]").forEach(el => {
    if (reduce) { el.classList.add("in"); return; }
    if (el.dataset.count) el.textContent = "0";
    seen.observe(el);
  });

  // A fully clipped element never counts as "visible", so watch its parent instead.
  const clipWatch = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    entry.target.querySelectorAll(":scope > .clip-reveal").forEach(el => el.classList.add("in"));
    clipWatch.unobserve(entry.target);
  }), { threshold: 0.12 });
  new Set([...document.querySelectorAll(".clip-reveal")].map(el => el.parentElement)).forEach(parent => {
    if (reduce) parent.querySelectorAll(":scope > .clip-reveal").forEach(el => el.classList.add("in"));
    else clipWatch.observe(parent);
  });

  // Product cards are re-rendered by filters/search, so watch the grid for new ones.
  const grid = document.getElementById("productGrid");
  const watchCards = () => grid?.querySelectorAll(".product-card:not(.watched)").forEach((card, i) => {
    card.classList.add("watched");
    card.style.setProperty("--stagger", `${(i % 4) * 0.08}s`);
    if (reduce) card.classList.add("in"); else seen.observe(card);
  });
  if (grid) { new MutationObserver(watchCards).observe(grid, { childList: true }); watchCards(); }

  function countUp(el) {
    const target = Number(el.dataset.count);
    const started = performance.now();
    const tick = now => {
      const k = Math.min(1, (now - started) / 1600);
      el.textContent = Math.round(target * (1 - Math.pow(1 - k, 4)));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- Intro loader ---------- */
  const pre = document.getElementById("preloader");
  function startHero() {
    if (body.classList.contains("loaded")) return;
    body.classList.add("loaded");
    body.classList.remove("intro");
    document.querySelectorAll(".hero .split").forEach(el => el.classList.add("in"));
  }
  if (!pre || reduce || sessionStorage.getItem("sbIntroSeen")) {
    pre?.remove();
    startHero();
  } else {
    sessionStorage.setItem("sbIntroSeen", "1");
    body.classList.add("intro");
    const count = document.getElementById("plCount");
    const bar = document.getElementById("plBar");
    const started = performance.now();
    const duration = 1700;
    const tick = now => {
      const k = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      count.textContent = Math.round(eased * 100);
      bar.style.transform = `scaleX(${eased})`;
      if (k < 1) return requestAnimationFrame(tick);
      pre.classList.add("done");
      setTimeout(startHero, 350);
      setTimeout(() => pre.remove(), 1400);
    };
    requestAnimationFrame(tick);
    setTimeout(() => { if (!body.classList.contains("loaded")) { pre.remove(); startHero(); } }, 5000); // safety net
  }

  /* ---------- Fly-to-bag (used by script.js) ---------- */
  function fly(img, done) {
    const bag = document.getElementById("cartToggle");
    if (reduce || !img || !bag) return done?.();
    const from = img.getBoundingClientRect();
    const to = bag.getBoundingClientRect();
    if (!from.width) return done?.();
    const clone = img.cloneNode();
    clone.className = "fly-clone";
    Object.assign(clone.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    body.appendChild(clone);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const anim = clone.animate([
      { transform: "translate(0,0) scale(1) rotate(0deg)", opacity: 1, borderRadius: "18px" },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 140}px) scale(.45) rotate(-8deg)`, opacity: 1, borderRadius: "40px", offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.06) rotate(12deg)`, opacity: 0.2, borderRadius: "50%" }
    ], { duration: 850, easing: "cubic-bezier(.6,.05,.3,1)" });
    anim.onfinish = () => { clone.remove(); done?.(); };
  }
  window.SBMotion = { fly, enabled: !reduce };

  if (reduce) return; // everything below is decorative motion

  /* ---------- Custom cursor ---------- */
  let mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my;
  let ring = null, dot = null;
  if (finePointer) {
    dot = document.createElement("div");
    dot.className = "cursor-dot";
    ring = document.createElement("div");
    ring.className = "cursor-ring";
    ring.innerHTML = "<span></span>";
    body.append(ring, dot);
    root.classList.add("has-cursor");

    addEventListener("mousemove", e => {
      mx = e.clientX; my = e.clientY;
      dot.style.transform = `translate(${mx}px, ${my}px)`;
      root.classList.remove("cursor-away");
    }, { passive: true });
    document.addEventListener("mouseleave", () => root.classList.add("cursor-away"));
    document.addEventListener("mousedown", () => ring.classList.add("down"));
    document.addEventListener("mouseup", () => ring.classList.remove("down"));
    document.addEventListener("mouseover", e => {
      const interactive = e.target.closest("a, button, input, select, textarea, label, [role='button']");
      const labelled = e.target.closest("[data-cursor]");
      const showLabel = labelled && !(interactive && interactive !== labelled && labelled.contains(interactive));
      ring.classList.toggle("hover", Boolean(interactive) && !showLabel);
      ring.classList.toggle("label", Boolean(showLabel));
      ring.classList.toggle("text", Boolean(e.target.closest("input, textarea")));
      ring.querySelector("span").textContent = showLabel ? labelled.dataset.cursor : "";
    });
  }

  /* ---------- Magnetic buttons ---------- */
  let magnet = null;
  if (finePointer) {
    addEventListener("mousemove", e => {
      const m = e.target.closest(".button, .icon-btn, .collection-title b, .track-tab, .email-row button");
      if (m !== magnet) { if (magnet) magnet.style.translate = ""; magnet = m; }
      if (!m) return;
      const r = m.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) * 0.28;
      const y = (e.clientY - (r.top + r.height / 2)) * 0.4;
      m.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    }, { passive: true });
  }

  /* ---------- 3D tilt + glare on product images ---------- */
  if (finePointer) {
    let tilted = null;
    addEventListener("mousemove", e => {
      const wrap = e.target.closest(".product-image-wrap");
      if (wrap !== tilted) { if (tilted) { tilted.style.transform = ""; tilted.classList.remove("tilting"); } tilted = wrap; }
      if (!wrap || wrap.closest(".skeleton")) return;
      const r = wrap.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      wrap.classList.add("tilting");
      wrap.style.transform = `perspective(900px) rotateY(${(px * 12).toFixed(2)}deg) rotateX(${(-py * 12).toFixed(2)}deg) translateZ(0)`;
      wrap.style.setProperty("--gx", `${((px + 0.5) * 100).toFixed(1)}%`);
      wrap.style.setProperty("--gy", `${((py + 0.5) * 100).toFixed(1)}%`);
    }, { passive: true });
  }

  /* ---------- Scroll-linked frame loop ---------- */
  const progress = document.getElementById("scrollProgress");
  const heroMedia = document.getElementById("heroMedia");
  const heroContent = document.getElementById("heroContent");
  const statement = document.querySelector(".statement");
  const parallax = [...document.querySelectorAll("[data-parallax]")];
  const marquees = [...document.querySelectorAll("[data-marquee]")].map(el => {
    el.classList.add("js-marquee");
    return { el, dir: Number(el.dataset.marquee) || 1, x: 0, half: el.scrollWidth / 2 };
  });
  addEventListener("resize", () => marquees.forEach(m => { m.half = m.el.scrollWidth / 2; }));
  marquees.forEach(m => { if (m.dir < 0) m.x = -m.half; });

  let lastY = scrollY, velocity = 0, scrollDir = 1;
  function frame() {
    const y = scrollY;
    const vh = innerHeight;
    const dy = y - lastY;
    lastY = y;
    velocity = lerp(velocity, dy, 0.12);
    if (Math.abs(dy) > 0.5) scrollDir = dy > 0 ? 1 : -1;

    const max = root.scrollHeight - vh;
    if (progress) progress.style.transform = `scaleX(${max > 0 ? y / max : 0})`;

    if (heroMedia && y < vh * 1.3) {
      const p = y / vh;
      heroMedia.style.transform = `translate3d(0, ${(y * 0.38).toFixed(1)}px, 0) scale(${(1 + p * 0.18).toFixed(3)})`;
      heroMedia.style.filter = p > 0.02 ? `brightness(${(1 - p * 0.5).toFixed(2)})` : "";
      if (heroContent) {
        heroContent.style.transform = `translate3d(0, ${(-y * 0.18).toFixed(1)}px, 0)`;
        heroContent.style.opacity = clamp(1 - p * 1.4, 0, 1).toFixed(2);
      }
    }

    for (const el of parallax) {
      const box = (el.closest(".collection-card, .statement") || el).getBoundingClientRect();
      if (box.bottom < -100 || box.top > vh + 100) continue;
      const centre = (box.top + box.height / 2 - vh / 2) / vh;
      el.style.translate = `0 ${(centre * -Number(el.dataset.parallax) * 220).toFixed(1)}px`;
    }

    if (statement) {
      const r = statement.getBoundingClientRect();
      const grow = clamp(1 - r.top / (vh * 0.85), 0, 1);
      statement.style.setProperty("--grow", grow.toFixed(3));
    }

    const speed = 0.7 + Math.min(Math.abs(velocity) * 0.35, 18);
    const skew = clamp(-velocity * 0.4, -10, 10);
    for (const m of marquees) {
      if (!m.half) m.half = m.el.scrollWidth / 2;
      m.x -= speed * m.dir * scrollDir;
      if (m.x <= -m.half) m.x += m.half;
      if (m.x > 0) m.x -= m.half;
      m.el.style.transform = `translate3d(${m.x.toFixed(1)}px,0,0) skewX(${skew.toFixed(2)}deg)`;
    }

    if (ring) {
      rx = lerp(rx, mx, 0.2);
      ry = lerp(ry, my, 0.2);
      ring.style.transform = `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px)`;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
