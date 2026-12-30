import { useState } from 'react';
import { asksForLess, setMovement, turnedOn } from '../move';

/** At the bottom of the page, only on a computer that asks for less movement. Remote Desktop does that by itself, so the person can choose here. */
export function Movement() {
  const [on, setOn] = useState(turnedOn);
  if (!asksForLess()) return null;
  const change = () => { setMovement(!on); setOn(!on); };
  return <p className="movement">{on ? 'Movement is on.' : 'This computer asks websites for less movement.'} <button className="link" onClick={change}>{on ? 'Turn movement off' : 'Turn movement on'}</button></p>;
}
