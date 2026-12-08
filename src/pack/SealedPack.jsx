import { useRef, useState } from 'react';
import { makeSeam, PACK_SIZE } from './draw.js';
import { Sprite } from './TeammateCard.jsx';
import cardStyles from './cardStyles.json';
import './foil.css';
import { useLanguage } from '../i18n.jsx';

export function SealedPack({ opening, onOpen, onRip, serial }) {
  const { t } = useLanguage();
  const [edge] = useState(makeSeam);
  const [pull, setPull] = useState(0);
  const drag = useRef(null);
  const direction = useRef(1);
  const ignoreClick = useRef(false);
  const progress = opening ? 1 : pull;
  const points = edge.map(([x, y]) => x.toFixed(2) + '% ' + y.toFixed(2) + '%');
  const topClip = 'polygon(0 0,100% 0,' + [...points].reverse().join(',') + ')';
  const bottomClip = 'polygon(' + points.join(',') + ',100% 100%,0 100%)';
  const front = (direction.current > 0 ? progress : 1 - progress) * 100;
  const joined = direction.current > 0 ? 'inset(0 0 0 ' + front + '%)' : 'inset(0 ' + (100 - front) + '% 0 0)';
  const loose = direction.current > 0 ? 'inset(0 ' + (100 - front) + '% 0 0)' : 'inset(0 0 0 ' + front + '%)';
  const strip = <span className="pack-image" style={{clipPath:topClip}}><span className="pack-tear-guide">TEAR HERE →</span></span>;
  function move(event) {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    const delta = (event.clientX - start.x) * start.direction;
    const amount = Math.max(0, Math.min(1, delta / (start.width * .68)));
    start.moved ||= Math.abs(event.clientX - start.x) > 7;
    start.amount = amount;
    setPull(amount);
    if (amount > 0.07) onRip(amount);
    if (amount === 1) { drag.current = null; ignoreClick.current = true; onOpen(); }
  }
  function end(event, cancel = false) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    ignoreClick.current = cancel || start.moved;
    setPull(0);
    if (!cancel && start.amount >= .7) onOpen();
  }
  return <button type="button" className={'sealed-pack' + (opening ? ' is-opening' : '')} aria-label={t("撕开队友卡包")} aria-disabled={opening}
    style={{ '--pull': progress, '--sign': direction.current, '--front': front + '%' }}
    onPointerDown={(event) => {
      if (opening || !event.isPrimary || event.button !== 0) return;
      ignoreClick.current = false;
      const rect = event.currentTarget.getBoundingClientRect();
      direction.current = event.clientX < rect.left + rect.width / 2 ? 1 : -1;
      drag.current = { id:event.pointerId, x:event.clientX, direction:direction.current, width:rect.width, moved:false, amount:0 };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={move} onPointerUp={end} onPointerCancel={(e) => end(e,true)} onLostPointerCapture={(e) => end(e,true)}
    onClick={(event) => { if (!opening && (!event.detail || !ignoreClick.current)) onOpen(); ignoreClick.current = false; }}>
    <span className="pack-shadow" /><span className="pack-motion"><span className="pack-light" />
      <span className="pack-image pack-lower" style={{clipPath: bottomClip}} aria-hidden="true">
        <span className="pack-brand">MATE<span>PACK</span></span>
        <span className="pack-emblem"><Sprite character={cardStyles[(serial + 8) % cardStyles.length].character}/></span>
        <span className="pack-print"><b>{t("队友补给包")}</b><small>{PACK_SIZE} CARDS</small></span>
      </span>
      <span className="pack-attached" style={{clipPath:joined}} aria-hidden="true">{strip}</span>
      <span className="pack-strip" style={{clipPath:loose}} aria-hidden="true">{strip}</span>
    </span>
  </button>;
}
