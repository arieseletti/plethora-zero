/**
 * PLETHORA (#theworldhasplenty) — Daily SEO, GEO & Institutional Site Engine
 * 1. Publishes / updates standalone institutional & legal pages (/about, /disclosure, /privacy, /terms).
 * 2. Scrubs existing articles in /articles/ (fixes broken CSS reset, stale years, footers, protects Amazon/eBay/AliExpress links, adds Skimlinks).
 * 3. Generates current-year GEO/SEO guides under The PLETHORA Journal linking to direct partners + major retailers.
 * 4. Rebuilds /articles/index.html, sitemap.xml, robots.txt, and pings IndexNow.
 */

import fs from 'fs';
import path from 'path';

const ARTICLES_PER_RUN = 4;
const SITE_URL = 'https://theworldhasplenty.org';
const CONTACT_EMAIL = 'connect@theworldhasplenty.org';
const AMAZON_TAG = 'preferredoutc-20';
const EBAY_LINK = 'https://ebay.us/Gy9KfL';
const ALI_LINK = 'https://s.click.aliexpress.com/e/_c4Ptg7xH';
const INDEXNOW_KEY = 'f4b8c9d2e7a143c69b2d8e5f1a3c7b90';

const SKIMLINKS_ID = '314777X1803613.skimlinks.js';
const AGGREGATOR_SCRIPT = `<script type="text/javascript" src="https://s.skimresources.com/js/${SKIMLINKS_ID}"></script>`;

const DIRECT_MERCHANT_REGEX = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:amazon\.(?:com|ca|co\.uk)|amzn\.to|ebay\.(?:com|ca|co\.uk|us)|aliexpress\.com)(?:[/:?#]|$)/i;

const NOW = new Date();
const CURRENT_YEAR = NOW.getFullYear();
const TODAY = NOW.toISOString().split('T')[0];

const ROOT_DIR = process.cwd();
const ARTICLES_DIR = path.join(ROOT_DIR, 'articles');
const MANIFEST_PATH = path.join(ARTICLES_DIR, 'articles.json');

const API_KEY = process.env.OPENAI_API_KEY;
if (!API_KEY) {
  console.error('❌ Missing OPENAI_API_KEY environment variable.');
  process.exit(1);
}

const RETAILERS = {
  amazon: {
    label: 'Amazon',
    direct: true,
    buildUrl: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}&tag=${AMAZON_TAG}`
  },
  ebay: {
    label: 'eBay',
    direct: true,
    buildUrl: () => EBAY_LINK
  },
  aliexpress: {
    label: 'AliExpress',
    direct: true,
    buildUrl: () => ALI_LINK
  },
  target: {
    label: 'Target',
    direct: false,
    buildUrl: q => `https://www.target.com/s?searchTerm=${encodeURIComponent(q)}`
  },
  wayfair: {
    label: 'Wayfair',
    direct: false,
    buildUrl: q => `https://www.wayfair.com/keyword.php?keyword=${encodeURIComponent(q)}`
  },
  bestbuy: {
    label: 'Best Buy',
    direct: false,
    buildUrl: q => `https://www.bestbuy.com/site/searchpage.jsp?st=${encodeURIComponent(q)}`
  },
  sephora: {
    label: 'Sephora',
    direct: false,
    buildUrl: q => `https://www.sephora.com/search?keyword=${encodeURIComponent(q)}`
  },
  nike: {
    label: 'Nike',
    direct: false,
    buildUrl: q => `https://www.nike.com/w?q=${encodeURIComponent(q)}`
  },
  nordstrom: {
    label: 'Nordstrom',
    direct: false,
    buildUrl: q => `https://www.nordstrom.com/sr?keyword=${encodeURIComponent(q)}`
  }
};

const PILLARS = [
  `AmazonSmile alternatives and zero-cost everyday shopping portals in ${CURRENT_YEAR}`,
  'Monthly household restock math and bulk-buying checklists (Target & Amazon paper goods, laundry, pantry)',
  'Refurbished laptops, headphones, and small kitchen appliances value comparisons (eBay & Best Buy)',
  'Practical home organization, bedding, and small-space furniture value guides (Wayfair & Target)',
  'Everyday skincare, sunscreen, and personal-care value-size comparisons (Sephora & Target)',
  'Durable daily walking shoes, winter outerwear, and wardrobe staples cost-per-wear guides (Nike & Nordstrom)',
  'Energy-saving LED lighting, USB-C chargers, cables, and home hardware guides (AliExpress & Best Buy)',
  'Smart pantry, coffee, electrolyte, and daily supplement unit-price buying guides (Amazon & Target)'
];

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 75);
}

function fixStaleYears(text = '') {
  return String(text)
    .replace(/\b(in|for|of)\s+(2024|2025)\b/gi, `$1 ${CURRENT_YEAR}`)
    .replace(/\((2024|2025)\)/g, `(${CURRENT_YEAR})`)
    .replace(/\b(2024|2025)\s+(Guide|Checklist|Edition|Update|Alternatives|Comparison|Review|Picks)\b/gi, `${CURRENT_YEAR} $2`);
}

function protectDirectAffiliateLinks(html = '') {
  return String(html).replace(/<a\b([^>]*?)href=(["'])(.*?)\2([^>]*)>/gi, (full, before, quote, url, after) => {
    if (!DIRECT_MERCHANT_REGEX.test(url.trim())) return full;
    let attrs = `${before}href=${quote}${url}${quote}${after}`;

    if (/class=(["'])(.*?)\1/i.test(attrs)) {
      attrs = attrs.replace(/class=(["'])(.*?)\1/i, (m, q, cls) => {
        if (/\bnoskim\b/i.test(cls)) return m;
        return `class=${q}${cls.trim()} noskim${q}`;
      });
    } else {
      attrs = ` class="noskim"` + attrs;
    }

    if (!/data-skimlinks-ignore=/i.test(attrs)) {
      attrs += ` data-skimlinks-ignore="true"`;
    }

    if (/rel=(["'])(.*?)\1/i.test(attrs)) {
      attrs = attrs.replace(/rel=(["'])(.*?)\1/i, (m, q, relVal) => {
        if (/\bnoskim\b/i.test(relVal)) return m;
        return `rel=${q}${relVal.trim()} noskim${q}`;
      });
    } else {
      attrs += ` rel="noopener sponsored noskim"`;
    }

    return `<a${attrs}>`;
  });
}

function writePage(relDir, html) {
  const dir = path.join(ROOT_DIR, relDir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

function renderInstitutionalShell({ title, description, canonical, eyebrow, heading, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} — PLETHORA (#theworldhasplenty)</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${canonical}">
  <link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect width=%22100%22 height=%22100%22 rx=%2222%22 fill=%22%23c106d5%22/><text x=%2250%25%22 y=%2255%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%23ffffff%22 font-family=%22sans-serif%22 font-weight=%22900%22 font-size=%2252%22>P</text></svg>">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:wght@500;600&display=swap" rel="stylesheet">
  <style>
    :root { --bg:#FFFFFF; --subtle:#FAF8FB; --tint:#FDF4FF; --pink:#c106d5; --pink-line:#f0ccf5; --ink:#111827; --body:#374151; --muted:#6b7280; --line:#e5e7eb; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { background:var(--bg); color:var(--ink); font-family:'Inter',-apple-system,sans-serif; line-height:1.72; -webkit-font-smoothing:antialiased; }
    .serif { font-family:'Newsreader',Georgia,serif; }
    .wrap { max-width:760px; margin:0 auto; padding:36px 20px 84px; }
    .nav { display:flex; justify-content:space-between; align-items:center; padding-bottom:18px; border-bottom:1px solid var(--line); margin-bottom:44px; gap:14px; flex-wrap:wrap; }
    .brand { text-decoration:none; font-weight:700; letter-spacing:0.18em; color:var(--pink); font-size:16px; }
    .nav-links { display:flex; gap:18px; flex-wrap:wrap; }
    .nav-links a { text-decoration:none; font-size:13.5px; font-weight:500; color:var(--muted); }
    .nav-links a:hover, .nav-links a.active { color:var(--pink); font-weight:600; }
    .eyebrow { display:inline-block; color:var(--pink); font-size:11.5px; font-weight:600; letter-spacing:0.13em; text-transform:uppercase; margin-bottom:12px; }
    h1 { font-size:clamp(30px,5vw,44px); line-height:1.18; font-weight:500; color:var(--pink); margin-bottom:20px; }
    h2 { font-family:'Newsreader',Georgia,serif; font-size:25px; font-weight:500; color:var(--ink); margin:38px 0 12px; line-height:1.28; }
    h3 { font-size:16.5px; font-weight:600; color:var(--ink); margin:24px 0 8px; }
    p { margin-bottom:16px; color:var(--body); font-size:15.5px; }
    ul { margin:0 0 18px 20px; color:var(--body); font-size:15.5px; }
    li { margin-bottom:9px; }
    a { color:var(--pink); text-decoration:underline; text-underline-offset:3px; }
    .callout { background:var(--tint); border:1px solid var(--pink-line); border-radius:12px; padding:22px 24px; margin:26px 0; }
    .btn { display:inline-block; padding:12px 22px; background:var(--pink); color:#fff !important; text-decoration:none !important; border-radius:9px; font-weight:600; font-size:14px; margin-top:8px; }
    footer { margin-top:60px; padding-top:22px; border-top:1px solid var(--line); display:flex; justify-content:space-between; flex-wrap:wrap; gap:14px; font-size:12.5px; color:var(--muted); }
    footer a { color:var(--muted); text-decoration:none; }
    footer a:hover { color:var(--pink); }
  </style>
</head>
<body>
  <div class="wrap">
    <nav class="nav">
      <a href="/" class="brand">PLETHORA</a>
      <div class="nav-links">
        <a href="/">Overview</a>
        <a href="/about/">About</a>
        <a href="/articles/">Journal</a>
        <a href="/disclosure/">Disclosure</a>
      </div>
    </nav>
    <span class="eyebrow">${escapeHtml(eyebrow)}</span>
    <h1 class="serif">${escapeHtml(heading)}</h1>
    ${bodyHtml}
    <footer>
      <span>&copy; ${CURRENT_YEAR} PLETHORA (#theworldhasplenty) &middot; <a href="mailto:${CONTACT_EMAIL}" style="color:var(--pink);">${CONTACT_EMAIL}</a></span>
      <span style="display:flex;gap:16px;flex-wrap:wrap;">
        <a href="/about/">About</a>
        <a href="/articles/">Journal</a>
        <a href="/disclosure/">Disclosure</a>
        <a href="/privacy/">Privacy</a>
        <a href="/terms/">Terms</a>
      </span>
    </footer>
  </div>
  ${AGGREGATOR_SCRIPT}
</body>
</html>`;
}

function ensureInstitutionalPages() {
  writePage('about', renderInstitutionalShell({
    title: 'About PLETHORA — Background, Premise & Structure',
    description: 'Who we are, why PLETHORA operates under #theworldhasplenty, how ZERO and direct support fund relief, and why we are structured as a Canadian for-profit social enterprise.',
    canonical: `${SITE_URL}/about/`,
    eyebrow: 'About PLETHORA // #theworldhasplenty',
    heading: 'Scarcity is rarely a lack of resources. It is almost always a bottleneck in how they move.',
    bodyHtml: `
      <p><strong>PLETHORA</strong> (#theworldhasplenty) is a Canadian for-profit social enterprise founded on a quiet, practical premise: the world already produces more than enough value to keep ordinary people steady, yet existing charitable systems are often slow, invasive, and built around spectacle.</p>
      <p>Rather than asking people to perform their suffering for help—or demanding constant out-of-pocket sacrifices from everyday supporters—PLETHORA builds simple mechanisms that redirect existing commercial flows and private backing directly into human breathing room.</p>

      <h2>How Relief Moves: Two Direct Channels</h2>
      <p>PLETHORA deploys resources across two distinct pathways so help reaches people regardless of their documentation, banking status, or paperwork:</p>
      <ul>
        <li><strong>$250 Monthly Household Micro-Grants:</strong> Periodic, unconditional $250 allocations distributed through randomized selection to individuals and households navigating a tight month. Applicants enter once with basic contact details—never bank statements, medical records, or personal essays proving hardship.</li>
        <li><strong>Direct In-Person Cash Outreach:</strong> A discretionary percentage of funds is drawn and handed out directly in cash, in person, to unhoused individuals and people in immediate need. Many people living on the street carry no government ID, hold no bank account, and go only by a first name or nickname—so PLETHORA prioritizes immediate human relief over administrative tracking.</li>
      </ul>

      <h2>How PLETHORA Is Funded</h2>
      <ul>
        <li><strong>Initiative 01 — ZERO (Opt-In Retail Routing):</strong> ZERO is PLETHORA's shopping doorway, not the company itself. When a shopper intentionally starts a regular retail purchase through ZERO on <a href="/">theworldhasplenty.org</a>, their price stays identical and the retailer's standard referral commission is routed into PLETHORA's relief pool.</li>
        <li><strong>Direct Supporter Contributions:</strong> Individuals who wish to accelerate relief directly can contribute monthly or one-time amounts through our contribution portal.</li>
        <li><strong>Private Commercial Partners &amp; Future Initiatives:</strong> PLETHORA is designed as a multi-initiative house under the <em>#theworldhasplenty</em> mandate, allowing future zero-cost utilities and commercial partnerships to feed the same relief pool.</li>
      </ul>

      <h2>Why a For-Profit Social Enterprise Instead of a Registered Charity?</h2>
      <p>In Canada, CRA-registered charities are bound to narrow statutory categories, heavy compliance overhead, and rules that generally prevent sending direct cash relief to undocumented individuals or private households without routing funds through third-party organizations.</p>
      <p>Operating PLETHORA as a private, Canadian for-profit social enterprise preserves complete operational sovereignty and speed: decisions are governed by immediate human utility rather than external bureaucracy.</p>
      <div class="callout">
        <strong>Important Notice:</strong> Because PLETHORA is a private Canadian social enterprise rather than a CRA-registered charity or US 501(c)(3) organization, direct monetary contributions are not tax-deductible and do not generate charitable tax receipts.
      </div>

      <h2>Our Operational Standards</h2>
      <ul>
        <li><strong>Explicit Opt-In Only:</strong> ZERO never silently injects affiliate tags, overrides creator links, scrapes coupon codes, or monitors browser history.</li>
        <li><strong>Dignity Without Deference:</strong> Relief is given quietly, without public donor walls, recipient photos, or gratitude obligations.</li>
      </ul>
      <p><a href="/" class="btn">Explore PLETHORA &amp; ZERO &rarr;</a></p>
      <p style="margin-top:20px;">Media, partnership, or general inquiries: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
    `
  }));

  writePage('disclosure', renderInstitutionalShell({
    title: 'Affiliate & Commission Disclosure',
    description: 'How PLETHORA earns standard retail referral commissions through ZERO and the PLETHORA Journal at zero extra cost to shoppers.',
    canonical: `${SITE_URL}/disclosure/`,
    eyebrow: 'Commercial Transparency',
    heading: 'Affiliate & Commission Disclosure',
    bodyHtml: `
      <p><strong>Effective Date:</strong> December ${CURRENT_YEAR}</p>
      <p>In accordance with the Competition Bureau of Canada and US Federal Trade Commission (FTC) endorsement guidelines, PLETHORA discloses that outbound retail links on <a href="/">theworldhasplenty.org</a>—including inside the <strong>ZERO</strong> shopping launcher and <strong>The PLETHORA Journal</strong>—include commercial affiliate links.</p>

      <h2>How Retail Commissions Work</h2>
      <p>When you start a shopping session through ZERO or click an editorial link to a participating merchant—including Amazon, eBay, AliExpress, Target, Walmart, Wayfair, Best Buy, Sephora, Nike, Nordstrom, Macy's, Dell, and other retailers accessed directly or via partner affiliate networks—PLETHORA may earn a standard retail referral commission on qualifying purchases.</p>
      <ul>
        <li><strong>Identical Retail Pricing:</strong> Using a ZERO link never increases the price you pay or removes store promotions.</li>
        <li><strong>Amazon Associates Statement:</strong> As an Amazon Associate, PLETHORA earns from qualifying purchases.</li>
        <li><strong>Editorial Independence:</strong> Guides in The PLETHORA Journal evaluate products on unit economics, durability, and practical household utility. Retailers cannot pay to alter our coverage.</li>
        <li><strong>No Personal Cashback:</strong> Shoppers receive no personal rebate or points; net settled commissions fund PLETHORA's operations, $250 monthly household micro-grants, and direct in-person relief outreach.</li>
      </ul>
      <p>For merchant or compliance inquiries, contact <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
    `
  }));

  writePage('privacy', renderInstitutionalShell({
    title: 'Privacy Policy',
    description: 'How PLETHORA handles email signups, relief pool entries, and outbound shopping sessions.',
    canonical: `${SITE_URL}/privacy/`,
    eyebrow: 'Data Stewardship',
    heading: 'Privacy Policy',
    bodyHtml: `
      <p><strong>Last Updated:</strong> December ${CURRENT_YEAR}</p>
      <p>PLETHORA ("we", "our") collects only the minimum information required to send our monthly dispatch, manage the household micro-grant draw pool, and route optional shopping sessions through ZERO.</p>

      <h2>1. Information You Voluntarily Provide</h2>
      <ul>
        <li><strong>Monthly Dispatch Email:</strong> Used solely to send periodic relief updates and selected articles from The PLETHORA Journal. You may unsubscribe at any time.</li>
        <li><strong>Relief Pool Entries:</strong> If you submit a relief request, we collect your name, email address, mobile number, and city/country strictly to deduplicate entries and contact selected recipients with claim instructions. We never request banking credentials, government IDs, or proof of hardship on this site.</li>
        <li><strong>Direct Contributions:</strong> Optional monetary contributions are processed directly by Stripe. PLETHORA never sees or stores your full payment card number.</li>
      </ul>

      <h2>2. Outbound Retail Links &amp; Cookies</h2>
      <p>When you intentionally launch a store through ZERO or click a retailer link in The PLETHORA Journal, the destination retailer or affiliate network (such as Amazon, eBay, AliExpress, Sovrn Commerce, or Skimlinks) may set a standard referral cookie or URL parameter solely to attribute the commission to PLETHORA. Those third-party sites operate under their own privacy policies.</p>

      <h2>3. No Sale of Personal Information</h2>
      <p>PLETHORA never sells, rents, or brokers applicant details or subscriber email addresses to data brokers or advertisers.</p>

      <h2>4. Deletion Requests</h2>
      <p>To request removal of your email or relief pool entry at any time, email <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
    `
  }));

  writePage('terms', renderInstitutionalShell({
    title: 'Terms of Use',
    description: 'Terms governing use of PLETHORA, the ZERO shopping tool, The PLETHORA Journal, and the micro-grant pool.',
    canonical: `${SITE_URL}/terms/`,
    eyebrow: 'Site Terms',
    heading: 'Terms of Use',
    bodyHtml: `
      <p><strong>Last Updated:</strong> December ${CURRENT_YEAR}</p>
      <p>By accessing <a href="/">theworldhasplenty.org</a>, you agree to the following terms.</p>

      <h2>1. Nature of Service</h2>
      <p>PLETHORA is an independent Canadian for-profit social enterprise operating household buying guides and the opt-in ZERO shopping redirect mechanism. We are not a retailer and do not sell, ship, warrant, or service any merchandise purchased on third-party stores. All orders, returns, and customer service inquiries are governed solely by the retailer where you complete checkout.</p>

      <h2>2. Relief Pool Participation</h2>
      <p>Submitting an entry to the Quiet Relief Pool places your name in an automated periodic selection pool funded by settled retail commissions, direct contributions, and private commercial partners. Selection is randomized and does not guarantee selection or payout, and duplicate submissions are merged automatically. No purchase or fee is ever required to enter or claim funds.</p>

      <h2>3. Editorial Content</h2>
      <p>Guides, cost-per-use comparisons, and household notes published in The PLETHORA Journal are provided for general informational purposes. Product pricing, availability, and merchant commission eligibility change without notice.</p>

      <h2>4. Governing Law</h2>
      <p>These terms are governed by the laws of the Province of Ontario and the federal laws of Canada applicable therein. Questions may be directed to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
    `
  }));
}

function scrubExistingArticles(articles) {
  let cleanedFiles = 0;
  const updatedFooter = `<footer>
      <p class="disclosure">Affiliate Disclosure: PLETHORA earns standard retail referral commissions from qualifying purchases made through links on this page at $0.00 extra cost to you. Those commissions help fund our household micro-grant pool and direct relief outreach. <a href="/about/">About PLETHORA</a> &middot; <a href="/disclosure/">Disclosure</a> &middot; <a href="/privacy/">Privacy</a> &middot; <a href="/terms/">Terms</a></p>
      <p>&copy; ${CURRENT_YEAR} PLETHORA (#theworldhasplenty). All rights reserved.</p>
    </footer>`;

  for (const meta of articles) {
    meta.title = fixStaleYears(meta.title);
    meta.summary = fixStaleYears(meta.summary);

    const filePath = path.join(ARTICLES_DIR, `${meta.slug}.html`);
    if (!fs.existsSync(filePath)) continue;

    let html = fs.readFileSync(filePath, 'utf8');
    const original = html;

    // 1. Fix broken CSS reset (- { -> * {)
    html = html.replace(/^\s*-\s*\{\s*box-sizing:\s*border-box;/gm, '    * { box-sizing:border-box;');

    // 2. Scrub stale 2024/2025 references while keeping historical 2023 AmazonSmile dates intact
    html = fixStaleYears(html);

    // 3. Upgrade footer
    html = html.replace(/<footer>[\s\S]*?<\/footer>/i, updatedFooter);

    // 4. Protect direct partner links (Amazon, eBay, AliExpress) from Skimlinks rewriting
    html = protectDirectAffiliateLinks(html);

    // 5. Inject Skimlinks script before </body> if not already present anywhere on the page
    if (AGGREGATOR_SCRIPT && !html.includes(SKIMLINKS_ID)) {
      html = html.replace(/<\/body>/i, `  ${AGGREGATOR_SCRIPT}\n</body>`);
    }

    if (html !== original) {
      fs.writeFileSync(filePath, html);
      cleanedFiles++;
    }
  }

  console.log(`🧹 Scrubbed ${cleanedFiles} existing article file(s) for CSS, ${CURRENT_YEAR} dates, noskim protection, and Skimlinks.`);
  return articles;
}

async function callOpenAI(messages, jsonMode = true) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.7,
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return data.choices[0].message.content;
}

async function generateTopicBatch(existingSlugs, count) {
  const recentSlugs = existingSlugs.slice(0, 70).join(', ') || 'none yet';
  const raw = await callOpenAI([
    {
      role: 'system',
      content: `You are an editorial SEO and Generative Engine Optimization (GEO) strategist writing in ${CURRENT_YEAR} for The PLETHORA Journal. Never use outdated years like 2024 or 2025 in titles or keywords. Return strictly valid JSON.`
    },
    {
      role: 'user',
      content: `Today's date is ${TODAY} (Year: ${CURRENT_YEAR}). Generate ${count} distinct, high-intent long-tail buying guide topics for The PLETHORA Journal (published by PLETHORA, #theworldhasplenty, alongside its ZERO opt-in shopping doorway that redirects standard retail commissions to household relief at $0 extra cost).

Draw across these pillars:
${PILLARS.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Strict Rules:
- Today is ${CURRENT_YEAR}. NEVER put "2024" or "2025" in any title, slug, or keyword. If mentioning a year, use ${CURRENT_YEAR} only.
- Spread primary retailers across BOTH direct partners ("amazon", "ebay", "aliexpress") AND major everyday retailers ("target", "wayfair", "bestbuy", "sephora", "nike", "nordstrom") — at least half of this batch must feature a non-Amazon primaryStore ("target", "wayfair", "bestbuy", "sephora", "nike", "nordstrom", or "ebay").
- Also choose a complementary secondaryStore from the same list that differs from primaryStore.
- Do NOT duplicate or closely overlap any of these existing slugs: ${recentSlugs}

Return JSON in this exact format:
{
  "topics": [
    {
      "title": "Specific, natural editorial title (52-68 chars, NO 2024/2025)",
      "slug": "clean-url-slug",
      "category": "Short 2-word category",
      "keyword": "primary long-tail search query",
      "primaryStore": "target | wayfair | bestbuy | sephora | nike | nordstrom | amazon | ebay | aliexpress",
      "secondaryStore": "different retailer key from the same list",
      "searchQuery": "short 2-4 word product search term"
    }
  ]
}`
    }
  ]);

  const parsed = JSON.parse(raw);
  return parsed.topics || [];
}

async function generateArticleContent(topic) {
  const primaryKey = RETAILERS[topic.primaryStore] ? topic.primaryStore : 'target';
  const secondaryKey =
    RETAILERS[topic.secondaryStore] && topic.secondaryStore !== primaryKey
      ? topic.secondaryStore
      : primaryKey === 'amazon' ? 'target' : 'bestbuy';

  const primary = RETAILERS[primaryKey];
  const secondary = RETAILERS[secondaryKey];

  const primaryUrl = primary.buildUrl(topic.searchQuery || topic.keyword);
  const secondaryUrl = secondary.buildUrl(topic.searchQuery || topic.keyword);
  const primaryAttrs = primary.direct
    ? 'class="noskim" data-skimlinks-ignore="true" target="_blank" rel="noopener sponsored noskim"'
    : 'target="_blank" rel="noopener sponsored"';
  const secondaryAttrs = secondary.direct
    ? 'class="noskim" data-skimlinks-ignore="true" target="_blank" rel="noopener sponsored noskim"'
    : 'target="_blank" rel="noopener sponsored"';

  const raw = await callOpenAI([
    {
      role: 'system',
      content: `You are a grounded consumer-economics editor for The PLETHORA Journal in ${CURRENT_YEAR}. Write practical, concrete buying guides using specific unit-price math, durability criteria, and clear direct answers optimized for Google AI Overviews and Perplexity. NEVER use outdated years (2024 or 2025) as current, NEVER reference other charitable shopping tools or companies, and NEVER use AI clichés like "In today's fast-paced world", "delve", "game-changer", or "elevate". Return strictly valid JSON.`
    },
    {
      role: 'user',
      content: `Today is ${TODAY} (${CURRENT_YEAR}). Write a 1,000-1,250 word practical buying guide for:
Title: ${topic.title}
Primary Search Query: ${topic.keyword}
Category: ${topic.category}
Primary Retailer: ${primary.label} — embed naturally 2 times using exact tag: <a href="${primaryUrl}" ${primaryAttrs}>...</a>
Secondary Comparison Retailer: ${secondary.label} — embed naturally 1 time for real comparison using exact tag: <a href="${secondaryUrl}" ${secondaryAttrs}>...</a>
Internal Links: embed naturally 1 time pointing to <a href="/">PLETHORA's ZERO shopping tool</a> and 1 time to <a href="/about/">how PLETHORA deploys relief</a>.

Requirements:
1. "metaDescription": 140-158 character search snippet (no 2024/2025).
2. "summary": 1-2 sentence clean card summary for The PLETHORA Journal index.
3. "directAnswer": Crisp 2-3 sentence direct answer at the top answering the core query cleanly for GEO citations.
4. "bodyHtml": Clean semantic HTML using <h2>, <h3>, <p>, <ul>/<li>, and one <div class="table-wrap"><table>...</table></div> comparing concrete buying specs, unit prices, or store trade-offs between ${primary.label} and ${secondary.label}. Include one calm, matter-of-fact section explaining how starting that normal session through PLETHORA's ZERO mechanism routes built-in retail referral commissions toward household micro-grants and direct relief at $0 extra cost.
5. "faqs": Array of 4 concise, realistic Q&A objects ({"q": "...", "a": "..."}).

Return JSON:
{
  "metaDescription": "...",
  "summary": "...",
  "directAnswer": "...",
  "bodyHtml": "<h2>...</h2>...",
  "faqs": [{"q": "...", "a": "..."}]
}`
    }
  ]);

  const parsed = JSON.parse(raw);
  return {
    ...parsed,
    metaDescription: fixStaleYears(parsed.metaDescription),
    summary: fixStaleYears(parsed.summary),
    directAnswer: fixStaleYears(parsed.directAnswer),
    bodyHtml: protectDirectAffiliateLinks(fixStaleYears(parsed.bodyHtml)),
    primaryUrl,
    primaryLabel: primary.label,
    primaryDirect: primary.direct,
    secondaryUrl,
    secondaryLabel: secondary.label,
    secondaryDirect: secondary.direct
  };
}

function renderArticleHtml(meta, content, relatedArticles = []) {
  const canonical = `${SITE_URL}/articles/${meta.slug}.html`;
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: meta.title,
    description: content.metaDescription,
    datePublished: meta.date,
    dateModified: meta.date,
    author: { '@type': 'Organization', name: 'PLETHORA', url: SITE_URL },
    publisher: { '@type': 'Organization', name: 'PLETHORA', url: SITE_URL },
    mainEntityOfPage: canonical
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'PLETHORA', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'The PLETHORA Journal', item: `${SITE_URL}/articles/` },
      { '@type': 'ListItem', position: 3, name: meta.title, item: canonical }
    ]
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: (content.faqs || []).map(f => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a }
    }))
  };

  const faqHtml = (content.faqs || [])
    .map(f => `<div class="faq-item"><h3>${escapeHtml(f.q)}</h3><p>${escapeHtml(f.a)}</p></div>`)
    .join('');

  const relatedHtml = relatedArticles.length
    ? `<section class="related-box">
        <h2 class="serif" style="font-size:22px;margin-bottom:14px;">More from The PLETHORA Journal</h2>
        <div class="related-grid">
          ${relatedArticles.map(r => `<a class="related-card" href="/articles/${r.slug}.html"><span>${escapeHtml(r.category)}</span><strong>${escapeHtml(r.title)}</strong></a>`).join('')}
        </div>
      </section>`
    : '';

  const ctaDirectAttrs = content.primaryDirect
    ? 'class="btn noskim" data-skimlinks-ignore="true" rel="noopener sponsored noskim"'
    : 'class="btn" rel="noopener sponsored"';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(meta.title)} — The PLETHORA Journal</title>
  <meta name="description" content="${escapeHtml(content.metaDescription)}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:title" content="${escapeHtml(meta.title)}">
  <meta property="og:description" content="${escapeHtml(content.metaDescription)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${canonical}">
  <link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect width=%22100%22 height=%22100%22 rx=%2222%22 fill=%22%23c106d5%22/><text x=%2250%25%22 y=%2255%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%23ffffff%22 font-family=%22sans-serif%22 font-weight=%22900%22 font-size=%2252%22>P</text></svg>">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:wght@500;600&display=swap" rel="stylesheet">
  <script type="application/ld+json">${JSON.stringify(articleSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>
  <script type="application/ld+json">${JSON.stringify(faqSchema)}</script>
  <style>
    :root { --bg:#FFFFFF; --subtle:#FAF8FB; --pink:#c106d5; --pink-dark:#9604a6; --pink-soft:#FDF4FF; --pink-border:#f0ccf5; --ink:#111827; --body:#374151; --muted:#6b7280; --line:#e5e7eb; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { background:var(--bg); color:var(--ink); font-family:'Inter',-apple-system,sans-serif; line-height:1.72; -webkit-font-smoothing:antialiased; }
    .serif { font-family:'Newsreader',Georgia,serif; }
    .wrap { max-width:760px; margin:0 auto; padding:36px 20px 84px; }
    .nav { display:flex; justify-content:space-between; align-items:center; padding-bottom:18px; border-bottom:1px solid var(--line); margin-bottom:34px; gap:12px; flex-wrap:wrap; }
    .nav a { text-decoration:none; font-size:13.5px; font-weight:600; color:var(--pink); }
    .brand { font-weight:700; letter-spacing:0.18em; color:var(--pink) !important; font-size:16px !important; }
    .eyebrow { display:inline-block; color:var(--pink); font-size:11.5px; font-weight:600; letter-spacing:0.11em; text-transform:uppercase; margin-bottom:12px; }
    h1 { font-size:clamp(28px,5vw,42px); line-height:1.18; font-weight:500; color:var(--pink); margin-bottom:12px; }
    .meta { font-size:13px; color:var(--muted); margin-bottom:26px; }
    .tldr { background:var(--subtle); border-left:3px solid var(--pink); border-radius:8px; padding:18px 20px; margin-bottom:30px; font-size:15.5px; color:var(--body); }
    .tldr strong { display:block; font-size:11px; text-transform:uppercase; letter-spacing:0.1em; margin-bottom:6px; color:var(--pink); }
    article h2 { font-family:'Newsreader',Georgia,serif; font-size:26px; font-weight:500; margin:34px 0 12px; color:var(--ink); line-height:1.25; }
    article h3 { font-size:17.5px; margin:24px 0 8px; color:var(--ink); }
    article p { margin-bottom:16px; color:var(--body); font-size:16px; }
    article ul, article ol { margin:0 0 18px 22px; color:var(--body); font-size:15.5px; }
    article li { margin-bottom:8px; }
    article a { color:var(--pink); font-weight:600; text-decoration:underline; text-underline-offset:3px; }
    .table-wrap { overflow-x:auto; margin:24px 0; }
    table { width:100%; border-collapse:collapse; background:#fff; border:1px solid var(--line); font-size:14px; }
    th, td { padding:12px 14px; text-align:left; border-bottom:1px solid var(--line); }
    th { background:var(--subtle); font-weight:600; color:var(--ink); }
    .faq-box { margin-top:40px; padding-top:28px; border-top:1px solid var(--line); }
    .faq-item { margin-bottom:20px; }
    .faq-item h3 { font-size:16px; margin-bottom:6px; color:var(--ink); }
    .faq-item p { font-size:14.5px; color:var(--body); }
    .related-box { margin-top:36px; padding-top:28px; border-top:1px solid var(--line); }
    .related-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; }
    .related-card { display:block; padding:14px 16px; border:1px solid var(--line); border-radius:10px; text-decoration:none; background:var(--subtle); }
    .related-card:hover { border-color:var(--pink); background:#fff; }
    .related-card span { display:block; font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.08em; color:var(--pink); margin-bottom:4px; }
    .related-card strong { font-size:14px; color:var(--ink); line-height:1.35; display:block; }
    .cta-box { margin-top:40px; padding:26px; background:var(--pink-soft); border:1px solid var(--pink-border); border-radius:12px; text-align:center; }
    .cta-box h3 { font-size:22px; color:var(--pink); margin-bottom:8px; font-weight:500; }
    .cta-box p { font-size:14.5px; color:var(--body); margin-bottom:18px; }
    .btn { display:inline-block; padding:12px 20px; background:var(--pink); color:#fff !important; text-decoration:none !important; border-radius:9px; font-weight:600; font-size:14px; margin:4px; }
    .btn:hover { background:var(--pink-dark); }
    .btn.outline { background:#fff; color:var(--pink) !important; border:1px solid var(--pink); }
    footer { margin-top:52px; padding-top:20px; border-top:1px solid var(--line); font-size:12.5px; color:var(--muted); }
    footer a { color:var(--pink); text-decoration:none; }
    .disclosure { margin-bottom:10px; font-size:12px; color:var(--muted); }
  </style>
</head>
<body>
  <div class="wrap">
    <nav class="nav">
      <a href="/" class="brand">PLETHORA</a>
      <div>
        <a href="/about/" style="margin-right:16px;color:var(--muted);">About</a>
        <a href="/articles/" style="margin-right:16px;color:var(--muted);">Journal</a>
        <a href="/">Overview &rarr;</a>
      </div>
    </nav>

    <span class="eyebrow">${escapeHtml(meta.category)}</span>
    <h1 class="serif">${escapeHtml(meta.title)}</h1>
    <div class="meta">Published ${escapeHtml(meta.date)} &middot; The PLETHORA Journal (#theworldhasplenty)</div>

    <div class="tldr">
      <strong>Quick Answer</strong>
      ${escapeHtml(content.directAnswer)}
    </div>

    <article>
      ${content.bodyHtml}
    </article>

    <section class="faq-box">
      <h2 class="serif" style="font-size:25px;font-weight:500;margin-bottom:18px;">Frequently Asked Questions</h2>
      ${faqHtml}
    </section>

    ${relatedHtml}

    <div class="cta-box">
      <h3 class="serif">About to order? Open your store through ZERO.</h3>
      <p>ZERO is PLETHORA's opt-in shopping doorway. Start your normal ${escapeHtml(content.primaryLabel)} session below—your price stays identical, and built-in retail referral commissions fund PLETHORA's relief initiatives.</p>
      <a href="${content.primaryUrl}" target="_blank" ${ctaDirectAttrs}>Shop ${escapeHtml(content.primaryLabel)} via ZERO &rarr;</a>
      <a href="/" class="btn outline">Explore PLETHORA</a>
    </div>

    <footer>
      <p class="disclosure">Affiliate Disclosure: PLETHORA earns standard retail referral commissions from qualifying purchases made through links on this page at $0.00 extra cost to you. Those commissions help fund our household micro-grant pool and direct relief outreach. <a href="/about/">About PLETHORA</a> &middot; <a href="/disclosure/">Disclosure</a> &middot; <a href="/privacy/">Privacy</a> &middot; <a href="/terms/">Terms</a></p>
      <p>&copy; ${CURRENT_YEAR} PLETHORA (#theworldhasplenty). All rights reserved.</p>
    </footer>
  </div>
  ${AGGREGATOR_SCRIPT}
</body>
</html>`;
}

function renderArchiveHtml(articles) {
  const cards = articles
    .map(
      a => `
      <article class="card">
        <div>
          <div class="meta">${escapeHtml(a.category)} &middot; ${escapeHtml(a.date)}</div>
          <h2><a href="/articles/${a.slug}.html">${escapeHtml(a.title)}</a></h2>
          <p>${escapeHtml(a.summary)}</p>
        </div>
        <a class="read" href="/articles/${a.slug}.html">Read full guide &rarr;</a>
      </article>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>The PLETHORA Journal — Guides &amp; Notes (#theworldhasplenty)</title>
  <meta name="description" content="Practical buying guides, household restock math, and initiative notes published by PLETHORA (#theworldhasplenty).">
  <link rel="canonical" href="${SITE_URL}/articles/">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Newsreader:wght@500;600&display=swap" rel="stylesheet">
  <style>
    * { box-sizing:border-box; margin:0; padding:0; }
    body { background:#FFFFFF; color:#111827; font-family:'Inter',sans-serif; padding:36px 20px 84px; line-height:1.6; }
    .wrap { max-width:960px; margin:0 auto; }
    .top { display:flex; justify-content:space-between; align-items:center; padding-bottom:18px; border-bottom:1px solid #e5e7eb; margin-bottom:36px; flex-wrap:wrap; gap:12px; }
    .top a { text-decoration:none; font-weight:600; color:#c106d5; font-size:13.5px; }
    h1 { font-family:'Newsreader',Georgia,serif; font-size:38px; font-weight:500; color:#c106d5; margin:0 0 10px; }
    .sub { color:#4b5563; margin:0 0 32px; font-size:15.5px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:18px; }
    .card { background:#FAF8FB; border:1px solid #e5e7eb; border-radius:12px; padding:22px; display:flex; flex-direction:column; justify-content:space-between; }
    .card:hover { border-color:#c106d5; background:#FFFFFF; }
    .meta { font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.08em; color:#c106d5; margin-bottom:8px; }
    .card h2 { font-size:18px; line-height:1.32; margin:0 0 10px; font-weight:600; }
    .card h2 a { color:#111827; text-decoration:none; }
    .card p { font-size:14px; color:#4b5563; margin:0 0 14px; line-height:1.55; }
    .read { font-size:13.5px; font-weight:600; color:#c106d5; text-decoration:none; }
    footer { margin-top:56px; padding-top:20px; border-top:1px solid #e5e7eb; display:flex; justify-content:space-between; flex-wrap:wrap; gap:12px; font-size:12.5px; color:#6b7280; }
    footer a { color:#6b7280; text-decoration:none; }
    footer a:hover { color:#c106d5; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <a href="/" style="letter-spacing:0.18em;font-size:16px;">PLETHORA</a>
      <div style="display:flex;gap:18px;">
        <a href="/about/" style="color:#6b7280;">About</a>
        <a href="/">&larr; Back to PLETHORA</a>
      </div>
    </div>
    <h1>The PLETHORA Journal</h1>
    <p class="sub">${articles.length} practical household buying guides, cost-per-use comparisons, and initiative notes.</p>
    <div class="grid">${cards}</div>
    <footer>
      <span>&copy; ${CURRENT_YEAR} PLETHORA (#theworldhasplenty) &middot; <a href="mailto:${CONTACT_EMAIL}" style="color:#c106d5;">${CONTACT_EMAIL}</a></span>
      <span style="display:flex;gap:16px;flex-wrap:wrap;">
        <a href="/about/">About</a>
        <a href="/disclosure/">Disclosure</a>
        <a href="/privacy/">Privacy</a>
        <a href="/terms/">Terms</a>
      </span>
    </footer>
  </div>
  ${AGGREGATOR_SCRIPT}
</body>
</html>`;
}

function buildSitemapAndRobots(articles) {
  const staticPages = [
    { path: '/', priority: '1.0', freq: 'daily' },
    { path: '/about/', priority: '0.9', freq: 'monthly' },
    { path: '/articles/', priority: '0.9', freq: 'daily' },
    { path: '/disclosure/', priority: '0.6', freq: 'yearly' },
    { path: '/privacy/', priority: '0.5', freq: 'yearly' },
    { path: '/terms/', priority: '0.5', freq: 'yearly' }
  ];

  const urls = [
    ...staticPages.map(
      p => `  <url><loc>${SITE_URL}${p.path}</loc><lastmod>${TODAY}</lastmod><changefreq>${p.freq}</changefreq><priority>${p.priority}</priority></url>`
    ),
    ...articles.map(
      a => `  <url><loc>${SITE_URL}/articles/${a.slug}.html</loc><lastmod>${a.date}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>`
    )
  ];

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  fs.writeFileSync(path.join(ROOT_DIR, 'sitemap.xml'), sitemap);

  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  fs.writeFileSync(path.join(ROOT_DIR, 'robots.txt'), robots);

  fs.writeFileSync(path.join(ROOT_DIR, `${INDEXNOW_KEY}.txt`), INDEXNOW_KEY);
}

async function pingIndexNow(newUrls) {
  const urlList = [
    `${SITE_URL}/`,
    `${SITE_URL}/about/`,
    `${SITE_URL}/articles/`,
    `${SITE_URL}/disclosure/`,
    ...newUrls
  ];
  try {
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host: 'theworldhasplenty.org',
        key: INDEXNOW_KEY,
        keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
        urlList
      })
    });
    console.log(`📡 IndexNow ping status: ${res.status}`);
  } catch (err) {
    console.warn('⚠️ IndexNow ping skipped:', err.message);
  }
}

async function run() {
  if (!fs.existsSync(ARTICLES_DIR)) fs.mkdirSync(ARTICLES_DIR, { recursive: true });

  ensureInstitutionalPages();
  console.log('✓ Published /about/, /disclosure/, /privacy/, and /terms/ with Skimlinks.');

  let articles = [];
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      articles = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch {
      articles = [];
    }
  }

  articles = scrubExistingArticles(articles);

  const existingSlugs = new Set(articles.map(a => a.slug));

  console.log(`🚀 Generating ${ARTICLES_PER_RUN} new ${CURRENT_YEAR} SEO/GEO articles...`);
  const topics = await generateTopicBatch([...existingSlugs], ARTICLES_PER_RUN);
  const newlyPublishedUrls = [];

  for (const rawTopic of topics) {
    const cleanTitle = fixStaleYears(rawTopic.title);
    let slug = slugify(rawTopic.slug || cleanTitle);
    if (!slug || existingSlugs.has(slug)) {
      slug = `${slug || 'guide'}-${Date.now().toString().slice(-4)}`;
    }

    const meta = {
      slug,
      title: cleanTitle,
      category: rawTopic.category || 'Smart Shopping',
      keyword: fixStaleYears(rawTopic.keyword || cleanTitle),
      primaryStore: rawTopic.primaryStore || 'target',
      secondaryStore: rawTopic.secondaryStore || 'amazon',
      searchQuery: rawTopic.searchQuery || rawTopic.keyword,
      date: TODAY
    };

    console.log(`✍️  Writing: ${meta.title} (${meta.primaryStore} + ${meta.secondaryStore})`);
    const content = await generateArticleContent(meta);
    meta.summary = content.summary || content.metaDescription;

    const related = articles.slice(0, 3);
    const html = renderArticleHtml(meta, content, related);
    fs.writeFileSync(path.join(ARTICLES_DIR, `${slug}.html`), html);

    existingSlugs.add(slug);
    articles.unshift(meta);
    newlyPublishedUrls.push(`${SITE_URL}/articles/${slug}.html`);
    console.log(`✓ Saved: /articles/${slug}.html`);
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(articles, null, 2));
  fs.writeFileSync(path.join(ARTICLES_DIR, 'index.html'), renderArchiveHtml(articles));
  buildSitemapAndRobots(articles);

  console.log(`🗺️  Updated sitemap.xml (${articles.length} articles + institutional pages).`);
  await pingIndexNow(newlyPublishedUrls);
  console.log('✨ Daily engine run complete.');
}

run().catch(err => {
  console.error('❌ Engine failed:', err);
  process.exit(1);
});
