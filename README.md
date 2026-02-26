# Lost CEOs — Interactive Simulation

**A Dual-Manifold Mobility Frontier Model of Talent Capture by Illegal Economies**

Interactive companion to *Hernani-Limarino (2026), "Lost CEOs: A Dual-Manifold Mobility Frontier Model of Talent Capture by Illegal Economies."*

## What is this?

This simulation models how entrepreneurial talent flows between the **legal economy** and the **illegal economy** (e.g., drug cartels) when legal mobility pathways are closed. It implements the full dual-manifold extension of the Mobility Frontier framework with four innovations:

1. **Corruption Feedback** — the illegal economy's strength endogenously degrades legal gates through institutional corruption
2. **Bimodal Absorption** — failure in the illegal economy means death or incarceration, not just downward drift
3. **Network Constraints** — access to the illegal economy requires cartel recruitment channels, geographically concentrated
4. **Two-Dimensional Talent** — organizational ability and violence tolerance are separate dimensions, identifying "lost CEOs"

## Empirical Calibration

Every parameter is anchored to published empirical findings:

| Source | Used for |
|--------|----------|
| Delajara & Graña (2021) | Mexico IGE (0.50), bottom-to-top rate (2.6%) |
| OECD (2023, 2025) | ECE enrollment, upper-secondary completion, wage premiums |
| Reimers (2024, *Daedalus*) | 3:1 wealth gradient in educational completion |
| Cunha & Heckman (2007, 2010) | Skill formation technology, self-productivity, dynamic complementarity |
| Levitt & Venkatesh (2000, *QJE*) | Gang-finance data: 7% annual mortality, extreme wage skewness |
| Prieto-Curiel et al. (2023, *Science*) | 175,000 cartel members, 350–370 recruited/week |
| Transparency International (2023) | Mexico CPI score 31/100 (corruption coupling) |
| Clark & Cummins (2025) | Nordic mobility rates and measurement-error corrections |

## How to use

### Online
Visit the deployed site (see GitHub Pages link above).

### Local
Just open `index.html` in any modern browser. No build step, no dependencies, no server required — it's a single self-contained HTML file using React from CDN.

```bash
git clone https://github.com/YOUR_USERNAME/lost-ceos-sim.git
cd lost-ceos-sim
open index.html    # macOS
# or: xdg-open index.html   # Linux
# or: start index.html       # Windows
```

### Deploy to GitHub Pages

1. Push this repo to GitHub
2. Go to **Settings → Pages**
3. Set source to **Deploy from a branch**, select `main`, root `/`
4. Your simulation will be live at `https://YOUR_USERNAME.github.io/lost-ceos-sim/`

## Three presets

- **Mexico (Baseline)** — subcritical legal economy, empirically grounded to Mexican structural data
- **Nordic Counterfactual** — same illegal economy, open legal gates (IGE ≈ 0.15–0.20). Tests whether competition beats deterrence
- **Collapsed State** — extreme scenario (Guerrero/Chiapas-like), predicts >40% talent capture

## Key findings from the simulation

| Metric | Mexico | Nordic | Collapsed |
|--------|--------|--------|-----------|
| Legal IGE | 0.42 | 0.24 | 0.55 |
| Bottom→Top (legal) | ~2% | ~11% | <1% |
| Talent captured | ~19% | ~3% | ~41% |
| Lost CEOs | ~47 | ~4 | ~85 |
| Mortality (illegal) | ~31% | ~28% | ~44% |

The central result: **when legal gates open, the illegal economy cannot compete**. Talent capture drops from 19% to 3% with identical illegal economy parameters.

## Technical details

- 5,000 agents × 4 stages × 2 manifolds × 2 talent dimensions
- Seeded PRNG (Mulberry32) for reproducibility
- Corruption feedback via pilot simulation (N=1,000) estimating illegal market share
- Shapley decomposition: exact enumeration over 2⁴ = 16 coalitions
- Canvas-based rendering for scatter plots and frontier charts
- Single-file HTML (~1,070 lines), zero dependencies beyond React CDN

## Citation

```bibtex
@article{hernani2026lostceos,
  title={Lost CEOs: A Dual-Manifold Mobility Frontier Model of Talent Capture by Illegal Economies},
  author={Hernani-Limarino, Werner L.},
  year={2026},
  note={Working paper}
}
```

## License

MIT
# lost-ceos-sim
