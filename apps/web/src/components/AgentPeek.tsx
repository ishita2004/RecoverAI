import { useEffect, useState } from 'react';
import { Icon, type IconName } from './icons';

/** The six agents on the sign-in page. The examples are invented, like all data here. */
const PEEK: { name: string; icon: IconName; about: string; does: string; example: string }[] = [
  { name: 'Find', icon: 'detection', about: 'The clue in one line of a long report', does: 'Reads every paper and finds who else may be at fault.', example: '“The truck driver failed to stop and hit Vehicle 1 from behind.”' },
  { name: 'Check', icon: 'eligibility', about: 'Whether we have the right to recover', does: 'Reads the policy and checks that we may ask for the money.', example: 'Clause 9 lets us recover, and there is still time.' },
  { name: 'Prove', icon: 'liability', about: 'Who was at fault, with a source for every fact', does: 'Suggests how to split the fault. A person confirms it.', example: '100% on the other side, from the police report, page 2.' },
  { name: 'Value', icon: 'valuation', about: 'What the case is worth pursuing', does: 'Says if the case is worth it. Fixed rules calculate the money.', example: 'We can ask for ₹4,40,000 and expect to keep ₹3,15,000.' },
  { name: 'Ask', icon: 'negotiation', about: 'For the money, in a letter you approve', does: 'Writes the letter to the other side. It cannot send it alone.', example: '“We ask you to pay ₹4,40,000.”' },
  { name: 'Collect', icon: 'payment', about: 'Payments, and any balance still open', does: 'Matches each payment to its case and finds what is missing.', example: '₹4,40,000 asked, ₹4,00,000 paid. ₹40,000 is still open.' },
];

/** Moves through the agents by itself. Pointing at one, tapping it or moving to it with Tab stops that and opens its card. */
export function AgentPeek() {
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open || window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % PEEK.length), 2200);
    return () => clearInterval(t);
  }, [open]);
  const show = (i: number) => { setStep(i); setOpen(true); };
  const close = () => setOpen(false);
  return <div className={`peek ${open ? 'open' : ''}`} onMouseLeave={close} onBlur={close}>
    <ol className="steps">{PEEK.map((a, i) => <li key={a.name} className={i === step ? 'on' : ''} onMouseEnter={() => show(i)}>
      <button type="button" aria-describedby={`peek-${i}`} onFocus={() => show(i)} onClick={() => show(i)}>{a.name}</button><span aria-hidden="true">{a.about}</span></li>)}</ol>
    <div className="peek-shell"><div className="peek-card">{PEEK.map((a, i) => <div key={a.name} id={`peek-${i}`} className={i === step ? 'on' : ''} aria-hidden={!open || i !== step}>
      <span className="chip"><Icon name={a.icon} /></span><b>{a.does}</b><p><i>Example</i>{a.example}</p></div>)}</div></div></div>;
}
