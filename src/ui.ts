/**
 * Plain DOM, no framework. The page is rebuilt only when its shape changes (a new unit appears, you switch view,
 * an upgrade levels up); every other frame just refreshes the numbers through "binds".
 */
import {
  GAME, GROUPS, HELP, MUTATIONS, PRESTIGE, RESISTANCE, RESOURCES, THREAT, UNITS, UPGRADES, type HelpPoint, type MutationDef, type UnitDef, type UpgradeDef,
} from './content.ts';
import {
  AUTO_BUYABLE, UPGRADEABLE, autoBuyOn, autoUpgradeOn, hasAutomation, setAutoBuy, setAutoUpgrade,
  amount, buyMutation, buyUnit, buyUpgrade, geneRate, geneSporeBonus, costGrowth, genesForRun, isMutationMaxed, mutationCost, mutationLevel, nextGeneAt,
  offlineCapHours, sporulate, canAfford, effectiveDefense, isMaxed, level, maxPurchases, nameOf, netRates,
  outputPerUnit, pct, production, purgeLoss, rateTrackedFrom, resistance, setDormant, threatPerSecond, unitById, unitCost, upgradeCost,
  type GameState, type Notice,
} from './engine.ts';
import { fmt, fmtCount, fmtRate, fmtTime } from './format.ts';

type Mode = 'text' | 'html' | 'enabled' | 'width' | 'show';
interface Bind { fn: () => string | number | boolean; mode: Mode; el?: HTMLElement; last?: unknown }

export interface UiHooks {
  save(): void;
  exportSave(): string;
  importSave(text: string): boolean;
  reset(): void;
}

const PAGES = ['help', 'forest', 'options'];
/** Header buttons that close again (back to where you were) when clicked a second time. */
const TOGGLES = ['help', 'options'];

/** Once you can afford this many of something, the buy buttons step up 10x (and again at every further 10x). */
const BUY_STEP_UP_AT = 5000;

export class GameUI {
  private binds: Bind[] = [];
  private shapeKey = '';
  private view = 'hypha';
  /** The page you were on before opening Help or Options, so clicking the button again takes you back. */
  private backView = 'hypha';
  private helpTab = HELP[0].id;
  /** What's in the save box. Kept here because the page rebuilds itself (e.g. when an upgrade is auto-bought). */
  private saveText = '';
  private root: HTMLElement;
  private toasts: HTMLElement;
  private seenNotice: number;
  private s: () => GameState;
  private hooks: UiHooks;

  constructor(root: HTMLElement, getState: () => GameState, hooks: UiHooks) {
    this.root = root;
    this.s = getState;
    this.hooks = hooks;
    this.seenNotice = getState().noticeSeq;
    this.toasts = document.createElement('div');
    this.toasts.className = 'toasts';
    document.body.append(this.toasts);
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('input', (e) => {
      if ((e.target as HTMLElement).id === 'savebox') this.saveText = (e.target as HTMLTextAreaElement).value;
    });
    this.toasts.addEventListener('click', (e) => (e.target as HTMLElement).closest('.toast')?.remove());
  }

  /** Call every frame. */
  update() {
    const s = this.s();
    const key = [this.view, this.helpTab, s.revealed.join(','), JSON.stringify(s.upgrades), JSON.stringify(s.mutations), s.autoUpgradeOff.join(','), s.autoBuyOff.join(','), JSON.stringify(s.settings), s.sporulations, UPGRADES.filter((u) => isMaxed(s, u)).length].join('|');
    if (key !== this.shapeKey) {
      this.shapeKey = key;
      // Keep typing in the save box going through a rebuild.
      const box = this.root.querySelector<HTMLTextAreaElement>('#savebox');
      const typing = box && document.activeElement === box ? [box.selectionStart, box.selectionEnd, box.scrollTop] as const : null;
      this.build();
      const again = this.root.querySelector<HTMLTextAreaElement>('#savebox');
      if (again && typing) {
        again.focus();
        again.setSelectionRange(typing[0], typing[1]);
        again.scrollTop = typing[2];
      }
    }
    for (const b of this.binds) {
      if (!b.el) continue;
      const v = b.fn();
      if (v === b.last) continue;
      b.last = v;
      switch (b.mode) {
        case 'text': b.el.textContent = String(v); break;
        case 'html': b.el.innerHTML = String(v); break;
        case 'enabled': (b.el as HTMLButtonElement).disabled = !v; break;
        case 'width': b.el.style.width = `${Math.min(100, Math.max(0, Number(v) * 100))}%`; break;
        case 'show': b.el.hidden = !v; break;
      }
    }
    this.showNewNotices();
  }

  /** Forces a rebuild and forgets old notices (after loading a different save). */
  refresh() { this.markNoticesSeen(); this.shapeKey = ''; this.update(); }

  /** Skips notices that piled up while catching up on time away; the away report covers them. */
  markNoticesSeen() { this.seenNotice = this.s().noticeSeq; }

  setView(view: string) { this.view = view; this.update(); }

  /** One message at a time: a new one replaces any that's open. */
  showMessage(title: string, bodyHtml: string) {
    document.querySelectorAll<HTMLDialogElement>('dialog.message').forEach((old) => { old.close(); old.remove(); });
    const d = document.createElement('dialog');
    d.className = 'message';
    d.innerHTML = `<h2>${esc(title)}</h2><div>${bodyHtml}</div><form method="dialog"><button autofocus>OK</button></form>`;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal?.();
  }

  /** A message with two buttons. Resolves true for the first. Waits for any open message to be closed first. */
  async choose(title: string, bodyHtml: string, yes: string, no: string): Promise<boolean> {
    const open = document.querySelector<HTMLDialogElement>('dialog.message');
    if (open) await new Promise((r) => open.addEventListener('close', r, { once: true }));
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'message';
      d.innerHTML = `<h2>${esc(title)}</h2><div>${bodyHtml}</div>
        <form method="dialog" class="choices"><button value="yes" autofocus>${esc(yes)}</button><button value="no">${esc(no)}</button></form>`;
      document.body.append(d);
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
      d.showModal?.();
    });
  }

  // ---------- notices ----------

  private showNewNotices() {
    const s = this.s();
    // Hold notices while the tab is hidden so they're still there when you look.
    if (s.noticeSeq === this.seenNotice || document.hidden) return;
    // Skip anything already out of date, like warnings for purges that hit while the tab was in the background.
    const fresh = s.notices.filter((n) => n.seq > this.seenNotice && !(n.expires !== undefined && s.time > n.expires)).reverse();
    this.seenNotice = s.noticeSeq;
    for (const n of fresh) this.toast(n);
  }

  private toast(n: Notice) {
    const el = document.createElement('div');
    el.className = `toast ${n.kind}`;
    el.title = 'Click to dismiss';
    el.innerHTML = `<strong>${esc(n.title)}</strong>${n.text ? `<div>${esc(n.text)}</div>` : ''}`;
    this.toasts.append(el);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild!.remove();
    // Fade out, then remove. The second timer is a fallback in case the animation never runs (hidden tab).
    setTimeout(() => {
      el.classList.add('leaving');
      el.addEventListener('animationend', () => el.remove());
      setTimeout(() => el.remove(), 1_000);
    }, n.kind === 'bad' ? 15_000 : 8_000);
  }

  // ---------- building ----------

  private bind(fn: Bind['fn'], mode: Mode = 'text') {
    this.binds.push({ fn, mode });
    return `data-b="${this.binds.length - 1}"`;
  }
  private t(fn: () => string | number) { return `<span ${this.bind(fn)}></span>`; }

  private build() {
    const s = this.s();
    this.binds = [];
    const automationOpen = this.view === 'automation' && hasAutomation(s, 'autoUpgrade');
    if (!s.revealed.includes(this.view) && !PAGES.includes(this.view) && !automationOpen) this.view = 'hypha';
    this.root.innerHTML = `
      <header>
        <div class="title">
          <h1>${esc(GAME.title)}</h1><span class="tagline">${esc(GAME.tagline)}</span>
          <span class="spacer"></span>
          <button class="${this.view === 'help' ? 'active' : ''}" data-act="view:help">Help</button>
          <button class="${this.view === 'options' ? 'active' : ''}" data-act="view:options">Options</button>
        </div>
        <div class="resources">${RESOURCES.filter((r) => r.id !== 'ground' || s.revealed.includes('rot')).map((r) => `
          <div class="res" title="${esc(r.desc)}">
            <span class="label">${esc(r.name)}</span>
            <span class="val" ${this.bind(() => fmt(amount(this.s(), r.id)))}></span>
            <span class="rate" ${this.bind(() => fmtRate(netRates(this.s())[r.id] ?? 0))}></span>
          </div>`).join('')}
          ${s.revealed.includes('sporulate') ? `
          <div class="res" title="${esc(PRESTIGE.desc)}">
            <span class="label">${esc(PRESTIGE.currency)}</span>
            <span class="val" ${this.bind(() => fmt(this.s().genes))}></span>
            <span class="rate" ${this.bind(() => (genesForRun(this.s()) >= 1 ? `+${fmt(genesForRun(this.s()))} on sporulate` : ''))}></span>
          </div>` : ''}
          <div class="res warn" title="You eat more nutrients than you make, so everything that eats is dying." ${this.bind(() => this.s().starving, 'show')}>Starving</div>
        </div>
        ${this.threatBar()}
      </header>
      <nav>${this.nav()}</nav>
      <main>${this.detail()}</main>`;
    this.root.querySelectorAll<HTMLElement>('[data-b]').forEach((el) => {
      const b = this.binds[Number(el.dataset.b)];
      if (b) b.el = el;
    });
  }

  private threatBar() {
    const threat = !this.s().revealed.includes('sclerotium') ? '' : `
      <div class="threat">
        <button class="linkish name" data-act="view:forest" title="Details about threat and purges">Threat</button>
        <div class="bar"><div class="fill" ${this.bind(() => this.s().threat, 'width')}></div></div>
        <span ${this.bind(() => this.threatText())}></span>
        <button data-act="dormant" title="Dormant: nothing grows or eats, and threat drains away."
          ${this.bind(() => (this.s().dormant ? 'Wake up' : 'Go dormant'))}></button>
      </div>`;
    const resist = !RESISTANCE.on || !this.s().revealed.includes('sporulate') ? '' : `
      <div class="threat resist">
        <span class="name" title="The forest walls you off the longer a run lasts. Sporulating starts it over.">Resistance</span>
        <div class="bar"><div class="fill" ${this.bind(() => 1 - resistance(this.s()), 'width')}></div></div>
        <span ${this.bind(() => `growths multiply ${pct(1 - resistance(this.s()))} slower`)}></span>
      </div>`;
    return threat + resist;
  }

  private threatText() {
    const s = this.s();
    const rate = threatPerSecond(s);
    if (s.dormant) return s.threat > 0 ? `Dormant · threat clears in ${fmtTime(s.threat / -rate)}` : 'Dormant · threat is clear';
    const p = `${Math.floor(s.threat * 100)}%`;
    if (rate <= 0) return p;
    return `purge in ${fmtTime((1 - s.threat) / rate)} · destroys ${pct(purgeLoss(s))}`;
  }

  private nav() {
    const s = this.s();
    const lineage = s.revealed.includes('sporulate') ? `<h3>Lineage</h3><ul>
      <li><button class="navitem ${this.view === 'sporulate' ? 'active' : ''}" data-act="view:sporulate">
        <span>Sporulate</span>
        <span class="dot" title="A mutation is affordable" ${this.bind(() => this.mutationReady(), 'show')}>•</span>        <span class="count" ${this.bind(() => fmt(this.s().genes))}></span>
      </button></li>${hasAutomation(s, 'autoUpgrade') ? `
      <li><button class="navitem ${this.view === 'automation' ? 'active' : ''}" data-act="view:automation">
        <span>Automation</span>
      </button></li>` : ''}</ul>` : '';
    return GROUPS.map((g) => {
      const units = UNITS.filter((u) => u.group === g.id && s.revealed.includes(u.id));
      if (!units.length) return '';
      return `<h3>${esc(g.name)}</h3><ul>${units.map((u) => `
        <li><button class="navitem ${this.view === u.id ? 'active' : ''}" data-act="view:${u.id}">
          <span>${esc(u.plural)}</span>
          <span class="dot" title="An upgrade here is affordable" ${this.bind(() => this.upgradeReady(u.id), 'show')}>•</span>
          <span class="count" ${this.bind(() => fmtCount(amount(this.s(), u.id)))}></span>
        </button></li>`).join('')}</ul>`;
    }).join('') + lineage;
  }

  private mutationReady() {
    const s = this.s();
    return MUTATIONS.some((m) => !isMutationMaxed(s, m) && s.genes >= mutationCost(s, m));
  }

  private upgradeReady(unitId: string) {
    const s = this.s();
    return UPGRADES.some((up) => up.on === unitId && s.revealed.includes(up.id) && !isMaxed(s, up) && canAfford(s, upgradeCost(s, up)));
  }

  private detail(): string {
    if (this.view === 'help') return this.helpView();
    if (this.view === 'forest') return this.forestView();
    if (this.view === 'options') return this.optionsView();
    if (this.view === 'sporulate') return this.sporulateView();
    if (this.view === 'automation') return this.automationView();
    const u = unitById.get(this.view);
    return u ? this.unitView(u) : '';
  }

  private unitView(u: UnitDef) {
    const s = this.s();
    const rows: [string, string][] = [];
    if (u.produces) {
      const target = u.produces.id;
      rows.push(['Makes', `${this.t(() => { const r = outputPerUnit(this.s(), u); return `${fmt(r, 3)} ${nameOf(target, Number(fmt(r, 3))).toLowerCase()}/s each`; })}
        <span class="muted">· ${this.t(() => fmt(amount(this.s(), u.id) * outputPerUnit(this.s(), u), 2))}/s total</span>`]);
    }
    if (u.upkeep) {
      rows.push(['Eats', `${fmt(u.upkeep, 2)} ${esc(nameOf('nutrients', u.upkeep).toLowerCase())}/s each
        <span class="muted">· ${this.t(() => fmt(amount(this.s(), u.id) * u.upkeep!, 1))}/s total</span>`]);
      rows.push(['Upkeep', this.t(() => this.upkeepText(u))]);
    }
    if (u.id === 'sclerotium') {
      rows.push(['Shield', this.shieldText()]);
    }
    if (costGrowth(s, u) > 1) rows.push(['Price', `rises ${fmt((costGrowth(s, u) - 1) * 100, 1)}% with each one you own`]);
    rows.push(['Cost', `<span ${this.bind(() => this.costHtml(unitCost(this.s(), u, 1)), 'html')}></span>`]);

    // Three buttons whose amounts scale with how many you can afford: 1/10/100, then 10/100/1000, and so on.
    const buy = (i: number) =>
      `<button data-act="buyStep:${u.id}:${i}" ${this.bind(() => maxPurchases(this.s(), u) >= this.buyAmount(u, i), 'enabled')}>+${this.t(() => fmt(this.buyAmount(u, i)))}</button>`;

    const ups = UPGRADES.filter((up) => up.on === u.id && s.revealed.includes(up.id));
    return `
      <h2>${esc(u.plural)} <span class="owned" ${this.bind(() => fmtCount(amount(this.s(), u.id)))}></span></h2>
      <p class="desc">${esc(u.desc)}</p>
      <table class="stats">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
      <div class="buy">${buy(0)}${buy(1)}${buy(2)}
        <button data-act="max:${u.id}" ${this.bind(() => maxPurchases(this.s(), u) >= 1, 'enabled')}>Max (${this.t(() => fmt(maxPurchases(this.s(), u)))})</button>
      </div>
      ${ups.length ? `<h3>Upgrades</h3><ul class="upgrades">${ups.map((up) => `
        <li>
          <div><strong>${esc(up.name)}</strong> <span class="muted">level ${level(s, up.id)}${up.maxLevel ? ` of ${up.maxLevel}` : ''}</span></div>
          <div>${esc(up.desc)}${level(s, up.id) ? ` <span class="muted">· total ${this.upgradeTotal(up, level(s, up.id))}</span>` : ''}</div>
          ${isMaxed(s, up) ? '<div class="muted">Maxed.</div>' : `
          <div class="cost"><span ${this.bind(() => this.costHtml(upgradeCost(this.s(), up)), 'html')}></span>
            <button data-act="up:${up.id}" ${this.bind(() => canAfford(this.s(), upgradeCost(this.s(), up)), 'enabled')}>Buy</button></div>`}
        </li>`).join('')}</ul>` : ''}`;
  }

  private bestRateText() {
    const s = this.s();
    const from = rateTrackedFrom(s);
    if (s.time - s.runStart < from) return `<span class="muted">tracked from ${fmtTime(from)} into a run</span>`;
    return `${fmt(s.bestGeneRate, 1)} genes/min`;
  }

  private sporulateView() {
    const s = this.s();
    const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
    const genes = (n: number) => `${fmt(n)} ${(n === 1 ? PRESTIGE.one : PRESTIGE.currency).toLowerCase()}`;
    return `
      <h2>Sporulate</h2>
      <p class="desc">${esc(PRESTIGE.desc)}</p>
      <table class="stats">
        ${row('Gain', `<strong ${this.bind(() => `+${genes(genesForRun(this.s()))}`)}></strong>`)}
        ${row('Next', `${this.t(() => fmt(nextGeneAt(this.s())))} nutrients made <span class="muted">· ${this.t(() => fmt(this.s().runNutrients))} so far this run</span>`)}
        ${row('Rate', `${this.t(() => fmt(geneRate(this.s()), 1))} genes/min <span class="muted">· averaged over this run</span>`)}
        ${row('Best rate', `<span ${this.bind(() => this.bestRateText(), 'html')}></span>`)}
        ${row('Resets', 'growths, resources, upgrades, threat and ground')}
        ${row('Keeps', `${PRESTIGE.currency.toLowerCase()} and mutations`)}
        ${row('Done', `${s.sporulations} time${s.sporulations === 1 ? '' : 's'}`)}
        ${row('Bonus', `+${fmt(geneSporeBonus(s) * 100)}% spore output <span class="muted">· +${fmt(PRESTIGE.sporesPerGene * 100)}% per gene ever earned</span>`)}
      </table>
      <div class="buy">
        <button data-act="sporulate" ${this.bind(() => genesForRun(this.s()) >= 1, 'enabled')}>Sporulate for ${this.t(() => `+${genes(genesForRun(this.s()))}`)}</button>
      </div>
      <h3>Mutations</h3>
      <p class="muted">You have ${this.t(() => genes(this.s().genes))}.</p>
      <ul class="upgrades">${[...MUTATIONS].sort((a, b) => Number(isMutationMaxed(s, a)) - Number(isMutationMaxed(s, b))).map((m) => {
        const l = mutationLevel(s, m.id);
        return `
        <li>
          <div><strong>${esc(m.name)}</strong> <span class="muted">level ${l}${m.maxLevel ? ` of ${m.maxLevel}` : ''}</span></div>
          <div>${esc(m.desc)}${l && this.mutationTotal(m, l) ? ` <span class="muted">· total ${this.mutationTotal(m, l)}</span>` : ''}</div>
          ${isMutationMaxed(s, m) ? '<div class="muted">Maxed.</div>' : `
          <div class="cost"><span ${this.bind(() => `<span class="${this.s().genes >= mutationCost(this.s(), m) ? '' : 'short'}">${genes(mutationCost(this.s(), m))}</span>`, 'html')}></span>
            <button data-act="mut:${m.id}" ${this.bind(() => this.s().genes >= mutationCost(this.s(), m), 'enabled')}>Buy</button></div>`}
        </li>`;
      }).join('')}</ul>`;
  }

  /** The combined effect of every level of a mutation. */
  private mutationTotal(m: MutationDef, l: number) {
    const e = m.effect;
    switch (e.kind) {
      case 'groupOutput': case 'unitOutput': case 'shield': return `+${fmt(e.add * l * 100)}%`;
      case 'resistLater': return `${pct(e.add * l)} later`;
      case 'upkeep': return `${pct(e.sub * l)} lower`;
      case 'threat': return `${pct(e.sub * l)} slower`;
      case 'headStart': return Object.entries(e.amounts).map(([k, v]) => `+${fmt(v * l)} ${nameOf(k, v * l).toLowerCase()}`).join(', ');
      case 'costGrowth': return `-${fmt(e.sub * l * 100)}%`;
      case 'genes': return `+${fmt(e.add * l * 100)}%`;
      case 'offline': return `${offlineCapHours(this.s())} hours`;
      case 'automation': return '';
    }
  }

  /** A green On / red Off button. */
  private toggle(on: boolean, act: string) {
    return `<button class="toggle ${on ? 'on' : 'off'}" data-act="${act}">${on ? 'On' : 'Off'}</button>`;
  }

  private automationView() {
    const s = this.s();
    const shown = (ids: string[]) => ids.filter((id) => s.revealed.includes(id)).map((id) => unitById.get(id)!);
    const toggles = (units: UnitDef[], act: string, isOn: (id: string) => boolean) => `<table class="stats">${units.map((u) => {
      const on = isOn(u.id);
      return `<tr><th>${esc(u.plural)}</th><td>${this.toggle(on, `${act}:${u.id}`)}</td></tr>`;
    }).join('')}</table>`;
    return `
      <h2>Automation</h2>
      <p class="desc">Let the colony tend itself.</p>
      <h3>Auto-buy growths</h3>
      ${toggles(shown(AUTO_BUYABLE), 'autoBuy', (id) => autoBuyOn(s, id))}
      <h3>Auto-buy upgrades</h3>
      ${toggles(shown(UPGRADEABLE), 'autoUp', (id) => autoUpgradeOn(s, id))}`;
  }

  /** The combined effect of every level bought so far. */
  private upgradeTotal(up: UpgradeDef, l: number) {
    const e = up.effect;
    switch (e.kind) {
      case 'produce': case 'groupProduce': case 'defense': case 'cost': return `${fmt(e.mult ** l, 2)}x`;
      case 'sporeBonus': return `+${fmt(e.add * l * 100)}%`;
      case 'threat': return `${pct(1 - e.mult ** l)} slower`;
    }
  }

  /** The amount on buy button `i` (0, 1, 2) for this growth right now. */
  private buyAmount(u: UnitDef, i: number) {
    const max = maxPurchases(this.s(), u);
    const scale = max < BUY_STEP_UP_AT ? 1 : 10 ** (Math.floor(Math.log10(max / BUY_STEP_UP_AT)) + 1);
    return 10 ** i * scale;
  }

  /** What share of your nutrient income this one growth eats. */
  private upkeepText(u: UnitDef) {
    const s = this.s();
    const eat = amount(s, u.id) * (u.upkeep ?? 0), make = production(s).nutrients ?? 0;
    if (eat <= 0) return 'none yet';
    if (make <= 0) return 'more than you make';
    const share = eat / make;
    return `${share < 0.01 ? 'under 1%' : pct(share)} of your nutrient income`;
  }

  private costHtml(cost: Record<string, number>) {
    const s = this.s();
    return Object.entries(cost)
      .map(([k, v]) => `<span class="${amount(s, k) + 1e-9 >= v ? '' : 'short'}">${fmt(v, 2)} ${esc(nameOf(k, v).toLowerCase())}</span>`)
      .join(', ');
  }

  private forestView() {
    const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
    return `
      <h2>Threat</h2>
      <p class="desc">The forest has noticed you. It won't stop noticing you.</p>
      <table class="stats">
        ${row('Threat', `${this.t(() => `${Math.floor(this.s().threat * 100)}%`)} <span class="muted">· ${this.t(() => this.threatRateText())}</span>`)}
        ${row('Next purge', `destroys ${this.t(() => pct(purgeLoss(this.s())))} of every growth <span class="muted">· sclerotia lose half that, sporangia nothing</span>`)}
        ${row('Shield', this.shieldText())}
        ${row('Ground taken', `${this.t(() => fmt(this.s().groundClaimed))} <span class="muted">· the more you've taken, the more shield you need</span>`)}
        ${row('Purges so far', this.t(() => this.s().purges))}
      </table>
      <p class="muted">How threat works is under <button class="linkish" data-act="helpAt:threat">Help</button>.</p>`;
  }

  /** Shield strength, put in the same terms as the purge itself. */
  private shieldText() {
    return `${this.t(() => fmt(effectiveDefense(this.s())))} <span class="muted">· cuts purges from ${pct(THREAT.purgeLoss)} to ${this.t(() => pct(purgeLoss(this.s())))}</span>`;
  }

  private threatRateText() {
    const s = this.s();
    const r = threatPerSecond(s);
    if (r < 0) return `draining while dormant, clear in ${fmtTime(s.threat / -r)}`;
    if (r === 0) return 'not rising until you clear ground';
    return `rising ${fmt(r * 6000, 2)}% a minute, full in ${fmtTime((1 - s.threat) / r)}`;
  }

  private helpView() {
    const help = HELP.filter((h) => h.id !== 'resistance' || RESISTANCE.on);
    const tabs = [...help.map((h) => ({ id: h.id, title: h.title })), { id: 'stats', title: 'Stats' }];
    const section = help.find((h) => h.id === this.helpTab) ?? help[0];
    const point = (p: HelpPoint) => (typeof p === 'string' ? esc(p) : `<strong>${esc(p[0])}</strong> ${esc(p[1])}`);
    const current = this.helpTab === 'stats' ? 'stats' : section.id;
    return `
      <h2>Help</h2>
      <div class="help">
        <ul class="help-tabs">${tabs.map((h) => `
          <li><button class="navitem ${h.id === current ? 'active' : ''}" data-act="help:${h.id}">${esc(h.title)}</button></li>`).join('')}
        </ul>
        <section>${current === 'stats' ? this.statsSection() : `
          <h3>${esc(section.title)}</h3>
          <p class="summary">${esc(section.summary)}</p>
          <ul class="bullets">${section.points.map((p) => `<li>${point(p)}</li>`).join('')}</ul>`}
        </section>
      </div>`;
  }

  private statsSection() {
    const s = this.s();
    const row = (k: string, v: string) => `<tr><th>${k}</th><td>${v}</td></tr>`;
    const genes = s.revealed.includes('sporulate') || s.sporulations > 0;
    const threat = s.revealed.includes('sclerotium') || s.lifetime.purges > 0;
    return `
      <h3>Stats</h3>
      <table class="stats">
        ${row('Time played', this.t(() => fmtTime(this.s().time)))}
        ${row('Nutrients made', this.t(() => fmt(this.s().lifetime.nutrients)))}
        ${threat ? row('Purges', this.t(() => fmt(this.s().lifetime.purges))) : ''}
        ${genes ? row('Sporulations', this.t(() => fmt(this.s().sporulations))) : ''}
        ${genes ? row(`${PRESTIGE.currency} earned`, this.t(() => fmt(this.s().lifetime.genes))) : ''}
        ${genes ? row('Best sporulation', this.t(() => (this.s().lifetime.bestGenes ? `+${fmt(this.s().lifetime.bestGenes)} ${PRESTIGE.currency.toLowerCase()}` : 'none yet'))) : ''}
      </table>`;
  }

  private optionsView() {
    return `
      <h2>Options</h2>
      <p>The game saves itself in this browser every 15 seconds. Export a copy to back it up or to move it to another browser.</p>
      <div class="buy">
        <button data-act="save">Save now</button>
        <button data-act="export">Export save</button>
        <button data-act="import">Import save</button>
      </div>
      <textarea id="savebox" rows="5" spellcheck="false" placeholder="Exported saves appear here. To import, paste a save here and press Import save.">${esc(this.saveText)}</textarea>
      <p class="muted">Played for ${this.t(() => fmtTime(this.s().time))}.</p>
      <h3>Settings</h3>
      <table class="stats">
        <tr><th>Purge warning</th><td>${this.toggle(this.s().settings.purgeWarning, 'setting:purgeWarning')}</td></tr>
        <tr><th>Purge summary</th><td>${this.toggle(this.s().settings.purgeSummary, 'setting:purgeSummary')}</td></tr>
      </table>
      <h3>Start over</h3>
      <button class="danger" data-act="reset">Wipe save</button>`;
  }

  // ---------- input ----------

  private onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const [act, a, b] = el.dataset.act!.split(':');
    const s = this.s();
    switch (act) {
      case 'view':
        if (TOGGLES.includes(a) && this.view === a) this.view = this.backView;
        else {
          if (TOGGLES.includes(a) && !TOGGLES.includes(this.view)) this.backView = this.view;
          this.view = a;
        }
        break;
      case 'help': this.helpTab = a; break;
      case 'helpAt':
        if (!TOGGLES.includes(this.view)) this.backView = this.view;
        this.view = 'help';
        this.helpTab = a;
        break;
      case 'buy': buyUnit(s, a, Number(b)); break;
      case 'buyStep': { const u = unitById.get(a); if (u) buyUnit(s, a, this.buyAmount(u, Number(b))); break; }
      case 'max': buyUnit(s, a, Infinity); break;
      case 'up': buyUpgrade(s, a); break;
      case 'dormant': setDormant(s, !s.dormant); break;
      case 'mut': buyMutation(s, a); break;
      case 'autoUp': setAutoUpgrade(s, a, !autoUpgradeOn(s, a)); break;
      case 'autoBuy': setAutoBuy(s, a, !autoBuyOn(s, a)); break;
      case 'setting': if (a === 'purgeWarning' || a === 'purgeSummary') s.settings[a] = !s.settings[a]; break;
      case 'sporulate': {
        const gain = genesForRun(s);
        const word = gain === 1 ? PRESTIGE.one : PRESTIGE.currency;
        if (gain >= 1 && confirm(`Sporulate for +${fmt(gain)} ${word.toLowerCase()}? Everything except ${PRESTIGE.currency.toLowerCase()} and mutations resets.`)) sporulate(s);
        break;
      }
      case 'save': this.hooks.save(); break;
      case 'export': {
        const box = this.root.querySelector<HTMLTextAreaElement>('#savebox');
        this.saveText = this.hooks.exportSave();
        if (box) { box.value = this.saveText; box.select(); }
        break;
      }
      case 'import': {
        const text = this.root.querySelector<HTMLTextAreaElement>('#savebox')?.value ?? this.saveText;
        if (!text.trim()) this.showMessage('Nothing to import', 'Paste a save into the box first, then press Import save.');
        else if (this.hooks.importSave(text)) {
          this.saveText = '';
          const box = this.root.querySelector<HTMLTextAreaElement>('#savebox');
          if (box) box.value = '';
          this.showMessage('Save imported', 'Your game is loaded.');
        } else this.showMessage('Import failed', 'That isn\'t a save from this game. Make sure you copied all of it.');
        break;
      }
      case 'reset':
        if (confirm('Wipe your save and start over? This can\'t be undone.')) this.hooks.reset();
        break;
    }
    this.update();
  }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
