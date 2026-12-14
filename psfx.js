(() => {
  "use strict";
  const VER = "2.21.0";
  const BASE = document.documentElement.dataset.psfxBase || "";

  for (const k of ["PSFX", "PSFXAuto", "PSFXAutoTrigger", "PSFXCam", "__cam", "PSFXCalc", "PSFXOrder", "PSFXMoves", "PSFXRank"]) {
    try { window[k]?.stop?.(); } catch {}
  }
  document.querySelectorAll(
    "[id^='psfx-'], .psfx-turns, .psfx-badge, .psfx-rank, .psfx-rank-menu, .psfx-auto-bg, .psfx-auto-canvas, .psfx-fx, .psfx-status-overlay, .psfx-hpdmg, .psfx-eff"
  ).forEach(e => e.remove());
  document.body.classList.remove("psfx-hide-native", "psfx-anim-always");

  const toID = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const D = () => (typeof Dex !== "undefined" ? Dex : window.Dex);
  const species = n => { const d = D(); return d.species?.get ? d.species.get(n) : d.getSpecies(n); };
  const moveData = n => { const d = D(); return d.moves?.get ? d.moves.get(n) : d.getMove(n); };
  const alive = p => !!p && !p.fainted && p.hp > 0;
  const normIdent = s => String(s || "").replace(/^(p\d)[a-z]?:\s*/i, "$1: ");
  const warned = new Set();
  const warn = (k, e) => { if (!warned.has(k)) { warned.add(k); console.warn("[PSFX]", k, e); } };

  const S = {
    camera: true, flip: true, turns: false, moves: true, rank: true,
    ruleset: "auto", anim: "hover", showRange: true, reduceMotion: false,
  };
  const saveS = () => {};
  const reduced = () => S.reduceMotion || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const C = { scene: null, host: null, room: null, battle: null, opp: null, champions: false, t: 0 };
  const playerSide = (b, room) => {
    const sideId = room?.side?.id || room?.request?.side?.id;
    return (sideId && b?.[sideId]) || b?.mySide || null;
  };
  const ownSide = () => playerSide(C.battle, C.room);
  const viewOf = b => (b?.p1 && b?.p2) ? (b.p1.isFar ? "p2" : "p1") : null;
  const opponentSide = (b, room) => {
    const own = playerSide(b, room);
    return own?.foe || b?.sides?.find(side => side && side !== own) ||
      (b?.nearSide === own ? b?.farSide : b?.nearSide) || null;
  };

  let sceneCheckedAt = 0;
  function refreshCtx() {
    const now = performance.now();
    let scene = C.scene;
    if (!scene?.isConnected || now - sceneCheckedAt > 1000) {
      sceneCheckedAt = now;
      scene = $$(".innerbattle").find(s => s.offsetParent !== null) || null;
    }
    const ps = window.PS;
    let room = null;

    const routeId = location.pathname.replace(/^\/+/, "").split(/[?#]/)[0];
    if (routeId && ps?.rooms?.[routeId]?.battle) room = ps.rooms[routeId];
    if (!room && scene && ps?.rooms) {
      for (const r of Object.values(ps.rooms)) {
        const root = r?.__view?.base || document.getElementById(`room-${r?.id}`) || r?.el || r?.$el?.[0];
        if (r?.battle && root?.contains?.(scene)) { room = r; break; }
      }
    }
    room ||= ps?.room || ps?.curRoom || window.app?.curRoom || null;
    C.scene = scene;
    C.host = scene ? (scene.parentElement || scene) : null;
    C.room = room;
    C.battle = room?.battle || null;
    C.opp = opponentSide(C.battle, C.room);
    const f = `${room?.id || ""} ${C.battle?.tier || ""} ${C.battle?.id || ""}`;
    C.champions = S.ruleset === "champions" || (S.ruleset === "auto" && /champions/i.test(f));
  }

  const T = {
    normal:   { res: "rock steel", imm: "ghost" },
    fire:     { sup: "grass ice bug steel", res: "fire water rock dragon" },
    water:    { sup: "fire ground rock", res: "water grass dragon" },
    electric: { sup: "water flying", res: "electric grass dragon", imm: "ground" },
    grass:    { sup: "water ground rock", res: "fire grass poison flying bug dragon steel" },
    ice:      { sup: "grass ground flying dragon", res: "fire water ice steel" },
    fighting: { sup: "normal ice rock dark steel", res: "poison flying psychic bug fairy", imm: "ghost" },
    poison:   { sup: "grass fairy", res: "poison ground rock ghost", imm: "steel" },
    ground:   { sup: "fire electric poison rock steel", res: "grass bug", imm: "flying" },
    flying:   { sup: "grass fighting bug", res: "electric rock steel" },
    psychic:  { sup: "fighting poison", res: "psychic steel", imm: "dark" },
    bug:      { sup: "grass psychic dark", res: "fire fighting poison flying ghost steel fairy" },
    rock:     { sup: "fire ice flying bug", res: "fighting ground steel" },
    ghost:    { sup: "psychic ghost", res: "dark", imm: "normal" },
    dragon:   { sup: "dragon", res: "steel", imm: "fairy" },
    dark:     { sup: "psychic ghost", res: "fighting dark fairy" },
    steel:    { sup: "ice rock fairy", res: "fire water electric steel" },
    fairy:    { sup: "fighting dragon dark", res: "fire poison steel" },
  };
  function typeMult(atkType, defTypes) {
    const c = T[toID(atkType)];
    if (!c) return 1;
    let m = 1;
    for (const d of defTypes) {
      const id = toID(d);
      if (c.imm && c.imm.split(" ").includes(id)) return 0;
      if (c.sup && c.sup.split(" ").includes(id)) m *= 2;
      else if (c.res && c.res.split(" ").includes(id)) m *= 0.5;
    }
    return m;
  }
  function typesOf(mon, sp) {
    try { const t = mon.getTypeList?.(); if (Array.isArray(t) && t.length) return t; } catch {}
    if (mon.terastallized && mon.terastallized !== "Stellar") return [mon.terastallized];
    return sp?.types || ["Normal"];
  }
  const IMMUNE_ABILITY = {
    levitate: "ground", flashfire: "fire", waterabsorb: "water", stormdrain: "water", dryskin: "water",
    voltabsorb: "electric", lightningrod: "electric", motordrive: "electric", sapsipper: "grass",
    eartheater: "ground", wellbakedbody: "fire",
  };


  const fieldIds = b => {
    const pw = b?.pseudoWeather;
    if (Array.isArray(pw)) return pw.map(p => toID(Array.isArray(p) ? p[0] : (p?.id || p?.name || p)));
    if (pw && typeof pw === "object") return Object.keys(pw).map(toID);
    return [];
  };
  const terrainOf = b => (fieldIds(b).find(x => x.endsWith("terrain")) || "").replace("terrain", "");
  function myServer(b, room, mon, slot) {
    const list = b.myPokemon || room?.request?.side?.pokemon || [];
    return list.find(s => normIdent(s.ident) === normIdent(mon.ident)) ||
      list.find(s => String(s.details || "").split(",")[0] === mon.speciesForme) || list[slot] || null;
  }
  function pickAttacker(b, room, moveName) {
    const slots = (ownSide()?.active || []).map((m, i) => ({ m, i })).filter(x => x.m && !x.m.fainted);
    if (!slots.length) return null;
    const mid = toID(moveName);
    const withMove = slots.filter(({ m, i }) => myServer(b, room, m, i)?.moves?.some(x => {
      const a = toID(x);
      return a === mid || (a.startsWith("hiddenpower") && mid.startsWith("hiddenpower"));
    }));
    let chosen = withMove.length === 1 ? withMove[0] : null;
    if (!chosen) {
      const ch = room?.choice;
      const ci = typeof ch?.index === "function" ? ch.index() : (ch?.choices?.length ?? 0);
      chosen = slots.find(x => x.i === ci) || withMove[0] || slots[0];
    }
    return { mon: chosen.m, srv: myServer(b, room, chosen.m, chosen.i), slot: chosen.i };
  }

  const mods = {};
  let tickTimer = 0, raf = 0, stopped = false;
  const setMod = (name, on) => {
    const m = mods[name];
    if (!m) return;
    if (on && !m.on) { m.on = true; try { m.start?.(); } catch (e) { warn(name + " start", e); } }
    else if (!on && m.on) { m.on = false; try { m.stop?.(); } catch (e) { warn(name + " stop", e); } }
  };
  const syncMods = () => { for (const k in mods) setMod(k, !!S[mods[k].key || k]); };
  function tickAll() {
    if (stopped || document.hidden) return;
    try { refreshCtx(); } catch (e) { warn("ctx", e); }
    for (const k in mods) if (mods[k].on && mods[k].tick) { try { mods[k].tick(); } catch (e) { warn(k + " tick", e); } }
  }
  function loop(t) {
    if (stopped) return;
    raf = requestAnimationFrame(loop);
    if (document.hidden) return;
    C.t = t;
    for (const k in mods) {
      const m = mods[k];
      if (!m.on || !m.frame || t - (m._ft || 0) < (m.gap || 0)) continue;
      m._ft = t;
      try { m.frame(t); } catch (e) { warn(k + " frame", e); }
    }
  }
  const addStyle = (id, css) => {
    document.getElementById(id)?.remove();
    const s = document.createElement("style");
    s.id = id; s.textContent = css;
    document.head.appendChild(s);
    return s;
  };

  addStyle("psfx-style-core", `
    :root { --psfx-bg: rgba(12,15,27,.86); --psfx-line: rgba(160,185,255,.35); --psfx-accent: #ffd76a; --psfx-font: 12px/1.35 Arial, sans-serif; }
  `);

  mods.hud = (() => {
    const WEATHER = { raindance: ["Rain", "Damp Rock"], primordialsea: ["Heavy Rain", "Damp Rock"], sunnyday: ["Sun", "Heat Rock"], desolateland: ["Harsh Sun", "Heat Rock"], sandstorm: ["Sandstorm", "Smooth Rock"], snow: ["Snow", "Icy Rock"], hail: ["Hail", "Icy Rock"], deltastream: ["Strong Winds", "Sky Plate"] };
    const FIELD = { electricterrain: ["Electric Terrain", "Electric Seed"], grassyterrain: ["Grassy Terrain", "Grassy Seed"], mistyterrain: ["Misty Terrain", "Misty Seed"], psychicterrain: ["Psychic Terrain", "Psychic Seed"], trickroom: ["Trick Room", "Room Service"], wonderroom: ["Wonder Room", "Wide Lens"], magicroom: ["Magic Room", "Safety Goggles"], gravity: ["Gravity", "Iron Ball"] };
    const TIMED = { tailwind: ["Tailwind", "Sharp Beak"], reflect: ["Reflect", "Metal Coat"], lightscreen: ["Light Screen", "Light Ball"], auroraveil: ["Aurora Veil", "Light Clay"], safeguard: ["Safeguard", "Focus Band"], mist: ["Mist", "Mental Herb"], luckychant: ["Lucky Chant", "Lucky Punch"] };
    const LAYERED = { stealthrock: ["Stealth Rock", "Hard Stone"], spikes: ["Spikes", "Razor Claw"], toxicspikes: ["Toxic Spikes", "Toxic Orb"], stickyweb: ["Sticky Web", "Sticky Barb"] };
    let styleEl = null;
    const POS_KEY = "psfx-turns-pos-v1";
    let tpos = (() => { try { const q = JSON.parse(localStorage.getItem(POS_KEY)); if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) return q; } catch {} return null; })();
    const placeBox = box => {
      if (tpos) { box.style.left = (tpos.x * 100) + "%"; box.style.top = (tpos.y * 100) + "%"; }
      else { box.style.left = ""; box.style.top = ""; }
    };
    function makeDraggable(box) {
      let drag = null;
      box.addEventListener("pointerdown", e => {
        if (!e.target.closest(".pp")) return;
        const hr = box.parentElement.getBoundingClientRect(), br = box.getBoundingClientRect();
        drag = { ox: e.clientX - br.left, oy: e.clientY - br.top, hr };
        try { e.target.setPointerCapture(e.pointerId); } catch {}
        e.preventDefault();
      });
      box.addEventListener("pointermove", e => {
        if (!drag) return;
        const { hr } = drag;
        tpos = { x: clamp((e.clientX - drag.ox - hr.left) / hr.width, 0, 0.95), y: clamp((e.clientY - drag.oy - hr.top) / hr.height, 0, 0.95) };
        placeBox(box);
      });
      const end = () => { if (drag) { drag = null; try { localStorage.setItem(POS_KEY, JSON.stringify(tpos)); } catch {} } };
      box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
    }


    const IC = (() => {
      const s = b => `<svg viewBox="0 0 24 24" aria-hidden="true">${b}</svg>`;
      const cloud = f => `<path d="M7 15a4 4 0 0 1 .6-7.95A5 5 0 0 1 17.2 8 3.6 3.6 0 0 1 17 15z" fill="${f}" stroke="#4a5275" stroke-width=".8"/>`;
      const wind = c => `<g fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"><path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/><path d="M3 19h7"/></g>`;
      const rain = f => s(cloud(f) + `<g stroke="#4aa8ff" stroke-width="1.8" stroke-linecap="round"><path d="M8 17.5l-1 3.2M12 17.5l-1 3.2M16 17.5l-1 3.2"/></g>`);
      const sun = (f, r) => s(`<g stroke="${r}" stroke-width="1.8" stroke-linecap="round"><path d="M12 1.8v3M12 19.2v3M1.8 12h3M19.2 12h3M4.8 4.8l2.1 2.1M17.1 17.1l2.1 2.1M4.8 19.2l2.1-2.1M17.1 6.9l2.1-2.1"/></g><circle cx="12" cy="12" r="5" fill="${f}" stroke="#8a4b00" stroke-width=".8"/>`);
      const spike = (f, st, hi, dots) => s(`<path d="M2 21.5h20" stroke="#2f3348" stroke-width="2" stroke-linecap="round"/>` +
        [[3.2, 7, 10.8, 6], [9.2, 13, 16.8, 2.5], [13.4, 17.2, 21, 8]].map(([a, b, c, y]) =>
          `<polygon points="${a},20.5 ${b},${y} ${c},20.5" fill="${f}" stroke="${st}" stroke-width=".9" stroke-linejoin="round"/><polygon points="${b},${y} ${c},20.5 ${b},20.5" fill="${hi}" opacity=".55"/>`).join("") + (dots || ""));
      const room = (f, st, body) => s(`<rect x="3" y="3" width="18" height="18" rx="3.5" fill="${f}" fill-opacity=".38" stroke="${st}" stroke-width="1.2"/>${body}`);
      const ring = (f, st, body) => s(`<circle cx="12" cy="12" r="10" fill="${f}" fill-opacity=".3" stroke="${st}" stroke-width="1.2"/>${body}`);
      const panel = (f, st) => s(`<rect x="5" y="3" width="14" height="18" rx="2.5" fill="${f}" fill-opacity=".55" stroke="${st}" stroke-width="1.2"/><path d="M8.5 17.5L15.5 6.5" stroke="#fff" stroke-opacity=".85" stroke-width="1.4" stroke-linecap="round"/><path d="M8 7.5l2.5-1.4" stroke="#fff" stroke-opacity=".6" stroke-width="1" stroke-linecap="round"/>`);
      const flake = s(`<g stroke="#dff4ff" stroke-width="1.7" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9.5 3.8L12 6l2.5-2.2M9.5 20.2L12 18l2.5 2.2"/></g>`);
      return {
        "Stealth Rock": s(`<polygon points="12,3 17,7 16,12 9,12 7,7" fill="#a89c84" stroke="#3d3528" stroke-width=".9" stroke-linejoin="round"/><polygon points="12,3 17,7 12,8.6 7,7" fill="#d9cfb7"/><polygon points="3,15 7.5,13.5 9,18 5,20.5" fill="#8a7f69" stroke="#3d3528" stroke-width=".8" stroke-linejoin="round"/><polygon points="14,15 20,14 21,19 16,21" fill="#8a7f69" stroke="#3d3528" stroke-width=".8" stroke-linejoin="round"/>`),
        "Spikes": spike("#cfd5e2", "#2f3348", "#7d849a"),
        "Toxic Spikes": spike("#b865e8", "#3b1458", "#6a2f93", `<circle cx="7" cy="6.2" r="1.3" fill="#7dff6a"/><circle cx="13" cy="2.8" r="1.3" fill="#7dff6a"/><circle cx="17.2" cy="8.2" r="1.3" fill="#7dff6a"/>`),
        "Sticky Web": s(`<g stroke="#eef1ff" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1"/><polygon points="12,8 14.8,9.2 16,12 14.8,14.8 12,16 9.2,14.8 8,12 9.2,9.2"/><polygon points="12,4 17.7,6.3 20,12 17.7,17.7 12,20 6.3,17.7 4,12 6.3,6.3"/></g>`),
        "Reflect": panel("#ff7f9c", "#ffc2cf"),
        "Light Screen": panel("#ffd84a", "#fff0a0"),
        "Aurora Veil": s(`<defs><linearGradient id="psfxav" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6cffd0"/><stop offset=".5" stop-color="#8aa6ff"/><stop offset="1" stop-color="#ff8fe0"/></linearGradient></defs><rect x="5" y="3" width="14" height="18" rx="2.5" fill="url(#psfxav)" fill-opacity=".7" stroke="#eaf6ff" stroke-width="1.2"/><path d="M8 18c2-4 2-8 0-11M12 19c2-5 2-9 0-13M16 18c2-4 2-8 0-11" stroke="#fff" stroke-opacity=".6" stroke-width="1" fill="none"/>`),
        "Tailwind": s(wind("#bfe6ff")),
        "Strong Winds": s(wind("#9fe3c0")),
        "Safeguard": s(`<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" fill="#7fd1ff" fill-opacity=".6" stroke="#d6f0ff" stroke-width="1.1"/><path d="M8 12l3 3 5-6" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
        "Mist": s(cloud("#e6f4ff") + `<path d="M5 18.5h9M9 21h10" stroke="#e6f4ff" stroke-width="1.6" stroke-linecap="round"/>`),
        "Lucky Chant": s(`<g fill="#6fd16f" stroke="#2a6a2a" stroke-width=".7"><circle cx="9" cy="9" r="3.6"/><circle cx="15" cy="9" r="3.6"/><circle cx="9" cy="15" r="3.6"/><circle cx="15" cy="15" r="3.6"/></g><path d="M12 12l5 8" stroke="#2a6a2a" stroke-width="1.4" stroke-linecap="round"/>`),
        "Rain": rain("#cfd6ea"), "Heavy Rain": rain("#7f8db3"),
        "Sun": sun("#ffcf3a", "#ffb000"), "Harsh Sun": sun("#ff8a2a", "#ff5a1a"),
        "Sandstorm": s(wind("#e0b567") + `<circle cx="19" cy="6" r="1" fill="#e0b567"/><circle cx="21" cy="10" r=".8" fill="#e0b567"/>`),
        "Snow": flake, "Hail": flake,
        "Electric Terrain": ring("#ffd93b", "#ffd93b", `<path d="M13 3.5L6.5 13h5l-1 7.5L18 10.5h-5z" fill="#ffe45e" stroke="#7a5d00" stroke-width=".7" stroke-linejoin="round"/>`),
        "Grassy Terrain": ring("#59d46a", "#59d46a", `<path d="M5.5 18.5C5.5 9.5 11 6 18.5 6c0 7.5-3.5 12.5-13 12.5z" fill="#59d46a" stroke="#1f6b2b" stroke-width=".9"/><path d="M5.5 18.5L14 10" stroke="#1f6b2b" stroke-width="1"/>`),
        "Misty Terrain": ring("#ff9ad5", "#ff9ad5", cloud("#ffe0f2")),
        "Psychic Terrain": ring("#b06bff", "#b06bff", `<ellipse cx="12" cy="12" rx="7.5" ry="4.8" fill="#f3c7ff" stroke="#6a1b8a" stroke-width=".9"/><circle cx="12" cy="12" r="2.6" fill="#8a2be2"/>`),
        "Trick Room": room("#b06bff", "#d9b3ff", `<path d="M8 12a4 4 0 0 1 7-2.6M16 12a4 4 0 0 1-7 2.6M15.5 6.5v3h-3M8.5 17.5v-3h3" stroke="#fff" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`),
        "Wonder Room": room("#3ec9c0", "#9ff3ee", `<path d="M6 9h12l-3-3M18 15H6l3 3" stroke="#fff" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`),
        "Magic Room": room("#ff9a3e", "#ffd0a0", `<path d="M12 5.5l1.7 4.4 4.6.4-3.5 3 1.1 4.5-3.9-2.5-3.9 2.5 1.1-4.5-3.5-3 4.6-.4z" fill="#fff" stroke="#fff" stroke-width=".6" stroke-linejoin="round"/>`),
        "Gravity": ring("#6a5bd6", "#a79bff", `<path d="M12 5v11M7.5 12.5L12 17l4.5-4.5M7 20h10" stroke="#fff" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`),
      };
    })();

    const iconCss = item => {
      try {
        const d = D();
        return window.BattleItems?.[toID(item)]?.spritenum && d?.getItemIcon ? d.getItemIcon(item) : "";
      } catch { return ""; }
    };
    const short = label => (label.includes(" ") ? label.split(" ").map(w => w[0]).join("") : label.slice(0, 4));
    const turns = (min, max) => {
      if (!Number.isFinite(min) || min <= 0) return null;
      const a = Math.ceil(min), z = Number.isFinite(max) && max > min ? Math.ceil(max) : a;
      return { chip: String(a), tip: `${a} turn${a === 1 ? "" : "s"}${z > a ? ` (up to ${z})` : ""}` };
    };

    function entries(b) {
      const out = [], add = (kind, [label, item], t, layers) => out.push({ kind, label, item, chip: layers > 1 ? `×${layers}` : t?.chip || "", tip: `${label}${t ? ": " + t.tip : layers > 1 ? ` ×${layers}` : ""}` });
      const w = WEATHER[toID(b.weather)];
      if (w) add("field", w, turns(Number(b.weatherMinTimeLeft), Number(b.weatherTimeLeft)), 0);
      const pw = b.pseudoWeather;
      const list = Array.isArray(pw) ? pw : (pw && typeof pw === "object" ? Object.entries(pw).map(([id, v]) => (Array.isArray(v) ? [id, ...v] : { id, ...(v || {}) })) : []);
      for (const e of list) {
        const f = FIELD[toID(Array.isArray(e) ? e[0] : (e?.id || e?.name))];
        if (!f) continue;
        const min = Array.isArray(e) ? Number(e[1]) : Number(e?.minTimeLeft ?? e?.duration), max = Array.isArray(e) ? Number(e[2]) : Number(e?.timeLeft ?? e?.duration);
        add("field", f, turns(min, max), 0);
      }
      const side = (s, kind) => {
        for (const [id, v] of Object.entries(s?.sideConditions || {})) {
          const key = toID(id), arr = Array.isArray(v) ? v : null;
          if (TIMED[key]) add(kind, TIMED[key], turns(Number(arr ? arr[2] : v?.minTimeLeft ?? v?.duration), Number(arr ? arr[3] : v?.timeLeft ?? v?.duration)), 0);
          else if (LAYERED[key]) add(kind, LAYERED[key], null, Number(arr ? arr[1] : v?.layers ?? v?.level ?? 0));
        }
      };
      side(ownSide(), "mine");
      side(opponentSide(b, C.room), "foe");
      return out;
    }
    function pill(e) {
      const p = el("div", "pp " + e.kind), css = iconCss(e.item);
      p.title = (e.kind === "mine" ? "Your side - " : e.kind === "foe" ? "Opponent side - " : "") + e.tip;
      const svg = IC[e.label];
      if (svg) { const w = el("span", "ic"); w.innerHTML = svg; p.appendChild(w); }
      else if (css) { const i = el("i"); i.style.cssText = css; p.appendChild(i); }
      else p.appendChild(el("span", null, short(e.label)));
      if (e.chip) p.appendChild(el("b", null, e.chip));
      return p;
    }

    return {
      on: false,
      start() {
        styleEl = addStyle("psfx-style-hud", `
          .psfx-turns { position: absolute !important; left: 7px; top: 36px; z-index: 40; display: none; flex-wrap: wrap; gap: 4px; width: 130px; pointer-events: none; }
          .psfx-turns .pp { display: flex; align-items: center; height: 22px; padding: 0 4px 0 2px; box-sizing: border-box; pointer-events: auto; cursor: grab; user-select: none; touch-action: none; backdrop-filter: blur(4px); box-shadow: 0 2px 8px rgba(0,0,0,.65), 0 0 0 1px rgba(0,0,0,.5);
            border: 2px solid #8a93b8; border-radius: 6px; background: rgba(12,15,27,.9); color: #e8ecff; font: bold 7pt Verdana, Helvetica, Arial, sans-serif; }
          .psfx-turns .pp.mine { border-color: #4be05a; color: #b8ffbf; }
          .psfx-turns .pp.foe { border-color: #ff6a55; color: #ffc4bb; }
          .psfx-turns .pp:active { cursor: grabbing; }
          .psfx-turns .pp i { flex: none; width: 24px; height: 24px; margin: -4px -1px -4px -4px; image-rendering: pixelated; }
          .psfx-turns .pp span { padding-left: 2px; }
          .psfx-turns .pp .ic { flex: none; display: flex; width: 22px; height: 22px; margin: -2px 1px -2px -3px; padding: 0; }
          .psfx-turns .pp .ic svg { width: 100%; height: 100%; filter: drop-shadow(0 1px 1px rgba(0,0,0,.65)); }
          .psfx-turns .pp b { margin-left: 3px; padding: 0 3px; border-radius: 3px; background: #3a4166; color: #fff; font-size: 7pt; line-height: 12px; }
          .psfx-turns .pp.mine b { background: #2f9e3c; color: #fff; }
          .psfx-turns .pp.foe b { background: #d63a22; color: #fff; }
        `);
      },
      tick() {
        document.querySelectorAll(".psfx-turns").forEach(b => { if (b.parentElement !== C.host) b.remove(); });
        if (!C.host) return;
        let box = C.host.querySelector(":scope > .psfx-turns");
        if (!box) { box = el("div", "psfx-turns"); C.host.appendChild(box); makeDraggable(box); placeBox(box); }
        const list = C.battle ? entries(C.battle) : [];
        const key = JSON.stringify(list);
        if (box._key === key) return;
        box._key = key;
        box.replaceChildren(...list.map(pill));
        box.style.display = list.length ? "flex" : "none";
      },
      stop() { document.querySelectorAll(".psfx-turns").forEach(e => e.remove()); styleEl?.remove(); },
      resetPos() { tpos = null; try { localStorage.removeItem(POS_KEY); } catch {} document.querySelectorAll(".psfx-turns").forEach(placeBox); },
    };
  })();
  mods.hud.key = "turns";

  const banner = text => {
    try {
      document.querySelectorAll(".psfx-banner").forEach(e => e.remove());
      const t = el("div", "psfx-banner", text);
      t.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;padding:6px 12px;border-radius:10px;background:rgba(12,15,27,.95);border:1px solid #66aaff;color:#fff;font:bold 12px Arial,sans-serif;pointer-events:none";
      document.body.appendChild(t); setTimeout(() => t.remove(), 2500);
    } catch {}
  };

  const DBG = { on: false, lines: [], box: null, body: null, live: null, styleEl: null, timer: 0, t0: 0, pos: null };
  function dlog(tag, msg) {
    if (!DBG.on) return;
    const t = ((performance.now() - DBG.t0) / 1000).toFixed(2).padStart(7);
    const line = `${t}s [${tag}] ${msg}`;
    DBG.lines.push(line);
    if (DBG.lines.length > 600) DBG.lines.shift();
    console.log("%c[PSFX dbg]%c " + line, "color:#6af", "");
    if (DBG.body) {
      const row = el("div", null, line);
      DBG.body.appendChild(row);
      while (DBG.body.childElementCount > 250) DBG.body.firstElementChild.remove();
      DBG.body.scrollTop = DBG.body.scrollHeight;
    }
  }
  function dbgCopy() {
    const text = DBG.lines.join("\n");
    const done = () => banner("PSFX debug log copied (" + DBG.lines.length + " lines)");
    try { navigator.clipboard.writeText(text).then(done, fallback); } catch { fallback(); }
    function fallback() {
      try {
        const ta = el("textarea"); ta.value = text; ta.style.cssText = "position:fixed;left:-9999px";
        document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done();
      } catch { console.log("[PSFX] copy failed, log is in PSFX.dbg.lines()"); }
    }
    return text;
  }
  function dbgBuild() {
    DBG.styleEl = addStyle("psfx-style-debug", `
      #psfx-debug { position: fixed; left: 8px; top: 44px; z-index: 2147483500; width: 380px; max-width: 92vw; border-radius: 8px; background: rgba(8,10,20,.93);
        border: 1px solid #66aaff; color: #dfe6ff; font: 11px/1.35 Consolas, Menlo, monospace; box-shadow: 0 6px 24px rgba(0,0,0,.6); }
      #psfx-debug .hd { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-bottom: 1px solid rgba(160,185,255,.25); font-weight: bold; cursor: move; user-select: none; touch-action: none; }
      #psfx-debug.dragging { opacity: .85; }
      #psfx-debug .hd span { flex: 1; } #psfx-debug button { background: #1b2036; color: #fff; border: 1px solid rgba(160,185,255,.4); border-radius: 4px; font: inherit; padding: 1px 6px; cursor: pointer; }
      #psfx-debug .live { padding: 4px 8px; color: #ffd76a; border-bottom: 1px solid rgba(160,185,255,.25); white-space: pre-wrap; word-break: break-word; }
      #psfx-debug .body { height: 34vh; overflow-y: auto; padding: 4px 8px; white-space: pre-wrap; word-break: break-word; user-select: text; }
    `);
    const box = el("div"); box.id = "psfx-debug";
    const hd = el("div", "hd"), title = el("span", null, "PSFX camera debug");
    const bCopy = el("button", null, "Copy"), bClear = el("button", null, "Clear"), bOff = el("button", null, "Off");
    bCopy.onclick = dbgCopy; bClear.onclick = () => { DBG.lines.length = 0; DBG.body.replaceChildren(); };
    bOff.onclick = () => dbgSet(false);
    hd.append(title, bCopy, bClear, bOff);
    DBG.live = el("div", "live"); DBG.body = el("div", "body");
    box.append(hd, DBG.live, DBG.body);
    document.body.appendChild(box); DBG.box = box;

    const clampPos = (l, t) => [
      Math.min(Math.max(-box.offsetWidth + 80, l), innerWidth - 80),
      Math.min(Math.max(0, t), innerHeight - 30),
    ];
    const place = (l, t) => { [l, t] = clampPos(l, t); box.style.left = l + "px"; box.style.top = t + "px"; DBG.pos = { l, t }; };
    if (DBG.pos) place(DBG.pos.l, DBG.pos.t);
    let drag = null;
    hd.addEventListener("pointerdown", e => {
      if (e.button !== 0 || e.target.closest("button")) return;
      const r = box.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      try { hd.setPointerCapture(e.pointerId); } catch {}
      box.classList.add("dragging"); e.preventDefault();
    });
    hd.addEventListener("pointermove", e => { if (drag) place(e.clientX - drag.dx, e.clientY - drag.dy); });
    const endDrag = e => { if (!drag) return; drag = null; box.classList.remove("dragging"); try { hd.releasePointerCapture(e.pointerId); } catch {} };
    hd.addEventListener("pointerup", endDrag);
    hd.addEventListener("pointercancel", endDrag);
    hd.addEventListener("dblclick", e => { if (e.target.closest("button")) return; DBG.pos = null; box.style.left = "8px"; box.style.top = "44px"; });
    addEventListener("resize", () => { if (DBG.box === box && DBG.pos) place(DBG.pos.l, DBG.pos.t); });
  }
  function dbgSet(on) {
    if (on === DBG.on) return;
    if (!on) {
      dlog("debug", "debug OFF");
      DBG.on = false; clearInterval(DBG.timer);
      DBG.box?.remove(); DBG.styleEl?.remove(); DBG.box = DBG.body = DBG.live = DBG.styleEl = null;
      banner("PSFX debug OFF");
      return;
    }
    DBG.on = true; DBG.t0 = performance.now(); DBG.lines.length = 0;
    dbgBuild();
    DBG.timer = setInterval(() => { try { if (DBG.live) DBG.live.textContent = mods.camera.live(); } catch {} }, 250);
    try { refreshCtx(); } catch {}
    const b = C.battle;
    dlog("debug", `PSFX v${VER} debug ON. Camera mod: ${mods.camera.on ? "on" : "OFF"}`);
    dlog("debug", `room=${C.room?.id || "none"} battle=${!!b} scene=${!!C.scene} me=${toID(window.PS?.user?.name ?? "") || "?"} yourSide=${C.room?.side?.id || C.room?.request?.side?.id || "none"} reducedMotion=${reduced()} replay=${!!b?.isReplay}`);
    if (b) dlog("debug", "battle functions: " + ["setViewpoint", "setPerspective", "switchViewpoint", "switchSides", "addBatch", "add", "run"].map(n => `${n}=${typeof b[n] === "function" ? "yes" : "NO"}`).join(" "));
    else dlog("debug", "no battle found yet: open a battle room and I'll keep logging");
    mods.camera.report?.();
    dlog("cam", mods.camera.live().replace(/\n/g, " | "));
    banner("PSFX debug ON (type !debug again to turn off)");
  }

  const chatCmd = (() => {
    const RE = /^!(debug|reset)(?:\s+(on|off|copy|clear))?\s*$/i;
    let last = -1e9;
    function run(cmd, arg) {
      if (cmd === "reset") { mods.rank.reset(); banner("Rank reset: " + mods.rank.get().text); return; }
      if (arg === "copy") { if (!DBG.on) dbgSet(true); dbgCopy(); }
      else if (arg === "clear") { DBG.lines.length = 0; DBG.body?.replaceChildren(); }
      else if (arg === "on") dbgSet(true);
      else if (arg === "off") dbgSet(false);
      else dbgSet(!DBG.on);
    }
    const onKey = e => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      const t = e.target;
      if (!t || !(t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      const v = String((t.isContentEditable ? t.textContent : t.value) || "").trim(), m = RE.exec(v);
      if (!m) return;
      e.preventDefault(); e.stopImmediatePropagation();
      try {
        if (t.isContentEditable) t.textContent = "";
        else { t.value = ""; t.dispatchEvent(new Event("input", { bubbles: true })); }
      } catch {}
      const now = performance.now();
      if (now - last < 500) return;
      last = now;
      run(m[1].toLowerCase(), (m[2] || "").toLowerCase());
    };
    return {
      start() { document.addEventListener("keydown", onKey, true); },
      stop() { document.removeEventListener("keydown", onKey, true); dbgSet(false); },
    };
  })();

  mods.camera = (() => {
    const QUIET_MS = 1200, FLIP_WAIT_MS = 3000, IDLE_MS = 300, COOLDOWN_MS = 3000, FLIP_GRACE_MS = 1500;
    const MAX_SCALE = 1.2, OMEGA = 2.2, REST = [1, 0, 0, 0];
    const SKIP = /(^|\s)(leftbar|rightbar|messagebar|tooltips|turn|battle-options|psfx-turns|psfx-vig|message|result)(\s|$)/i;
    const drift = (t, z) => [z + .008 * Math.sin(t / 3400), .006 * Math.sin(t / 2900), .003 * Math.sin(t / 4100), 0];
    const PROGRESS = /^\|(?:move|switch|drag|cant|faint|turn|upkeep|win|tie|swap|replace|detailschange|-)/;
    const isProgress = c => (Array.isArray(c) ? c.some(x => typeof x === "string" && PROGRESS.test(x)) : typeof c === "string" && PROGRESS.test(c));
    const isSideId = id => id === "p1" || id === "p2";
    const sideOf = s => s?.sideid || s?.id;

    let battle = null, playerId = null, stepSig = "", stepAt = 0;
    let flipped = false, flipKey = "", flippedAt = 0, waitSince = 0, idleSince = 0, cooldownUntil = 0, cutTimer = 0, cutting = false;
    let scene = null, layers = [], layerSig = "", layerNames = "", W = 0, H = 0, vig = null, vigOn = false;
    let hooks = [], hookedBattle = null;
    let cutGen = 0, pendingAfter = null, hold = null, holdTimer = 0, revertTimer = 0, manual = false;
    let active = false, last = 0, styleEl = null;
    let lastViewAt = 0, lastHeal = 0, lastWhy = "", hookNote = "";
    const pos = REST.slice(), vel = [0, 0, 0, 0];

        function setView(id, b = C.battle) {
      if (!isSideId(id) || !b?.p1 || !b?.p2) return false;
      const before = viewOf(b);
      if (before === id) return true;
      lastViewAt = performance.now();
      const near = b[id], far = b[id === "p1" ? "p2" : "p1"];
      near.isFar = false; far.isFar = true;
      if ("nearSide" in b) { b.nearSide = near; b.farSide = far; }
      if ("viewpointSwitched" in b) b.viewpointSwitched = id === "p2";
      if ((b.sides?.length || 0) > 2) { b.sides[near.n + 2].isFar = false; b.sides[far.n + 2].isFar = true; }
      let how = "";
      const keepMine = b.myPokemon, keepAlly = b.myAllyPokemon;
      try {
        if (typeof b.seekTurn === "function") { b.seekTurn(Infinity, true); how = "seekTurn(Infinity)"; }
        else if (typeof b.resetToCurrentTurn === "function") { b.resetToCurrentTurn(); how = "resetToCurrentTurn"; }
      } catch (e) { warn("camera view", e); dlog("view", `scene rebuild threw: ${e?.message || e}`); }
      if (keepMine && !b.myPokemon) b.myPokemon = keepMine;
      if (keepAlly && !b.myAllyPokemon) b.myAllyPokemon = keepAlly;
      const after = viewOf(b);
      dlog("view", `${before} -> ${id} visual flip via ${how || "NOTHING"}; near is now ${after}${after === id ? "" : "  (DID NOT CHANGE)"}; real mySide stays ${sideOf(b.mySide)}; turn=${b.turn} atQueueEnd=${b.atQueueEnd} seeking=${b.seeking}`);
      return after === id;
    }
    const CHOICE_SEL = '.movemenu button, .switchmenu button, button[data-cmd^="/move "], button[data-cmd^="/switch "], button[data-cmd^="/team "], button[name="chooseMove"], button[name="chooseSwitch"], button[name="chooseTeamPreview"]';
    const CANCEL_SEL = 'button[data-cmd="/cancel"], button[name="undoChoice"]';
    let lastButtons = "", lastFlipped = null;
    let btnAt = -1e9, btnVal = "none";
    function buttonState() {
      const now = performance.now();
      if (now - btnAt > 100) { btnAt = now; btnVal = readButtons(); }
      return btnVal;
    }
    function readButtons() {
      const rm = C.room;
      const root = rm?.__view?.base || (rm?.id && document.getElementById(`room-${rm.id}`)) || rm?.el || rm?.$el?.[0];
      if (!root) return "none";
      const shown = e => !e.disabled && e.getClientRects().length > 0;
      if ([...root.querySelectorAll(CANCEL_SEL)].some(shown)) return "submitted";
      return [...root.querySelectorAll(CHOICE_SEL)].some(shown) ? "choosing" : "none";
    }
    function record() {
      const btn = buttonState();
      if (btn !== lastButtons) { lastButtons = btn; dlog("buttons", btn); }
      if (flipped !== lastFlipped) { lastFlipped = flipped; dlog("camera", flipped ? "FLIPPED" : "not flipped"); }
    }
    const isWaiting = () => {
      const btn = buttonState();
      if (btn !== "none") return btn === "submitted";
      const r = C.room?.request;
      if (!r) return false;
      let done = false;
      try { done = !!C.room.choices?.isDone?.(); } catch {}
      return r.requestType === "wait" || r.wait === true || (!!r.requestType && done);
    };
    const isSettled = b => {
      const now = performance.now(), sig = `${b.currentStep}:${b.stepQueue?.length}:${b.turn}`;
      if (sig !== stepSig) { stepSig = sig; stepAt = now; }
      return b.atQueueEnd !== false && now - stepAt > QUIET_MS;
    };
    const requestKey = b => { const r = C.room?.request; return r ? String(r.rqid ?? b.turn) : ""; };

    function gate(b, now, settled, waiting, key) {
      if (b.isReplay) return ["replay", "not flipping: this is a replay"];
      if (b.ended) return ["ended", "not flipping: battle ended"];
      if (reduced()) return ["reduced", "not flipping: reduce-motion is on"];
      if (!S.flip) return ["flipoff", "not flipping: opponent-view flip is OFF in settings (it makes the client replay the turn)"];
      if (!waiting) return ["notwaiting", "not flipping: it is your turn (or nothing is pending)"];
      if (!settled) return ["anim", `not flipping yet: animations still playing (atQueueEnd=${b.atQueueEnd}, quiet ${(Math.max(0, now - stepAt) / 1000).toFixed(1)}/${QUIET_MS / 1000}s)`];
      if (now - waitSince < FLIP_WAIT_MS) return ["quiet", `not flipping yet: you've been waiting ${((now - waitSince) / 1000).toFixed(1)}/${FLIP_WAIT_MS / 1000}s`];
      if (now < cooldownUntil) return ["cool", `not flipping yet: cooldown, ${((cooldownUntil - now) / 1000).toFixed(1)}s left`];
      if (key === flipKey) return ["same", `not flipping: already flipped once for request ${key}`];
      return null;
    }
    function trace(g) {
      const code = g ? g[0] : "go";
      if (code === lastWhy) return;
      lastWhy = code;
      dlog("why", g ? g[1] : "all conditions met, flipping now");
    }
    function live(now = performance.now()) {
      const b = C.battle;
      if (!C.scene) return "no battle scene on screen";
      if (!b) return "scene found but no battle object";
      const waiting = isWaiting(), settled = b.atQueueEnd !== false && now - stepAt > QUIET_MS;
      const g = flipped ? null : playerId ? gate(b, now, settled, waiting, requestKey(b)) : ["noside", "no player side known (spectating?)"];
      const gt = flipped ? "FLIPPED to opponent view" : g ? g[1] : "ready to flip";
      return `flipped=${flipped ? "yes" : "no"} buttons=${buttonState()} view=${viewOf(b)} you=${playerId || "?"} cam=${active ? "on" : "off"}\n${gt}`;
    }

    function overlay(id, css) {
      const e = document.createElement("div");
      e.id = id; e.className = id; e.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;" + css;
      scene.appendChild(e);
      void e.offsetWidth;
      return e;
    }
    function ensureOverlays() {
      if (!vig?.isConnected || vig.parentElement !== scene) {
        vig = overlay("psfx-vig", "z-index:40;transition:opacity .9s ease;background:radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0) 50%, rgba(8,6,20,.55) 100%)");
        vigOn = false;
      }
      if (vigOn !== flipped) { vigOn = flipped; vig.style.opacity = flipped ? "1" : "0"; }
    }
    function cancelCut() {
      clearTimeout(cutTimer); cutting = false; cutGen++;
      ghost?.remove(); ghost = null;
      const a = pendingAfter; pendingAfter = null;
      if (a) { try { a(); } catch (e) { warn("camera after", e); } }
    }
    function flushHold() {
      clearTimeout(holdTimer);
      const q = hold; hold = null;
      if (q) for (const f of q) { try { f(); } catch (e) { warn("camera flush", e); } }
    }
    function unhook() {
      clearTimeout(revertTimer); revertTimer = 0;
      flushHold();
      for (const h of hooks) { if (h.own) h.b[h.name] = h.orig; else delete h.b[h.name]; }
      hooks = []; hookedBattle = null;
    }
    function wrap(b, name, make) {
      if (typeof b[name] !== "function") return false;
      const orig = b[name], own = Object.prototype.hasOwnProperty.call(b, name);
      b[name] = make(orig);
      hooks.push({ b, name, orig, own });
      return true;
    }
    function hook(b) {
      if (hookedBattle === b) return;
      unhook();
      hookedBattle = b;
      const progress = orig => function (cmd) {
        const self = this, args = arguments;
        if (hold) { hold.push(() => orig.apply(self, args)); return; }
        if (flipped && isProgress(cmd)) {
          dlog("flip", "opponent's turn data arrived, easing back to your side");
          hold = [() => orig.apply(self, args)];
          clearTimeout(holdTimer); holdTimer = setTimeout(flushHold, 9000);
          scheduleRevert(0, "opponent's moves arrived (progress line)", flushHold);
          return;
        }
        return orig.apply(this, arguments);
      };
      const got = [];
      if (wrap(b, "addBatch", progress)) got.push("addBatch");
      if (wrap(b, "add", progress)) got.push("add");
      hookNote = `hooked battle functions: ${got.join(", ") || "NONE"}${got.includes("add") || got.includes("addBatch") ? "" : "  (no add/addBatch: flip only ends via request change or idle)"}`;
      dlog("hook", hookNote);
    }
    let ghost = null;
    function makeGhost(host) {
      const r = host.getBoundingClientRect();
      if (!r.width || !host.offsetWidth) return null;
      const g = host.cloneNode(true);
      g.removeAttribute("id");
      g.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
      Object.assign(g.style, {
        position: "fixed", left: `${r.left}px`, top: `${r.top}px`, margin: "0",
        width: `${host.offsetWidth}px`, height: `${host.offsetHeight}px`,
        transformOrigin: "0 0", transform: `scale(${r.width / host.offsetWidth})`,
        zIndex: "50", pointerEvents: "none", opacity: "1",
      });
      document.body.appendChild(g);
      return g;
    }
    function cut(fn, after) {
      cancelCut();
      const host = C.host;
      ghost = scene && host && !reduced() && !document.hidden ? makeGhost(host) : null;
      try { fn(); } catch (e) { warn("camera cut", e); }
      if (!ghost) { after?.(); return; }
      cutting = true;
      pendingAfter = after || null;
      const gen = cutGen, t0 = performance.now(), FADE = 450;
      const fade = () => {
        if (gen !== cutGen) return;
        const b = C.battle;
        if (b && (b.atQueueEnd === false || b.seeking != null) && performance.now() - t0 < 1500) { cutTimer = setTimeout(fade, 30); return; }
        ghost.style.transition = `opacity ${FADE}ms ease-in-out`;
        ghost.style.opacity = "0";
        cutTimer = setTimeout(cancelCut, FADE);
      };
      cutTimer = setTimeout(fade, 120);
    }
    function scheduleRevert(delay, why, after) {
      if (revertTimer) return;
      dlog("flip", `will return to your side in ${delay}ms: ${why}`);
      revertTimer = setTimeout(() => {
        revertTimer = 0;
        if (!flipped) { after?.(); return; }
        endFlip(false, why, after);
      }, delay);
    }
    function endFlip(instant, why = "?", after) {
      dlog("flip", `END (${instant ? "instant" : "smooth"}): ${why}`);
      clearTimeout(revertTimer); revertTimer = 0;
      if (!after && hold) after = flushHold;
      flipped = false; waitSince = idleSince = 0;
      cooldownUntil = performance.now() + COOLDOWN_MS;
      cancelCut();
      if (viewOf(C.battle) === playerId) { after?.(); return; }
      if (instant || !scene) { setView(playerId); after?.(); } else cut(() => setView(playerId), after);
    }

    function driveView(b, now) {
      if (b.isReplay) return;
      const id = C.room?.side?.id || C.room?.request?.side?.id;
      if (isSideId(id) && id !== playerId) { playerId = id; dlog("side", `you are ${id}`); }
      if (!playerId) return;
      if (manual) {
        if (cutting) return;
        if (b.ended) { manual = false; setView(playerId, b); return; }
        if (viewOf(b) === playerId) manual = false; else return;
      }
      const settled = isSettled(b), waiting = isWaiting(), key = requestKey(b);
      if (flipped) {
        idleSince = waiting ? 0 : (idleSince || now);
        const reverted = now - flippedAt > FLIP_GRACE_MS && viewOf(b) === playerId;
        const fresh = !waiting && key !== flipKey;
        const cancelled = !!idleSince && now - idleSince > IDLE_MS;
        if (b.ended || reduced() || !S.flip || reverted || (cancelled && !revertTimer)) {
          const why = b.ended ? "battle ended" : !S.flip ? "flip turned off in settings" : reduced() ? "reduce-motion turned on" : reverted ? "view was already back on your side (the flip didn't stick)" : fresh ? `new request ${key} arrived` : "your turn again (choice cancelled / new request)";
          endFlip(b.ended || reduced() || !S.flip || reverted, why);
        }
        return;
      }
      if (!b.ended && !cutting && now >= cooldownUntil && now - lastViewAt > 1500 && now - lastHeal > 3000 && viewOf(b) !== playerId) {
        lastHeal = now;
        if (flippedAt && now - flippedAt < 8000) {
          dlog("heal", `view was stuck on ${viewOf(b)} while not flipped, restoring to ${playerId}`);
          setView(playerId, b);
        } else {
          manual = true;
          dlog("view", "you switched the viewpoint yourself - keeping it (use Switch viewpoint to go back)");
        }
      }
      if (b.ended || reduced() || !S.flip || !waiting) { waitSince = 0; trace(gate(b, now, settled, waiting, key)); return; }
      if (!waitSince) waitSince = now;
      const g = gate(b, now, settled, waiting, key);
      trace(g);
      if (g) return;
      flipKey = key; flipped = true; flippedAt = now; idleSince = 0;
      dlog("flip", `START: showing opponent's side (request ${key})`);
      cut(() => setView(playerId === "p1" ? "p2" : "p1"));
    }

    function clearLayers(root) {
      for (const e of root.querySelectorAll(".psfx-cam-layer")) {
        e.classList.remove("psfx-cam-layer");
        e.style.transformOrigin = e.style.scale = e.style.translate = e.style.rotate = "";
      }
      layers = []; layerSig = "";
    }
    function refreshLayers() {
      W = scene.offsetWidth; H = scene.offsetHeight;
      const sig = `${scene.children.length}:${W}x${H}`;
      if (sig === layerSig && layers.every(l => l.e.isConnected)) return;
      layerSig = sig;
      const cx = W / 2, cy = H * 0.6;
      layers = [];
      const skipped = [];
      for (const e of scene.children) {
        const cls = String(e.className || "");
        if (SKIP.test(cls)) { skipped.push(cls.trim().split(/\s+/)[0] || e.tagName); continue; }
        e.classList.add("psfx-cam-layer");
        e.style.transformOrigin = `${cx - e.offsetLeft}px ${cy - e.offsetTop}px`;
        layers.push({ e, d: /backdrop/.test(cls) ? 0.5 : 1, s: "", t: "", r: "" });
      }
      if (DBG.on) {
        const names = layers.map(l => (String(l.e.className).replace("psfx-cam-layer", "").trim().split(/\s+/)[0] || l.e.tagName.toLowerCase())).join(",");
        if (names !== layerNames) {
          layerNames = names;
          dlog("layers", `${layers.length} moving layers [${names}] | skipped [${skipped.join(",")}] | scene ${W}x${H}`);
          if (!layers.length) dlog("layers", "WARNING: no layers found, the camera has nothing to move");
        }
      }
    }

    function render(now) {
      const r = pos[3];
      const s = clamp(pos[0], 1, MAX_SCALE), rot = Math.abs(r) * 0.01745 * Math.hypot(W, H) / 2;
      const mx = Math.max(0, (s - 1) * W / 2 - rot), my = Math.max(0, (s - 1) * H / 2 - rot);
      const tx = clamp(pos[1] * W, -mx, mx), ty = clamp(pos[2] * H, -my, my);
      for (const l of layers) {
        const d = l.d, sc = (1 + (s - 1) * d).toFixed(4), tr = `${(tx * d).toFixed(2)}px ${(ty * d).toFixed(2)}px`, ro = `${(r * d).toFixed(3)}deg`;
        if (l.s !== sc) { l.e.style.scale = sc; l.s = sc; }
        if (l.t !== tr) { l.e.style.translate = tr; l.t = tr; }
        if (l.r !== ro) { l.e.style.rotate = ro; l.r = ro; }
      }
    }

    return {
      on: false,
      get flipped() { return flipped || cutting; },
      get cutting() { return cutting; },
      start() {
        dlog("cam", "camera mod started");
        styleEl = addStyle("psfx-style-camera", `
          .battle .seeking { display: none !important; }
          .innerbattle { overflow: hidden !important; }
          .psfx-cam-layer { will-change: scale, translate, rotate; }
        `);
      },
      stop() {
        dlog("cam", "camera mod stopped");
        if (manual) { manual = false; try { setView(playerId); } catch {} }
        if (flipped) endFlip(true, "camera mod stopped");
        unhook();
        cancelCut(); 
        clearLayers(document);
        vig?.remove(); vig = null;
        pos.splice(0, 4, ...REST); vel.fill(0);
        styleEl?.remove();
        scene = null; active = false;
      },
      tick() {
        const b = C.battle, now = performance.now();
        if (b !== battle) {
          dlog("battle", `battle changed: ${battle ? "had one" : "none"} -> ${b ? (C.room?.id || "unknown room") : "none"}`);
          if (flipped && battle && playerId) { dlog("flip", "was flipped when the battle changed, restoring the old battle's view"); cancelCut(); setView(playerId, battle); }
          cancelCut();
          unhook();
          battle = b; playerId = null; flipped = false; flipKey = ""; waitSince = idleSince = cooldownUntil = 0;
          stepSig = ""; stepAt = now; lastWhy = ""; lastButtons = ""; lastFlipped = null; btnAt = -1e9; layerNames = ""; pos.splice(0, 4, ...REST); vel.fill(0);
        }
        if (b) { hook(b); driveView(b, now); record(); }
        const sc = C.scene;
        if (sc !== scene) {
          dlog("scene", `scene ${sc ? "found" : "lost"} (${sc ? sc.children.length + " children" : "-"})`);
          if (scene) clearLayers(scene);
          vig?.remove(); vig = null;
          scene = sc; layerNames = "";
        }
        const was = active;
        active = !!scene && !!b && !reduced();
        if (was !== active) dlog("cam", `camera ${active ? "ACTIVE" : "idle"} (scene=${!!scene} battle=${!!b} reduced=${reduced()})`);
        if (!scene) return;
        ensureOverlays();
        if (active) {
          refreshLayers();
          render(now);
        }
      },
      frame(t) {
        if (t - last < 30) return;
        const dt = Math.min(0.05, (t - (last || t)) / 1000);
        last = t;
        if (!layers.length || dt <= 0) return;
        if (!pos.every(Number.isFinite) || !vel.every(Number.isFinite)) {
          dlog("cam", "pose became NaN/Infinity, resetting camera to rest");
          pos.splice(0, 4, ...REST); vel.fill(0);
        }
        const om = OMEGA;
        const tgt = !active ? REST : drift(t, flipped ? 1.07 : 1.04), k = om * om, c = 2 * om;
        for (let i = 0; i < 4; i++) {
          vel[i] += (k * (tgt[i] - pos[i]) - c * vel[i]) * dt;
          pos[i] += vel[i] * dt;
        }
        render(t);
        if (!active && Math.abs(pos[0] - 1) < 5e-4 && Math.abs(pos[1]) < 5e-4 && Math.abs(pos[2]) < 5e-4 && Math.abs(pos[3]) < 5e-3 && scene) clearLayers(scene);
      },
      live,
      report() { layerNames = ""; if (hookNote) dlog("hook", hookNote); },
      debug: () => ({
        playerId, flipped, flipKey, active, waiting: isWaiting(),
        mySide: sideOf(C.battle?.mySide) ?? null, requestType: C.room?.request?.requestType ?? null,
        rqid: C.room?.request?.rqid ?? null, layers: layers.length, pose: pos.map(v => +v.toFixed(4)),
      }),
    };
  })();

  mods.moves = (() => {
    const SVG_BOLT = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 30' preserveAspectRatio='none'%3E%3Cpolyline points='0,15 12,4 22,23 34,7 46,25 58,5 70,23 82,8 100,16' fill='none' stroke='%23fff36b' stroke-width='2.2' stroke-linejoin='bevel'/%3E%3C/svg%3E\")";
    let styleEl = null;
    const lastExplain = [];

    function effVs(foe, mv, ignoreAb) {
      const fsp = species(foe.speciesForme || foe.name);
      let eff = typeMult(mv.type, typesOf(foe, fsp));
      if (!ignoreAb && IMMUNE_ABILITY[toID(foe.ability)] === toID(mv.type)) eff = 0;
      return eff;
    }
    function advantages(b, atk, mv) {
      if (!mv || mv.category === "Status") return null;
      const foes = (C.opp?.active || []).filter(alive);
      if (!foes.length) return null;
      const { mon, srv } = atk;
      const id = toID(mv.id || mv.name), mt = toID(mv.type);
      const asp = species(mon.speciesForme || mon.name);
      const aTypes = (asp?.types || []).map(toID);
      const aAbility = toID(srv?.ability || srv?.baseAbility || mon.ability), aItem = toID(srv?.item);
      const wx = toID(b.weather), terr = terrainOf(b);
      const tera = mon.terastallized && mon.terastallized !== "Stellar" ? toID(mon.terastallized) : null;
      const stab = aTypes.includes(mt) || tera === mt;
      const weatherBoost = (/^(raindance|primordialsea)$/.test(wx) && mt === "water") || (/^(sunnyday|desolateland)$/.test(wx) && mt === "fire");
      const aGround = !aTypes.includes("flying") && tera !== "flying" && aAbility !== "levitate" && aItem !== "airballoon";
      const terrainBoost = aGround && ((terr === "electric" && mt === "electric") || (terr === "grassy" && mt === "grass") || (terr === "psychic" && mt === "psychic"));
      const rain = /^(raindance|primordialsea)$/.test(wx), acc = mv.accuracy;
      let perfect = acc === true;
      if (!perfect && ["thunder", "hurricane", "bleakwindstorm", "wildboltstorm", "sandsearstorm"].includes(id) && rain) perfect = true;
      if (!perfect && id === "blizzard" && /^(snow|hail)$/.test(wx)) perfect = true;
      if (!perfect && aAbility === "noguard") perfect = true;
      const aKey = id === "bodypress" ? "def" : (mv.category === "Physical" ? "atk" : "spa");
      const defCat = /^(psyshock|psystrike|secretsword)$/.test(id) ? "Physical" : mv.category;
      const dKey = defCat === "Physical" ? "def" : "spd";
      const ignoreAb = ["moldbreaker", "teravolt", "turboblaze"].includes(aAbility);
      let best = null;
      for (const foe of foes) {
        const eff = effVs(foe, mv, ignoreAb);
        if (eff === 0) continue;
        const reasons = [];
        const boosted = id === "foulplay" ? (foe.boosts?.atk || 0) > 0 : ((mon.boosts?.[aKey] || 0) > 0 || (foe.boosts?.[dKey] || 0) < 0);
        if (boosted) reasons.push("stat boost");
        if (terrainBoost) reasons.push("terrain");
        if (stab) reasons.push("STAB");
        if (weatherBoost) reasons.push("weather");
        if (eff >= 2) reasons.push(eff >= 4 ? "extremely effective" : "super effective");
        if (perfect || toID(foe.ability) === "noguard") reasons.push("accuracy");
        if (!best || reasons.length > best.count) best = { count: reasons.length, reasons, foe: foe.name };
      }
      return best;
    }
    const CHIP = { 0: "0", 0.25: "¼", 0.5: "½", 1: "1", 2: "2", 4: "4" };
    function chip(btn, mv, b) {
      let c = btn.querySelector(":scope > .psfx-eff");
      const foes = (C.opp?.active || []).filter(alive);
      if (!mv || mv.category === "Status" || !foes.length || !S.moves) { c?.remove(); return; }
      const vals = foes.map(f => effVs(f, mv, false));
      if (vals.every(v => v === 1)) { c?.remove(); return; }
      if (!c) { c = el("span", "psfx-eff"); btn.appendChild(c); }
      const text = "×" + vals.map(v => CHIP[v] ?? v).join("/");
      if (c.textContent !== text) c.textContent = text;
      const cls = vals.some(v => v > 1) ? "se" : vals.every(v => v === 0) ? "imm" : "nve";
      c.className = "psfx-eff " + cls;
    }

    function tickMoves() {
      const b = C.battle;
      lastExplain.length = 0;
      document.body.classList.toggle("psfx-anim-always", S.anim === "always");
      for (const btn of $$('.movemenu button.movebutton, .movemenu button[data-cmd^="/move "]')) {
        if (btn.offsetParent === null) continue;
        if (btn.disabled) { btn.classList.remove("psfx-mb", "psfx-strong"); btn.removeAttribute("data-psfx-type"); continue; }
        const name = btn.getAttribute("data-move") || btn.firstChild?.textContent?.trim();
        let mv = null;
        try { mv = name ? moveData(name) : null; } catch {}
        const type = mv?.type || btn.querySelector("small.type")?.textContent?.trim();
        if (!btn.classList.contains("psfx-mb")) btn.classList.add("psfx-mb");
        if (S.anim === "off") btn.removeAttribute("data-psfx-type");
        else if (type && btn.getAttribute("data-psfx-type") !== type) btn.setAttribute("data-psfx-type", type);
        let strong = false;
        if (ownSide() && mv) {
          try {
            const atk = pickAttacker(b, C.room, name);
            const adv = atk ? advantages(b, atk, mv) : null;
            strong = !!adv && adv.count >= 3;
            if (adv) lastExplain.push({ move: name, count: adv.count, reasons: adv.reasons.join(", "), vs: adv.foe });
            chip(btn, mv, b);
          } catch (e) { warn("moves", e); }
        }
        if (btn.classList.contains("psfx-strong") !== strong) btn.classList.toggle("psfx-strong", strong);
      }
    }

    return {
      on: false,
      start() {
        styleEl = addStyle("psfx-style-moves", `
          .movemenu button.psfx-mb { position: relative; overflow: hidden; isolation: isolate; transition: scale .2s, box-shadow .25s, filter .25s; }
          .movemenu button.psfx-mb::before, .movemenu button.psfx-mb::after { content: ""; position: absolute; pointer-events: none; z-index: -1; }
          body:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong),
          body:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong)::before,
          body:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong)::after { animation-play-state: paused !important; }
          @media (prefers-reduced-motion: reduce) { .movemenu button.psfx-mb, .movemenu button.psfx-mb::before, .movemenu button.psfx-mb::after { animation: none !important; } }

          .psfx-eff { position: absolute; top: 1px; right: 2px; z-index: 4; padding: 0 4px; border-radius: 7px; font: bold 10px/14px Arial, sans-serif; color: #fff; text-shadow: 0 1px 1px #000; pointer-events: none; background: rgba(12,15,27,.8); }
          .psfx-eff.se { background: #c2542d; } .psfx-eff.nve { background: #3a66b8; } .psfx-eff.imm { background: #555; }

          @keyframes psfx-rise   { to { background-position-y: -40px; } }
          @keyframes psfx-fall   { to { background-position-y: 40px; } }
          @keyframes psfx-slide  { to { background-position-x: 40px; } }
          @keyframes psfx-spin   { to { transform: rotate(360deg); } }
          @keyframes psfx-shine  { from { transform: translateX(-130%) skewX(-20deg); } to { transform: translateX(260%) skewX(-20deg); } }
          @keyframes psfx-twinkle{ 0%,100% { opacity: .15; } 50% { opacity: 1; } }
          @keyframes psfx-pulse  { 0%,100% { opacity: .35; } 50% { opacity: .9; } }
          @keyframes psfx-fire   { from { transform: scaleY(.75) translateY(2px); opacity: .8; } to { transform: scaleY(1.15) translateY(-2px); opacity: 1; } }
          @keyframes psfx-sway   { from { transform: skewX(-9deg); } to { transform: skewX(9deg); } }
          @keyframes psfx-zap    { 0%,86%,100% { opacity: 0; } 88% { opacity: .55; } 91% { opacity: 0; } 94% { opacity: .4; } }
          @keyframes psfx-bolt   { 0%,100% { opacity: .95; transform: translateX(0); } 25% { opacity: .35; transform: translateX(3px); } 50% { opacity: 1; transform: translateX(-3px); } 75% { opacity: .5; transform: translateX(2px); } }
          @keyframes psfx-punch  { 0%,80%,100% { translate: 0 0; } 84% { translate: -2px 1px; } 88% { translate: 2px -1px; } 92% { translate: -1px 0; } 96% { translate: 1px 1px; } }
          @keyframes psfx-burst  { 0%,70% { transform: scale(0); opacity: 0; } 78% { opacity: .8; } 100% { transform: scale(1.6); opacity: 0; } }
          @keyframes psfx-bob    { 0%,100% { translate: 0 0; } 50% { translate: 0 -2px; } }
          @keyframes psfx-crawl  { to { background-position: 30px 18px, -24px 30px; } }
          @keyframes psfx-rumble { 0%,100% { translate: 0 0; } 25% { translate: 0 1px; } 75% { translate: 0 -1px; } }

          .psfx-mb[data-psfx-type="Fire"]::before { left: 0; right: 0; bottom: -6px; height: 75%; transform-origin: bottom; animation: psfx-fire .7s ease-in-out infinite alternate;
            background: radial-gradient(ellipse 16px 26px at 10% 100%, #ffe066 0 25%, #ff8a1f 55%, transparent 74%), radial-gradient(ellipse 18px 30px at 34% 106%, #ffd34d 0 25%, #ff6a1a 55%, transparent 74%),
                        radial-gradient(ellipse 16px 24px at 60% 100%, #ffe066 0 25%, #ff7a1a 55%, transparent 74%), radial-gradient(ellipse 18px 30px at 86% 106%, #ffd34d 0 25%, #ff5a14 55%, transparent 74%); }
          .psfx-mb[data-psfx-type="Fire"]::after { inset: 0; background: radial-gradient(circle, #ffd27a 0 1.5px, transparent 2px) 20% 100% / 34px 40px, radial-gradient(circle, #ffb347 0 1.2px, transparent 2px) 70% 100% / 46px 40px; animation: psfx-rise 1.3s linear infinite; }
          .psfx-mb[data-psfx-type="Water"]::before { left: 0; right: 0; bottom: 0; height: 48%; background: radial-gradient(circle at 10px 0, transparent 9px, rgba(120,190,255,.55) 10px) 0 0 / 20px 100% repeat-x; animation: psfx-slide 2.2s linear infinite; }
          .psfx-mb[data-psfx-type="Water"]::after { left: 0; right: 0; bottom: 0; height: 32%; background: radial-gradient(circle at 10px 0, transparent 9px, rgba(190,230,255,.5) 10px) 6px 0 / 20px 100% repeat-x; animation: psfx-slide 1.5s linear infinite reverse; }
          .psfx-mb[data-psfx-type="Grass"]::before { inset: 0; background: repeating-linear-gradient(105deg, transparent 0 9px, rgba(90,225,110,.3) 9px 12px); transform-origin: bottom; animation: psfx-sway 1.8s ease-in-out infinite alternate; }
          .psfx-mb[data-psfx-type="Grass"]::after { left: -4px; right: -4px; bottom: 0; height: 32%; background: repeating-linear-gradient(90deg, rgba(40,175,65,.75) 0 2px, transparent 2px 6px); transform-origin: bottom; animation: psfx-sway 1.2s ease-in-out infinite alternate-reverse; }
          .psfx-mb[data-psfx-type="Electric"]::before { inset: 0; background: ${SVG_BOLT} center / 100% 100% no-repeat; animation: psfx-bolt .45s steps(1) infinite; }
          .psfx-mb[data-psfx-type="Electric"]::after { inset: 0; background: rgba(255,240,120,.5); animation: psfx-zap 2.4s linear infinite; }
          .psfx-mb[data-psfx-type="Ice"] { clip-path: polygon(7px 0, calc(100% - 7px) 0, 100% 7px, 100% calc(100% - 7px), calc(100% - 7px) 100%, 7px 100%, 0 calc(100% - 7px), 0 7px); }
          .psfx-mb[data-psfx-type="Ice"]::before { top: 0; bottom: 0; left: 0; width: 45%; background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,.6) 50%, transparent 70%); animation: psfx-shine 2.6s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Ice"]::after { inset: 0; background: radial-gradient(circle, #fff 0 1.2px, transparent 2px) 15% 30% / 38px 30px, radial-gradient(circle, #d8f3ff 0 1px, transparent 2px) 60% 70% / 44px 34px; animation: psfx-twinkle 1.6s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Fighting"] { animation: psfx-punch 1.8s linear infinite; }
          .psfx-mb[data-psfx-type="Fighting"]::before { left: 50%; top: 50%; width: 70px; height: 70px; margin: -35px 0 0 -35px; background: radial-gradient(circle, rgba(255,120,60,.7) 0, rgba(255,60,40,.35) 35%, transparent 62%); animation: psfx-burst 1.8s linear infinite; }
          .psfx-mb[data-psfx-type="Poison"]::before { inset: 0; background: radial-gradient(circle, rgba(215,140,255,.75) 0 2.5px, rgba(160,60,220,.3) 3.5px, transparent 5px) 15% 100% / 30px 36px, radial-gradient(circle, rgba(215,140,255,.7) 0 1.8px, rgba(160,60,220,.3) 2.8px, transparent 4px) 65% 100% / 24px 30px; animation: psfx-rise 2s linear infinite; }
          .psfx-mb[data-psfx-type="Poison"]::after { left: 0; right: 0; bottom: 0; height: 55%; background: linear-gradient(transparent, rgba(150,50,210,.45)); animation: psfx-pulse 2s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Ground"]::before { left: 0; right: 0; bottom: 0; height: 34%; background: linear-gradient(#b08850, #7a5a30); clip-path: polygon(0 40%, 8% 0, 16% 45%, 26% 5%, 37% 50%, 48% 0, 60% 45%, 72% 8%, 84% 48%, 93% 5%, 100% 40%, 100% 100%, 0 100%); animation: psfx-rumble .5s linear infinite; }
          .psfx-mb[data-psfx-type="Ground"]::after { inset: 0; background: radial-gradient(circle, rgba(210,175,120,.8) 0 1.2px, transparent 2px) 0 70% / 28px 26px, radial-gradient(circle, rgba(190,150,100,.7) 0 1px, transparent 2px) 0 40% / 36px 30px; animation: psfx-slide 1.4s linear infinite; }
          .psfx-mb[data-psfx-type="Flying"]::before { inset: 0; background: linear-gradient(90deg, transparent, rgba(255,255,255,.8), transparent) 0 22% / 60px 2px repeat-x, linear-gradient(90deg, transparent, rgba(235,245,255,.7), transparent) 0 62% / 60px 2px repeat-x; animation: psfx-slide .9s linear infinite; }
          .psfx-mb[data-psfx-type="Flying"]::after { inset: 0; background: linear-gradient(90deg, transparent, rgba(255,255,255,.7), transparent) 0 42% / 50px 2px repeat-x, linear-gradient(90deg, transparent, rgba(220,235,255,.6), transparent) 0 75% / 70px 2px repeat-x; animation: psfx-slide 1.3s linear infinite; }
          .psfx-mb[data-psfx-type="Psychic"]::before { left: -50%; top: -150%; width: 200%; height: 400%; background: conic-gradient(transparent, rgba(255,90,220,.5), transparent 40%, rgba(150,90,255,.45), transparent 80%); animation: psfx-spin 4s linear infinite; }
          .psfx-mb[data-psfx-type="Psychic"]::after { inset: 0; background: radial-gradient(circle, rgba(255,150,240,.35), transparent 70%); animation: psfx-pulse 2s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Bug"]::before { inset: 0; background: radial-gradient(circle, rgba(150,220,60,.85) 0 1.8px, transparent 2.6px) 0 0 / 22px 18px, radial-gradient(circle, rgba(230,230,80,.7) 0 1.4px, transparent 2.4px) 8px 6px / 30px 24px; animation: psfx-crawl 1.6s steps(6) infinite; }
          .psfx-mb[data-psfx-type="Rock"] { clip-path: polygon(0 6px, 5% 0, 12% 5px, 20% 0, 31% 4px, 42% 0, 55% 5px, 66% 0, 78% 4px, 90% 0, 100% 5px, 100% calc(100% - 5px), 94% 100%, 82% calc(100% - 4px), 70% 100%, 58% calc(100% - 5px), 44% 100%, 30% calc(100% - 4px), 17% 100%, 7% calc(100% - 5px), 0 100%); }
          .psfx-mb[data-psfx-type="Rock"]::before { inset: 0; background: repeating-linear-gradient(135deg, rgba(0,0,0,.16) 0 6px, rgba(255,255,255,.08) 6px 12px); }
          .psfx-mb[data-psfx-type="Rock"]::after { inset: 0; background: radial-gradient(circle, rgba(220,205,170,.85) 0 1.2px, transparent 2px) 20% 0 / 30px 34px, radial-gradient(circle, rgba(180,165,130,.8) 0 1.6px, transparent 2.4px) 70% 0 / 42px 40px; animation: psfx-fall 1.2s linear infinite; }
          .psfx-mb[data-psfx-type="Ghost"] { animation: psfx-bob 2.4s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Ghost"]::before { inset: 0; background: radial-gradient(ellipse 40px 18px at 20% 60%, rgba(170,120,255,.5), transparent 70%), radial-gradient(ellipse 50px 20px at 70% 40%, rgba(120,90,200,.5), transparent 70%); background-size: 120px 100%; animation: psfx-slide 5s linear infinite; }
          .psfx-mb[data-psfx-type="Ghost"]::after { inset: 0; background: radial-gradient(circle at 30% 50%, rgba(255,255,255,.35) 0 2px, transparent 3px), radial-gradient(circle at 42% 50%, rgba(255,255,255,.35) 0 2px, transparent 3px); animation: psfx-pulse 3s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Dragon"]::before { left: -50%; top: -150%; width: 200%; height: 400%; background: conic-gradient(transparent, rgba(110,130,255,.55), transparent 30%, rgba(170,90,255,.5), transparent 65%); animation: psfx-spin 3s linear infinite; }
          .psfx-mb[data-psfx-type="Dragon"]::after { inset: 0; background: repeating-linear-gradient(60deg, rgba(255,255,255,.1) 0 5px, transparent 5px 10px); animation: psfx-slide 3s linear infinite; }
          .psfx-mb[data-psfx-type="Dark"]::before { inset: 0; background: radial-gradient(ellipse 40px 18px at 20% 90%, rgba(0,0,0,.6), transparent 70%), radial-gradient(ellipse 50px 22px at 75% 15%, rgba(0,0,0,.55), transparent 70%); background-size: 130px 100%; animation: psfx-slide 6s linear infinite; }
          .psfx-mb[data-psfx-type="Dark"]::after { inset: 0; box-shadow: inset 0 0 14px 4px rgba(0,0,0,.75); animation: psfx-pulse 2.2s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Steel"] { clip-path: polygon(5px 0, calc(100% - 5px) 0, 100% 5px, 100% calc(100% - 5px), calc(100% - 5px) 100%, 5px 100%, 0 calc(100% - 5px), 0 5px); }
          .psfx-mb[data-psfx-type="Steel"]::before { top: 0; bottom: 0; left: 0; width: 40%; background: linear-gradient(115deg, transparent 30%, rgba(255,255,255,.65) 50%, transparent 70%); animation: psfx-shine 2.2s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Steel"]::after { inset: 0; background: radial-gradient(circle at 7px 7px, rgba(255,255,255,.7) 0 1.5px, transparent 2.2px), radial-gradient(circle at calc(100% - 7px) 7px, rgba(255,255,255,.7) 0 1.5px, transparent 2.2px), radial-gradient(circle at 7px calc(100% - 7px), rgba(255,255,255,.7) 0 1.5px, transparent 2.2px), radial-gradient(circle at calc(100% - 7px) calc(100% - 7px), rgba(255,255,255,.7) 0 1.5px, transparent 2.2px); }
          .psfx-mb[data-psfx-type="Fairy"]::before { inset: 0; background: radial-gradient(circle, #fff 0 1.3px, rgba(255,150,220,.6) 2.4px, transparent 4px) 18% 30% / 40px 30px, radial-gradient(circle, #fff 0 1px, rgba(255,150,220,.6) 2px, transparent 3.5px) 62% 70% / 46px 34px; animation: psfx-twinkle 1.4s ease-in-out infinite; }
          .psfx-mb[data-psfx-type="Fairy"]::after { inset: 0; background: radial-gradient(circle, rgba(255,170,230,.4), transparent 70%); animation: psfx-pulse 2.4s ease-in-out infinite; }

          .movemenu button.psfx-mb.psfx-strong { scale: 1.07; z-index: 3; filter: sepia(.4) saturate(1.35) brightness(1.12);
            box-shadow: 0 0 10px 3px rgba(255,205,60,.85), inset 0 0 18px 4px rgba(255,200,40,.6) !important; outline: 1px solid #ffd54a; text-shadow: 0 0 6px rgba(255,225,110,.95); }
        `);
        this.sprites();
      },
      tick() { tickMoves(); },
      sprites() {
        if (!BASE) return;
        const NFR = { Fighting: 16 }, types = ["Normal","Fire","Water","Electric","Grass","Ice","Fighting","Poison","Ground","Flying","Psychic","Bug","Rock","Ghost","Dragon","Dark","Steel","Fairy"];

        addStyle("psfx-style-sprites", "@keyframes psfx-sprite { from { transform: translate3d(0,0,0); } to { transform: translate3d(-100%,0,0); } }" + types.map(t => {
          const sel = `.movemenu button.psfx-mb[data-psfx-type="${t}"]`, nf = NFR[t] || 12;
          const keepOverlay = t === "Rock" || t === "Dragon";
          return `${sel} { animation: none !important; clip-path: none !important; }
${sel}::after { display: ${keepOverlay ? "block" : "none"} !important; }
${sel}::before { display: block !important; content: "" !important; position: absolute !important; left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important; width: ${nf * 100}% !important; height: 100% !important; margin: 0 !important; clip-path: none !important; pointer-events: none !important;
  background-image: url("${BASE}sprites/${t.toLowerCase()}.png") !important; background-size: 100% 100% !important; background-repeat: no-repeat !important; background-position: 0 0 !important; will-change: transform;
  animation-name: psfx-sprite !important; animation-duration: ${(1.1 * nf / 12).toFixed(3)}s !important; animation-timing-function: steps(${nf}) !important; animation-iteration-count: infinite !important; animation-direction: normal !important; }`;
        }).join("\n") + `\nbody:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong)[data-psfx-type]::before { animation-play-state: running !important; }
body:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong)[data-psfx-type="Rock"]::after,
body:not(.psfx-anim-always) .movemenu button.psfx-mb:not(:hover):not(.psfx-strong)[data-psfx-type="Dragon"]::after { animation-play-state: running !important; }`);
      },
      stop() {
        document.getElementById("psfx-style-sprites")?.remove();
        document.body.classList.remove("psfx-anim-always");
        $$(".movemenu button.psfx-mb").forEach(b => { b.classList.remove("psfx-mb", "psfx-strong"); b.removeAttribute("data-psfx-type"); b.querySelector(":scope > .psfx-eff")?.remove(); });
        styleEl?.remove();
      },
      explain() { console.table(lastExplain); return lastExplain.slice(); },
    };
  })();

  mods.rank = (() => {
    const rs = { size: 38, overlap: -3, dx: 0, dy: 0, dyFar: 58, menuSize: 120 };
    const OFF_KEY = "psfx-rank-off-v3";
    try { const o = JSON.parse(localStorage.getItem(OFF_KEY)); if (o && Number.isFinite(o.dx) && Number.isFinite(o.dy) && Number.isFinite(o.dyFar)) { rs.dx = o.dx; rs.dy = o.dy; rs.dyFar = o.dyFar; } } catch {}
    const STORE = "psfx-rank-v1", MENU_STORE = "psfx-rank-menu-v1";
    const TIERS = [
      { name: "Poké Ball", sections: 3, color: "#ff5a5a" }, { name: "Great Ball", sections: 4, color: "#4f8cff" },
      { name: "Ultra Ball", sections: 5, color: "#ffd23a" }, { name: "Master Ball", sections: 6, color: "#c77dff" },
      { name: "Champion", sections: 0, color: "#ffc933" },
    ];
    const CHAMP = TIERS.length - 1;
    const clean = r => {
      const tier = clamp(Math.floor(Number(r?.tier)) || 0, 0, CHAMP);
      if (tier === CHAMP) return { tier, filled: 0 };
      return { tier, filled: clamp(Math.floor(Number(r?.filled)) || 0, 0, TIERS[tier].sections - 1) };
    };
    const afterWin = r => {
      if (r.tier === CHAMP) return r;
      const filled = r.filled + 1;
      return filled >= TIERS[r.tier].sections ? { tier: r.tier + 1, filled: 0 } : { tier: r.tier, filled };
    };
    const afterLoss = r => (r.tier === CHAMP ? r : { tier: r.tier, filled: Math.max(0, r.filled - 1) });
    const f2 = n => Math.round(n * 100) / 100;
    function sectorPath(cx, cy, R, a0, a1) {
      const p = a => { const t = (a - 90) * Math.PI / 180; return [cx + R * Math.cos(t), cy + R * Math.sin(t)]; };
      const [x0, y0] = p(a0), [x1, y1] = p(a1);
      return `M${cx} ${cy}L${f2(x0)} ${f2(y0)}A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}Z`;
    }
    function ballMarkup(tier) {
      const c = 22, r = 10.5;
      const top = `M${c - r} ${c}A${r} ${r} 0 0 1 ${c + r} ${c}Z`, bottom = `M${c - r} ${c}A${r} ${r} 0 0 0 ${c + r} ${c}Z`;
      const topFill = ["#e53935", "#2f6fe0", "#2c2c36", "#7b3fb8", "#ffcf3f"][tier];
      const botFill = tier === CHAMP ? "#f2b50a" : "#f4f4f4", band = tier === CHAMP ? "#7a4f00" : "#202020";
      let deco = "";
      if (tier === 1) deco = `<ellipse cx="16.6" cy="16.8" rx="1.8" ry="3.2" transform="rotate(-38 16.6 16.8)" fill="#e53935"/><ellipse cx="27.4" cy="16.8" rx="1.8" ry="3.2" transform="rotate(38 27.4 16.8)" fill="#e53935"/>`;
      if (tier === 2) deco = `<rect x="14.8" y="14.4" width="2.6" height="4" rx=".6" transform="rotate(-25 16.1 16.4)" fill="#ffd23a"/><rect x="26.6" y="14.4" width="2.6" height="4" rx=".6" transform="rotate(25 27.9 16.4)" fill="#ffd23a"/><rect x="20.6" y="12" width="2.8" height="3.2" rx=".6" fill="#ffd23a"/>`;
      if (tier === 3) deco = `<circle cx="16.4" cy="16.9" r="2.1" fill="#ff7bbf"/><circle cx="27.6" cy="16.9" r="2.1" fill="#ff7bbf"/><text x="22" y="17.6" font-size="6.5" font-weight="700" font-family="Arial,sans-serif" fill="#fff" text-anchor="middle">M</text>`;
      if (tier === CHAMP) deco = `<ellipse cx="17" cy="16" rx="3.4" ry="1.7" transform="rotate(-35 17 16)" fill="#fff" opacity=".55"/>`;
      return `<path d="${top}" fill="${topFill}"/><path d="${bottom}" fill="${botFill}"/>${deco}` +
        `<rect x="${c - r}" y="${c - 1.4}" width="${2 * r}" height="2.8" fill="${band}"/>` +
        `<circle cx="${c}" cy="${c}" r="3.7" fill="${tier === CHAMP ? "#ffe27a" : "#fff"}" stroke="${band}" stroke-width="1.6"/>` +
        `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${band}" stroke-width="1.4"/>`;
    }
    function badgeSvg(tier, filled) {
      const t = TIERS[tier];
      let ring = "";
      if (tier === CHAMP) ring = `<circle cx="22" cy="22" r="20" fill="#2a1d00" stroke="#ffd54a" stroke-width="2.4"/>`;
      else {
        const n = t.sections, step = 360 / n, gap = 5;
        ring = `<circle cx="22" cy="22" r="21" fill="#2b3050"/>`;
        for (let i = 0; i < n; i++) {
          const on = i < filled;
          ring += `<path d="${sectorPath(22, 22, 20, i * step + gap / 2, (i + 1) * step - gap / 2)}" fill="${on ? t.color : "#07080d"}"${on ? ` stroke="rgba(255,255,255,.4)" stroke-width=".8"` : ""}/>`;
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44">${ring}${ballMarkup(tier)}</svg>`;
    }

    let rank = (() => { try { return clean(JSON.parse(localStorage.getItem(STORE))); } catch { return clean(null); } })();
    const save = () => { try { localStorage.setItem(STORE, JSON.stringify(rank)); } catch {} };
    const describe = r => `${TIERS[r.tier].name}${r.tier === CHAMP ? "" : ` ${r.filled}/${TIERS[r.tier].sections}`}`;
    const XKEY = "psfx-rank-extra-v1", SEENKEY = "psfx-rank-ratingseen-v1";
    let rating = null, champWins = 0;
    try { const x = JSON.parse(localStorage.getItem(XKEY)); if (x) { if (Number.isFinite(x.rating)) rating = x.rating; if (Number.isFinite(x.champWins)) champWins = x.champWins; } } catch {}
    const saveX = () => { try { localStorage.setItem(XKEY, JSON.stringify({ rating, champWins })); } catch {} };
    const ratingSeen = new Set((() => { try { return JSON.parse(localStorage.getItem(SEENKEY)) || []; } catch { return []; } })());
    const ratingLabel = () => (rank.tier !== CHAMP ? "" : rating != null ? String(rating) : champWins > 0 ? `${champWins} win${champWins === 1 ? "" : "s"}` : "");
    function setRank(next, why) {
      const changed = next.tier !== rank.tier || next.filled !== rank.filled;
      rank = next; save();
      if (changed) console.log(`[PSFX] Rank (${why}): ${describe(rank)}`);
    }

    const userId = () => toID(window.PS?.user?.name ?? window.app?.user?.get?.("name") ?? "");
    const roomEl = r => r?.el || r?.$el?.[0] || null;
    const battleRooms = () => Object.values(window.PS?.rooms || window.app?.rooms || {}).filter(r => r?.battle && r?.id);
    function playersOf(b) {
      const u = userId(), sides = (Array.isArray(b?.sides) ? b.sides : []).filter(Boolean);
      const mine = u ? sides.find(s => toID(s.name) === u) : null;
      return { mine, opp: mine ? sides.find(s => s !== mine && s.name) : null };
    }
    const CKEY = "psfx-rank-counted-v2";
    const live = new Set();
    const counted = new Set((() => { try { return JSON.parse(localStorage.getItem(CKEY)) || []; } catch { return []; } })());
    const markCounted = id => { counted.add(id); try { localStorage.setItem(CKEY, JSON.stringify([...counted].slice(-300))); } catch {} };
    function resultOf(room, mine, opp) {
      const battle = room?.battle;
      if (!battle) return null;
      if (Array.isArray(battle.stepQueue)) {
        for (let i = battle.stepQueue.length - 1; i >= 0; i--) {
          const line = battle.stepQueue[i];
          if (typeof line === "string" && line.startsWith("|win|")) return { winner: toID(line.slice(5).trim()) };
          if (Array.isArray(line) && line[0] === "win") return { winner: toID(line[1] || "") };
          if (typeof line === "string" && (line === "|tie" || line.startsWith("|tie|"))) return { tie: true };
        }
      }
      const e = battle.ended === true ? roomEl(room) : null;
      if (e) {
        const names = new Set([toID(mine.name), toID(opp.name)]);
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        let found = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const v = n.nodeValue;
          if (!v || !(v.includes("won the battle") || /tie between|ended in a tie/i.test(v))) continue;
          const line = n.parentElement?.closest("div");
          if (!line || line.querySelector(".username")) continue;
          const text = (line.textContent || "").trim(), m = text.match(/^(.+?) won the battle!?$/i);
          if (m && names.has(toID(m[1]))) found = { winner: toID(m[1]) };
          else if (/^tie between|ended in a tie/i.test(text)) found = { tie: true };
        }
        if (found) return found;
      }
      if (battle.ended === true) {
        const out = sd => Array.isArray(sd?.pokemon) && sd.pokemon.length > 0 && sd.pokemon.every(p => p && (p.fainted || p.hp === 0));
        if (out(opp) && !out(mine)) return { winner: toID(mine.name) };
        if (out(mine) && !out(opp)) return { winner: toID(opp.name) };
      }
      return null;
    }
    let lastNote = "no result seen yet";
    const note = t => { lastNote = new Date().toLocaleTimeString() + " " + t; console.log("[PSFX] rank:", t); };
    function toast(text) {
      try {
        document.querySelectorAll(".psfx-toast").forEach(e => e.remove());
        const t = el("div", "psfx-toast", text);
        t.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:10px;background:rgba(12,15,27,.95);border:1px solid #ffd76a;color:#fff;font:bold 13px Arial,sans-serif;pointer-events:none;box-shadow:0 4px 16px rgba(0,0,0,.5)";
        document.body.appendChild(t); setTimeout(() => t.remove(), 3500);
      } catch {}
    }

    function applyResult(roomId, res, via) {
      if (!roomId || counted.has(roomId)) return;
      const me = userId();
      if (!me) return;
      markCounted(roomId);
      if (res.tie) { note(`${via}: tie in ${roomId}, no change`); toast("Battle tied: rank unchanged"); return; }
      const won = !!me && res.winner === me;
      note(`${via}: ${roomId} winner=${res.winner} me=${me} -> ${won ? "WIN" : "LOSS"}`);
      const wasChamp = rank.tier === CHAMP;
      setRank(won ? afterWin(rank) : afterLoss(rank), won ? "win" : "loss");
      if (won && wasChamp) { champWins++; saveX(); }
      else toast(`${won ? "Win" : "Loss"}: ${describe(rank)}`);
    }
    function scanRating(text, roomId) {
      const me = userId();
      if (!me || !text) return;
      const t = String(text).replace(/<[^>]*>/g, " ").replace(/&rarr;|&#8594;|&#x2192;/gi, "→").replace(/&#0?39;|&apos;/g, "'");
      for (const m of t.matchAll(/([A-Za-z0-9][A-Za-z0-9 _.\-]{0,29}?)'s rating:\s*(\d+)\s*(?:→|->)\s*(\d+)/g)) {
        if (!toID(m[1]).endsWith(me)) continue;
        const key = `${roomId || "?"}:${m[2]}>${m[3]}`;
        if (ratingSeen.has(key)) continue;
        ratingSeen.add(key);
        try { localStorage.setItem(SEENKEY, JSON.stringify([...ratingSeen].slice(-100))); } catch {}
        const from = +m[2], to = +m[3];
        rating = to; saveX();
        note(`rating ${from} -> ${to}`);
        if (rank.tier === CHAMP) toast(`Rating ${from} → ${to} (${to - from >= 0 ? "+" : ""}${to - from})`);
      }
    }
    let ratingScanAt = 0;
    function scanRatingDom() {
      const now = performance.now();
      if (now - ratingScanAt < 3000) return;
      ratingScanAt = now;
      for (const log of document.querySelectorAll(".battle-log")) {
        const tx = log.textContent || "";
        if (!tx.includes("rating:")) continue;
        const panel = log.closest("[id^='room-battle-']");
        scanRating(tx.slice(-2500), panel ? panel.id.replace(/^room-/, "") : C.room?.id);
      }
    }
    function iPlayed(room) {
      if (room?.side) return true;
      const me = userId();
      return !!me && (room?.battle?.sides || []).some(sd => sd && toID(sd.name) === me);
    }
    let hooked = null;
    function hookReceive() {
      const ps = window.PS;
      if (hooked || !ps || typeof ps.receive !== "function" || ps.receive.__psfx) return;
      const orig = ps.receive;
      const wrapped = function (msg) {
        try {
          if (hooked?.wrapped === wrapped && typeof msg === "string" && msg.startsWith(">battle-") && msg.includes("rating:") && !msg.includes("\n|init|")) scanRating(msg, msg.slice(1, msg.indexOf("\n")));
          if (hooked?.wrapped === wrapped && typeof msg === "string" && msg.startsWith(">battle-") && (msg.includes("\n|win|") || msg.includes("\n|tie"))) {
            const nl = msg.indexOf("\n"), id = msg.slice(1, nl);
            let res = null;
            for (const line of msg.slice(nl + 1).split("\n")) {
              if (line.startsWith("|win|")) res = { winner: toID(line.slice(5)) };
              else if (line === "|tie" || line.startsWith("|tie|")) res = { tie: true };
            }
            if (res && iPlayed(ps.rooms?.[id])) applyResult(id, res, "hook");
            else if (res) note(`hook: ${id} ended but you are not a player there`);
          }
        } catch (e) { warn("rank hook", e); }
        return orig.apply(this, arguments);
      };
      wrapped.__psfx = true;
      ps.receive = wrapped; hooked = { ps, orig, wrapped };
    }
    function unhookReceive() { if (hooked) { if (hooked.ps.receive === hooked.wrapped) hooked.ps.receive = hooked.orig; hooked = null; } }
    let status = "starting";
    function domScan() {
      const seen = [];
      for (const h of document.querySelectorAll(".battle-log div, .battle-history")) {
        if (h.querySelector("div")) continue;
        const t = (h.textContent || "").trim();
        if (t.length > 90 || !/won the battle|^Tie between/i.test(t)) continue;
        const m = t.match(/^(.+?) won the battle!?$/i), tie = /^Tie between/i.test(t);
        if (!m && !tie) continue;
        const panel = h.closest("[id^='room-battle-']");
        const id = panel ? panel.id.replace(/^room-/, "") : (window.PS?.room?.id || C.room?.id);
        seen.push(id);
        if (!id || counted.has(id)) continue;
        const room = window.PS?.rooms?.[id];
        if (!iPlayed(room)) continue;
        applyResult(id, tie ? { tie: true } : { winner: toID(m[1]) }, "screen");
      }
      return seen.length;
    }
    function tick() {
      hookReceive();
      try { scanRatingDom(); } catch (e) { warn("rating scan", e); }
      try { const rooms = battleRooms(); status = `me=${userId() || "?"} battles=${rooms.length} hook=${!!hooked} winlines=${domScan()} counted=${counted.size}`; } catch (e) { status = "scan error: " + e.message; }
      for (const room of battleRooms()) {
        const b = room.battle, { mine, opp } = playersOf(b);
        if (!mine || !opp || counted.has(room.id)) continue;
        if (!b.ended) live.add(room.id);
        const res = resultOf(room, mine, opp);
        if (!res) continue;
        applyResult(room.id, res, "poll");
      }
    }

    let styleEl = null, badge = null, menuEl = null, menuKey = "", dragging = false, watch = 0;
    let menuPos = (() => {
      try { const q = JSON.parse(localStorage.getItem(MENU_STORE)); if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) return { x: q.x, y: q.y }; } catch {}
      return { x: 0.64, y: 0.42 };
    })();
    function renderBadge() {
      const { mine } = C.battle ? playersOf(C.battle) : {};
      const scene = C.scene, host = C.host;
      let ok = false;
      if (scene && host && mine) {
        for (const t of scene.querySelectorAll(".trainer")) {
          if (toID(t.querySelector("strong")?.textContent) !== toID(mine.name)) continue;
          const nm = t.querySelector("strong"), r = (nm || t.querySelector(".trainersprite") || t).getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (getComputedStyle(host).position === "static") host.style.position = "relative";
          const hr = host.getBoundingClientRect(), k = hr.width / (host.offsetWidth || hr.width || 1);
          const sr = scene.getBoundingClientRect(), far = r.top - sr.top < sr.height * 0.35;
          const sp = t.querySelector(".trainersprite")?.getBoundingClientRect();
          const bottom = Math.max(r.bottom, sp?.height ? sp.bottom : 0);
          if (!badge || badge.parentElement !== host) { badge?.remove(); badge = el("div", "psfx-rank"); host.appendChild(badge); badge._key = null; }
          const key = `${rank.tier}.${rank.filled}`;
          if (badge._key !== key) {
            const first = badge._key == null;
            badge._key = key;
            badge.innerHTML = badgeSvg(rank.tier, rank.filled);
            badge.title = `You: ${describe(rank)}`;
            badge.classList.toggle("champ", rank.tier === CHAMP);
            if (!first) { badge.classList.remove("pop"); void badge.offsetWidth; badge.classList.add("pop"); }
          }
          const lab = ratingLabel();
          if (badge._lab !== lab || (lab && !badge._rt?.isConnected)) {
            badge._lab = lab; badge._rt?.remove(); badge._rt = null;
            if (lab) { badge._rt = el("div", "rt", lab); badge.appendChild(badge._rt); }
          }
          const trainerRect = t.getBoundingClientRect();
          const trainerIsOnLeft = trainerRect.left + trainerRect.width / 2 < sr.left + sr.width / 2;
          const championLift = rank.tier === CHAMP && trainerIsOnLeft ? 16 / k : 0;
          badge.style.left = ((r.left + r.width / 2 - hr.left) / k - rs.size / 2 + rs.dx) + "px";
          const badgeTop = far
            ? (bottom - hr.top) / k + 2 + rs.dyFar
            : Math.max(2, (r.top - hr.top) / k - rs.size + rs.overlap + rs.dy);
          badge.style.top = (badgeTop - championLift) + "px";
          badge.style.width = badge.style.height = rs.size + "px";
          ok = true;
          break;
        }
      }
      if (!ok && badge) { badge.remove(); badge = null; }
    }
    function menuAnchor() {
      for (const sel of [".mainmenuwrapper", ".mainmenu", "#mainmenu"]) {
        const e = $$(sel).find(x => x.offsetParent !== null && x.getBoundingClientRect().width > 200);
        if (e) return e.getBoundingClientRect();
      }
      const id = window.PS?.room?.id ?? window.app?.curRoom?.id;
      if (id === "" && !C.scene) return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      return null;
    }
    function ensureMenu() {
      if (menuEl?.isConnected) return menuEl;
      menuEl = el("div", "psfx-rank-menu");
      menuEl.innerHTML = `<div class="ball"></div><div class="name"></div><div class="sub"></div>`;
      document.body.appendChild(menuEl);
      menuEl.addEventListener("pointerdown", e => { dragging = true; try { menuEl.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); });
      menuEl.addEventListener("pointermove", e => {
        if (!dragging) return;
        const a = menuAnchor();
        if (!a?.width || !a?.height) return;
        menuPos = { x: clamp((e.clientX - a.left) / a.width, 0.05, 0.95), y: clamp((e.clientY - a.top) / a.height, 0.05, 0.95) };
      });
      const end = () => { if (dragging) { dragging = false; try { localStorage.setItem(MENU_STORE, JSON.stringify(menuPos)); } catch {} } };
      menuEl.addEventListener("pointerup", end); menuEl.addEventListener("pointercancel", end);
      return menuEl;
    }
    function renderMenu() {
      const a = menuAnchor();
      if (!a) { if (menuEl) menuEl.style.display = "none"; return; }
      const m = ensureMenu(), t = TIERS[rank.tier], lab = ratingLabel(), key = `${rank.tier}.${rank.filled}.${lab}`;
      if (key !== menuKey) {
        menuKey = key;
        const ball = m.querySelector(".ball");
        ball.innerHTML = badgeSvg(rank.tier, rank.filled);
        ball.style.width = ball.style.height = rs.menuSize + "px";
        m.querySelector(".name").textContent = rank.tier === CHAMP ? "" : t.name;
        m.querySelector(".sub").textContent = rank.tier === CHAMP ? (lab ? `Rating ${lab}` : "Rank locked in") : `${rank.filled}/${t.sections} filled · ${t.sections - rank.filled} win${t.sections - rank.filled === 1 ? "" : "s"} to rank up`;
        m.classList.toggle("champ", rank.tier === CHAMP);
      }
      m.style.display = "block";
      const w = m.offsetWidth, h = m.offsetHeight;
      m.style.left = clamp(a.left + a.width * menuPos.x - w / 2, 4, window.innerWidth - w - 4) + "px";
      m.style.top = clamp(a.top + a.height * menuPos.y - h / 2, 4, window.innerHeight - h - 4) + "px";
    }
    return {
      on: false,
      start() {
        watch = setInterval(() => { try { tick(); } catch (e) { warn("rank tick", e); } }, 400);
        styleEl = addStyle("psfx-style-rank", `
          .psfx-rank { position: absolute; z-index: 40; pointer-events: auto; filter: drop-shadow(0 1px 2px rgba(0,0,0,.75)); }
          .psfx-rank svg { width: 100%; height: 100%; display: block; }
          .psfx-rank.pop svg { animation: psfx-rank-pop .9s ease-out; }
          .psfx-rank .rt { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); margin-top: 1px; padding: 0 6px; border-radius: 8px; white-space: nowrap; background: rgba(12,15,27,.9); border: 1px solid #ffd54a; color: #ffe27a; font: bold 11px/14px Arial, sans-serif; text-shadow: 0 1px 2px #000; }
          .psfx-rank.champ { animation: psfx-rank-champ 2.4s ease-in-out infinite; }
          .psfx-rank-menu { position: fixed; z-index: 45; display: none; text-align: center; cursor: grab; user-select: none; touch-action: none; padding: 10px 14px 9px; border-radius: 14px;
            background: rgba(14,18,34,.82); border: 1px solid var(--psfx-line); color: #fff; font: var(--psfx-font); text-shadow: 0 1px 2px #000; box-shadow: 0 4px 18px rgba(0,0,0,.45); }
          .psfx-rank-menu:active { cursor: grabbing; }
          .psfx-rank-menu .ball { margin: 0 auto 4px; filter: drop-shadow(0 2px 4px rgba(0,0,0,.6)); }
          .psfx-rank-menu.champ .ball { animation: psfx-rank-champ 2.4s ease-in-out infinite; }
          .psfx-rank-menu .name { font-size: 15px; font-weight: bold; } .psfx-rank-menu .sub { opacity: .75; font-size: 11px; margin-top: 1px; }
          @keyframes psfx-rank-pop { 0% { transform: scale(1); } 30% { transform: scale(1.4); } 100% { transform: scale(1); } }
          @keyframes psfx-rank-champ { 0%,100% { filter: drop-shadow(0 0 3px rgba(255,200,60,.8)); } 50% { filter: drop-shadow(0 0 9px rgba(255,225,110,1)); } }
        `);
      },
      lastNote: () => lastNote, status: () => status,
      debug() {
        console.log("[PSFX] rank hook installed:", !!hooked, "| me:", userId(), "| last:", lastNote);
        const out = battleRooms().map(room => {
          const b = room.battle, { mine, opp } = playersOf(b), q = Array.isArray(b.stepQueue) ? b.stepQueue : [];
          return { room: room.id, me: userId(), mySide: mine?.name, oppSide: opp?.name, ended: b.ended,
            winLine: q.filter(l => typeof l === "string" && (l.startsWith("|win|") || l.startsWith("|tie"))).join(" "),
            live: live.has(room.id), counted: counted.has(room.id), result: mine && opp ? JSON.stringify(resultOf(room, mine, opp)) : null };
        });
        console.table(out); return out;
      },
      get gap() { return dragging ? 0 : 200; },
      frame() { renderBadge(); renderMenu(); },
      stop() { unhookReceive(); clearInterval(watch); badge?.remove(); badge = null; menuEl?.remove(); menuEl = null; menuKey = ""; styleEl?.remove(); },
      get() { return { ...rank, name: TIERS[rank.tier].name, text: describe(rank) }; },
      setRank(tier = 0, filled = 0) { setRank(clean({ tier, filled }), "manual"); },
      win() { setRank(afterWin(rank), "test win"); },
      lose() { setRank(afterLoss(rank), "test loss"); },
      reset() { setRank(clean(null), "reset"); champWins = 0; saveX(); },
      getRating: () => rating,
      nudge(dx = 0, dy = 0, far = false) { rs.dx += dx; if (far) rs.dyFar += dy; else rs.dy += dy; try { localStorage.setItem(OFF_KEY, JSON.stringify({ dx: rs.dx, dy: rs.dy, dyFar: rs.dyFar })); } catch {} return { dx: rs.dx, dy: rs.dy, dyFar: rs.dyFar }; },
      resetMenu() { menuPos = { x: 0.64, y: 0.42 }; try { localStorage.setItem(MENU_STORE, JSON.stringify(menuPos)); } catch {} },
    };
  })();

  const panel = { start() {}, stop() {} };

  function stopAll() {
    stopped = true;
    clearInterval(tickTimer); cancelAnimationFrame(raf);
    for (const k in mods) setMod(k, false);
    panel.stop();
    chatCmd.stop();
    document.getElementById("psfx-style-core")?.remove();
    document.getElementById("psfx-hide-showdown-options")?.remove();
    delete window.PSFX;
  }

  window.PSFX = {
    version: VER,
    settings: S,
    set(o = {}) { Object.assign(S, o); saveS(); syncMods(); },
    rank: {
      get: () => mods.rank.get(), setRank: (t, f) => mods.rank.setRank(t, f), win: () => mods.rank.win(), lose: () => mods.rank.lose(),
      reset: () => mods.rank.reset(), nudge: (x, y, far) => mods.rank.nudge(x, y, far), rating: () => mods.rank.getRating(), resetMenu: () => mods.rank.resetMenu(), debug: () => mods.rank.debug(), note: () => mods.rank.lastNote(), status: () => mods.rank.status(),
    },
    moves: { explain: () => mods.moves.explain() },
    turns: { resetPos: () => mods.hud.resetPos() },
    cam: { debug: () => mods.camera.debug(), live: () => mods.camera.live() },
    dbg: { on: () => dbgSet(true), off: () => dbgSet(false), toggle: () => dbgSet(!DBG.on), copy: dbgCopy, lines: () => DBG.lines.slice() },
    debug() {
      refreshCtx();
      console.log("[PSFX] debug", {
        scene: !!C.scene, room: C.room?.id, battleFound: !!C.battle, champions: C.champions, turn: C.battle?.turn,
        weather: C.battle?.weather, field: fieldIds(C.battle), enabled: Object.keys(mods).filter(k => mods[k].on),
      });
    },
    stop: stopAll,
  };

  addStyle("psfx-hide-showdown-options", `
    #header .userbar button[data-href="options"],
    .mini-header button[data-href="options"] { display: none !important; }
  `);
  panel.start();
  chatCmd.start();
  syncMods();
  tickAll();
  tickTimer = setInterval(tickAll, 120);
  raf = requestAnimationFrame(loop);
  try {
    const t = el("div", "psfx-toast", "PSFX " + VER + " active");
    t.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;padding:6px 12px;border-radius:10px;background:rgba(12,15,27,.95);border:1px solid #66aaff;color:#fff;font:bold 12px Arial,sans-serif;pointer-events:none";
    document.body.appendChild(t); setTimeout(() => t.remove(), 2500);
  } catch {}
  console.log("[PSFX] v2 ready. Chat: !debug (camera log), !reset (rank back to Poké Ball).");
})();
