// Starter catalogue. Edit these rows (or the products table directly) with
// your real SOFTBOYS.NG pieces. Seeding only inserts products whose slug is new,
// so it never overwrites changes you make in the database.

const img = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1000&q=85`;
const APPAREL = ["S", "M", "L", "XL", "XXL"];
const WAIST = ["30", "32", "34", "36", "38"];
const MODEL = name => `/images/model/${name}.jpg`;

module.exports = [
  { slug: "softboys-varsity-jacket", name: "Softboys Varsity Jacket", category: "tops", label: "BESTSELLER", price: 28000, featured_rank: 1, stock: 24, sizes: APPAREL,
    image: MODEL("varsity-closeup"),
    gallery: [MODEL("varsity-closeup"), MODEL("varsity-front"), MODEL("varsity-side"), MODEL("varsity-back")],
    description: "Heavyweight wool-blend body, contrast sleeves and chenille SB crest. Cut slightly boxy so it layers over a hoodie." },
  { slug: "softlife-jersey", name: "Softlife Jersey", category: "tops", label: "NEW", price: 52000, featured_rank: 2, stock: 18, sizes: APPAREL,
    image: img("photo-1598033129183-c4f50c736f10"),
    description: "Breathable mesh jersey with tonal numbering. Built for Lagos heat, styled for after-dark." },
  { slug: "softboys-tee", name: "Softboys Tee", category: "tops", label: "CORE", price: 32000, featured_rank: 3, stock: 60, sizes: APPAREL,
    image: img("photo-1503341504253-dff4815485f1"),
    description: "240gsm combed cotton, dropped shoulder, ribbed neck that keeps its shape wash after wash." },
  { slug: "your-roots-trouser", name: "Your Roots Trouser", category: "bottoms", label: "", price: 68000, featured_rank: 4, stock: 15, sizes: WAIST,
    image: img("photo-1515886657613-9f3515b0c78f"),
    description: "Relaxed pleated trouser in a fluid twill. Clean front, wide leg, a soft break over the shoe." },
  { slug: "everyday-cargo", name: "Everyday Cargo", category: "bottoms", label: "NEW", price: 74000, featured_rank: 5, stock: 20, sizes: WAIST,
    image: MODEL("varsity-front"),
    gallery: [MODEL("varsity-front"), MODEL("varsity-side"), MODEL("varsity-back")],
    description: "Ripstop cargo with low-profile pockets and an adjustable hem. Utility without the bulk." },
  { slug: "softboys-cap", name: "Softboys Cap", category: "accessories", label: "", price: 22000, featured_rank: 6, stock: 40, sizes: ["ONE SIZE"],
    image: img("photo-1588850561407-ed78c282e89b"),
    description: "Washed cotton six-panel with a tonal embroidered wordmark and brass strap back." },
  { slug: "minimal-crossbody", name: "Minimal Crossbody", category: "accessories", label: "LIMITED", price: 45000, featured_rank: 7, stock: 8, sizes: ["ONE SIZE"],
    image: img("photo-1553062407-98eeb64c6a62"),
    description: "Compact nylon crossbody with a magnetic buckle. Fits phone, cards, keys and nothing you don't need." },
  { slug: "the-signature-hoodie", name: "The Signature Hoodie", category: "tops", label: "", price: 85000, featured_rank: 8, stock: 12, sizes: APPAREL,
    image: img("photo-1556821840-3a63f95609a7"),
    description: "Brushed-back 450gsm fleece, double-layer hood, no drawcords. The one you reach for first." }
];
