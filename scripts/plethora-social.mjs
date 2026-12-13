/**
 * PLETHORA (#theworldhasplenty) — Daily & Batch Minimalist Graphic + Caption Generator
 * Renders 1080x1350 pure-white / deep-pink JPEG graphics with PLETHORA anchored at the bottom,
 * generates unique quiet captions, updates /social/ archive, writes /social/latest.json for Make.com,
 * and builds /social/metricool.csv for 1-click bulk scheduling.
 */

import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';

const SITE_URL = 'https://theworldhasplenty.org';
const ROOT_DIR = process.cwd();
const SOCIAL_DIR = path.join(ROOT_DIR, 'social');
const POSTS_DIR = path.join(SOCIAL_DIR, 'posts');
const MANIFEST_PATH = path.join(SOCIAL_DIR, 'posts.json');
const LATEST_JSON_PATH = path.join(SOCIAL_DIR, 'latest.json');
const LATEST_TXT_PATH = path.join(SOCIAL_DIR, 'latest-caption.txt');
const CSV_PATH = path.join(SOCIAL_DIR, 'metricool.csv');
const FONT_CACHE_DIR = path.join(ROOT_DIR, '.cache', 'fonts');

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const BATCH_COUNT = Math.min(60, Math.max(1, parseInt(process.env.POST_COUNT || '1', 10) || 1));

const PILLARS = [
  'Abundance and distribution: The world already has plenty. Sometimes resources just need help moving around.',
  'Effortless generosity (ZERO): Support works best when it is woven quietly into everyday shopping without changing how people live.',
  'Dignity without proof: People navigating a tight month deserve breathing room without having to perform their hardship.',
  'Quiet relief: Small, unconditional acts of support—whether a $250 household micro-grant or cash handed directly in person—carry real weight.',
  'Intentional living: Simplicity, restraint, and practical stewardship in everyday household choices.'
];

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeCsv(val = '') {
  const s = String(val).replace(/"/g, '""');
  return `"${s}"`;
}

function stripExclamations(str = '') {
  return String(str).replace(/!+/g, '.').replace(/\.\.+/g, '.').trim();
}

function slugify(str = '') {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function wrapLines(text = '', maxChars = 28) {
  const paragraphs = String(text).trim().split(/\n+/);
  const allLines = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current + ' ' + word).length <= maxChars) {
        current += ' ' + word;
      } else {
        allLines.push(current);
        current = word;
      }
    }
    if (current) allLines.push(current);
  }
  return allLines;
}

async function ensureFonts() {
  if (!fs.existsSync(FONT_CACHE_DIR)) fs.mkdirSync(FONT_CACHE_DIR, { recursive: true });
  const fonts = [
    {
      name: 'Newsreader-Medium.ttf',
      url: 'https://cdn.jsdelivr.net/fontsource/fonts/newsreader@latest/latin-500-normal.ttf'
    },
    {
      name: 'Inter-Regular.ttf',
      url: 'https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-400-normal.ttf'
    },
    {
      name: 'Inter-SemiBold.ttf',
      url: 'https://cdn.jsdelivr.net/fontsource/fonts/inter@latest/latin-600-normal.ttf'
    }
  ];

  const loadedPaths = [];
  for (const f of fonts) {
    const dest = path.join(FONT_CACHE_DIR, f.name);
    if (!fs.existsSync(dest)) {
      try {
        const res = await fetch(f.url);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(dest, buf);
        }
      } catch (err) {
        console.warn(`⚠️ Font fetch skipped (${f.name}):`, err.message);
      }
    }
    if (fs.existsSync(dest)) loadedPaths.push(dest);
  }
  return loadedPaths;
}

async function generatePostCopy(recentQuotes = [], pillarIndex = 0) {
  if (!OPENAI_API_KEY) {
    throw new Error('Missing OPENAI_API_KEY environment variable.');
  }

  const pillar = PILLARS[pillarIndex % PILLARS.length];
  const avoidList = recentQuotes.slice(0, 50).join(' | ') || 'none yet';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.85,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `You write for PLETHORA (#theworldhasplenty), a minimalist Canadian social enterprise.
Strict Brand Voice Rules:
- Tone: Calm, minimalist, dignified, unsentimental, intentional. Zero urgency, zero hype, zero emotional appeals.
- Language: Short, sharp sentences. Quiet phrasing. No marketing clichés, no calls to action on the graphic, and NEVER use exclamation marks (!).
- Identity: PLETHORA represents quiet generosity. ZERO represents effortless support (an opt-in shopping doorway where standard retail commissions fund $250 household micro-grants and direct street outreach at $0.00 added cost).
- Never mention other companies, charities, or influencers.
Return strictly valid JSON.`
        },
        {
          role: 'user',
          content: `Write one original graphic quote/statement and a matching unique Instagram caption around this theme:
"${pillar}"

Do NOT repeat or closely paraphrase any of these recent lines: ${avoidList}

Requirements:
1. "quote": 1 to 3 short, quiet sentences (12 to 30 words total). Centered on a pure white graphic with only PLETHORA at the bottom—must stand alone cleanly without hashtags, URLs, or calls to action. Zero exclamation marks.
2. "subline": Optional 1-sentence concrete reflection (0 to 15 words) or empty string "". Avoid soft clichés like "gentle reminder". Zero exclamation marks.
3. "caption": A unique, calm 2-to-3 sentence Instagram caption expanding thoughtfully on the quote (keep under 280 characters before hashtags for strong feed readability), mentioning theworldhasplenty.org quietly, followed by a blank line and 3-4 minimal hashtags (#theworldhasplenty #plethora #quietgenerosity). Zero exclamation marks.

Return JSON:
{
  "quote": "...",
  "subline": "...",
  "caption": "..."
}`
        }
      ]
    })
  });

  if (!res.ok) {
    throw new Error(`OpenAI API error (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  const parsed = JSON.parse(data.choices[0].message.content);
  return {
    quote: stripExclamations(parsed.quote),
    subline: stripExclamations(parsed.subline || ''),
    caption: stripExclamations(parsed.caption)
  };
}

function buildMinimalistSvg(post) {
  const width = 1080;
  const height = 1350;
  const pink = '#c106d5';

  const quoteLines = wrapLines(post.quote, 27).slice(0, 7);
  const subLines = post.subline ? wrapLines(post.subline, 38).slice(0, 4) : [];

  const quoteSize = quoteLines.length <= 3 ? 58 : 50;
  const quoteLH = quoteLines.length <= 3 ? 78 : 68;
  const subSize = 29;
  const subLH = 44;

  const quoteBlockH = quoteLines.length * quoteLH;
  const subBlockH = subLines.length ? 48 + subLines.length * subLH : 0;
  const totalH = quoteBlockH + subBlockH;

  let y = Math.max(300, Math.round((height - 180 - totalH) / 2) + 40);

  const quoteSvg = quoteLines
    .map((line, i) => {
      const lineY = y + i * quoteLH;
      return `<text x="540" y="${lineY}" text-anchor="middle" fill="${pink}" font-family="Newsreader, Georgia, serif" font-size="${quoteSize}" font-weight="500">${escapeXml(line)}</text>`;
    })
    .join('\n  ');

  y += quoteBlockH;

  let subSvg = '';
  if (subLines.length) {
    y += 18;
    subSvg += `<line x1="495" y1="${y}" x2="585" y2="${y}" stroke="${pink}" stroke-opacity="0.35" stroke-width="1.5" />\n  `;
    y += 46;
    subSvg += subLines
      .map((line, i) => {
        const lineY = y + i * subLH;
        return `<text x="540" y="${lineY}" text-anchor="middle" fill="${pink}" fill-opacity="0.82" font-family="Inter, sans-serif" font-size="${subSize}" font-weight="400">${escapeXml(line)}</text>`;
      })
      .join('\n  ');
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#FFFFFF" />

  ${quoteSvg}
  ${subSvg}

  <text x="540" y="1205" text-anchor="middle" fill="${pink}" font-family="Inter, sans-serif" font-size="23" font-weight="600" letter-spacing="8">PLETHORA</text>
  <text x="540" y="1244" text-anchor="middle" fill="${pink}" fill-opacity="0.62" font-family="Inter, sans-serif" font-size="18" font-weight="400" letter-spacing="2">#theworldhasplenty</text>
</svg>`;
}

function buildBulkCsv(posts, perDay = 3) {
  const slots = ['09:00:00', '14:00:00', '19:00:00'];
  const header = ['Text', 'Date', 'Time', 'Instagram', 'Instagram Post Type', 'Picture Url 1'].join(',');

  // Start scheduling tomorrow so every timestamp is cleanly in the future
  const baseDate = new Date();
  baseDate.setUTCDate(baseDate.getUTCDate() + 1);

  const rows = posts.slice(0, 50).map((p, index) => {
    const dayOffset = Math.floor(index / perDay);
    const slotTime = slots[index % perDay];
    const d = new Date(baseDate);
    d.setUTCDate(baseDate.getUTCDate() + dayOffset);
    const dateStr = d.toISOString().split('T')[0];

    return [
      escapeCsv(p.caption),
      dateStr,
      slotTime,
      'TRUE',
      'POST',
      escapeCsv(p.imageUrl)
    ].join(',');
  });

  fs.writeFileSync(CSV_PATH, '\uFEFF' + [header, ...rows].join('\n'));
}

function renderArchivePage(posts) {
  const cards = posts
    .map(
      (p, idx) => `
      <article class="card">
        <div>
          <img src="${p.imagePath}" alt="${escapeHtml(p.quote)}" loading="lazy">
          <div class="meta">${escapeHtml(p.date)} &middot; #${posts.length - idx}</div>
          <p id="cap-${idx}">${escapeHtml(p.caption)}</p>
        </div>
        <div class="actions">
          <a class="btn" href="${p.imagePath}" download>Download JPG</a>
          <button type="button" class="btn outline" onclick="copyCap(${idx}, this)">Copy Caption</button>
        </div>
      </article>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>PLETHORA Social Queue (#theworldhasplenty)</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #FFFFFF; color: #111827; font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 36px 20px 80px; }
    .wrap { max-width: 980px; margin: 0 auto; }
    .top { display: flex; justify-content: space-between; align-items: center; padding-bottom: 18px; border-bottom: 1px solid #e5e7eb; margin-bottom: 28px; flex-wrap: wrap; gap: 12px; }
    .top a { color: #c106d5; text-decoration: none; font-weight: 600; letter-spacing: 0.16em; }
    h1 { color: #c106d5; font-size: 26px; font-weight: 500; margin-bottom: 8px; }
    .sub { color: #6b7280; font-size: 14px; margin-bottom: 16px; }
    .csv-bar { display: inline-block; margin-bottom: 28px; padding: 10px 16px; background: #FDF4FF; border: 1px solid #f0ccf5; border-radius: 9px; font-size: 13.5px; font-weight: 600; color: #c106d5; text-decoration: none; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 20px; }
    .card { border: 1px solid #f0ccf5; border-radius: 12px; padding: 14px; background: #FFFFFF; display: flex; flex-direction: column; justify-content: space-between; }
    .card img { width: 100%; border-radius: 8px; border: 1px solid #f3e8f5; display: block; margin-bottom: 12px; background: #fff; }
    .meta { font-size: 11px; font-weight: 600; color: #c106d5; letter-spacing: 0.08em; margin-bottom: 6px; }
    .card p { font-size: 13px; color: #374151; line-height: 1.55; white-space: pre-line; margin-bottom: 14px; }
    .actions { display: flex; gap: 8px; }
    .btn { flex: 1; text-align: center; padding: 9px 10px; border-radius: 8px; font-size: 12.5px; font-weight: 600; text-decoration: none; background: #c106d5; color: #FFFFFF; border: 1px solid #c106d5; cursor: pointer; }
    .btn.outline { background: #FFFFFF; color: #c106d5; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <a href="/">PLETHORA</a>
      <a href="/studio/" style="letter-spacing:0;font-size:13.5px;">Open Content Studio &rarr;</a>
    </div>
    <h1>PLETHORA Social Queue</h1>
    <p class="sub">${posts.length} Instagram-ready JPEGs &middot; Live JSON endpoint: <code>/social/latest.json</code></p>
    <a class="csv-bar" href="/social/metricool.csv" download="plethora-schedule.csv">Download Bulk Import CSV (3 Posts/Day) &darr;</a>
    <div class="grid">${cards}</div>
  </div>
  <script>
    function copyCap(idx, btn) {
      const text = document.getElementById('cap-' + idx).innerText;
      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = 'Copy Caption'; }, 1600);
      });
    }
  </script>
</body>
</html>`;
  fs.writeFileSync(path.join(SOCIAL_DIR, 'index.html'), html);
}

async function run() {
  if (!fs.existsSync(POSTS_DIR)) fs.mkdirSync(POSTS_DIR, { recursive: true });

  let posts = [];
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      posts = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch {
      posts = [];
    }
  }

  const fontFiles = await ensureFonts();
  const today = new Date().toISOString().split('T')[0];

  console.log(`🎨 Generating ${BATCH_COUNT} pink-on-white JPEG post(s)...`);

  for (let i = 0; i < BATCH_COUNT; i++) {
    const copy = await generatePostCopy(
      posts.map(p => p.quote || p.headline),
      posts.length + i
    );
    const slug = `${today}-${slugify(copy.quote || 'plethora')}-${Date.now().toString().slice(-4)}-${i + 1}`;
    const fileName = `${slug}.jpg`;
    const filePath = path.join(POSTS_DIR, fileName);

    const svg = buildMinimalistSvg(copy);
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 1080 },
      font: {
        fontFiles,
        loadSystemFonts: true,
        defaultFontFamily: 'Inter'
      }
    });
    const pngBuffer = resvg.render().asPng();
    const jpgBuffer = await sharp(pngBuffer)
      .flatten({ background: '#FFFFFF' })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();

    fs.writeFileSync(filePath, jpgBuffer);

    const record = {
      id: slug,
      date: today,
      createdAt: new Date().toISOString(),
      quote: copy.quote,
      subline: copy.subline,
      caption: copy.caption,
      imagePath: `/social/posts/${fileName}`,
      imageUrl: `${SITE_URL}/social/posts/${fileName}`
    };

    posts.unshift(record);
    console.log(`✓ [${i + 1}/${BATCH_COUNT}] Saved: ${record.imagePath}`);
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(posts, null, 2));
  fs.writeFileSync(LATEST_JSON_PATH, JSON.stringify(posts[0], null, 2));
  fs.writeFileSync(LATEST_TXT_PATH, posts[0].caption);
  buildBulkCsv(posts, 3);
  renderArchivePage(posts);
  console.log(`✨ Done. Total cards in /social/: ${posts.length} (CSV ready at /social/metricool.csv)`);
}

run().catch(err => {
  console.error('❌ Social generator error:', err);
  process.exit(1);
});
