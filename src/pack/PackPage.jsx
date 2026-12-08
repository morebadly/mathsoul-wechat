import { useRef } from 'react';
import { ArrowRight, Layers3, UserRoundPlus } from 'lucide-react';
import { drawPack, PACK_SIZE } from './draw.js';
import stageDocument from './stage.html?raw';
import { useLanguage } from '../i18n.jsx';

function recalled(key) {
  try {
    const ids = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(ids) ? ids.filter(Number.isSafeInteger) : [];
  } catch { return []; }
}

export function PackPage({ state, refresh, show, go }) {
  const locale = useLanguage();
  const { t } = locale;
  const scope = 'mcm:pack:club:' + (state.viewer?.id ?? 'guest');
  const seen = useRef(null);
  const activeFrame = useRef(null);
  const hand = useRef([]);
  const canBrowse = !!state.viewer?.profile;
  const count = canBrowse ? state.people.length : 0;
  const waiting = canBrowse && count < PACK_SIZE;
  const pool = canBrowse ? t('报名卡池  /  {count} 位同学', { count }) : t('报名卡池');
  const enrollLabel = t(state.viewer?.profile?.visible ? '编辑个人资料' : '报名加入卡池');

  function enroll() {
    go(state.viewer ? 'prefs' : 'register');
  }

  // The stage lives in its own document so its viewport, sounds and physics
  // share a lifetime. Only display fields cross into that document.
  function bindStage(frame) {
    activeFrame.current = frame;
    if (!frame) return;
    if (frame.stageLanguage !== locale) {
      frame.stageLanguage = locale;
      frame.refreshStageLanguage?.();
    }
    const caption = frame.contentDocument?.getElementById('poolCaption');
    if (caption) caption.textContent = pool;
    const label = frame.contentDocument?.getElementById('enrollLabel');
    if (label) label.textContent = enrollLabel;
    frame.enroll = enroll;
    frame.drawTeammates = async () => {
      if (!canBrowse) {
        enroll();
        throw new Error('完成组队报名后即可抽卡。');
      }
      const fresh = await refresh();
      if (activeFrame.current !== frame || fresh.viewer?.id !== state.viewer?.id || !fresh.viewer?.profile) {
        throw new Error('卡池已更新，请重新开包。');
      }
      const pack = drawPack(fresh.people, seen.current ?? recalled(scope));
      if (!pack) throw new Error('卡池还未集齐三位队友。');
      const candidates = new Map(fresh.people.map(person => [person.id, person]));
      seen.current = pack.seen;
      try { sessionStorage.setItem(scope, JSON.stringify(pack.seen)); } catch {}
      hand.current = pack.hand;
      return pack.hand.map(id => {
        const { name, role, grade, major, track } = candidates.get(id);
        return { id, name, role, grade, major, track };
      });
    };
    frame.openTeammate = (id, skin) => {
      if (!hand.current.includes(id) || !state.people.some(person => person.id === id)) {
        return false;
      }
      show({ kind: 'person', id, skin });
      return true;
    };
  }

  if (waiting) return <section className="pool-waiting" aria-labelledby="pack-title">
    <header className="waiting-heading"><div><h1 id="pack-title">{t("队友卡包")}</h1><p>{pool}</p></div>
      <button type="button" className="enroll-link" onClick={enroll}><UserRoundPlus size={16}/>{enrollLabel}</button>
    </header>
    <div className="pack-empty">
      <Layers3 size={40}/><h2>{count ? t('还差 {count} 位就能开包', { count: PACK_SIZE - count }) : t("卡池正在等第一位队友")}</h2>
      <p>{count ? t("你可以先到名册查看已报名的队友。") : t("公开报名名片后，其他同学就能抽到你。")}</p>
      <button type="button" className="open-action" onClick={count ? () => go('directory') : enroll}>{count ? t("查看队友名册") : t("填写报名卡")} <ArrowRight size={15}/></button>
    </div>
  </section>;
  return <iframe className="team-stage" title={t("队友卡包互动展台")} data-scope={scope}
    data-pool={pool} data-enroll-label={enrollLabel} ref={bindStage} srcDoc={stageDocument} />;
}
