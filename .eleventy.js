const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const sass = require("sass");
const nunjucks = require("nunjucks");
const markdownIt = require("markdown-it");
const markdownItAttrs = require("markdown-it-attrs");
const { execSync } = require("child_process");

// Shared with the browser - see the header of src/assets/ext/js/theme-vars.js.
const themeVars = require("./src/assets/ext/js/theme-vars.js");
const themesById = themeVars.byId(require("./src/_data/themes.json"));

const SASS_INCLUDES = path.join(__dirname, "src", "_sass");
const DEFAULT_THEME = "quirky";

module.exports = function(eleventyConfig) {
  // -------------------------------------------------------------------------
  // Global Data - Build Info
  // -------------------------------------------------------------------------
  let gitTag = "dev";
  try {
    gitTag = execSync("git describe --tags --abbrev=0 --match 'v[0-9]*'",
      { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }).trim();
  } catch (e) {}
  eleventyConfig.addGlobalData("build", {
    version: gitTag,
    date: new Date().toISOString().replace("T", " ").substring(0, 16)
  });

  // -------------------------------------------------------------------------
  // YAML Data Support
  // -------------------------------------------------------------------------
  eleventyConfig.addDataExtension("yml,yaml", contents => yaml.load(contents));

  // -------------------------------------------------------------------------
  // Collections
  //
  // A "note" is one entry in the chronological stream on the home page. Some
  // notes are pages on this site; others are just a title, a date and a link
  // somewhere else (`external` in front matter, `permalink: false` so no empty
  // page is built for them). Both kinds live in src/posts and both appear in
  // the stream, which is what makes the stream a record of what was written
  // rather than a list of what this site happens to host.
  //
  // Notes are tagged with Eleventy's own `tags`. "note" is applied to all of
  // them by src/posts/posts.json and is what marks a file as part of the
  // stream; everything else on a note is a topic. Eleventy concatenates tags
  // down the data cascade rather than replacing them, so a note's front
  // matter lists only its topics and still ends up in the stream.
  // -------------------------------------------------------------------------

  // A note's topics: its tags, less the "note" marker that put it in the
  // stream in the first place. Used everywhere tags are counted or shown, so
  // that marker never leaks into a tag index or onto a page.
  const topicsOf = tags => (tags || []).filter(tag => tag !== "note");

  // Newest first. slice() first: the array getFilteredByTag hands back is
  // Eleventy's, not ours to reorder in place.
  const rankNotes = collectionApi =>
    collectionApi.getFilteredByTag("note")
      .slice()
      .sort((a, b) => b.date - a.date);

  eleventyConfig.addCollection("notes", rankNotes);

  // The stream, grouped into years. Grouping here rather than in the template
  // keeps the year headings out of Nunjucks, where comparing an item against
  // the previous one means indexing back into the collection by hand.
  eleventyConfig.addCollection("notesByYear", collectionApi => {
    const groups = [];
    rankNotes(collectionApi).forEach(note => {
      const year = String(note.date.getUTCFullYear());
      const last = groups[groups.length - 1];
      if (last && last.year === year) last.notes.push(note);
      else groups.push({ year, notes: [note] });
    });
    return groups;
  });

  // Every topic tag in use, with how many notes carry it, A to Z. Derived from
  // the same ranked notes the stream renders, so a tag cannot show up with a
  // count the stream has no notes for.
  //
  // Called allTags, not tags: Eleventy already puts a collection under every
  // tag name in use, and a custom collection called "tags" would sit in that
  // same namespace.
  const tagCounts = collectionApi => {
    const counts = {};
    rankNotes(collectionApi).forEach(note => {
      topicsOf(note.data.tags).forEach(tag => {
        counts[tag] = (counts[tag] || 0) + 1;
      });
    });
    return Object.keys(counts)
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ name, count: counts[name] }));
  };

  eleventyConfig.addCollection("allTags", tagCounts);

  // One entry per tag, each carrying its own notes - what src/tag.njk
  // paginates over to build /tag/<name>/.
  eleventyConfig.addCollection("tagPages", collectionApi => {
    const notes = rankNotes(collectionApi);
    return tagCounts(collectionApi).map(tag => ({
      name: tag.name,
      count: tag.count,
      notes: notes.filter(note => topicsOf(note.data.tags).includes(tag.name))
    }));
  });

  // The stream trimmed to what the client-side search needs, from each note's
  // own front matter so there is a single source of truth.
  eleventyConfig.addCollection("searchIndex", collectionApi =>
    rankNotes(collectionApi).map(note => ({
      title: note.data.title || "",
      description: note.data.description || "",
      url: note.data.external || note.url,
      external: !!note.data.external,
      date: note.date.toISOString().substring(0, 10),
      tags: topicsOf(note.data.tags)
    }))
  );

  // -------------------------------------------------------------------------
  // Markdown Configuration
  // -------------------------------------------------------------------------
  const md = markdownIt({ html: true, breaks: false, linkify: true, typographer: true })
    .use(markdownItAttrs, {
      leftDelimiter: "{:",
      rightDelimiter: "}",
      allowedAttributes: ["id", "class", /^data-.*$/]
    });

  md.renderer.rules.fence = function(tokens, idx) {
    const token = tokens[idx];
    const lang = token.info.trim() || "";
    const code = md.utils.escapeHtml(token.content);
    return `<div class="language-${lang} highlighter-rouge"><div class="highlight"><pre class="highlight"><code>${code}</code></pre></div></div>\n`;
  };

  eleventyConfig.setLibrary("md", md);

  // -------------------------------------------------------------------------
  // SCSS Compilation
  //
  // Entry points in src/css are Nunjucks-templated (brand.scss expands the
  // selected theme), then compiled to CSS in the same pass. Partials under
  // src/_sass are pulled in via @use and must not be treated as templates
  // themselves.
  // -------------------------------------------------------------------------
  eleventyConfig.addTemplateFormats("scss");
  eleventyConfig.ignores.add("src/_sass/**");
  eleventyConfig.addWatchTarget("src/_sass/");

  // These templates render outside Eleventy's own Nunjucks environment, so
  // filters they need are registered here. Autoescaping is off because the
  // output is stylesheet text, not markup.
  const scssEnv = new nunjucks.Environment(null, { autoescape: false });

  // Expand the selected theme into CSS custom property declarations for one
  // mode. `brand` is settings.brand; theme and syntax may name different
  // themes, so each is resolved independently.
  scssEnv.addFilter("brandVars", function(brand, mode) {
    const pick = id => {
      const theme = themesById[id];
      if (!theme) throw new Error(
        `Unknown brand theme "${id}". Add it to src/_data/themes.json or pick one of: ` +
        Object.keys(themesById).slice(0, 5).join(", ") + ", ...");
      return theme;
    };
    brand = brand || {};
    const themeColors = pick(brand.theme || DEFAULT_THEME)[mode];
    const syntaxColors = pick(brand.syntax || DEFAULT_THEME)[mode];

    return themeVars.cssVars(themeColors, syntaxColors, mode)
      .map(([name, value]) => `  --${name}: ${value};`)
      .join("\n");
  });

  // One swatch class per syntax token, generated from the same list that
  // defines the --syntax-* properties so a new token cannot end up with a
  // variable but no class to paint it.
  scssEnv.addGlobal("syntaxSwatchCss", function() {
    return themeVars.SYNTAX_VARS.map(([name]) => {
      const isContainer = name.endsWith("-color");
      const cls = isContainer ? name : `${name}-color`;
      const onColor = isContainer ? `${name.replace(/-color$/, "")}-on-color, #fff`
                                  : `${name}-on-color, #000`;
      return `.${cls} {\n  background-color: var(--${name});\n  color: var(--${onColor});\n}`;
    }).join("\n");
  });

  eleventyConfig.addExtension("scss", {
    outputFileExtension: "css",
    compile: function(inputContent, inputPath) {
      return function(data) {
        // Resolve {{ settings.* }} before handing the result to sass.
        const scss = scssEnv.renderString(inputContent, data);
        const result = sass.compileString(scss, {
          loadPaths: [SASS_INCLUDES, path.dirname(inputPath)],
          style: "expanded",
          sourceMap: true,
          sourceMapIncludeSources: true
        });

        // Eleventy writes a single file per template, so emit the sibling
        // .map ourselves rather than inlining it into the shipped CSS.
        const outputPath = data.page && data.page.outputPath;
        if (!outputPath || !result.sourceMap) return result.css;

        const mapName = path.basename(outputPath) + ".map";
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(path.join(path.dirname(outputPath), mapName),
          JSON.stringify(result.sourceMap));

        return result.css + `\n/*# sourceMappingURL=${mapName} */\n`;
      };
    }
  });

  // -------------------------------------------------------------------------
  // Passthrough Copy
  // -------------------------------------------------------------------------
  eleventyConfig.addPassthroughCopy("src/assets");

  // Root-level, not under /assets: a browser asks for /favicon.ico before it
  // has parsed any markup, and an apple-touch-icon is looked for at the root
  // too. favicon.svg is built from a template rather than copied - see
  // src/favicon.svg.njk.
  eleventyConfig.addPassthroughCopy({
    "src/assets/favicon/favicon.ico": "favicon.ico",
    "src/assets/favicon/apple-touch-icon.png": "apple-touch-icon.png"
  });

  // -------------------------------------------------------------------------
  // Filters
  // -------------------------------------------------------------------------
  eleventyConfig.addFilter("relative_url", function(url) {
    const base = (this.ctx.settings?.baseurl || "").replace(/\/$/, "");
    if (!url) return base || "/";
    if (url.startsWith("http")) return url;
    return base + (url.startsWith("/") ? url : "/" + url);
  });

  // Absolute URL for feeds and the sitemap, where a relative path is no use.
  eleventyConfig.addFilter("absolute_url", function(url) {
    const root = (this.ctx.settings?.url || "").replace(/\/$/, "");
    const base = (this.ctx.settings?.baseurl || "").replace(/\/$/, "");
    if (!url) return root + base + "/";
    if (url.startsWith("http")) return url;
    return root + base + (url.startsWith("/") ? url : "/" + url);
  });

  const MONTHS = ["January", "February", "March", "April", "May", "June",
                  "July", "August", "September", "October", "November", "December"];

  // Single-pass token replacement. Chained .replace() calls corrupt output when
  // an earlier substitution emits a character a later pattern matches - e.g.
  // MMMM -> "December", then /D/g rewrites it to "15ecember".
  const DATE_TOKENS = /YYYY|MMMM|MMM|MM|DD|D/g;

  eleventyConfig.addFilter("date", function(date, format) {
    const d = date === "now" ? new Date() : new Date(date);
    if (!format) return d.toISOString();
    const pad = n => String(n).padStart(2, "0");
    const m = d.getUTCMonth();
    const values = {
      YYYY: d.getUTCFullYear(),
      MMMM: MONTHS[m],
      MMM: MONTHS[m].slice(0, 3),
      MM: pad(m + 1),
      DD: pad(d.getUTCDate()),
      D: d.getUTCDate()
    };
    return format.replace(DATE_TOKENS, token => values[token]);
  });

  eleventyConfig.addFilter("replace", (str, search, replace) => str ? str.split(search).join(replace) : "");
  eleventyConfig.addFilter("remove", (str, search) => str ? str.split(search).join("") : "");
  eleventyConfig.addFilter("split", (str, sep) => str ? str.split(sep) : []);
  eleventyConfig.addFilter("default", (val, def) => val ?? def);
  eleventyConfig.addFilter("size", val => val ? val.length : 0);

  // The template-side half of topicsOf, so a layout can print a note's topics
  // without having to know that "note" is in the same list.
  eleventyConfig.addFilter("topics", topicsOf);

  // Topic slugs are the display name, so /tag/<name> needs no separate field.
  eleventyConfig.addFilter("slug", str => String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, ""));

  // -------------------------------------------------------------------------
  // Shortcodes
  //
  // These are Quirky's, carried over so the sample posts that document the
  // framework actually run here rather than printing their own source. The
  // galleries emit the markup that _sass/quirky-base/components/_lightbox.scss and
  // _images.scss already style, and that assets/js/quirky-base.js drives - see the
  // header of that file for the two blocks of it this site does not use.
  // -------------------------------------------------------------------------

  // Shared by the lightbox and the image grid: both are a column of
  // thumbnails plus an expanded view, differing only in chrome.
  function galleryHtml(type, name, images, columns) {
    const prefix = type === "lb" ? "lb" : "ig";
    // ceil, not floor: with floor, a remainder that does not divide evenly
    // across the columns drops the trailing images from the grid entirely -
    // they stayed in the modal, so the data-index values went out of sync
    // with the slides.
    const perCol = Math.max(1, Math.ceil(images.length / columns));

    // ImageGrid.open() hides #ig-<name> to reveal the expanded view, so the
    // wrapper must enclose ONLY the thumbnail grid - if it also contained
    // #ig-target-<name>, hiding it would hide the expanded view with it.
    let grid = type === "ig" ? `<div id="ig-${name}">` : "";
    grid += `<div class="columns is-mobile">`;

    for (let c = 0; c < columns; c++) {
      grid += `<div class="column">`;
      for (let r = 0; r < perCol; r++) {
        const idx = c * perCol + r;
        const img = images[idx];
        if (img) {
          const cls = type === "lb" ? "lb-square lb-hover-shadow" : "image square";
          grid += `<img class="${cls}" data-gallery="${name}" data-gallery-type="${prefix}" data-action="open" data-index="${idx}" alt="${img.description || ""}" src="${img.src}">`;
        }
      }
      grid += `</div>`;
    }
    grid += `</div>`;
    if (type === "ig") grid += `</div>`;   // close #ig-<name> before the target

    if (type === "lb") {
      grid += `<div id="lb-modal-${name}" class="lb-modal">
        <span class="lb-close" data-gallery="${name}" data-gallery-type="lb" data-action="close">&times;</span>
        <div class="lb-container is-mobile"><div class="lb-modal-content">`;
      images.forEach(img => {
        grid += `<div class="lb-slides"><img class="lb-item center" alt="${img.description || ""}" src="${img.src}"></div>`;
      });
      grid += `<a class="lb-nav lb-prev" data-gallery="${name}" data-gallery-type="lb" data-action="prev">&#10094;</a>
        <a class="lb-nav lb-next" data-gallery="${name}" data-gallery-type="lb" data-action="next">&#10095;</a>
        </div><div class="quirky-caption"><p id="lb-caption-${name}"></p></div></div></div>`;
    } else {
      grid += `<div id="ig-target-${name}" class="no-display"><div class="ig-modal-content"><div class="ig-slides">`;
      images.forEach((img, i) => {
        grid += `<img id="${name}-image-${i}" class="image square" data-gallery="${name}" data-gallery-type="ig" data-action="close" alt="${img.description || ""}" src="${img.src}">
          <div id="${name}-caption-${i}" class="quirky-caption"><p>${img.description || ""}</p></div>`;
      });
      grid += `</div>
        <a class="ig-nav ig-prev" data-gallery="${name}" data-gallery-type="ig" data-action="prev">&#10094;</a>
        <a class="ig-nav ig-next" data-gallery="${name}" data-gallery-type="ig" data-action="next">&#10095;</a>
        </div></div>`;
    }

    return grid;
  }

  eleventyConfig.addShortcode("arrow", link =>
    `<a href="${link || "#"}" class="quirky-to-top"><span class="material-icons md-36">keyboard_double_arrow_up</span></a>`);

  eleventyConfig.addShortcode("code", (label = "") =>
    `<div class="quirky-code-header"><span class="code-label">${label}</span><span class="copy-icon material-icons md-24">copy_all</span></div>\n\n`);

  eleventyConfig.addShortcode("toc", (header = "h2", text = "Table of Contents") =>
    `<${header} id="table-of-contents" class="no-toc">${text}</${header}><div id="toc"></div>`);

  // A season-by-season win-loss chart: one bar per season, up for games
  // over .500, down for games under. The bars take the reader's theme colors.
  // Hover or focus a season to see its record. A table follows the chart.
  //
  //   {% winLossChart rangersArlington, "Texas Rangers, 1972-1993" %}
  //
  // seasons is a list of { year, w, l }.
  eleventyConfig.addShortcode("winLossChart", function(seasons, title = "") {
    const W = 720, H = 320, left = 44, right = 12, top = 30, bottom = 36;
    const diffs = seasons.map(s => s.w - s.l);
    const hi = Math.ceil((Math.max(0, ...diffs) + 4) / 10) * 10;
    const lo = Math.floor((Math.min(0, ...diffs) - 2) / 10) * 10;
    const plotH = H - top - bottom;
    const y = v => top + (hi - v) / (hi - lo) * plotH;
    const step = (W - left - right) / seasons.length;
    const barW = Math.min(22, step - 6);
    const best = diffs.indexOf(Math.max(...diffs));
    const worst = diffs.indexOf(Math.min(...diffs));
    const rec = s => `${s.w}–${s.l}`;
    const sign = d => d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "even";
    const r1 = n => Math.round(n * 10) / 10;
    const pctOf = (w, l) => (w / (w + l)).toFixed(3).replace(/^0/, "");

    // A bar rounded 4px on its data end and square on the baseline.
    const bar = (x, d) => {
      if (d === 0) return "";
      const y0 = y(0), y1 = y(d), r = Math.min(4, Math.abs(y1 - y0), barW / 2);
      const k = d > 0 ? r : -r;
      return `M${r1(x)} ${r1(y0)}V${r1(y1 + k)}Q${r1(x)} ${r1(y1)} ${r1(x + r)} ${r1(y1)}`
        + `H${r1(x + barW - r)}Q${r1(x + barW)} ${r1(y1)} ${r1(x + barW)} ${r1(y1 + k)}V${r1(y0)}Z`;
    };

    let grid = "";
    for (let v = lo; v <= hi; v += 10) {
      if (v % 20 !== 0) continue;
      grid += `<line class="wl-grid${v === 0 ? " wl-zero" : ""}" x1="${left}" x2="${W - right}" y1="${r1(y(v))}" y2="${r1(y(v))}"/>`;
      grid += `<text class="wl-axis" x="${left - 8}" y="${r1(y(v) + 4)}" text-anchor="end">${v === 0 ? ".500" : sign(v)}</text>`;
    }

    let bars = "", years = "";
    seasons.forEach((s, i) => {
      const d = diffs[i], x = left + i * step + (step - barW) / 2, cx = r1(x + barW / 2);
      const label = `${s.year}: ${rec(s)}, ${sign(d)}`;
      const ly = d >= 0 ? y(d) - 8 : y(d) + 16;
      const pinned = i === best || i === worst;
      bars += `<g class="wl-season ${d > 0 ? "is-win" : "is-loss"}${pinned ? " is-pinned" : ""}" tabindex="0" role="img" aria-label="${label}">`
        + `<title>${label}</title>`
        + `<rect class="wl-hit" x="${r1(left + i * step)}" y="${top}" width="${r1(step)}" height="${plotH}"/>`
        + `<path class="wl-bar" d="${bar(x, d)}"/>`
        + `<text class="wl-value" x="${cx}" y="${r1(ly)}" text-anchor="middle">${rec(s)}</text>`
        + `</g>`;
      if (i === 0 || i === seasons.length - 1 || (s.year % 5 === 2 && i < seasons.length - 3)) {
        years += `<text class="wl-axis" x="${cx}" y="${H - bottom + 22}" text-anchor="middle">${s.year}</text>`;
      }
    });

    const tw = seasons.reduce((a, s) => a + s.w, 0), tl = seasons.reduce((a, s) => a + s.l, 0);
    const winning = diffs.filter(d => d > 0).length;
    const fmt = n => n.toLocaleString("en-US");
    const rows = seasons.map((s, i) =>
      `<tr><td>${s.year}</td><td>${s.w}</td><td>${s.l}</td><td>${pctOf(s.w, s.l)}</td><td>${sign(diffs[i])}</td></tr>`).join("");

    return `<figure class="wl-chart">
<div class="wl-stats">
<div class="wl-stat"><span class="wl-stat-value">${fmt(tw)}–${fmt(tl)}</span><span class="wl-stat-label">Record</span></div>
<div class="wl-stat"><span class="wl-stat-value">${pctOf(tw, tl)}</span><span class="wl-stat-label">Win pct.</span></div>
<div class="wl-stat"><span class="wl-stat-value">${winning} of ${seasons.length}</span><span class="wl-stat-label">Winning seasons</span></div>
</div>
<div class="wl-legend" aria-hidden="true"><span><i class="wl-key is-win"></i>Winning season</span><span><i class="wl-key is-loss"></i>Losing season</span></div>
<svg class="wl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="${title}: games over or under .500 by season">${grid}${bars}${years}</svg>
<figcaption>Games over or under .500, by season. All games, home and road. Data: <a href="https://www.baseball-reference.com/teams/TEX/" target="_blank" rel="noopener noreferrer">Baseball-Reference</a>.</figcaption>
<details class="wl-table"><summary>Season-by-season table</summary>
<div class="table-scroll"><table><thead><tr><th>Season</th><th>W</th><th>L</th><th>Pct.</th><th>vs .500</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td>Total</td><td>${fmt(tw)}</td><td>${fmt(tl)}</td><td>${pctOf(tw, tl)}</td><td>${sign(tw - tl)}</td></tr></tfoot></table></div>
</details>
</figure>`;
  });

  // A responsive 16:9 YouTube embed with an optional caption (HTML).
  //
  //   {% youtube "VIZB9O24BEE", "Robin Ventura, Nolan Ryan duke it out" %}
  //
  // youtube-nocookie.com sets no cookies until the reader presses play.
  eleventyConfig.addShortcode("youtube", function(id, title = "", caption = "") {
    const safeTitle = String(title).replace(/"/g, "&quot;");
    const cap = caption ? `<figcaption>${caption}</figcaption>` : "";
    return `<figure class="video-embed"><div class="video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${safeTitle}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>${cap}</figure>`;
  });

  eleventyConfig.addShortcode("video", function() {
    const videos = this.ctx.videos || [];
    return videos.slice(0, 2).map(v =>
      `<div class="quirky-video"><iframe src="${v.src}"></iframe><p>${v.description}</p></div>`
    ).join("\n");
  });

  // A layout icon: the page in miniature, three blocks in the order the
  // layout puts them.
  //
  // Material Icons has no glyph for "three things in this order", and six
  // permutations need six distinct pictures, so these are drawn. The widths
  // carry the meaning - a narrow solid bar is the control rail, a medium
  // block is the nav, and the wide ruled box is the content - which is what
  // lets someone read the arrangement off the icon rather than the tooltip.
  //
  // currentColor throughout, so the icons take the theme like every other
  // control in the column.
  // The six layout buttons draw the page in miniature: this rail as a column
  // of three dots, the nav as a solid block, the content as an open box, in
  // the order the layout puts them. Material Icons has no set of six glyphs
  // that differ only in the order of the same three parts, so they are drawn
  // here. They are the only hand-drawn icons in the chrome.
  //
  // Every shape spans the same two lines. TOP and BOT are the outer visual
  // edges, and each shape is placed so its outside - not its centre line -
  // lands on them: the stroked box is inset by half its stroke, and the first
  // and last dot by their radius. Nudging any single number below keeps that
  // true, since nothing is hard-coded twice.
  // The rail's column is exactly as wide as a dot. Give it any slack and its
  // ink no longer fills its slot, so the whole group looks off-centre
  // whenever the rail is the first or last column.
  const DOT = 2.2;
  const ICON = {
    top: 5, bot: 31, box: 36, stroke: 1.5, dot: DOT, gap: 2,
    width: { rail: DOT * 2, nav: 8, content: 14 }
  };

  eleventyConfig.addShortcode("layoutIcon", function (order) {
    const parts = order.split("-");
    const span = ICON.bot - ICON.top;
    const half = ICON.stroke / 2;
    const total = parts.reduce((sum, part) => sum + ICON.width[part], 0) +
                  ICON.gap * (parts.length - 1);
    let x = (ICON.box - total) / 2;
    let out = "";

    for (const part of parts) {
      const w = ICON.width[part];
      if (part === "rail") {
        const cys = [ICON.top + ICON.dot, (ICON.top + ICON.bot) / 2,
                     ICON.bot - ICON.dot];
        for (const cy of cys) {
          out += `<circle cx="${x + w / 2}" cy="${cy}" r="${ICON.dot}"` +
                 ` fill="currentColor" opacity="0.85"/>`;
        }
      } else if (part === "nav") {
        out += `<rect x="${x}" y="${ICON.top}" width="${w}" height="${span}"` +
               ` rx="1.5" fill="currentColor" opacity="0.45"/>`;
      } else {
        out += `<rect x="${x + half}" y="${ICON.top + half}"` +
               ` width="${w - ICON.stroke}" height="${span - ICON.stroke}"` +
               ` rx="1.5" fill="none" stroke="currentColor"` +
               ` stroke-width="${ICON.stroke}" opacity="0.5"/>`;
      }
      x += w + ICON.gap;
    }

    return `<svg class="layout-icon" viewBox="0 0 ${ICON.box} ${ICON.box}"` +
           ` width="30" height="30" aria-hidden="true" focusable="false">${out}</svg>`;
  });

  eleventyConfig.addShortcode("prezo", function(title, dataFile = "prezos", aspect = "is-16-by-9") {
    const prezo = (this.ctx[dataFile] || []).find(p => p.title === title);
    if (!prezo) return "";
    return `<strong>${prezo.description}</strong>
      <div class="quirky-prezo-container ${aspect}"><iframe class="quirky-prezo-iframe" src="${prezo.src}"></iframe></div>`;
  });

  eleventyConfig.addShortcode("imageGrid", function(name, columns) {
    name = name || "ig-images";
    columns = columns || 4;
    // galleryHtml emits the #ig-<name> wrapper itself, around the grid only.
    return galleryHtml("ig", name, this.ctx[name] || [], columns);
  });

  eleventyConfig.addShortcode("lightbox", function(name) {
    name = name || "lb-images";
    return galleryHtml("lb", name, this.ctx[name] || [], 4);
  });

  eleventyConfig.addShortcode("flexbox", (columns = 1, fill = "") => {
    let html = '<div class="columns">';
    for (let i = 1; i <= columns; i++) {
      const cls = fill || "accent-color";
      const content = fill || i;
      html += `<div class="column"><div class="cell ${cls}">${content}</div></div>`;
    }
    return html + "</div>";
  });

  // A link to a player's Baseball-Reference page, opened in a new tab.
  //
  //   {% bbref "howarfr01", "Frank Howard" %}
  //   {% bbref "ripkeca99", "Cal Ripken Sr.", "managers" %}
  //
  // The id is Baseball-Reference's own, from the player's page URL. Player
  // pages sit in a folder named for the id's first letter; manager pages do
  // not. An apostrophe in an id (o'brisy01) is escaped by hand, because
  // encodeURIComponent leaves it alone.
  eleventyConfig.addShortcode("bbref", function(id, name, kind = "players") {
    const safe = String(id).replace(/'/g, "%27");
    const path = kind === "players" ? `players/${safe[0]}/${safe}` : `${kind}/${safe}`;
    return `<a href="https://www.baseball-reference.com/${path}.shtml" target="_blank" rel="noopener noreferrer">${name}</a>`;
  });

  // A captioned image, resolved from _data/images.yml by name when given one.
  //
  // description is plain text: it is both the alt text and the caption.
  // credit is optional HTML (a photographer, a licence link) that goes in the
  // caption only, after the description - a link inside alt would be read
  // aloud as markup and break the attribute.
  //
  // href makes the image a link that opens in a new tab, and play: true draws
  // a play button over it - for a still that stands in for a video hosted
  // elsewhere. A linked image takes no-zoom, so the click-to-scale handler in
  // quirky-base.js stays out of the way and the click reaches the link.
  eleventyConfig.addShortcode("image", function(params = {}) {
    const images = this.ctx[params.imageData || "images"] || [];
    const img = params.name ? images.find(i => i.name === params.name) : null;
    const src = img?.src || params.src || "";
    const desc = img?.description || params.description || "";
    const credit = img?.credit || params.credit || "";
    const href = img?.href || params.href || "";
    const play = Boolean(img?.play || params.play);
    const cls = params.classes || "";

    let tag = `<img class="image ${cls}${href ? " no-zoom" : ""}" alt="${desc}" src="${src}">`;
    if (href) {
      const label = `${desc} (opens in a new tab)`;
      const button = play ? `<span class="image-play material-icons" aria-hidden="true">play_circle_filled</span>` : "";
      tag = `<a class="image-link" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${label}">${tag}${button}</a>`;
    }

    if (desc) {
      const caption = credit ? `${desc} <span class="image-credit">${credit}</span>` : desc;
      return `<figure class="${cls}">${tag}<figcaption>${caption}</figcaption></figure>`;
    }
    return tag;
  });

  // -------------------------------------------------------------------------
  // Directory Configuration
  // -------------------------------------------------------------------------
  return {
    dir: { input: "src", output: "_site", includes: "_includes", data: "_data" },
    templateFormats: ["md", "njk", "html"],
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk"
  };
};
