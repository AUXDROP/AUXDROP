/**
 * Seed cover artwork: deterministic, illustrated SVG scenes (16:10, 1600x1000)
 * in the style of the Dec 2026 UI mockups: night skies, planets, neon cities,
 * synthwave suns, nebulae, misty forests, studios, auroras.
 * Used by generate-seed-assets.mjs. Sample data only.
 */
const W = 1600, H = 1000;

export function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function seeded(seed) {
  let a = seed || 1;
  return () => ((a = Math.imul(a ^ (a >>> 15), a | 1) ^ (a + Math.imul(a ^ (a >>> 7), a | 61)), ((a ^ (a >>> 14)) >>> 0) / 4294967296));
}
const f = (n) => n.toFixed(1);

function stars(rnd, n, maxY = H * 0.6) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const r = rnd() < 0.08 ? 2.2 : 0.6 + rnd() * 1.2;
    s += `<circle cx="${f(rnd() * W)}" cy="${f(rnd() * maxY)}" r="${f(r)}" fill="#fff" opacity="${(0.3 + rnd() * 0.7).toFixed(2)}"/>`;
  }
  return s;
}
const defs = (inner) =>
  `<defs><filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>` +
  `<filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter>` +
  `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
  `<linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="#09090B" stop-opacity="0"/><stop offset="1" stop-color="#09090B" stop-opacity="0.75"/></linearGradient>${inner}</defs>`;
const sky = (id, stops) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>`;
const radial = (id, c, o = 1) =>
  `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;

function ridge(rnd, baseY, amp, step, fill, extra = "") {
  let d = `M0 ${H} L0 ${baseY}`;
  for (let x = 0; x <= W + step; x += step) d += ` L${x} ${f(baseY - rnd() * amp)}`;
  return `<path d="${d} L${W} ${H} Z" fill="${fill}" ${extra}/>`;
}

const scenes = {
  planet(rnd, c1) {
    const px = 950 + rnd() * 300, py = 330 + rnd() * 80, pr = 250 + rnd() * 60;
    let clouds = "";
    for (let i = 0; i < 26; i++)
      clouds += `<ellipse cx="${f(rnd() * W)}" cy="${f(760 + rnd() * 200)}" rx="${f(160 + rnd() * 240)}" ry="${f(40 + rnd() * 50)}" fill="#f5d0fe" opacity="${(0.12 + rnd() * 0.2).toFixed(2)}" filter="url(#soft)"/>`;
    const cx = 380 + rnd() * 300;
    return (
      defs(sky("s", [[0, "#0b0820"], [0.45, "#2e1065"], [0.75, c1], [1, "#f9a8d4"]]) +
        `<radialGradient id="p" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#e9d5ff"/><stop offset="0.5" stop-color="#7c3aed"/><stop offset="1" stop-color="#1e1b4b"/></radialGradient>` +
        radial("halo", "#c084fc", 0.55)) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 220)}` +
      `<circle cx="${f(px)}" cy="${f(py)}" r="${f(pr * 1.6)}" fill="url(#halo)"/>` +
      `<circle cx="${f(px)}" cy="${f(py)}" r="${f(pr)}" fill="url(#p)"/>` +
      `<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(pr * 1.9)}" ry="${f(pr * 0.32)}" fill="none" stroke="#f5d0fe" stroke-opacity="0.55" stroke-width="10" transform="rotate(-18 ${f(px)} ${f(py)})"/>` +
      `<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(pr * 2.2)}" ry="${f(pr * 0.4)}" fill="none" stroke="#c4b5fd" stroke-opacity="0.3" stroke-width="4" transform="rotate(-18 ${f(px)} ${f(py)})"/>` +
      clouds +
      `<path d="M${f(cx - 260)} ${H} L${f(cx - 170)} 760 L${f(cx - 60)} 700 L${f(cx + 40)} 690 L${f(cx + 160)} 740 L${f(cx + 240)} 820 L${f(cx + 300)} ${H} Z" fill="#120a1f"/>` +
      `<rect x="${f(cx - 6)}" y="640" width="12" height="52" rx="5" fill="#0b0613"/><circle cx="${f(cx)}" cy="630" r="10" fill="#0b0613"/>`
    );
  },
  city(rnd, c1) {
    let layers = "";
    [["#1e1b4b", 0.45, 380], ["#140f2e", 0.6, 300], ["#0a0818", 0.8, 220]].forEach(([fill, , maxH], li) => {
      let x = -20;
      while (x < W) {
        const w = 60 + rnd() * 120, h = maxH + rnd() * (420 - li * 60);
        const y = 760 - h;
        layers += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h + 300)}" fill="${fill}"/>`;
        for (let wy = y + 20; wy < 740; wy += 26)
          for (let wx = x + 10; wx < x + w - 14; wx += 18)
            if (rnd() < 0.18) layers += `<rect x="${f(wx)}" y="${f(wy)}" width="8" height="12" fill="${rnd() < 0.5 ? "#fde68a" : "#67e8f9"}" opacity="${(0.25 + li * 0.2).toFixed(2)}"/>`;
        if (li === 2 && rnd() < 0.35) {
          const col = rnd() < 0.5 ? c1 : "#22d3ee";
          layers += `<rect x="${f(x + w * 0.3)}" y="${f(y + 30)}" width="14" height="${f(120 + rnd() * 160)}" rx="4" fill="${col}" filter="url(#glow)"/>`;
        }
        x += w + 4;
      }
    });
    let refl = "";
    for (let i = 0; i < 40; i++)
      refl += `<rect x="${f(rnd() * W)}" y="770" width="${f(4 + rnd() * 10)}" height="${f(60 + rnd() * 200)}" fill="${rnd() < 0.5 ? c1 : "#22d3ee"}" opacity="0.35" filter="url(#soft)"/>`;
    return (
      defs(sky("s", [[0, "#020617"], [0.55, "#1e1b4b"], [0.78, c1], [0.8, "#0b0b14"], [1, "#05050a"]]) + radial("g", c1, 0.6)) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 60, 300)}<ellipse cx="800" cy="760" rx="900" ry="260" fill="url(#g)"/>` +
      layers + `<rect y="760" width="${W}" height="240" fill="#07070d"/>${refl}` +
      `<rect y="755" width="${W}" height="8" fill="${c1}" opacity="0.5" filter="url(#soft)"/>`
    );
  },
  sunset(rnd, c1) {
    const sx = 600 + rnd() * 400;
    let sky2 = "";
    let x = 0;
    while (x < W) {
      const w = 40 + rnd() * 110, h = 40 + rnd() * (Math.abs(x + w / 2 - sx) < 300 ? 90 : 230);
      sky2 += `<rect x="${f(x)}" y="${f(700 - h)}" width="${f(w)}" height="${f(h)}" fill="#12070d"/>`;
      if (rnd() < 0.2) sky2 += `<rect x="${f(x + w / 2 - 2)}" y="${f(700 - h - 60)}" width="4" height="60" fill="#12070d"/>`;
      x += w;
    }
    return (
      defs(
        sky("s", [[0, "#1a0b2e"], [0.4, "#6d1a3a"], [0.68, c1], [0.7, "#2a0c14"], [1, "#09090B"]]) +
          `<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset="1" stop-color="${c1}"/></linearGradient>` +
          radial("g", "#fb7185", 0.7),
      ) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 40, 250)}` +
      `<circle cx="${f(sx)}" cy="560" r="420" fill="url(#g)"/><circle cx="${f(sx)}" cy="560" r="230" fill="url(#sun)"/>` +
      sky2 +
      `<rect y="700" width="${W}" height="300" fill="#12070d" opacity="0.92"/>` +
      `<ellipse cx="${f(sx)}" cy="760" rx="260" ry="26" fill="${c1}" opacity="0.5" filter="url(#soft)"/>` +
      `<ellipse cx="${f(sx)}" cy="820" rx="180" ry="14" fill="#fde68a" opacity="0.3" filter="url(#soft)"/>` +
      `<rect x="${f(sx + 280)}" y="610" width="16" height="90" rx="6" fill="#050203"/><circle cx="${f(sx + 288)}" cy="598" r="13" fill="#050203"/>`
    );
  },
  synthwave(rnd, c1) {
    let stripes = "";
    for (let i = 0; i < 7; i++) stripes += `<rect x="500" y="${430 + i * 26 + i * i * 2}" width="600" height="${4 + i * 2.2}" fill="#1a0533"/>`;
    let grid = "";
    for (let i = -24; i <= 24; i++) grid += `<line x1="${800 + i * 12}" y1="620" x2="${800 + i * 160}" y2="${H}" stroke="${c1}" stroke-width="2" opacity="0.7"/>`;
    for (let i = 0; i < 14; i++) {
      const y = 620 + Math.pow(i / 13, 2) * 380;
      grid += `<line x1="0" y1="${f(y)}" x2="${W}" y2="${f(y)}" stroke="${c1}" stroke-width="${f(1 + i * 0.25)}" opacity="0.7"/>`;
    }
    return (
      defs(
        sky("s", [[0, "#0b021a"], [0.45, "#3b0764"], [0.62, "#db2777"], [0.62, "#0b0215"], [1, "#0b0215"]]) +
          `<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset="0.6" stop-color="#f472b6"/><stop offset="1" stop-color="${c1}"/></linearGradient>` +
          radial("g", "#f472b6", 0.6),
      ) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 150, 420)}` +
      `<circle cx="800" cy="460" r="430" fill="url(#g)"/><circle cx="800" cy="460" r="220" fill="url(#sun)"/>${stripes}` +
      ridge(rnd, 620, 140, 80, "#12052a", `stroke="${c1}" stroke-width="2" stroke-opacity="0.8"`) +
      `<rect y="620" width="${W}" height="380" fill="#0b0215"/><g filter="url(#glow)">${grid}</g>` +
      `<rect y="612" width="${W}" height="14" fill="#f472b6" opacity="0.6" filter="url(#soft)"/>`
    );
  },
  nebula(rnd, c1) {
    const cols = [c1, "#3b82f6", "#ec4899", "#7c3aed", "#22d3ee", "#f43f5e"];
    let blobs = "";
    for (let i = 0; i < 9; i++)
      blobs += `<circle cx="${f(rnd() * W)}" cy="${f(rnd() * H)}" r="${f(160 + rnd() * 300)}" fill="${cols[i % cols.length]}" opacity="${(0.35 + rnd() * 0.3).toFixed(2)}" filter="url(#blur)" style="mix-blend-mode:screen"/>`;
    let d = "M200 500";
    for (let x = 200; x <= 1400; x += 6) {
      const env = Math.sin(((x - 200) / 1200) * Math.PI);
      d += ` L${x} ${f(500 + Math.sin(x / 9) * Math.cos(x / 37) * 170 * env * (0.5 + rnd() * 0.5))}`;
    }
    return (
      defs(sky("s", [[0, "#030014"], [1, "#0b0b1e"]])) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${blobs}${stars(rnd, 260, H)}` +
      `<path d="${d}" fill="none" stroke="#f5f3ff" stroke-width="3" filter="url(#glow)" opacity="0.9"/>` +
      `<circle cx="800" cy="500" r="120" fill="#fff" opacity="0.12" filter="url(#blur)"/>`
    );
  },
  forest(rnd, c1) {
    let trees = "";
    [["#1f2a37", 0.5, 520, 0.55], ["#141b26", 0.7, 600, 0.8], ["#090d14", 1, 700, 1]].forEach(([fill, , base, s]) => {
      for (let x = -40; x < W + 40; x += 40 + rnd() * 50) {
        const h = (180 + rnd() * 260) * s, w = h * 0.32;
        trees += `<path d="M${f(x)} ${f(base - h)} L${f(x + w / 2)} ${base + 20} L${f(x - w / 2)} ${base + 20} Z" fill="${fill}"/>`;
      }
      trees += `<rect y="${base + 10}" width="${W}" height="${H}" fill="${fill}"/>`;
      trees += `<rect y="${base - 60}" width="${W}" height="120" fill="#cbd5e1" opacity="0.08" filter="url(#blur)"/>`;
    });
    const px = 700 + rnd() * 200;
    return (
      defs(sky("s", [[0, "#0f172a"], [0.6, "#334155"], [1, "#1e293b"]]) + radial("g", c1, 0.8)) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 50, 300)}` +
      trees.split(`<rect y="610"`)[0] +
      `<ellipse cx="${f(px + 100)}" cy="560" rx="380" ry="300" fill="url(#g)"/>` +
      `<rect x="${f(px)}" y="330" width="200" height="360" rx="6" fill="none" stroke="${c1}" stroke-width="10" filter="url(#glow)"/>` +
      `<rect x="${f(px)}" y="330" width="200" height="360" rx="6" fill="${c1}" opacity="0.12"/>` +
      `<rect y="690" width="${W}" height="310" fill="#05070b"/>` +
      `<ellipse cx="${f(px + 100)}" cy="700" rx="200" ry="16" fill="${c1}" opacity="0.5" filter="url(#soft)"/>` +
      `<rect y="560" width="${W}" height="200" fill="#94a3b8" opacity="0.1" filter="url(#blur)"/>`
    );
  },
  studio(rnd, c1) {
    let screens = "";
    [[260, 300, 420, 260], [700, 250, 520, 310], [1240, 300, 420, 260]].forEach(([x, y, w, h], i) => {
      screens += `<rect x="${x - 10}" y="${y - 10}" width="${w + 20}" height="${h + 20}" rx="10" fill="#050508"/>`;
      screens += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#0b1226"/>`;
      for (let t = 0; t < 7; t++) {
        const ty = y + 20 + t * ((h - 30) / 7);
        let tx = x + 14;
        while (tx < x + w - 30) {
          const tw = 20 + rnd() * 90;
          if (rnd() < 0.7) screens += `<rect x="${f(tx)}" y="${f(ty)}" width="${f(Math.min(tw, x + w - 14 - tx))}" height="${f((h - 30) / 7 - 8)}" rx="3" fill="${[c1, "#22d3ee", "#a78bfa", "#f472b6"][(t + i) % 4]}" opacity="0.75"/>`;
          tx += tw + 6;
        }
      }
      screens += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c1}" opacity="0.08" filter="url(#soft)"/>`;
    });
    const spk = (x) =>
      `<rect x="${x}" y="560" width="130" height="200" rx="10" fill="#111114"/><circle cx="${x + 65}" cy="610" r="26" fill="#1c1c22"/><circle cx="${x + 65}" cy="690" r="44" fill="#1c1c22"/><circle cx="${x + 65}" cy="690" r="18" fill="#26262e"/>`;
    return (
      defs(sky("s", [[0, "#0a0614"], [1, "#160b24"]]) + radial("g", c1, 0.55)) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>` +
      `<ellipse cx="800" cy="420" rx="900" ry="420" fill="url(#g)"/>` +
      `<rect x="0" y="60" width="${W}" height="10" fill="${c1}" filter="url(#glow)" opacity="0.9"/>` +
      `<rect x="60" y="120" width="16" height="560" rx="8" fill="#22d3ee" filter="url(#glow)" opacity="0.6"/><rect x="${W - 76}" y="120" width="16" height="560" rx="8" fill="${c1}" filter="url(#glow)" opacity="0.6"/>` +
      screens + spk(90) + spk(W - 220) +
      `<rect y="760" width="${W}" height="240" fill="#09070d"/><rect x="200" y="740" width="1200" height="40" rx="8" fill="#141018"/>` +
      Array.from({ length: 22 }, (_, i) => `<rect x="${380 + i * 38}" y="748" width="26" height="22" rx="3" fill="#2a2433"/>`).join("") +
      `<circle cx="800" cy="900" r="160" fill="#050307"/><rect x="690" y="760" width="220" height="240" rx="90" fill="#050307"/>`
    );
  },
  aurora(rnd, c1) {
    let bands = "";
    for (let i = 0; i < 4; i++) {
      let d = `M-50 ${200 + i * 70}`;
      for (let x = 0; x <= W + 100; x += 100) d += ` Q${x - 50} ${f(150 + i * 70 + rnd() * 160)} ${x} ${f(200 + i * 70 + rnd() * 80)}`;
      bands += `<path d="${d}" fill="none" stroke="${i % 2 ? c1 : "#34d399"}" stroke-width="${70 - i * 10}" opacity="0.45" filter="url(#blur)"/>`;
      bands += `<path d="${d}" fill="none" stroke="${i % 2 ? c1 : "#6ee7b7"}" stroke-width="4" opacity="0.4" filter="url(#soft)"/>`;
    }
    return (
      defs(sky("s", [[0, "#020617"], [0.6, "#0f172a"], [1, "#020617"]])) +
      `<rect width="${W}" height="${H}" fill="url(#s)"/>${stars(rnd, 200, 600)}${bands}` +
      ridge(rnd, 640, 220, 90, "#0b1220") + ridge(rnd, 720, 120, 60, "#060a13") +
      `<rect y="760" width="${W}" height="240" fill="#050912"/><rect y="760" width="${W}" height="240" fill="${c1}" opacity="0.08"/>` +
      `<rect y="770" width="${W}" height="60" fill="#34d399" opacity="0.12" filter="url(#blur)"/>`
    );
  },
};

export const SCENES = Object.keys(scenes);

/** Full SVG document for a scene. */
export function sceneSvg(key, palette, scene) {
  const rnd = seeded(hash(key));
  const body = scenes[scene](rnd, palette[0]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">${body}<rect width="${W}" height="${H}" fill="url(#shade)"/></svg>\n`;
}

/** Which scene each seed project / challenge uses (by slug). */
export const SEED_SCENES = {
  "after-hours-tape": "studio",
  "glass-district-before-after": "nebula",
  "reactor-ui-pack": "nebula",
  "northern-gate-cue": "planet",
  "hollow-creature-vocals": "sunset",
  "gravel-footsteps-foley": "aurora",
  "neon-runner": "synthwave",
  "drift-ambience-study": "forest",
  "concrete-bloom": "city",
  "harbor-lights-theme": "planet",
  "cozy-farm-ui-set": "forest",
  "one-minute-foley": "nebula",
  "cinematic-sting": "planet",
  "night-drive-mixdown": "synthwave",
};
