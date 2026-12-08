// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { amount, newGame, notify, purge } from '../src/engine.ts';
import { GameUI } from '../src/ui.ts';

const hooks = { save() {}, exportSave: () => '', importSave: () => true, reset() {} };

describe('ui', () => {
  it('shows resources and buys a hypha on click', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    document.body.append(root);
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    expect(root.textContent).toContain('Nutrients');
    expect(root.querySelector('h2')!.textContent).toContain('Hyphae');
    root.querySelector<HTMLButtonElement>('[data-act="buyStep:hypha:0"]')!.click();
    expect(amount(s, 'hypha')).toBe(1);
    expect(root.querySelector('.owned')!.textContent).toBe('1');
  });

  it('greys out what you cannot afford and switches views', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    expect(root.querySelector<HTMLButtonElement>('[data-act="buyStep:hypha:2"]')!.disabled).toBe(true);
    root.querySelector<HTMLButtonElement>('[data-act="view:sporangium"]')!.click();
    expect(root.querySelector('h2')!.textContent).toContain('Sporangia');
  });

  it("doesn't show purge warnings late, after their purge has hit", () => {
    document.querySelectorAll('.toasts').forEach((t) => t.remove());
    const s = newGame(0);
    const ui = new GameUI(document.createElement('div'), () => s, hooks);
    ui.update();
    notify(s, 'bad', 'Purge in 30s', '', s.time + 30); // queued while the tab was hidden...
    notify(s, 'bad', 'Purge in 30s', '', s.time + 100);
    s.time += 60; // ...and the first purge has already happened
    ui.update();
    expect(document.querySelectorAll('.toast').length).toBe(1);
    document.querySelectorAll('.toasts').forEach((t) => t.remove());
  });

  it('pops up a notice when a purge hits, and has no log or per-page purge warning', () => {
    const s = newGame(0);
    s.amounts.hypha = 50;
    s.revealed.push('sclerotium');
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    expect(root.textContent).not.toContain('Purges destroy');
    expect(root.querySelector('.log')).toBeNull();
    purge(s);
    ui.update();
    const toast = document.querySelector('.toasts .toast.bad')!;
    expect(toast.textContent).toContain('Lost 20 hyphae');
  });

  it('has a help page', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    root.querySelector<HTMLButtonElement>('[data-act="view:help"]')!.click();
    expect(root.querySelector('h2')!.textContent).toBe('Help');
    expect(root.querySelector('.help h3')!.textContent).toBe('Basics');
    root.querySelector<HTMLButtonElement>('[data-act="help:defense"]')!.click();
    expect(root.querySelector('.help h3')!.textContent).toBe('Defense');
    expect(root.querySelector('.help .bullets')!.textContent).toContain('Sclerotia');
  });

  it('sporulates from its page and shows genes', () => {
    const s = newGame(0);
    s.runNutrients = 1e12;
    s.amounts.hypha = 1;
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    expect(s.revealed).not.toContain('sporulate');
    // The next tick notices the run is worth a gene.
    s.revealed.push('sporulate');
    ui.update();
    expect(root.textContent).toContain('Genes');
    root.querySelector<HTMLButtonElement>('[data-act="view:sporulate"]')!.click();
    expect(root.querySelector('h2')!.textContent).toBe('Sporulate');
    globalThis.confirm = () => true;
    root.querySelector<HTMLButtonElement>('[data-act="sporulate"]')!.click();
    expect(s.genes).toBe(28); // 14 before the 2x
    expect(s.sporulations).toBe(1);
    root.querySelector<HTMLButtonElement>('[data-act="mut:vigorous"]')!.click();
    expect(s.mutations.vigorous).toBe(1);
    expect(root.textContent).toContain('total +50%');
  });

  it('steps the buy buttons up 10x once you can afford 5k', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    const labels = () => [...root.querySelectorAll<HTMLButtonElement>('[data-act^="buyStep:hypha"]')].map((b) => b.textContent);
    ui.update();
    expect(labels()).toEqual(['+1', '+10', '+100']);
    s.amounts.nutrients = 15 * 6000;
    s.amounts.spores = 6000;
    ui.update();
    expect(labels()).toEqual(['+10', '+100', '+1K']);
    root.querySelector<HTMLButtonElement>('[data-act="buyStep:hypha:2"]')!.click();
    expect(amount(s, 'hypha')).toBe(1000);
    s.amounts.nutrients = 15 * 60_000;
    s.amounts.spores = 60_000;
    ui.update();
    expect(labels()).toEqual(['+100', '+1K', '+10K']);
  });

  it('clicking Help again goes back to the page you were on', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.setView('sporangium');
    const help = () => root.querySelector<HTMLButtonElement>('[data-act="view:help"]')!;
    help().click();
    expect(root.querySelector('h2')!.textContent).toContain('Help');
    help().click();
    expect(root.querySelector('h2')!.textContent).toContain('Sporangia');
  });

  it('shows the Automation page under Lineage once Instinct is owned, with toggles on by default', () => {
    const s = newGame(0);
    s.revealed.push('sporulate');
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.update();
    expect(root.querySelector('[data-act="view:automation"]')).toBeNull();
    s.mutations.instinct = 1;
    ui.update();
    root.querySelector<HTMLButtonElement>('[data-act="view:automation"]')!.click();
    const toggle = () => root.querySelector<HTMLButtonElement>('[data-act="autoUp:hypha"]')!;
    expect(toggle().textContent).toBe('On');
    toggle().click();
    expect(toggle().textContent).toBe('Off');
    expect(s.autoUpgradeOff).toEqual(['hypha']);
  });

  it('has a Stats tab in Help with your all-time totals', () => {
    const s = newGame(0);
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.setView('help');
    root.querySelector<HTMLButtonElement>('[data-act="help:stats"]')!.click();
    expect(root.textContent).toContain('Time played');
    expect(root.textContent).not.toContain('This run');
  });

  it('the Help link on the Threat page opens the threat section', () => {
    const s = newGame(0);
    s.revealed.push('sclerotium');
    const root = document.createElement('div');
    const ui = new GameUI(root, () => s, hooks);
    ui.setView('forest');
    root.querySelector<HTMLButtonElement>('[data-act="helpAt:threat"]')!.click();
    expect(root.querySelector('.help section h3')!.textContent).toBe('Threat and purges');
    root.querySelector<HTMLButtonElement>('[data-act="view:help"]')!.click();
    expect(root.querySelector('h2')!.textContent).toBe('Threat');
  });
});
