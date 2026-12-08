import { useRef, useState } from 'react';
import cardStyles from './cardStyles.json';
import './faces.css';
import { useLanguage } from '../i18n.jsx';

export function Sprite({ character }) {
  const { image, eyeLeft, eyeRight, mouth } = character;
  const position = (part, width) => ({ left: part.x + '%', top: part.y + '%', width: width + '%' });
  return <span className="mate-sprite" aria-hidden="true">
    <img draggable="false" src={image} alt="" />
    {character.rigged !== false && <>
      {[eyeLeft, eyeRight].map((eye, index) => <svg key={index} style={position(eye, eye.size)} viewBox="0 0 24 28">
        <ellipse cx="12" cy="14" rx="9.5" ry="11.5" fill="#1b1417" /><circle cx="8.5" cy="9.5" r="3.3" fill="white" />
        <circle cx="15.5" cy="18.2" r="1.4" fill="white" opacity=".85" /></svg>)}
      <svg style={position(mouth, mouth.width)} viewBox="0 0 28 14"><path d="M4 4.5 Q14 13 24 4.5" fill="none" stroke="#1b1417" strokeWidth="3.2" strokeLinecap="round" /></svg>
    </>}
  </span>;
}

export function CardFace({ person, skinId }) {
  const { t } = useLanguage();
  const spriteId = skinId === 'prismix' ? 'mascot' : skinId;
  const skin = cardStyles.find(card => card.character.image === '/pack/characters/' + spriteId + '.png') ?? cardStyles[(person.id * 5 + 4) % cardStyles.length];
  return <span className="card-face" style={{ '--card-frame-bg': skin.frameBg, '--card-plaque-bg': skin.plaqueBg,
    '--card-text-color': skin.textColor, '--card-window-bg': skin.windowBg, '--edge': skin.edgeColor }}>
    <i className="card-inner-bevel" />
    <span className="art-window"><Sprite character={skin.character} /><i className="mate-holo" /></span>
    <span className="card-plaque"><span className="card-head-row"><b className="card-title">{person.name}</b><span className="card-tag">{t(person.role)}</span></span>
      <span className="card-trait">{[person.grade, person.major].filter(Boolean).join(' · ')}</span>
      <span className="card-foot-row"><span className="card-serial">NO. {String(person.id).padStart(3,'0')}</span><span>{t(person.track)}</span></span>
    </span>
  </span>;
}

export function TeammateCard({ person, index, count, onOpen }) {
  const { t } = useLanguage();
  const button = useRef(null);
  const [faceUp, setFaceUp] = useState(false);
  function select() {
    if (faceUp) onOpen(person.id);
    else setFaceUp(true);
  }
  function tilt(event) {
    if (event.pointerType === 'touch') return;
    const box = button.current.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    button.current.style.setProperty('--rx', (0.5 - y) * 15 + 'deg');
    button.current.style.setProperty('--ry', (x - 0.5) * 20 + 'deg');
    button.current.style.setProperty('--shine', x * 100 + '%');
  }
  function reset() {
    for (const name of ['--rx', '--ry', '--shine']) button.current.style.removeProperty(name);
  }
  return <div className="deal-slot" style={{ '--slot': index, '--offset': index - (count - 1) / 2 }}>
    <button type="button" ref={button} className="mate-card"
      aria-label={faceUp ? t('查看{name}的队友名片', { name: person.name }) : t('翻开第 {index} 张队友卡', { index: index + 1 })}
      onPointerMove={tilt} onPointerLeave={reset} onClick={select}
      onKeyDown={event => { if (event.repeat && ['Enter',' '].includes(event.key)) event.preventDefault(); }}>
      <span className={'mate-flip' + (faceUp ? ' face-up' : '')} aria-hidden="true">
        <span className="mate-back"><span>MATE PACK</span><b>✦</b><span>{t("点击翻开")}</span></span>
        {faceUp && <CardFace person={person} />}
      </span>
    </button>
  </div>;
}
