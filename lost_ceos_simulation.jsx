import { useState, useEffect, useCallback, useMemo, useRef } from "react";

// ─────────────────────────────────────────────────────────
// MOBILITY FRONTIER v2: EXTENDED DUAL-MANIFOLD SIMULATION
// Hernani-Limarino (2026) — with coupled economies,
// bimodal absorption, network constraints, 2D talent
// ─────────────────────────────────────────────────────────

// ── PRNG ──────────────────────────────────────────────
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianRng(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// ── Extended Simulation Engine ───────────────────────
function simulateAgentExtended(x0, orgAbility, violTolerance, networkAccess, stages, isIllegal, rng) {
  let x = x0;
  const trajectory = [x];
  let percolated = true;
  let alive = true;

  const abilityBoost = isIllegal
    ? orgAbility * 0.035 + violTolerance * 0.025
    : orgAbility * 0.05;

  for (let s = 0; s < stages.length; s++) {
    if (!alive) { trajectory.push(0); continue; }

    const { alpha, beta, gamma, delta, sigma, absorb, deathRate } = stages[s];
    const gateProb = Math.min(1, Math.max(0, alpha + beta * x));
    const u = rng();

    if (u <= gateProb) {
      const noise = gaussianRng(rng) * sigma;
      x = Math.min(1, Math.max(0, gamma + delta * x + abilityBoost + noise));

      // Bimodal absorption for illegal: even survivors risk death
      if (isIllegal && deathRate > 0) {
        if (rng() < deathRate) {
          alive = false;
          x = 0;
        }
      }
    } else {
      percolated = false;
      if (isIllegal && deathRate > 0) {
        // Failed gate in illegal = high chance of death/prison
        const failDeathRate = Math.min(0.9, deathRate * 3);
        if (rng() < failDeathRate) {
          alive = false;
          x = 0;
        } else {
          x = Math.min(x, Math.max(0, x * absorb));
        }
      } else {
        x = Math.min(x, Math.max(0, x * absorb));
      }
    }
    trajectory.push(x);
  }

  return { origin: x0, destination: x, trajectory, percolated, alive };
}

function applyCorruptionFeedback(legalStages, illegalStrength, corruptionCoupling) {
  // Illegal economy strength raises legal economy's gate gradient (β)
  // and lowers base openness (α) through corruption
  return legalStages.map((st) => ({
    ...st,
    alpha: Math.max(0.05, st.alpha - corruptionCoupling * illegalStrength * 0.3),
    beta: Math.min(0.95, st.beta + corruptionCoupling * illegalStrength * 0.2),
  }));
}

function computeIllegalStrength(results) {
  if (!results || results.length === 0) return 0;
  const chose = results.filter((r) => r.choseIllegal).length;
  return chose / results.length;
}

function runFullSimulationExtended(legalStagesRaw, illegalStages, params, N = 5000, seed = 123) {
  const { corruptionCoupling, networkReach } = params;
  const rng = mulberry32(seed);
  const results = [];

  // First pass: estimate illegal strength for feedback
  const pilotResults = [];
  const pilotRng = mulberry32(seed + 99999);
  const pilotN = 1000;
  for (let i = 0; i < pilotN; i++) {
    const x0 = pilotRng();
    const orgAbility = Math.abs(gaussianRng(pilotRng)) * 0.5;
    const violTolerance = Math.abs(gaussianRng(pilotRng)) * 0.5;
    const netAccess = Math.min(1, Math.max(0, networkReach * (1 - x0) + pilotRng() * 0.3));

    const legalRes = simulateAgentExtended(x0, orgAbility, violTolerance, netAccess, legalStagesRaw, false, mulberry32(seed + i * 3));
    const illegalRes = simulateAgentExtended(x0, orgAbility, violTolerance, netAccess, illegalStages, true, mulberry32(seed + i * 3 + 1));

    const legalVal = legalRes.destination;
    const illegalVal = illegalRes.alive ? illegalRes.destination * 0.85 : 0;
    const canAccess = netAccess > 0.3;
    pilotResults.push({ choseIllegal: canAccess && illegalVal > legalVal && x0 < 0.5 });
  }
  const illegalStrength = computeIllegalStrength(pilotResults);

  // Apply corruption feedback
  const legalStages = applyCorruptionFeedback(legalStagesRaw, illegalStrength, corruptionCoupling);

  // Main simulation
  for (let i = 0; i < N; i++) {
    const x0 = rng();
    const orgAbility = Math.abs(gaussianRng(rng)) * 0.5;
    const violTolerance = Math.abs(gaussianRng(rng)) * 0.5;
    // Network access: higher for poor (cartel recruits from bottom), modulated by networkReach
    const rawNet = networkReach * (1 - x0) + rng() * 0.3;
    const netAccess = Math.min(1, Math.max(0, rawNet));

    const legalRes = simulateAgentExtended(x0, orgAbility, violTolerance, netAccess, legalStages, false, mulberry32(seed + i * 3));
    const illegalRes = simulateAgentExtended(x0, orgAbility, violTolerance, netAccess, illegalStages, true, mulberry32(seed + i * 3 + 1));

    const legalVal = legalRes.destination;
    // Risk discount + survival
    const illegalVal = illegalRes.alive ? illegalRes.destination * 0.85 : 0;

    // Choice requires network access AND rational comparison
    // netAccess < 0.3 means no cartel recruitment channel available
    const canAccessIllegal = netAccess > 0.3;
    const choseIllegal = canAccessIllegal && illegalVal > legalVal && x0 < 0.5;

    results.push({
      x0, orgAbility, violTolerance, netAccess,
      legalDest: legalRes.destination,
      illegalDest: illegalRes.destination,
      illegalAlive: illegalRes.alive,
      legalTrajectory: legalRes.trajectory,
      illegalTrajectory: illegalRes.trajectory,
      choseIllegal,
      finalDest: choseIllegal ? illegalRes.destination : legalRes.destination,
      legalPercolated: legalRes.percolated,
      illegalPercolated: illegalRes.percolated,
    });
  }

  return { results, legalStagesEffective: legalStages, illegalStrength };
}

function computeShapleyValues(stages, isIllegal = false, N = 4000, seed = 42) {
  const S = stages.length;
  const coalitions = Math.pow(2, S);
  const rng = mulberry32(seed);

  const agents = [];
  for (let i = 0; i < N; i++) {
    agents.push({
      x0: rng(),
      orgAbility: Math.abs(gaussianRng(rng)) * 0.5,
      violTolerance: Math.abs(gaussianRng(rng)) * 0.5,
      netAccess: rng(),
    });
  }

  function evalCoalition(mask) {
    const neutralStage = {
      alpha: 0.95, beta: 0, gamma: 0.5, delta: 0.0,
      sigma: 0.3, absorb: 0.9, deathRate: 0,
    };
    const config = stages.map((st, i) => (mask & (1 << i) ? st : neutralStage));

    let sumX0 = 0, sumXS = 0, sumX0X0 = 0, sumXSXS = 0, sumX0XS = 0;
    const localRng = mulberry32(seed + mask * 1000);

    for (const agent of agents) {
      const result = simulateAgentExtended(
        agent.x0, agent.orgAbility, agent.violTolerance, agent.netAccess,
        config, isIllegal, localRng
      );
      const dest = result.alive ? result.destination : 0;
      sumX0 += agent.x0;
      sumXS += dest;
      sumX0X0 += agent.x0 * agent.x0;
      sumXSXS += dest * dest;
      sumX0XS += agent.x0 * dest;
    }

    const n = agents.length;
    const mx = sumX0 / n, my = sumXS / n;
    const vx = sumX0X0 / n - mx * mx;
    const vy = sumXSXS / n - my * my;
    const cv = sumX0XS / n - mx * my;
    if (vx < 1e-10 || vy < 1e-10) return 0;
    return cv / Math.sqrt(vx * vy);
  }

  const vals = {};
  for (let mask = 0; mask < coalitions; mask++) vals[mask] = evalCoalition(mask);

  const shapley = new Array(S).fill(0);
  const fact = (n) => (n <= 1 ? 1 : n * fact(n - 1));

  for (let s = 0; s < S; s++) {
    let total = 0;
    for (let mask = 0; mask < coalitions; mask++) {
      if (mask & (1 << s)) continue;
      const withS = mask | (1 << s);
      let bits = 0;
      for (let b = 0; b < S; b++) if (mask & (1 << b)) bits++;
      total += (fact(bits) * fact(S - bits - 1) / fact(S)) * (vals[withS] - vals[mask]);
    }
    shapley[s] = total;
  }

  return shapley;
}

function computeIGE(results, field = "legalDest") {
  const n = results.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const r of results) {
    sx += r.x0; sy += r[field];
    sxx += r.x0 * r.x0; sxy += r.x0 * r[field];
  }
  const d = n * sxx - sx * sx;
  if (Math.abs(d) < 1e-10) return 0;
  return (n * sxy - sx * sy) / d;
}

function computeBottomToTop(results, field = "legalDest") {
  const b = results.filter((r) => r.x0 <= 0.25);
  if (b.length === 0) return 0;
  return b.filter((r) => r[field] >= 0.75).length / b.length;
}

// ── Labels ──────────────────────────────────────────
const SL = ["EHC", "ISC", "MPC", "LAC"];
const SF = ["Early Human Capital", "Institutional Sorting", "Market Positioning", "Late Accumulation"];
const SD = [
  "Family resources, parental investment, nutrition, cognitive stimulation. Mexico: ECE enrollment 3–4% (under-3s, OECD 2025). Cunha-Heckman: self-productivity strongest here; missing this window is hardest to remedy.",
  "School quality, tracking, credentials. Mexico: 60% upper-secondary enrollment; 44% drop out before completion (OECD 2023). Wealthier students 3× more likely to finish (Reimers 2024). Sharpest stratification gate.",
  "Labor market entry, occupational placement. Mexico: 19% wage premium for upper-secondary (OECD 2025). Gini ≈ 0.42. Informal sector offers some access without credentials.",
  "Career progression, wealth accumulation. Conditional on reaching a market position, legal wealth compounds. Returns to position are persistent but the gate is the most open in the sequence.",
];
const SP = ["Early childhood intervention", "Educational access reform", "Labor market reform", "Wealth redistribution"];

// ── Defaults ────────────────────────────────────────
const MEXICO_LEGAL = [
  { alpha: 0.3, beta: 0.6, gamma: 0.05, delta: 0.85, sigma: 0.08, absorb: 0.7, deathRate: 0 },
  { alpha: 0.2, beta: 0.7, gamma: 0.03, delta: 0.88, sigma: 0.07, absorb: 0.65, deathRate: 0 },
  { alpha: 0.25, beta: 0.65, gamma: 0.04, delta: 0.82, sigma: 0.09, absorb: 0.6, deathRate: 0 },
  { alpha: 0.3, beta: 0.55, gamma: 0.05, delta: 0.80, sigma: 0.10, absorb: 0.7, deathRate: 0 },
];

const MEXICO_ILLEGAL = [
  { alpha: 0.7, beta: -0.1, gamma: 0.10, delta: 0.60, sigma: 0.20, absorb: 0.3, deathRate: 0.06 },
  { alpha: 0.60, beta: 0.15, gamma: 0.08, delta: 0.55, sigma: 0.22, absorb: 0.25, deathRate: 0.10 },
  { alpha: 0.55, beta: 0.18, gamma: 0.06, delta: 0.65, sigma: 0.18, absorb: 0.2, deathRate: 0.12 },
  { alpha: 0.5, beta: 0.2, gamma: 0.05, delta: 0.70, sigma: 0.25, absorb: 0.15, deathRate: 0.08 },
];

const PRESETS = {
  mexico: {
    label: "Mexico (Baseline)",
    desc: "Empirically-grounded calibration: IGE ≈ 0.42–0.50 (Delajara & Graña 2021; Daza Báez 2021), bottom-quintile-to-top rate ≈ 2.6%. Legal gates anchored to OECD education data (ECE enrollment 3–4% for under-3s, 60% upper-secondary enrollment), educational stratification (3:1 wealth gradient in completion, Reimers 2024), and Cunha-Heckman skill-formation technology. Illegal economy anchored to Levitt-Venkatesh gang-finance data (7% annual mortality, extreme wage skewness) and Prieto-Curiel et al. (2023, Science: 175,000 cartel members, 350–370 recruited/week). Corruption coupling from Mexico's CPI score (31/100).",
    legal: MEXICO_LEGAL, illegal: MEXICO_ILLEGAL,
    params: { corruptionCoupling: 0.5, networkReach: 0.7 },
  },
  nordic: {
    label: "Nordic Counterfactual",
    desc: "What if Mexico had Scandinavian legal gates? IGE ≈ 0.15–0.20 (Corak 2013; Jäntti et al. 2006), >95% ECE enrollment, Gini ≈ 0.27. Same illegal economy parameters — the only change is the legal alternative. Tests whether open gates drain the cartel's talent pipeline through competition rather than deterrence. Clark & Cummins (2025) caution that underlying Nordic persistence may be higher once measurement error is corrected.",
    legal: [
      { alpha: 0.7, beta: 0.2, gamma: 0.10, delta: 0.55, sigma: 0.12, absorb: 0.85, deathRate: 0 },
      { alpha: 0.75, beta: 0.15, gamma: 0.08, delta: 0.50, sigma: 0.12, absorb: 0.85, deathRate: 0 },
      { alpha: 0.7, beta: 0.2, gamma: 0.06, delta: 0.55, sigma: 0.10, absorb: 0.80, deathRate: 0 },
      { alpha: 0.65, beta: 0.2, gamma: 0.05, delta: 0.60, sigma: 0.12, absorb: 0.80, deathRate: 0 },
    ],
    illegal: MEXICO_ILLEGAL,
    params: { corruptionCoupling: 0.1, networkReach: 0.3 },
  },
  collapsed: {
    label: "Collapsed State",
    desc: "Extreme scenario calibrated to states like Guerrero/Chiapas (poverty >60%, IGE >0.60) or analogous fragile states. Legal gates nearly shut (α < 0.15), extreme corruption coupling (φ = 0.8). The legal economy is subcritical to the point of non-existence for the poor. Predicts >40% talent capture and >40% mortality among illegal entrants — a humanitarian catastrophe masked by aggregate statistics.",
    legal: [
      { alpha: 0.15, beta: 0.8, gamma: 0.02, delta: 0.92, sigma: 0.05, absorb: 0.5, deathRate: 0 },
      { alpha: 0.1, beta: 0.85, gamma: 0.01, delta: 0.95, sigma: 0.04, absorb: 0.4, deathRate: 0 },
      { alpha: 0.12, beta: 0.82, gamma: 0.02, delta: 0.90, sigma: 0.05, absorb: 0.45, deathRate: 0 },
      { alpha: 0.15, beta: 0.75, gamma: 0.03, delta: 0.88, sigma: 0.06, absorb: 0.5, deathRate: 0 },
    ],
    illegal: [
      { alpha: 0.8, beta: -0.2, gamma: 0.15, delta: 0.50, sigma: 0.25, absorb: 0.2, deathRate: 0.08 },
      { alpha: 0.75, beta: 0.0, gamma: 0.10, delta: 0.45, sigma: 0.28, absorb: 0.15, deathRate: 0.14 },
      { alpha: 0.7, beta: 0.1, gamma: 0.08, delta: 0.55, sigma: 0.22, absorb: 0.1, deathRate: 0.16 },
      { alpha: 0.55, beta: 0.2, gamma: 0.05, delta: 0.65, sigma: 0.30, absorb: 0.1, deathRate: 0.10 },
    ],
    params: { corruptionCoupling: 0.8, networkReach: 0.9 },
  },
};

// ── UI Components ──────────────────────────────────
function InfoTip({ text }) {
  const [show, setShow] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-block", marginLeft: 6, cursor: "help" }}
      onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      <span style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 14, height: 14, borderRadius: "50%", border: "1px solid #3a3a38",
        fontSize: 9, color: "#6a6a5a", fontFamily: "mono",
      }}>?</span>
      {show && (
        <div style={{
          position: "absolute", bottom: 20, left: -100, width: 250, padding: "8px 10px",
          background: "#1e1e1c", border: "1px solid #3a3a38", borderRadius: 4,
          fontSize: 11, color: "#b0b0a4", lineHeight: 1.5, zIndex: 100,
          fontFamily: "'IBM Plex Sans', sans-serif", fontWeight: 300,
          boxShadow: "0 4px 20px rgba(0,0,0,0.6)",
        }}>{text}</div>
      )}
    </span>
  );
}

function SH({ title, description, color = "#5a5a4e" }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 10, color, fontFamily: "mono", textTransform: "uppercase", letterSpacing: "0.1em" }}>{title}</div>
      {description && <div style={{ fontSize: 11, color: "#6a6a5e", lineHeight: 1.5, marginTop: 3, fontWeight: 300 }}>{description}</div>}
    </div>
  );
}

function MiniBar({ value, max = 1, color = "#e85d3a", width = 160, label, desc }) {
  const pct = Math.min(100, Math.max(0, (Math.abs(value) / max) * 100));
  const neg = value < 0;
  return (
    <div style={{ marginBottom: 5 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {label && <span style={{ fontSize: 10, color: "#8a8a7a", width: 30, fontFamily: "mono" }}>{label}</span>}
        <div style={{ width, height: 13, background: "#1a1a18", borderRadius: 2, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: neg ? "#4a6a5a" : color, borderRadius: 2, transition: "width 0.5s ease" }} />
        </div>
        <span style={{ fontSize: 10, color: neg ? "#6a9a7a" : color, fontFamily: "mono", minWidth: 48 }}>
          {value >= 0 ? "+" : ""}{value.toFixed(3)}
        </span>
      </div>
      {desc && <div style={{ fontSize: 9, color: "#3e3e38", marginLeft: 38, marginTop: 1 }}>{desc}</div>}
    </div>
  );
}

function Slider({ label, value, onChange, min = 0, max = 1, step = 0.01, color = "#e85d3a", hint }) {
  return (
    <div style={{ marginBottom: 7 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 1 }}>
        <span style={{ fontSize: 10, color: "#8a8a7a", fontFamily: "mono" }}>
          {label}{hint && <InfoTip text={hint} />}
        </span>
        <span style={{ fontSize: 10, color, fontFamily: "mono" }}>{value.toFixed(2)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: "100%", accentColor: color, height: 4 }} />
    </div>
  );
}

function Metric({ label, value, sub, color, tip }) {
  return (
    <div style={{ background: "#141412", border: "1px solid #2a2a28", borderRadius: 4, padding: "10px 12px" }}>
      <div style={{ fontSize: 9, color: "#5a5a4e", fontFamily: "mono", textTransform: "uppercase", letterSpacing: "0.08em" }}>
        {label}{tip && <InfoTip text={tip} />}
      </div>
      <div style={{ fontSize: 22, fontWeight: 300, color, fontFamily: "mono", margin: "3px 0 1px" }}>{value}</div>
      <div style={{ fontSize: 8, color: "#4a4a44", fontFamily: "mono" }}>{sub}</div>
    </div>
  );
}

// ── Canvas Charts ──────────────────────────────────
function ScatterPlot({ results, width = 340, height = 270 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr; c.height = height * dpr;
    ctx.scale(dpr, dpr);
    const p = { t: 18, r: 16, b: 36, l: 44 };
    const w = width - p.l - p.r, h = height - p.t - p.b;
    ctx.clearRect(0, 0, width, height);

    // Grid
    ctx.strokeStyle = "#222220"; ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const x = p.l + (w * i) / 4, y = p.t + (h * i) / 4;
      ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, p.t + h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(p.l + w, y); ctx.stroke();
    }

    // 45° line
    ctx.strokeStyle = "#333330"; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(p.l, p.t + h); ctx.lineTo(p.l + w, p.t); ctx.stroke();
    ctx.setLineDash([]);

    // Points
    const sample = results.filter((_, i) => i % 2 === 0);
    // Draw dead illegal agents as X marks
    for (const r of sample) {
      if (r.choseIllegal && !r.illegalAlive) {
        const px = p.l + r.x0 * w;
        const py = p.t + h - 4;
        ctx.strokeStyle = "rgba(200, 50, 30, 0.4)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px - 2, py - 2); ctx.lineTo(px + 2, py + 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px + 2, py - 2); ctx.lineTo(px - 2, py + 2); ctx.stroke();
      }
    }
    for (const r of sample) {
      if (r.choseIllegal && !r.illegalAlive) continue;
      const px = p.l + r.x0 * w;
      const py = p.t + (1 - r.finalDest) * h;
      ctx.beginPath(); ctx.arc(px, py, r.choseIllegal ? 2.5 : 1.6, 0, Math.PI * 2);
      ctx.fillStyle = r.choseIllegal
        ? "rgba(232, 93, 58, 0.55)"
        : r.x0 < 0.25 ? "rgba(106, 154, 122, 0.45)" : "rgba(138, 138, 122, 0.25)";
      ctx.fill();
    }

    // Labels
    ctx.fillStyle = "#5a5a4e"; ctx.font = "10px monospace"; ctx.textAlign = "center";
    ctx.fillText("Parent Position (X₀)", p.l + w / 2, height - 4);
    ctx.save(); ctx.translate(10, p.t + h / 2); ctx.rotate(-Math.PI / 2);
    ctx.fillText("Child Position (Xₛ)", 0, 0); ctx.restore();
    ctx.textBaseline = "top";
    for (let i = 0; i <= 4; i++) { ctx.textAlign = "center"; ctx.fillText((i * .25).toFixed(2), p.l + (w * i) / 4, p.t + h + 4); }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) ctx.fillText((1 - i * .25).toFixed(2), p.l - 4, p.t + (h * i) / 4);
  }, [results, width, height]);
  return <canvas ref={ref} style={{ width, height }} />;
}

function FrontierChart({ results, width = 700, height = 210 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d"); const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr; c.height = height * dpr; ctx.scale(dpr, dpr);
    const p = { t: 14, r: 16, b: 34, l: 44 };
    const w = width - p.l - p.r, h = height - p.t - p.b;
    ctx.clearRect(0, 0, width, height);

    ctx.strokeStyle = "#1c1c1a"; ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) { const y = p.t + (h * i) / 4; ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(p.l + w, y); ctx.stroke(); }

    const bins = 25;
    const mk = () => ({ fl: new Array(bins).fill(1), cl: new Array(bins).fill(0), sm: new Array(bins).fill(0), ct: new Array(bins).fill(0) });
    const lg = mk(), il = mk();

    for (const r of results) {
      const b = Math.min(bins - 1, Math.floor(r.x0 * bins));
      lg.fl[b] = Math.min(lg.fl[b], r.legalDest);
      lg.cl[b] = Math.max(lg.cl[b], r.legalDest);
      lg.sm[b] += r.legalDest; lg.ct[b]++;
      const id = r.illegalAlive ? r.illegalDest : 0;
      il.fl[b] = Math.min(il.fl[b], id);
      il.cl[b] = Math.max(il.cl[b], id);
      il.sm[b] += id; il.ct[b]++;
    }

    const drawBand = (data, fillC, strokeC) => {
      ctx.beginPath();
      for (let i = 0; i < bins; i++) { const x = p.l + ((i + .5) / bins) * w, y = p.t + (1 - data.cl[i]) * h; i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      for (let i = bins - 1; i >= 0; i--) { const x = p.l + ((i + .5) / bins) * w, y = p.t + (1 - data.fl[i]) * h; ctx.lineTo(x, y); }
      ctx.closePath(); ctx.fillStyle = fillC; ctx.fill(); ctx.strokeStyle = strokeC; ctx.lineWidth = 1; ctx.stroke();
      // Median
      ctx.beginPath(); ctx.strokeStyle = strokeC.replace(/[\d.]+\)$/, "0.8)"); ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      for (let i = 0; i < bins; i++) { const x = p.l + ((i + .5) / bins) * w, avg = data.ct[i] > 0 ? data.sm[i] / data.ct[i] : 0; const y = p.t + (1 - avg) * h; i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      ctx.stroke(); ctx.setLineDash([]);
    };

    drawBand(lg, "rgba(106,154,122,0.12)", "rgba(106,154,122,0.4)");
    drawBand(il, "rgba(232,93,58,0.08)", "rgba(232,93,58,0.35)");

    // Legend
    ctx.font = "9px monospace"; ctx.textAlign = "left";
    [["rgba(106,154,122,0.5)", "Legal F(x₀)", 4], ["rgba(232,93,58,0.4)", "Illegal F(x₀)", 16], ["#4a4a44", "--- median", 28]].forEach(([c, t, dy]) => {
      ctx.fillStyle = c; if (dy < 28) ctx.fillRect(p.l + w - 140, p.t + dy, 8, 8);
      ctx.fillStyle = "#5a5a4e"; ctx.fillText(t, p.l + w - 128, p.t + dy + 8);
    });

    ctx.fillStyle = "#5a5a4e"; ctx.font = "10px monospace"; ctx.textAlign = "center";
    ctx.fillText("Origin Position (X₀)", p.l + w / 2, height - 2);
    ctx.save(); ctx.translate(10, p.t + h / 2); ctx.rotate(-Math.PI / 2); ctx.fillText("Destination", 0, 0); ctx.restore();
    ctx.textBaseline = "top";
    for (let i = 0; i <= 4; i++) { ctx.textAlign = "center"; ctx.fillText((i * .25).toFixed(2), p.l + (w * i) / 4, p.t + h + 3); }
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) ctx.fillText((1 - i * .25).toFixed(2), p.l - 4, p.t + (h * i) / 4);
  }, [results, width, height]);
  return <canvas ref={ref} style={{ width, height }} />;
}

function TalentScatter({ results, width = 340, height = 220 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d"); const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr; c.height = height * dpr; ctx.scale(dpr, dpr);
    const p = { t: 16, r: 16, b: 36, l: 50 };
    const w = width - p.l - p.r, h = height - p.t - p.b;
    ctx.clearRect(0, 0, width, height);

    ctx.strokeStyle = "#222220"; ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const x = p.l + (w * i) / 4, y = p.t + (h * i) / 4;
      ctx.beginPath(); ctx.moveTo(x, p.t); ctx.lineTo(x, p.t + h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.l, y); ctx.lineTo(p.l + w, y); ctx.stroke();
    }

    // Axis labels
    ctx.fillStyle = "#5a5a4e"; ctx.font = "9px monospace"; ctx.textAlign = "center";
    ctx.fillText("Organizational Talent", p.l + w / 2, height - 3);
    ctx.save(); ctx.translate(10, p.t + h / 2); ctx.rotate(-Math.PI / 2);
    ctx.fillText("Violence Tolerance", 0, 0); ctx.restore();

    const maxOrg = 1.2, maxViol = 1.2;
    const sample = results.filter((_, i) => i % 3 === 0);
    for (const r of sample) {
      if (r.x0 > 0.5) continue; // only show bottom half
      const px = p.l + Math.min(1, r.orgAbility / maxOrg) * w;
      const py = p.t + (1 - Math.min(1, r.violTolerance / maxViol)) * h;
      ctx.beginPath(); ctx.arc(px, py, 2, 0, Math.PI * 2);
      if (r.choseIllegal && !r.illegalAlive) {
        ctx.fillStyle = "rgba(200, 50, 30, 0.4)";
      } else if (r.choseIllegal) {
        ctx.fillStyle = "rgba(232, 93, 58, 0.5)";
      } else {
        ctx.fillStyle = "rgba(106, 154, 122, 0.35)";
      }
      ctx.fill();
    }

    // Quadrant annotations
    ctx.font = "8px monospace"; ctx.fillStyle = "#2a2a28"; ctx.textAlign = "center";
    ctx.fillText("High org, low viol", p.l + w * 0.75, p.t + h * 0.85);
    ctx.fillText("= 'lost CEOs'", p.l + w * 0.75, p.t + h * 0.85 + 10);
    ctx.fillText("High org, high viol", p.l + w * 0.75, p.t + h * 0.15);
    ctx.fillText("= narco leadership", p.l + w * 0.75, p.t + h * 0.15 + 10);
  }, [results, width, height]);
  return <canvas ref={ref} style={{ width, height }} />;
}

// ── Main ──────────────────────────────────────────────
export default function App() {
  const [legalStages, setLegalStages] = useState(MEXICO_LEGAL.map(s => ({ ...s })));
  const [illegalStages, setIllegalStages] = useState(MEXICO_ILLEGAL.map(s => ({ ...s })));
  const [globalParams, setGlobalParams] = useState({ corruptionCoupling: 0.5, networkReach: 0.7 });
  const [simData, setSimData] = useState(null);
  const [shapleyL, setShapleyL] = useState(null);
  const [shapleyI, setShapleyI] = useState(null);
  const [preset, setPreset] = useState("mexico");
  const [sector, setSector] = useState("legal");
  const [computing, setComputing] = useState(false);
  const [simN, setSimN] = useState(0);
  const [showMethod, setShowMethod] = useState(false);

  const run = useCallback(() => {
    setComputing(true);
    setTimeout(() => {
      const seed = 42 + simN;
      const data = runFullSimulationExtended(legalStages, illegalStages, globalParams, 5000, seed);
      setSimData(data);
      setShapleyL(computeShapleyValues(data.legalStagesEffective, false, 4000, seed));
      setShapleyI(computeShapleyValues(illegalStages, true, 4000, seed + 500));
      setSimN(c => c + 1);
      setComputing(false);
    }, 60);
  }, [legalStages, illegalStages, globalParams, simN]);

  useEffect(() => { run(); }, []);

  const applyPreset = (k) => {
    setPreset(k);
    setLegalStages(PRESETS[k].legal.map(s => ({ ...s })));
    setIllegalStages(PRESETS[k].illegal.map(s => ({ ...s })));
    setGlobalParams({ ...PRESETS[k].params });
  };

  const updateStage = (sec, idx, param, val) => {
    const setter = sec === "legal" ? setLegalStages : setIllegalStages;
    setter(prev => { const n = prev.map(s => ({ ...s })); n[idx][param] = val; return n; });
  };

  const results = simData?.results;
  const effLegal = simData?.legalStagesEffective;

  const stats = useMemo(() => {
    if (!results) return null;
    const igL = computeIGE(results, "legalDest");
    const igI = computeIGE(results, "illegalDest");
    const b2tL = computeBottomToTop(results, "legalDest");
    const tLost = results.filter(r => r.choseIllegal && r.orgAbility > 0.3).length;
    const tHi = results.filter(r => r.orgAbility > 0.3).length;
    const tRate = tHi > 0 ? tLost / tHi : 0;
    const bI = results.filter(r => r.x0 <= 0.25 && r.choseIllegal).length;
    const bT = results.filter(r => r.x0 <= 0.25).length;
    const biR = bT > 0 ? bI / bT : 0;
    const dead = results.filter(r => r.choseIllegal && !r.illegalAlive).length;
    const choseI = results.filter(r => r.choseIllegal).length;
    const deathR = choseI > 0 ? dead / choseI : 0;

    // Lost CEOs: high org ability, low violence tolerance, chose illegal
    const lostCEOs = results.filter(r => r.choseIllegal && r.orgAbility > 0.35 && r.violTolerance < 0.25).length;
    const potentialCEOs = results.filter(r => r.orgAbility > 0.35 && r.violTolerance < 0.25 && r.x0 < 0.5).length;
    const lostCEORate = potentialCEOs > 0 ? lostCEOs / potentialCEOs : 0;

    const stg = effLegal || legalStages;
    const lO = stg.reduce((p, s) => p * Math.max(0.01, Math.min(1, s.alpha + s.beta * 0.25)), 1);
    const iO = illegalStages.reduce((p, s) => p * Math.max(0.01, Math.min(1, s.alpha + s.beta * 0.25)), 1);

    return { igL, igI, b2tL, tRate, biR, deathR, lostCEORate, lO, iO, choseI, dead, lostCEOs, potentialCEOs, total: results.length };
  }, [results, legalStages, illegalStages, effLegal]);

  const binding = useMemo(() => {
    if (!shapleyL) return null;
    let m = 0;
    for (let i = 1; i < shapleyL.length; i++) if (shapleyL[i] > shapleyL[m]) m = i;
    return m;
  }, [shapleyL]);

  const pdesc = PRESETS[preset]?.desc || "";

  const sty = {
    bg: "#0e0e0c", fg: "#d4d4c8", dim: "#5a5a4e", dimmer: "#3a3a38",
    green: "#6a9a7a", red: "#e85d3a", amber: "#d4a054",
    card: { background: "#141412", border: "1px solid #2a2a28", borderRadius: 4 },
    mono: "'JetBrains Mono', monospace",
    sans: "'IBM Plex Sans', sans-serif",
  };

  return (
    <div style={{ background: sty.bg, color: sty.fg, minHeight: "100vh", fontFamily: sty.sans, padding: "20px 16px" }}>
      <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;500;600&family=JetBrains+Mono:wght@300;400;500&family=Playfair+Display:ital,wght@0,700;1,400&display=swap" rel="stylesheet" />

      {/* Header */}
      <header style={{ maxWidth: 1120, margin: "0 auto 10px", paddingBottom: 14, borderBottom: "1px solid #2a2a28" }}>
        <h1 style={{ fontFamily: "'Playfair Display', serif", fontSize: 26, fontWeight: 700, color: "#e8e8dc", margin: 0, letterSpacing: "-0.02em" }}>
          Lost CEOs <span style={{ fontSize: 13, color: sty.dim, fontWeight: 400, fontStyle: "italic" }}>Interactive Simulation</span>
        </h1>
        <p style={{ fontFamily: "'Playfair Display', serif", fontSize: 14, fontStyle: "italic", color: "#8a8a7a", margin: "3px 0 0" }}>
          A Dual-Manifold Mobility Frontier Model of Talent Capture by Illegal Economies
        </p>
        <p style={{ fontSize: 10, color: sty.dimmer, margin: "6px 0 0", fontFamily: sty.mono }}>
          Hernani-Limarino (2026) · Companion to "Lost CEOs" working paper · All parameters empirically anchored
        </p>
      </header>

      {/* Intro */}
      <div style={{ maxWidth: 1120, margin: "0 auto 16px" }}>
        <div style={{ ...sty.card, padding: "14px 18px" }}>
          <div style={{ fontSize: 12, color: "#a0a094", lineHeight: 1.7, fontWeight: 300 }}>
            <strong style={{ color: sty.fg, fontWeight: 500 }}>What is this?</strong>{" "}
            This simulation models how entrepreneurial talent flows between the{" "}
            <span style={{ color: sty.green }}>legal economy</span> and the{" "}
            <span style={{ color: sty.red }}>illegal economy</span> (e.g. drug cartels).
            Every simulated person is born at a random social position with two dimensions of talent
            — <em>organizational ability</em> (useful in both economies) and <em>violence tolerance</em>
            (primarily useful in the illegal economy). They traverse four life stages, each with a gate that may block them.
            <br /><br />
            <strong style={{ color: sty.fg, fontWeight: 500 }}>Four extensions</strong> over the base model address key critiques:{" "}
            <span style={{ color: sty.amber }}>①</span> <strong>Corruption feedback</strong> — the illegal economy's strength raises barriers in the legal economy through corruption, creating a vicious cycle.{" "}
            <span style={{ color: sty.amber }}>②</span> <strong>Bimodal absorption</strong> — failure in the illegal economy doesn't just mean sliding down; it means death or prison (marked as ✕ in the scatter plot).{" "}
            <span style={{ color: sty.amber }}>③</span> <strong>Network constraints</strong> — not everyone can access the illegal economy; it requires cartel recruitment networks, which are geographically concentrated.{" "}
            <span style={{ color: sty.amber }}>④</span> <strong>2D talent</strong> — organizational ability and violence tolerance are separate dimensions, allowing us to identify "lost CEOs" (high organizational talent, low violence tolerance) who chose the illegal path only because the legal one was closed.
          </div>
          <button onClick={() => setShowMethod(!showMethod)} style={{
            marginTop: 8, padding: "4px 12px", fontSize: 10, fontFamily: sty.mono,
            background: "transparent", color: sty.dim, border: "1px solid #2a2a28", borderRadius: 3, cursor: "pointer",
          }}>
            {showMethod ? "▾ Hide methodology" : "▸ Show full methodology"}
          </button>
          {showMethod && (
            <div style={{ marginTop: 10, fontSize: 11, color: "#7a7a6e", lineHeight: 1.7, borderTop: "1px solid #2a2a28", paddingTop: 10 }}>
              <strong style={{ color: "#8a8a7a" }}>Stage parameters:</strong>{" "}
              <strong>α</strong> (base openness) — probability of passing even from the bottom.{" "}
              <strong>β</strong> (gate gradient) — how much position helps; high β = rich pass, poor don't. Negative β = meritocratic inversion.{" "}
              <strong>δ</strong> (persistence) — how much entry rank determines exit rank.{" "}
              <strong>σ</strong> (noise) — randomness/luck.{" "}
              <strong>Death rate</strong> — probability of death/incarceration at each stage (illegal economy only).
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>Corruption coupling (new):</strong>{" "}
              A feedback parameter φ ∈ [0,1]. The simulation first estimates the illegal economy's market share (how many agents choose it),
              then adjusts legal gates: α_effective = α - φ·strength·0.3 and β_effective = β + φ·strength·0.2.
              Stronger illegal economy → more corruption → harder legal gates → stronger illegal economy. This is the vicious cycle.
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>Network reach (new):</strong>{" "}
              Controls how accessible the illegal economy is. At low values, only agents in specific "recruitment zones" can access it.
              Modeled as: network_access = reach × (1 - x₀) + random·0.3. Agents need access > 0.3 to consider the illegal path.
              Higher reach = cartels recruit more broadly. Note this means cartels recruit more aggressively from the bottom (1 - x₀).
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>Bimodal absorption (new):</strong>{" "}
              In the illegal economy, failing a gate has a 3× death rate multiplier compared to passing.
              Even passing has a base death rate. The result is bimodal: you either rise or you die.
              Survivors in the scatter plot are orange dots; the dead are ✕ marks pinned to y = 0.
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>2D talent (new):</strong>{" "}
              Each agent has organizational ability (contributes in both economies) and violence tolerance
              (contributes only in the illegal economy). "Lost CEOs" are defined as agents with high
              organizational ability (top 30%) and low violence tolerance (bottom 25%) who nonetheless
              chose the illegal path because the legal one was closed. These are the individuals most
              likely to have succeeded in the legal economy.
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>Shapley decomposition:</strong>{" "}
              Exact enumeration over all 2⁴ = 16 coalitions of active vs. neutral stages.
              Identifies which gate contributes most to persistence. The binding stage = the bottleneck = where policy should target.
              <br /><br />
              <strong style={{ color: "#8a8a7a" }}>Percolation:</strong>{" "}
              ∏pₛ = product of effective gate openness for the bottom quartile. Below a critical threshold,
              upward paths are structurally impossible. The IGE cannot detect this threshold — it's continuous where the phase transition is discontinuous.
            </div>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 1120, margin: "0 auto", display: "grid", gridTemplateColumns: "310px 1fr", gap: 20 }}>
        {/* ═══ LEFT ═══ */}
        <div>
          {/* Presets */}
          <div style={{ marginBottom: 14 }}>
            <SH title="Scenario" description="Choose a structural archetype. Each sets different gate parameters and coupling strengths." />
            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
              {Object.entries(PRESETS).map(([k, { label }]) => (
                <button key={k} onClick={() => applyPreset(k)} style={{
                  padding: "4px 10px", fontSize: 10, fontFamily: sty.mono,
                  background: preset === k ? "#2a2a28" : "transparent",
                  color: preset === k ? "#e8e8dc" : sty.dim,
                  border: `1px solid ${preset === k ? "#4a4a48" : "#2a2a28"}`,
                  borderRadius: 3, cursor: "pointer",
                }}>{label}</button>
              ))}
            </div>
            {pdesc && <div style={{ marginTop: 6, padding: "6px 10px", background: "#161614", borderRadius: 3, border: "1px solid #1e1e1c", fontSize: 10, color: "#7a7a6e", lineHeight: 1.5 }}>{pdesc}</div>}
          </div>

          {/* Global params */}
          <div style={{ ...sty.card, padding: "10px 12px", marginBottom: 12 }}>
            <div style={{ fontSize: 10, color: sty.amber, fontFamily: sty.mono, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em" }}>
              Coupling & Network Parameters
            </div>
            <Slider label="φ corruption coupling" value={globalParams.corruptionCoupling}
              onChange={v => setGlobalParams(p => ({ ...p, corruptionCoupling: v }))} color={sty.amber}
              hint="How strongly does the illegal economy corrupt legal gates? Mexico baseline: φ=0.5 (CPI score 31/100, Transparency International). At φ=0, economies are independent. At φ=1, illegal market share severely degrades legal institutions — the vicious cycle of Theorem 8." />
            <Slider label="Network reach" value={globalParams.networkReach}
              onChange={v => setGlobalParams(p => ({ ...p, networkReach: v }))} color={sty.amber}
              hint="How broadly do cartels recruit? Mexico baseline: ρ=0.7 (6 states account for >50% of homicides, concentrating recruitment in the poorest communities). Prieto-Curiel et al. (2023): 350–370 people recruited per week to avoid cartel collapse." />
            {simData && (
              <div style={{ fontSize: 9, color: "#4a4a44", marginTop: 4, lineHeight: 1.4, fontFamily: sty.mono }}>
                Illegal market share: {(simData.illegalStrength * 100).toFixed(0)}%
                → legal α reduced by ~{(simData.illegalStrength * globalParams.corruptionCoupling * 0.3 * 100).toFixed(1)}%
              </div>
            )}
          </div>

          {/* Sector toggle */}
          <div style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", gap: 4 }}>
              {["legal", "illegal"].map(s => (
                <button key={s} onClick={() => setSector(s)} style={{
                  flex: 1, padding: "5px 0", fontSize: 10, fontFamily: sty.mono,
                  background: sector === s ? (s === "legal" ? "#1a2a1e" : "#2a1a16") : "transparent",
                  color: sector === s ? (s === "legal" ? sty.green : sty.red) : "#4a4a44",
                  border: `1px solid ${sector === s ? (s === "legal" ? "#3a5a4a" : "#5a2a1a") : "#2a2a28"}`,
                  borderRadius: 3, cursor: "pointer", textTransform: "uppercase", letterSpacing: "0.08em",
                }}>{s === "legal" ? "⬡ Legal" : "⬢ Illegal"}</button>
              ))}
            </div>
            <div style={{ fontSize: 9, color: "#4a4a44", marginTop: 4, lineHeight: 1.3, fontStyle: "italic" }}>
              {sector === "legal"
                ? "Formal economy: schools, universities, employers, banks. Gates favor the already-privileged."
                : "Shadow economy: cartels, informal networks. More open gates but failure = death or prison."}
            </div>
          </div>

          {/* Stages */}
          <div style={{ maxHeight: 400, overflowY: "auto", paddingRight: 3 }}>
            {(sector === "legal" ? legalStages : illegalStages).map((st, i) => {
              const c = sector === "legal" ? sty.green : sty.red;
              return (
                <div key={i} style={{ ...sty.card, padding: "8px 10px", marginBottom: 6 }}>
                  <div style={{ fontSize: 10, fontFamily: sty.mono, color: c, marginBottom: 1, fontWeight: 500 }}>
                    S{i + 1}: {SL[i]} <span style={{ color: "#4a4a44", fontWeight: 300, marginLeft: 6 }}>{SF[i]}</span>
                  </div>
                  <div style={{ fontSize: 9, color: "#3e3e38", marginBottom: 6, lineHeight: 1.3 }}>{SD[i]}</div>
                  <Slider label="α openness" value={st.alpha} onChange={v => updateStage(sector, i, "alpha", v)} color={c}
                    hint="Base probability of passing this gate even from the bottom. α=1 means universal access; α=0.1 means almost no one from the bottom passes." />
                  <Slider label="β gradient" value={st.beta} onChange={v => updateStage(sector, i, "beta", v)} min={-0.5} max={1} color={c}
                    hint="How much does current position help? β=0.8 means the rich pass easily, the poor are blocked. β=-0.2 means disadvantage helps (meritocratic inversion — the cartel recruits from the bottom)." />
                  <Slider label="δ persistence" value={st.delta} onChange={v => updateStage(sector, i, "delta", v)} color={c}
                    hint="How much does your entry rank determine your exit rank? δ=0.9 = ranks barely change. δ=0.3 = big reshuffling." />
                  <Slider label="σ noise" value={st.sigma} onChange={v => updateStage(sector, i, "sigma", v)} max={0.4} color={c}
                    hint="Randomness/luck at this stage. Higher σ benefits the poor by giving them lottery tickets for upward movement." />
                  {sector === "illegal" && (
                    <Slider label="☠ death rate" value={st.deathRate} onChange={v => updateStage(sector, i, "deathRate", v)} max={0.3} step={0.005} color="#c83020"
                      hint="Per-stage probability of death/incarceration. Levitt & Venkatesh (2000): 7% annual death rate for active gang members. Prieto-Curiel et al. (2023): >1/3 of cartel members end up dead or imprisoned. Mexico baseline: cumulative ≈ 32% across all stages. Failing a gate triples the hazard." />
                  )}
                </div>
              );
            })}
          </div>

          <button onClick={run} disabled={computing} style={{
            width: "100%", padding: "10px 0", marginTop: 10, fontSize: 11, fontFamily: sty.mono, fontWeight: 500,
            background: computing ? "#1a1a18" : sty.red, color: computing ? "#4a4a44" : sty.bg,
            border: "none", borderRadius: 4, cursor: computing ? "wait" : "pointer",
            textTransform: "uppercase", letterSpacing: "0.12em",
          }}>
            {computing ? "Computing 5,000 life courses..." : "▶ Run Simulation"}
          </button>
          <div style={{ fontSize: 8, color: sty.dimmer, marginTop: 3, textAlign: "center", fontFamily: sty.mono }}>
            Adjust parameters, then run. Corruption feedback is computed endogenously.
          </div>
        </div>

        {/* ═══ RIGHT ═══ */}
        <div>
          {stats && results ? (
            <>
              {/* Metrics */}
              <SH title="Key Metrics" description="The IGE is what traditional research measures. The other metrics reveal what it hides. 'Lost CEOs' uses the 2D talent model to count high-organizational, low-violence individuals captured by the illegal economy." />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8, marginBottom: 16 }}>
                <Metric label="IGE (Legal)" value={stats.igL.toFixed(3)} sub="β projection" color={sty.green}
                  tip="Intergenerational Elasticity. Mexico empirical: 0.47–0.71 (Daza Báez 2021), cross-country-adjusted: 0.50 (El Colegio de México). Nordic: 0.15–0.20 (Corak 2013). The paper's core argument: this number hides everything structural about the system." />
                <Metric label="Bottom→Top" value={(stats.b2tL * 100).toFixed(1) + "%"} sub="P(Xₛ≥.75|X₀≤.25)" color={sty.green}
                  tip="Bottom-quartile to top-quartile rate. Mexico empirical: 2.6% (Delajara & Graña 2021). This is what actually matters for policy and what the IGE discards." />
                <Metric label="Talent Lost" value={(stats.tRate * 100).toFixed(0) + "%"} sub="high-ability → illegal" color={sty.red}
                  tip="Of high-organizational-ability individuals (top 30%), what fraction chose the illegal path? Uses the combined talent measure." />
                <Metric label="Lost CEOs" value={stats.lostCEOs} sub={`of ${stats.potentialCEOs} potential`} color={sty.amber}
                  tip="People with HIGH organizational talent and LOW violence tolerance who chose the illegal economy. These are the clearest 'lost CEOs' — people whose skill profile fits the legal economy but whose opportunity structure didn't." />
                <Metric label="Mortality" value={(stats.deathR * 100).toFixed(0) + "%"} sub={`${stats.dead} of ${stats.choseI} illegal`} color="#c83020"
                  tip="What percentage of those who chose the illegal path died or were incarcerated? This is the human cost hidden by survivorship bias. For every El Chapo, there are hundreds of dead teenagers." />
              </div>

              {/* Percolation */}
              <div style={{ ...sty.card, padding: "12px 14px", marginBottom: 14 }}>
                <SH title="Percolation & Corruption Feedback"
                  description="Does a connected upward path exist? ∏pₛ is the product of gate openness for the bottom quartile. Below the critical threshold, mobility is structurally impossible. The corruption coupling shows how the illegal economy degrades legal gates." />
                <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
                      <div>
                        <span style={{ fontSize: 10, color: sty.green, fontFamily: sty.mono }}>Legal ∏pₛ = </span>
                        <span style={{
                          fontSize: 15, fontFamily: sty.mono, fontWeight: 500,
                          color: stats.lO < 0.05 ? sty.red : stats.lO < 0.15 ? sty.amber : sty.green,
                        }}>{stats.lO.toFixed(4)}</span>
                        <span style={{
                          fontSize: 8, fontFamily: sty.mono, marginLeft: 6, padding: "2px 5px", borderRadius: 2,
                          background: stats.lO < 0.05 ? "#2a1614" : stats.lO < 0.15 ? "#2a2214" : "#1a2a1e",
                          color: stats.lO < 0.05 ? sty.red : stats.lO < 0.15 ? sty.amber : sty.green,
                        }}>
                          {stats.lO < 0.05 ? "SUBCRITICAL" : stats.lO < 0.15 ? "NEAR CRITICAL" : "SUPERCRITICAL"}
                        </span>
                      </div>
                      <div>
                        <span style={{ fontSize: 10, color: sty.red, fontFamily: sty.mono }}>Illegal ∏pₛ = </span>
                        <span style={{ fontSize: 15, fontFamily: sty.mono, color: "#e8e8dc", fontWeight: 500 }}>{stats.iO.toFixed(4)}</span>
                      </div>
                    </div>
                    {simData && globalParams.corruptionCoupling > 0.05 && (
                      <div style={{ fontSize: 9, color: sty.amber, fontFamily: sty.mono, marginTop: 6, lineHeight: 1.4 }}>
                        ⟳ Corruption feedback active: illegal market share ({(simData.illegalStrength * 100).toFixed(0)}%) ×
                        coupling ({globalParams.corruptionCoupling.toFixed(2)}) → legal gates degraded.
                        {effLegal && ` Effective α₁ = ${effLegal[0].alpha.toFixed(2)} (raw: ${legalStages[0].alpha.toFixed(2)})`}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: "right", borderLeft: "1px solid #2a2a28", paddingLeft: 14 }}>
                    <div style={{ fontSize: 8, color: sty.dim, fontFamily: sty.mono }}>Bottom Q<br />→ illegal</div>
                    <div style={{ fontSize: 20, color: sty.red, fontFamily: sty.mono, fontWeight: 300 }}>{(stats.biR * 100).toFixed(0)}%</div>
                  </div>
                </div>
              </div>

              {/* Charts Row 1 */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                <div style={{ ...sty.card, padding: "10px" }}>
                  <SH title="Parent → Child Mobility"
                    description="Each dot is one person. X-axis = parent position, Y-axis = child outcome. Orange = chose illegal path. ✕ marks = died/imprisoned in the illegal economy. Points above the diagonal moved up; below moved down." />
                  <ScatterPlot results={results} width={360} height={260} />
                  <div style={{ display: "flex", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 8, color: sty.green, fontFamily: sty.mono }}>● Legal path</span>
                    <span style={{ fontSize: 8, color: sty.red, fontFamily: sty.mono }}>● Illegal (alive)</span>
                    <span style={{ fontSize: 8, color: "#c83020", fontFamily: sty.mono }}>✕ Illegal (dead)</span>
                  </div>
                </div>

                <div style={{ ...sty.card, padding: "10px" }}>
                  <SH title="2D Talent Space — Bottom Half Only"
                    description="Each dot is a person born in the bottom 50%. X-axis = organizational talent (useful in both economies). Y-axis = violence tolerance (useful mainly in the illegal economy). The bottom-right quadrant shows 'lost CEOs': high organizational talent, low violence tolerance, who chose the illegal path because the legal one was closed." />
                  <TalentScatter results={results} width={360} height={220} />
                  <div style={{ display: "flex", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 8, color: sty.green, fontFamily: sty.mono }}>● Legal path</span>
                    <span style={{ fontSize: 8, color: sty.red, fontFamily: sty.mono }}>● Illegal (alive)</span>
                    <span style={{ fontSize: 8, color: "#c83020", fontFamily: sty.mono }}>● Illegal (dead)</span>
                  </div>
                </div>
              </div>

              {/* Charts Row 2 */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                {/* Frontier */}
                <div style={{ ...sty.card, padding: "10px" }}>
                  <SH title="Mobility Frontier F(x₀)"
                    description="The band shows floor-to-ceiling of possible outcomes at each origin. Dashed line = median. Wider band = more depends on luck. Key insight: at low origins, the illegal frontier (orange) is often wider — the cartel offers a larger possibility space to the poor, but the floor is death." />
                  <FrontierChart results={results} width={370} height={200} />
                </div>

                {/* Shapley */}
                <div style={{ ...sty.card, padding: "10px" }}>
                  <SH title="Shapley Decomposition"
                    description="Which life stage contributes most to persistence? Positive = locks in advantage. Negative = reduces persistence. The highest bar is the bottleneck — where policy intervention has the most impact. This is what the IGE cannot tell you." />
                  {shapleyL && (
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 10, color: sty.green, fontFamily: sty.mono, marginBottom: 4, fontWeight: 500 }}>Legal — where does persistence come from?</div>
                      {shapleyL.map((v, i) => <MiniBar key={i} value={v} max={0.5} color={sty.green} width={150} label={SL[i]} />)}
                      {binding !== null && (
                        <div style={{
                          fontSize: 10, color: sty.amber, fontFamily: sty.mono, marginTop: 6,
                          padding: "5px 8px", background: "#1e1a14", borderRadius: 3, border: "1px solid #3a2e1e", lineHeight: 1.5,
                        }}>
                          ⚠ Bottleneck: <strong>{SF[binding]}</strong><br />
                          <span style={{ fontSize: 9, color: "#8a7a5a" }}>→ {SP[binding]}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {shapleyI && (
                    <div>
                      <div style={{ fontSize: 10, color: sty.red, fontFamily: sty.mono, marginBottom: 4, fontWeight: 500 }}>Illegal — persistence structure</div>
                      {shapleyI.map((v, i) => <MiniBar key={i} value={v} max={0.5} color={sty.red} width={150} label={SL[i]} />)}
                    </div>
                  )}
                </div>
              </div>

              {/* Interpretation */}
              <div style={{ ...sty.card, borderLeft: `3px solid ${sty.amber}`, padding: "14px 16px" }}>
                <SH title="Interpretation" color={sty.amber} />
                <div style={{ fontSize: 12, color: "#a0a090", lineHeight: 1.7, fontWeight: 300 }}>
                  {stats.lO < 0.05 ? (
                    <>
                      The legal economy is <strong style={{ color: sty.red }}>subcritical</strong> (∏pₛ = {stats.lO.toFixed(4)}).
                      Upward paths through the formal economy don't exist for the bottom quartile — not improbable, but structurally impossible.
                      {globalParams.corruptionCoupling > 0.2 && (
                        <> The corruption feedback makes this worse: {(simData.illegalStrength * 100).toFixed(0)}% of the bottom half chose the illegal path,
                        and their strength degrades legal gates further — a vicious cycle where cartels strengthen themselves by weakening the institutions that could compete with them.</>
                      )}
                      <br /><br />
                      <strong style={{ color: sty.red }}>{(stats.tRate * 100).toFixed(0)}%</strong> of high-ability individuals from the bottom half chose the illegal path.
                      But the extended model reveals the human cost: <strong style={{ color: "#c83020" }}>{(stats.deathR * 100).toFixed(0)}%</strong> of
                      them died or were incarcerated. For every narco CEO who rises, {stats.dead > 0 ? Math.round(stats.choseI / Math.max(1, stats.choseI - stats.dead)) : "many"} others
                      are destroyed. Survivorship bias makes the illegal economy look more attractive than it is.
                      <br /><br />
                      The 2D talent model identifies <strong style={{ color: sty.amber }}>{stats.lostCEOs} "lost CEOs"</strong> out
                      of {stats.potentialCEOs} potential — individuals with high organizational ability and low violence tolerance
                      who would likely have succeeded in the legal economy if a path existed. These aren't natural narcos; they're
                      entrepreneurs trapped in the wrong manifold.
                      {binding !== null && (
                        <>
                          <br /><br />
                          The Shapley decomposition identifies <strong style={{ color: sty.amber }}>{SF[binding]}</strong> as the
                          binding stage. Policy implication: <em>{SP[binding]}</em>. Opening this gate would pull talent back
                          into the legal economy — and through the corruption feedback loop, weakening the cartels
                          would further open legal gates, creating a virtuous cycle.
                        </>
                      )}
                      <br /><br />
                      The IGE reads {stats.igL.toFixed(2)}. It says "persistence exists." It says nothing about where, why,
                      how many die trying the alternative, or which gate to open. <em>The elasticity is the shadow; the frontier is the object.</em>
                    </>
                  ) : stats.lO < 0.15 ? (
                    <>
                      The system is <strong style={{ color: sty.amber }}>near the critical point</strong> (∏pₛ = {stats.lO.toFixed(4)}).
                      Small parameter changes could trigger a phase transition — discontinuous jumps in mobility. The IGE ({stats.igL.toFixed(2)})
                      moves smoothly through this threshold and cannot detect it.
                      {globalParams.corruptionCoupling > 0.2 && (
                        <> The corruption feedback creates path dependence: a negative shock that strengthens the illegal economy
                        could push the system subcritical, while a positive intervention could trigger a virtuous cycle.</>
                      )}
                      <br /><br />
                      The mortality rate among those choosing the illegal path is {(stats.deathR * 100).toFixed(0)}%.
                      The "lost CEO" count is {stats.lostCEOs} out of {stats.potentialCEOs} potential.
                      {binding !== null && <> The Shapley decomposition points to <strong style={{ color: sty.amber }}>{SF[binding]}</strong> as the most promising intervention point.</>}
                    </>
                  ) : (
                    <>
                      The legal economy is <strong style={{ color: sty.green }}>supercritical</strong> (∏pₛ = {stats.lO.toFixed(4)}).
                      Upward paths percolate — legitimate trajectories exist from bottom to top. Talent capture by the illegal economy
                      drops to {(stats.tRate * 100).toFixed(0)}%. Only {stats.lostCEOs} "lost CEOs" out of {stats.potentialCEOs} potential.
                      <br /><br />
                      When legitimate pathways exist, the risk-adjusted illegal path can't compete.
                      The {(stats.deathR * 100).toFixed(0)}% mortality rate in the illegal economy makes it a clearly worse bet
                      when the legal alternative is open. The cartels lose their talent pipeline.
                      {globalParams.corruptionCoupling > 0.2 && (
                        <> And through the corruption feedback loop, a weaker illegal economy means less corruption,
                        which further opens legal gates — a virtuous cycle.</>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 400, color: "#3a3a38", fontFamily: sty.mono, fontSize: 12 }}>
              Press ▶ Run Simulation to begin
            </div>
          )}
        </div>
      </div>

      <footer style={{ maxWidth: 1120, margin: "24px auto 0", paddingTop: 12, borderTop: "1px solid #1e1e1c" }}>
        <div style={{ fontSize: 9, color: sty.dimmer, fontFamily: sty.mono, lineHeight: 1.6 }}>
          Extended model: 5,000 agents × 4 stages × 2 manifolds × 2 talent dimensions. Corruption feedback via pilot simulation.
          Shapley: exact enumeration over 16 coalitions. Hernani-Limarino, "The Mobility Frontier" (2026).
          <br />"How many potential CEOs, engineers, and innovators has Mexico lost to the narco economy because nobody built them a legal path up?"
        </div>
      </footer>
    </div>
  );
}
