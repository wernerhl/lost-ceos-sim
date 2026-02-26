"""
Generate figures for "Lost CEOs" paper.
Dual-manifold simulation with publication-quality matplotlib figures.
"""
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

plt.rcParams.update({
    'font.family': 'serif', 'font.size': 10, 'axes.labelsize': 11,
    'axes.titlesize': 12, 'legend.fontsize': 9, 'xtick.labelsize': 9,
    'ytick.labelsize': 9, 'figure.dpi': 300, 'savefig.dpi': 300,
    'savefig.bbox': 'tight', 'text.usetex': False,
})

# ── PRNG & Engine ────────────────────────────────────
class RNG:
    def __init__(self, seed): self.s = seed
    def __call__(self):
        self.s = (self.s + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.s
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ (t + ((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

def gauss(rng):
    u, v = 0., 0.
    while u == 0: u = rng()
    while v == 0: v = rng()
    return np.sqrt(-2*np.log(u)) * np.cos(2*np.pi*v)

def sim_agent(x0, oa, vt, stages, illegal, rng, agent_seed=0):
    x, alive, perc = x0, True, True
    traj = [x]
    np_rng = np.random.RandomState(agent_seed) if agent_seed else np.random.RandomState(int(x0*1e6))
    ab = oa*0.035 + vt*0.025 if illegal else oa*0.05
    for st in stages:
        if not alive: traj.append(0.); continue
        gp = min(1, max(0, st['a'] + st['b'] * x))
        if rng() <= gp:
            x = min(1, max(0, st['g'] + st['d'] * x + ab + gauss(rng)*st['s']))
            if illegal and st['m'] > 0 and np_rng.random() < st['m']:
                alive, x = False, 0.
        else:
            perc = False
            if illegal and st['m'] > 0:
                if np_rng.random() < min(0.9, st['m']*3): alive, x = False, 0.
                else: x = min(x, max(0, x*st['ab']))
            else: x = min(x, max(0, x*st['ab']))
        traj.append(x)
    return {'x0':x0,'dest':x,'traj':traj,'perc':perc,'alive':alive}

def corrupt(legal, strength, phi):
    return [{**s, 'a': max(.05, s['a']-phi*strength*.3), 'b': min(.95, s['b']+phi*strength*.2)} for s in legal]

# ── Configs ──────────────────────────────────────────
ML = [{'a':.3,'b':.6,'g':.05,'d':.85,'s':.08,'ab':.7,'m':0},
      {'a':.2,'b':.7,'g':.03,'d':.88,'s':.07,'ab':.65,'m':0},
      {'a':.25,'b':.65,'g':.04,'d':.82,'s':.09,'ab':.6,'m':0},
      {'a':.3,'b':.55,'g':.05,'d':.8,'s':.1,'ab':.7,'m':0}]

MI = [{'a':.7,'b':-.1,'g':.1,'d':.6,'s':.2,'ab':.3,'m':.06},
      {'a':.6,'b':.15,'g':.08,'d':.55,'s':.22,'ab':.25,'m':.1},
      {'a':.55,'b':.18,'g':.06,'d':.65,'s':.18,'ab':.2,'m':.12},
      {'a':.5,'b':.2,'g':.05,'d':.7,'s':.25,'ab':.15,'m':.08}]

NL = [{'a':.7,'b':.2,'g':.1,'d':.55,'s':.12,'ab':.85,'m':0},
      {'a':.75,'b':.15,'g':.08,'d':.5,'s':.12,'ab':.85,'m':0},
      {'a':.7,'b':.2,'g':.06,'d':.55,'s':.1,'ab':.8,'m':0},
      {'a':.65,'b':.2,'g':.05,'d':.6,'s':.12,'ab':.8,'m':0}]

def run_sim(lr, il, phi, nr, N=5000, seed=42):
    rng = RNG(seed)
    # Pilot
    pr = RNG(seed+99999); pc = 0
    for i in range(800):
        x0=pr(); oa=abs(gauss(pr))*.5; vt=abs(gauss(pr))*.5
        na=min(1,max(0,nr*(1-x0)+pr()*.3))
        l=sim_agent(x0,oa,vt,lr,False,RNG(seed+i*3))
        r=sim_agent(x0,oa,vt,il,True,RNG(seed+i*3+1),seed+i*7+9999)
        lv=l['dest']; iv=r['dest']*.85 if r['alive'] else 0
        if na>.3 and iv>lv and x0<.5: pc+=1
    ills = pc/800
    legal = corrupt(lr, ills, phi)
    
    res = []
    for i in range(N):
        x0=rng(); oa=abs(gauss(rng))*.5; vt=abs(gauss(rng))*.5
        na=min(1,max(0,nr*(1-x0)+rng()*.3))
        l=sim_agent(x0,oa,vt,legal,False,RNG(seed+i*3))
        # Run illegal sim WITHOUT death first to get expected value
        il_nodeath = [{**s, 'm': 0} for s in il]
        r_nd=sim_agent(x0,oa,vt,il_nodeath,True,RNG(seed+i*3+1))
        # Then run WITH death for actual outcome
        r_wd=sim_agent(x0,oa,vt,il,True,RNG(seed+i*3+1),seed+i*7+9999)
        lv=l['dest']; iv=r_nd['dest']*.85  # decision based on expected (no-death) value
        can_access = na>.3
        ci = can_access and iv>lv and x0<.5  # chose based on expected value
        # But actual outcome includes death
        res.append({'x0':x0,'oa':oa,'vt':vt,'na':na,
                     'ld':l['dest'],'id':r_wd['dest'],'ia':r_wd['alive'],
                     'ci':ci,'fd':r_wd['dest'] if ci else l['dest']})
    return res, legal, ills

# ── Run ──────────────────────────────────────────────
print("Running Mexico..."); mx, mle, mis = run_sim(ML, MI, .5, .7, 6000, 42)
print(f"  illegal={sum(r['ci'] for r in mx)}, dead={sum(r['ci'] and not r['ia'] for r in mx)}")
print("Running Nordic..."); nd, nle, nis = run_sim(NL, MI, .1, .3, 6000, 42)

CL, CLI, CIL, CD, CA, CG, CBG = '#2d7a4f','#6aaa7a','#c84a2a','#8b1a0e','#c49030','#d8d8d0','#fafaf6'

# ══════════════════════════════════════════════════════
# FIG 1: Scatter
# ══════════════════════════════════════════════════════
print("Fig 1: Scatter...")
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.8))
for ax, res, t in [(a1,mx,'Panel A: Mexico (Subcritical)'),(a2,nd,'Panel B: Nordic (Supercritical)')]:
    ax.set_facecolor(CBG); ax.grid(True,alpha=.3,color=CG,lw=.5)
    ax.plot([0,1],[0,1],'--',color='#999',lw=.8,alpha=.5)
    dead=[r for r in res if r['ci'] and not r['ia']]
    if dead: ax.scatter([r['x0'] for r in dead],[0]*len(dead),c=CD,s=8,marker='x',alpha=.4,lw=.7,label=f'Dead/incarcerated (n={len(dead)})',zorder=3)
    lt=[r for r in res if not r['ci'] and r['x0']>=.25]
    ax.scatter([r['x0'] for r in lt[::2]],[r['fd'] for r in lt[::2]],c='#aab0a0',s=3,alpha=.25,zorder=1)
    lb=[r for r in res if not r['ci'] and r['x0']<.25]
    ax.scatter([r['x0'] for r in lb],[r['fd'] for r in lb],c=CL,s=6,alpha=.35,label=f'Legal path (n={len(lb)+len(lt)})',zorder=2)
    ia=[r for r in res if r['ci'] and r['ia']]
    if ia: ax.scatter([r['x0'] for r in ia],[r['fd'] for r in ia],c=CIL,s=10,alpha=.45,label=f'Illegal, survived (n={len(ia)})',zorder=4)
    ax.set_xlim(-.02,1.02); ax.set_ylim(-.02,1.02)
    ax.set_xlabel('Parent Position ($X_0$)'); ax.set_ylabel('Child Position ($X_S$)')
    ax.set_title(t,fontsize=10,fontweight='bold'); ax.legend(loc='upper left',fontsize=7,framealpha=.9); ax.set_aspect('equal')
fig.tight_layout(w_pad=3); fig.savefig('/home/claude/fig1_scatter.pdf'); fig.savefig('/home/claude/fig1_scatter.png'); plt.close()

# ══════════════════════════════════════════════════════
# FIG 2: Frontier
# ══════════════════════════════════════════════════════
print("Fig 2: Frontier...")
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.2))
for ax, res, t in [(a1,mx,'Panel A: Mexico'),(a2,nd,'Panel B: Nordic Counterfactual')]:
    ax.set_facecolor(CBG); ax.grid(True,alpha=.3,color=CG,lw=.5)
    B = 30
    ld = {b:[] for b in range(B)}; iid = {b:[] for b in range(B)}
    for r in res:
        b=min(B-1,int(r['x0']*B)); ld[b].append(r['ld']); iid[b].append(r['id'] if r['ia'] else 0)
    xs = [(b+.5)/B for b in range(B)]
    for data, col, lab in [(ld,CL,'Legal'),(iid,CIL,'Illegal')]:
        fl=[min(data[b]) if data[b] else 0 for b in range(B)]
        cl=[max(data[b]) if data[b] else 0 for b in range(B)]
        q25=[np.percentile(data[b],25) if data[b] else 0 for b in range(B)]
        q75=[np.percentile(data[b],75) if data[b] else 0 for b in range(B)]
        md=[np.median(data[b]) if data[b] else 0 for b in range(B)]
        ax.fill_between(xs,fl,cl,alpha=.06,color=col)
        ax.fill_between(xs,q25,q75,alpha=.13,color=col,label=f'{lab} IQR')
        ax.plot(xs,md,'--',color=col,lw=1.5,alpha=.8,label=f'{lab} median')
    ax.set_xlim(0,1); ax.set_ylim(0,1)
    ax.set_xlabel('Origin Position ($X_0$)'); ax.set_ylabel('Destination ($X_S$)')
    ax.set_title(t,fontsize=10,fontweight='bold'); ax.legend(loc='upper left',fontsize=7,framealpha=.9)
fig.tight_layout(w_pad=3); fig.savefig('/home/claude/fig2_frontier.pdf'); fig.savefig('/home/claude/fig2_frontier.png'); plt.close()

# ══════════════════════════════════════════════════════
# FIG 3: Shapley
# ══════════════════════════════════════════════════════
print("Fig 3: Shapley...")
from math import factorial as fct
def shapley(stages, illegal=False, N=4000, seed=42):
    S=len(stages); rng=RNG(seed)
    ag=[(rng(),abs(gauss(rng))*.5,abs(gauss(rng))*.5) for _ in range(N)]
    neut={'a':.95,'b':0,'g':.5,'d':0,'s':.3,'ab':.9,'m':0}
    def ev(mask):
        cfg=[stages[i] if mask&(1<<i) else neut for i in range(S)]
        sx=sy=sxx=syy=sxy=0; lr=RNG(seed+mask*1000)
        for x0,oa,vt in ag:
            r=sim_agent(x0,oa,vt,cfg,illegal,lr); d=r['dest'] if r['alive'] else 0
            sx+=x0; sy+=d; sxx+=x0**2; syy+=d**2; sxy+=x0*d
        n=len(ag); mx_=sx/n; my_=sy/n; vx=sxx/n-mx_**2; vy=syy/n-my_**2; cv=sxy/n-mx_*my_
        return cv/max(1e-10,(vx*vy)**.5) if vx>1e-10 and vy>1e-10 else 0
    vs={m:ev(m) for m in range(2**S)}
    sh=[]
    for s in range(S):
        t=0
        for m in range(2**S):
            if m&(1<<s): continue
            bits=bin(m).count('1'); w=fct(bits)*fct(S-bits-1)/fct(S)
            t+=w*(vs[m|(1<<s)]-vs[m])
        sh.append(t)
    return sh

sml=shapley(mle,False,4000,42); smi=shapley(MI,True,4000,542); snl=shapley(nle,False,4000,42)
print(f"  MX legal: {[f'{v:.3f}' for v in sml]}")
print(f"  MX illegal: {[f'{v:.3f}' for v in smi]}")
SN=['EHC','ISC','MPC','LAC']

fig, axes = plt.subplots(1, 3, figsize=(12, 3.8))
for ax, sv, t, col in [(axes[0],sml,'Mexico: Legal',CL),(axes[1],smi,'Mexico: Illegal',CIL),(axes[2],snl,'Nordic: Legal',CL)]:
    ax.set_facecolor(CBG)
    bars=ax.barh(SN[::-1],sv[::-1],height=.6,color=[col if v>=0 else '#7aaa8a' for v in sv[::-1]],alpha=.75,edgecolor='white',lw=.5)
    for bar,v in zip(bars,sv[::-1]):
        ax.text(v+.008 if v>=0 else v-.008, bar.get_y()+bar.get_height()/2,f'{v:+.3f}',va='center',ha='left' if v>=0 else 'right',fontsize=8,fontweight='bold')
    ax.axvline(x=0,color='#666',lw=.5)
    ax.set_xlabel('Shapley value $\\varphi_s$'); ax.set_title(t,fontsize=9,fontweight='bold')
    mx_abs=max(abs(v) for v in sv)*1.5; ax.set_xlim(-mx_abs,mx_abs)
    bi=int(np.argmax(sv))
    ax.annotate('Bottleneck',xy=(sv[bi],3-bi),xytext=(sv[bi]+.04,3.35-bi),fontsize=7,color=CA,fontweight='bold',arrowprops=dict(arrowstyle='->',color=CA,lw=1))
fig.tight_layout(w_pad=2); fig.savefig('/home/claude/fig3_shapley.pdf'); fig.savefig('/home/claude/fig3_shapley.png'); plt.close()

# ══════════════════════════════════════════════════════
# FIG 4: Talent
# ══════════════════════════════════════════════════════
print("Fig 4: Talent...")
fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.8))
for ax, res, t in [(a1,mx,'Panel A: Mexico'),(a2,nd,'Panel B: Nordic')]:
    ax.set_facecolor(CBG); ax.grid(True,alpha=.2,color=CG,lw=.5)
    bot=[r for r in res if r['x0']<.5]
    leg=[r for r in bot if not r['ci']]
    ax.scatter([r['oa'] for r in leg[::2]],[r['vt'] for r in leg[::2]],c=CL,s=5,alpha=.2,label=f'Legal (n={len(leg)})',zorder=1)
    ia=[r for r in bot if r['ci'] and r['ia']]
    if ia: ax.scatter([r['oa'] for r in ia],[r['vt'] for r in ia],c=CIL,s=10,alpha=.4,label=f'Illegal, survived (n={len(ia)})',zorder=3)
    id_=[r for r in bot if r['ci'] and not r['ia']]
    if id_: ax.scatter([r['oa'] for r in id_],[r['vt'] for r in id_],c=CD,s=8,marker='x',alpha=.4,lw=.7,label=f'Illegal, dead (n={len(id_)})',zorder=2)
    ax.axvline(x=.35,color=CA,lw=.8,ls=':',alpha=.6); ax.axhline(y=.25,color=CA,lw=.8,ls=':',alpha=.6)
    lc=[r for r in bot if r['ci'] and r['oa']>.35 and r['vt']<.25]
    pot=[r for r in bot if r['oa']>.35 and r['vt']<.25]
    ax.text(.78,.08,f'"Lost CEOs"\n{len(lc)} of {len(pot)}',transform=ax.transAxes,fontsize=8,color=CA,fontweight='bold',ha='center',va='center',bbox=dict(boxstyle='round,pad=0.3',facecolor='#fff8e8',edgecolor=CA,alpha=.8))
    ax.set_xlim(0,1.1); ax.set_ylim(0,1.1)
    ax.set_xlabel('Organizational Ability ($a^O$)'); ax.set_ylabel('Violence Tolerance ($a^V$)')
    ax.set_title(t,fontsize=10,fontweight='bold'); ax.legend(loc='upper left',fontsize=7,framealpha=.9)
fig.tight_layout(w_pad=3); fig.savefig('/home/claude/fig4_talent.pdf'); fig.savefig('/home/claude/fig4_talent.png'); plt.close()

# ══════════════════════════════════════════════════════
# FIG 5: Corruption
# ══════════════════════════════════════════════════════
print("Fig 5: Corruption feedback...")
phis=np.linspace(0,1,16); tr=[]; ish=[]; pp=[]
for p in phis:
    r,el,il=run_sim(ML,MI,p,.7,2500,42)
    hi=[x for x in r if x['oa']>.3]; cap=[x for x in hi if x['ci']]
    tr.append(len(cap)/max(1,len(hi))); ish.append(sum(x['ci'] for x in r)/len(r))
    prod=1.
    for st in el: prod*=max(.01,min(1,st['a']+st['b']*.25))
    pp.append(prod)

fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 4.5))
a1.set_facecolor(CBG); a1.grid(True,alpha=.3,color=CG,lw=.5)
ln1=a1.plot(phis,[t*100 for t in tr],'-',color=CIL,lw=2,label='Talent capture rate (%)')
a1.set_xlabel('Corruption Coupling ($\\phi$)'); a1.set_ylabel('Talent Capture Rate (%)',color=CIL)
a1.tick_params(axis='y',labelcolor=CIL)
a1b=a1.twinx()
ln2=a1b.plot(phis,[s*100 for s in ish],'--',color=CA,lw=1.5,label='Illegal market share (%)')
a1b.set_ylabel('Illegal Market Share (%)',color=CA); a1b.tick_params(axis='y',labelcolor=CA)
a1.legend(ln1+ln2,[l.get_label() for l in ln1+ln2],loc='upper left',fontsize=8,framealpha=.9)
a1.set_title('Panel A: Corruption and Talent Capture',fontsize=10,fontweight='bold')

a2.set_facecolor(CBG); a2.grid(True,alpha=.3,color=CG,lw=.5)
a2.plot(phis,pp,'-',color=CL,lw=2,label='$\\prod_s p_s$ (bottom quartile)')
a2.axhline(y=.05,color=CIL,lw=1,ls=':',alpha=.7,label='Approx. $p_c$')
a2.fill_between(phis,0,.05,alpha=.06,color=CIL)
a2.text(.6,.025,'SUBCRITICAL',fontsize=8,color=CIL,ha='center',alpha=.7,fontweight='bold')
a2.text(.15,.08,'SUPERCRITICAL',fontsize=8,color=CL,ha='center',alpha=.7,fontweight='bold')
a2.set_xlabel('Corruption Coupling ($\\phi$)'); a2.set_ylabel('$\\prod_s p_s$')
a2.set_title('Panel B: Corruption Degrades Percolation',fontsize=10,fontweight='bold')
a2.legend(loc='upper right',fontsize=8,framealpha=.9)
fig.tight_layout(w_pad=3); fig.savefig('/home/claude/fig5_corruption.pdf'); fig.savefig('/home/claude/fig5_corruption.png'); plt.close()

# ══════════════════════════════════════════════════════
# FIG 6: Survivorship
# ══════════════════════════════════════════════════════
print("Fig 6: Survivorship...")
fig, ax = plt.subplots(1, 1, figsize=(7, 4.5))
ax.set_facecolor(CBG); ax.grid(True,alpha=.3,color=CG,lw=.5)
bi=[r for r in mx if r['ci'] and r['x0']<.5]
surv=[r for r in bi if r['ia']]; dead=[r for r in bi if not r['ia']]
if surv:
    ax.hist([r['id'] for r in surv],bins=30,alpha=.5,color=CIL,edgecolor='white',lw=.5,label=f'Survivors (n={len(surv)})',density=True)
ax.hist([r['id'] if r['ia'] else 0 for r in bi],bins=30,alpha=.3,color=CD,edgecolor='white',lw=.5,label=f'All entrants (n={len(bi)})',density=True)
if surv:
    sm=np.mean([r['id'] for r in surv]); am=np.mean([r['id'] if r['ia'] else 0 for r in bi])
    ax.axvline(x=sm,color=CIL,lw=2,label=f'Survivor mean: {sm:.3f}')
    ax.axvline(x=am,color=CD,lw=2,ls='--',label=f'True mean: {am:.3f}')
    d=sm/max(.001,am)
    ax.text(.97,.95,f'Survivorship distortion:\n{sm:.3f} / {am:.3f} = {d:.2f}x',transform=ax.transAxes,fontsize=9,va='top',ha='right',bbox=dict(boxstyle='round,pad=0.4',facecolor='#fff0e8',edgecolor=CIL,alpha=.9))
ax.set_xlabel('Destination ($X_S$)'); ax.set_ylabel('Density')
ax.set_title('Survivorship Bias: Observed vs. True Distribution',fontsize=10,fontweight='bold')
ax.legend(loc='upper left',fontsize=8,framealpha=.9)
fig.tight_layout(); fig.savefig('/home/claude/fig6_survivorship.pdf'); fig.savefig('/home/claude/fig6_survivorship.png'); plt.close()

print("\nAll figures generated.")
