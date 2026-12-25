import type { Valuation, ValuationLine } from '../api/types';
import { inr, words } from '../format';
import { Bars, TableView, type Bar } from './charts';

const LINES: Record<ValuationLine['key'], [label: string, meaning: string]> = {
  paid: ['We paid the customer', 'What we paid for the loss.'],
  deductible: ["Customer's own share (deductible)", 'The customer paid this part. We ask for it back too.'],
  salvage: ['Salvage value', 'What the damaged item is still worth.'],
  loss: ['Total loss', 'The full loss, before the fault is split.'],
  our_share: ['Our share of the fault', 'The other side does not have to pay this part.'],
  recovered: ['Already recovered', 'This money has already come in.'],
  given_up: ['Given up in the settlement', 'The part we agreed not to ask for.'],
  recoverable: ['We can ask for', 'The amount we can ask the other side to pay.'],
  chance: ['Chance it does not succeed', 'Taken off because the other side may not pay.'],
  remaining_cost: ['Cost still to spend', 'What it will still cost to get the money.'],
  expected_net: ['We expect to keep', 'What should be left after the risk and the cost.'],
};
const RESULTS = ['recoverable', 'expected_net'];

/** A waterfall chart. Every bar is placed from the amounts the API sends. Nothing is added up here. */
export function MoneyPicture({ valuation, stopped }: { valuation: Valuation; stopped?: boolean }) {
  const { lines, fault_pct, probability_pct } = valuation;
  const notes: Partial<Record<ValuationLine['key'], string>> = {
    our_share: fault_pct === null ? undefined : `Other side's fault: ${fault_pct}%`,
    chance: probability_pct === null ? undefined : `Chance of success: ${probability_pct}%`,
  };
  /** The paid amount is where the picture starts, so it is a total even if the API calls it a change. */
  const isTotal = (l: ValuationLine) => l.kind === 'total' || l.key === 'paid';
  const amount = (l: ValuationLine) => (!isTotal(l) && l.amount_minor > 0 ? '+' : '') + inr(l.amount_minor);
  const bars = lines.map((l, i): Bar => {
    const [label, tip] = LINES[l.key] ?? [words(l.key), ''];
    const main = RESULTS.includes(l.key);
    return {
      key: l.key, label, tip, main, note: notes[l.key], value: amount(l), from: l.from_minor, to: l.to_minor,
      tone: main ? (l.amount_minor < 0 ? 'loss' : 'result') : isTotal(l) ? 'base' : l.amount_minor > 0 ? 'added' : 'taken',
      joined: i > 0 && lines[i - 1].to_minor === (isTotal(l) ? l.to_minor : l.from_minor),
    };
  });
  const unfinished = !lines.some((l) => l.key === 'recoverable');
  const net = lines.find((l) => l.key === 'expected_net');

  return <section className="panel ch-money">
    <div className="ch-head"><div><h2>From what we paid to what we expect to keep</h2><p className="muted small">These amounts come from the fixed rules, not from the AI.</p></div>
      <ul className="ch-legend"><li className="ch-base">Total</li><li className="ch-added">Added</li><li className="ch-taken">Taken away</li>{!unfinished && <li className="ch-result">Result</li>}</ul></div>
    {bars.length === 0 ? <p className="muted">There are no amounts for this case yet.</p> : <div className={unfinished ? 'ch-early' : undefined}>
      <Bars bars={bars} label="How the amount changes, step by step" />
      {unfinished && <p className="ch-next">{stopped ? <><b>This case was stopped</b>It stopped before these amounts were calculated, so there is nothing to ask for.</> : fault_pct === null ? <><b>Next: the fault split</b>The rest of this picture appears once the fault split is approved. Then you will see what we can ask for and what we expect to keep.</> : <><b>Not calculated yet</b>The fault split is {fault_pct}%, but the rules have not calculated the rest yet.</>}</p>}</div>}
    {net && net.amount_minor < 0 && <p className="error">Going on would cost more than we expect to get back.</p>}
    {bars.length > 0 && <TableView head={['Line', 'What it means', '#Amount']} rows={bars.map((b) => [b.note ? `${b.label}. ${b.note}` : b.label, b.tip, b.value])} />}
  </section>;
}
