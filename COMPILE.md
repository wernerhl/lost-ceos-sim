# Lost CEOs — Complete Package

## Contents

### Paper
- `lost_ceos.tex` — LaTeX source (39 pages)
- `lost_ceos.pdf` — Compiled paper
- `fig1_scatter_mexico.pdf` — Parent–child mobility scatter
- `fig2_frontier.pdf` — Mobility frontier F(x₀)
- `fig3_shapley.pdf` — Shapley decomposition
- `fig4_talent_space.pdf` — 2D talent space with "lost CEO" region
- `fig5_comparison.pdf` — Mexico vs. Nordic counterfactual
- `fig6_corruption.pdf` — Corruption feedback vicious cycle
- `fig7_survivorship.pdf` — Survivorship bias quantification
- `generate_figures.py` — Python script that generates all 7 figures

### Interactive Simulation
- `simulation_standalone.html` — Self-contained HTML app (open in browser)
- `lost_ceos_simulation.jsx` — React source (for Claude.ai artifact rendering)

### GitHub Pages Deployment
- `README.md` — Repository documentation
- `LICENSE` — MIT license
- `.nojekyll` — GitHub Pages config

## How to Compile the Paper

Requires a standard LaTeX installation (TeX Live, MiKTeX, etc.).

```bash
# All figures must be in the same directory as the .tex file
pdflatex lost_ceos.tex
pdflatex lost_ceos.tex   # run twice for references
pdflatex lost_ceos.tex   # third pass to stabilize
```

## How to Regenerate the Figures

Requires Python 3 with matplotlib and numpy.

```bash
pip install matplotlib numpy
python generate_figures.py
```

This produces `fig1_scatter_mexico.pdf` through `fig7_survivorship.pdf`.

## How to Run the Simulation

Just open `simulation_standalone.html` in any modern browser. No installation needed.

## How to Deploy to GitHub Pages

```bash
# Create a new repo with just the deployment files
mkdir my-sim && cd my-sim
cp ../simulation_standalone.html index.html
cp ../README.md ../LICENSE ../.nojekyll ../lost_ceos.pdf .
git init && git add . && git commit -m "initial"
gh repo create lost-ceos-sim --public --source=. --push
# Then: Settings → Pages → Deploy from branch → main
```
