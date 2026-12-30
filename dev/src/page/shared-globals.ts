// The build puts shared.ts in front of each page script, so its names are
// globals there. This tells the type checker; nothing here reaches a page.
import type * as shared from './shared.ts';

declare global {
  const $: typeof shared.$;
  const esc: typeof shared.esc;
  const icon: typeof shared.icon;
  const money: typeof shared.money;
  const kmi: typeof shared.kmi;
  const fmtDate: typeof shared.fmtDate;
  const NEWER: typeof shared.NEWER;
  const GREAT: typeof shared.GREAT;
  const GOOD: typeof shared.GOOD;
  const TIERS: typeof shared.TIERS;
  const isNewer: typeof shared.isNewer;
  const byDeal: typeof shared.byDeal;
  const tierOf: typeof shared.tierOf;
  const meter: typeof shared.meter;
  const whyHtml: typeof shared.whyHtml;
  const renderCompareBar: typeof shared.renderCompareBar;
  const priceMilesDiffs: typeof shared.priceMilesDiffs;
  const toast: typeof shared.toast;
  const syncThemeButton: typeof shared.syncThemeButton;
}
