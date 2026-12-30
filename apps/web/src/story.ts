/** The texts of the landing pages. Both pages say the same. */
import type { IconName } from './components/icons';

/** What each agent really does, from the notes at the top of packages/agents/<name>/agent.py. No example claim here. */
export const STOPS: { name: string; icon: IconName; asks: string; does: string; reads: string; gives: string; then: string; never: string }[] = [
  { name: 'Find', icon: 'detection', asks: 'Did somebody else cause it?',
    does: 'Reads every paper in the claim and looks for a sign that another person or company caused the damage. That sign can be one line in a long report.',
    reads: 'Police report, claim notes, photos and statements', gives: 'Yes or no, the name of the other side, and the line that shows it', then: 'If yes, the claim goes to Check. If no, it stops here, with the reason.', never: 'Make up a fact. Every quote is checked.' },
  { name: 'Check', icon: 'eligibility', asks: 'Are we allowed to ask?',
    does: 'Looks in the policy for the clause that lets us ask for the money. It also looks for anything that takes this right away.',
    reads: 'The policy and the other papers', gives: 'Yes, no or not clear, with the clause', then: 'If yes, the claim goes to Prove. If no, it stops. If it is not clear, a legal person decides.', never: 'Work out the time limit. A fixed rule does that.' },
  { name: 'Prove', icon: 'liability', asks: 'Whose fault was it?',
    does: 'Compares all the papers and suggests how much of the fault is on the other side, from 0 to 100%. It also shows where the papers disagree.',
    reads: 'Police report, photos, and what the drivers and witnesses say', gives: 'A fault split, with a source for every fact, and the proof that is still missing', then: 'A specialist confirms the split or changes it.', never: 'Hide a disagreement. If two papers tell different stories, it must show both.' },
  { name: 'Value', icon: 'valuation', asks: 'Is it worth the work?',
    does: 'Explains what the case is worth and what could go wrong. Then it says if we should go on or stop.',
    reads: 'The confirmed fault split, the amounts from the fixed rules, and the papers', gives: 'What we can ask for, what we expect to keep, and the risks', then: 'If it is worth it, the claim goes to Ask. To stop, a specialist must agree.', never: 'Calculate or change an amount. Fixed rules do that.' },
  { name: 'Ask', icon: 'negotiation', asks: 'What do we write?',
    does: 'Writes the letter that asks the other side for the money. When they answer, it lists the points they dispute and writes a reply.',
    reads: 'The confirmed facts, the amount, and the answers of the other side', gives: 'A letter that is ready to check, with a source for every fact', then: 'A person approves the letter. Only then can it go out.', never: 'Send a letter, accept an offer or give anything up.' },
  { name: 'Collect', icon: 'payment', asks: 'Did the money arrive?',
    does: 'Compares each bank payment with the amount we asked for, and finds the claim it belongs to. This agent uses no AI, only plain comparison.',
    reads: 'The bank payment and the letters we sent', gives: 'Full, partial or no match, and the amount that is still open', then: 'A full payment closes the claim. Everything else goes to a finance person.', never: 'Guess, when a payment could belong to two claims.' },
];

/** The problem, word by word, because the words light up one after the other. */
export const PROBLEM = 'An insurer pays its customer after an accident. But sometimes somebody else caused it. Then the other side should pay that money back. Asking for it is called subrogation. It is slow work. The clue is hidden in long papers, and the time runs out. So nobody asks, and the money is lost.'.split(' ');
