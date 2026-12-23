// « HoverHome » (phone app): the homes for sale in the Quartier des Cèdres,
// each with the model's previews (front, 3/4 view, cutaway, living room,
// garage, the two plans); buy one, « go there » (the GPS waypoint), and
// « my home »: its controls (door, TV, garage, doorbell), sell it back at 80 % (systems/HoverHome).
import React, { useState, useSyncExternalStore } from 'react';
import { BedDouble, BellRing, House, Lock, LockOpen, Navigation, Pause, Play, Power, Tv, Warehouse, Waves } from 'lucide-react';
import { homeShare } from '../../game/homeShare';
import { homeTvScreen } from '../../game/homeTvScreen';
import { tvRemote } from '../HomeTvRemote';
import { t } from '../../utils/i18n';
import { notify, tr } from '../../systems/GameRules';
import { HOME_PREVIEWS, buyHome, homeById, homeDoorstep, homesForSale, ownedHome, sellBackPrice, sellHome, type BuyRefusal } from '../../systems/HoverHome';
import { freeHome, homeRegister, reserveHome } from '../../systems/homeRegister';
import { getLink } from '../../systems/CloudAccounts';
import { ACCENTS } from '../../game/world/ModernHouse';
import type { ResHome } from '../../data/residentialLots';
import { fmtMoney } from '../../utils/units';
import { audioEngine } from '../../utils/audio';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, ConfirmSheet, Screen, Segmented } from './ui';

const money = (n: number) => fmtMoney(n, { cents: false });
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** The model's previews: one large, the others as a strip below. */
const Gallery: React.FC<{ testId?: string }> = ({ testId }) => {
  const { lang } = usePhoneCtx();
  const [i, setI] = useState(0);
  const cur = HOME_PREVIEWS[i];
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-black/40 aspect-[16/10]">
        <img src={cur.src} alt={t(`hh_prev_${cur.id}`, lang)} className={`w-full h-full ${cur.id.startsWith('plan') ? 'object-contain bg-white' : 'object-cover'}`} draggable={false} />
        <span className="absolute left-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">{t(`hh_prev_${cur.id}`, lang)}</span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto tz-phone-scroll pb-1">
        {HOME_PREVIEWS.map((p, k) => (
          <button key={p.id} onClick={() => setI(k)} aria-label={t(`hh_prev_${p.id}`, lang)} data-testid={`hh-prev-${p.id}`}
            className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 ${k === i ? 'border-amber-300' : 'border-transparent opacity-75'}`}>
            <img src={p.src} alt="" className="w-full h-full object-cover" draggable={false} />
          </button>
        ))}
      </div>
    </div>
  );
};

const Facts: React.FC<{ h: ResHome }> = ({ h }) => {
  const { lang } = usePhoneCtx();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/70">
      <span className="inline-flex items-center gap-1"><BedDouble className="w-3.5 h-3.5" />{t('hh_facts', lang, { area: h.area, land: h.land.toLocaleString(lang) })}</span>
      <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: hex(ACCENTS[h.accent]) }} />{t(`hh_accent_${h.accent}`, lang)}
      </span>
      {h.pool && <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 text-sky-100 px-2 py-0.5"><Waves className="w-3 h-3" />{t('hh_pool', lang)}</span>}
    </div>
  );
};

/** My home's controls: the front door's lock, the living room's TV, the garage, the last rings. */
const HomeControls: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang } = ctx;
  const sub = homeShare.subscribe;
  const locked = useSyncExternalStore(sub, () => homeShare.locked, () => true);
  const atHome = useSyncExternalStore(sub, () => homeShare.atHome, () => false);
  const garage = useSyncExternalStore(sub, () => homeShare.garageOpen, () => false);
  const bells = useSyncExternalStore(sub, () => homeShare.bells, () => homeShare.bells);
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  const shared = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.shared, () => null);
  const player = useSyncExternalStore(homeTvScreen.onPlayer, () => homeTvScreen.player, () => homeTvScreen.player);
  const playing = player.state === 1 || player.state === 3;
  const row = 'flex items-center gap-2 text-[13px] font-bold text-white';
  const sub2 = 'text-[11px] text-white/60';
  const lock = (on: boolean) => {
    homeShare.setLocked(on);
    audioEngine.playChime();
    ctx.setGs((p) => notify(p, tr(p, on ? 'n_home_locked_now' : 'n_home_unlocked_now'), 'info'));
  };
  const time = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
  return (
    <Card className="space-y-3" testId="hh-controls">
      <div className="text-[11px] uppercase tracking-wider text-white/45">{t('hh_ctl_title', lang)}</div>
      <div className="space-y-1.5">
        <div className={row}>{locked ? <Lock className="w-4 h-4 text-amber-300" /> : <LockOpen className="w-4 h-4 text-emerald-300" />}{t('hh_ctl_door', lang)}</div>
        <div className={sub2} data-testid="hh-door-state">{t(locked ? 'hh_ctl_locked' : 'hh_ctl_unlocked', lang)}</div>
        <Btn variant={locked ? 'primary' : 'ghost'} className="w-full" onClick={() => lock(!locked)} testId="hh-door">
          {locked ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />}{t(locked ? 'hh_ctl_unlock' : 'hh_ctl_lock', lang)}
        </Btn>
      </div>
      <div className="space-y-1.5 border-t border-white/10 pt-3">
        <div className={row}><Tv className="w-4 h-4 text-red-400" />{t('hh_ctl_tv', lang)}</div>
        <div className={`${sub2} truncate`} data-testid="hh-tv-state">
          {video ? (shared !== null ? t('hh_ctl_tv_shared', lang, { name: shared }) : video.title ?? 'YouTube') : atHome ? t('hh_ctl_tv_off', lang) : `${t('hh_ctl_tv_off', lang)} · ${t('hh_ctl_tv_away', lang)}`}
        </div>
        {video ? (
          <div className="grid grid-cols-2 gap-2">
            {shared === null && <Btn variant="ghost" onClick={tvRemote.toggle} testId="hh-tv-play">{playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}{t(playing ? 'hh_ctl_pause' : 'hh_ctl_play', lang)}</Btn>}
            <Btn variant="danger" className={shared !== null ? 'col-span-2' : ''} onClick={tvRemote.power} testId="hh-tv-off"><Power className="w-4 h-4" />{t('hh_ctl_off', lang)}</Btn>
            {shared === null && <Btn variant="ghost" className="col-span-2" onClick={() => ctx.open({ kind: 'tv' })} testId="hh-tv-choose"><Tv className="w-4 h-4" />{t('hh_ctl_tv_choose', lang)}</Btn>}
          </div>
        ) : (
          <Btn className="w-full" disabled={!atHome} onClick={() => ctx.open({ kind: 'tv' })} testId="hh-tv-choose"><Tv className="w-4 h-4" />{t('hh_ctl_tv_choose', lang)}</Btn>
        )}
      </div>
      <div className="space-y-1.5 border-t border-white/10 pt-3">
        <div className={row}><Warehouse className="w-4 h-4 text-cyan-300" />{t('hh_ctl_garage', lang)} · <span className="font-medium text-white/70" data-testid="hh-garage-state">{t(garage ? 'hh_ctl_garage_open' : 'hh_ctl_garage_shut', lang)}</span></div>
        {!atHome && <div className={sub2}>{t('hh_ctl_garage_away', lang)}</div>}
        <Btn variant="ghost" className="w-full" disabled={!atHome} onClick={() => { homeShare.orderGarage(!garage); audioEngine.playChime(); }} testId="hh-garage">
          <Warehouse className="w-4 h-4" />{t(garage ? 'hh_ctl_close' : 'hh_ctl_open', lang)}
        </Btn>
      </div>
      <div className="space-y-1.5 border-t border-white/10 pt-3">
        <div className={row}><BellRing className="w-4 h-4 text-amber-300" />{t('hh_ctl_bells', lang)}</div>
        {bells.length ? bells.map((b) => (
          <div key={b.at} className={sub2} data-testid="hh-bell">{t('hh_ctl_bell_at', lang, { name: b.name, time: time(b.at) })}</div>
        )) : <div className={sub2}>{t('hh_ctl_bells_none', lang)}</div>}
      </div>
    </Card>
  );
};

export const HoverHomeApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const mine = ownedHome(gs);
  const [tab, setTab] = useState<'sale' | 'mine'>(mine ? 'mine' : 'sale');
  const [pick, setPick] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const taken = useSyncExternalStore(homeRegister.subscribe, () => homeRegister.taken, () => homeRegister.taken);
  const [buying, setBuying] = useState(false);
  const list = homesForSale(gs, taken);
  const user = gs.currentUserAccount ?? null;
  const picked = homeById(pick);

  const go = (h: ResHome) => {
    const at = homeDoorstep(h);
    ctx.setGs((p) => notify({ ...p, pinnedWaypoint: { x: at.x, z: at.z, name: h.address } }, tr(p, 'hh_route_set', { address: h.address }), 'success'));
  };
  // (the server enters it for the player's account first: one owner per home)
  const buy = async (h: ResHome) => {
    if (buying) return;
    const r = buyHome(gs, h.id);
    if ('reason' in r) {
      const why: BuyRefusal = r.reason;
      setErr(t(`hh_err_${why}`, lang, { amount: money(h.price - gs.money) }));
      return;
    }
    setErr(null);
    setBuying(true);
    const got = await reserveHome(user, h.id);
    setBuying(false);
    if (got !== 'ok') {
      audioEngine.playBuzzer();
      setErr(t(`hh_err_${got}`, lang));
      return;
    }
    audioEngine.playPurchaseSuccess();
    ctx.setGs((p) => {
      const q = (p.currentUserAccount ?? null) === user ? buyHome(p, h.id) : null;
      // (no longer possible meanwhile: free for the others; asking twice does no harm)
      if (!q || 'reason' in q) {
        if (p.ownedHome !== h.id) freeHome(user, h.id);
        return p;
      }
      return notify(q.state, tr(p, 'hh_bought', { address: h.address }), 'success');
    });
    setErr(null);
    setPick(null);
    setTab('mine');
  };
  const sell = () => {
    ctx.setGs((p) => {
      const r = sellHome(p);
      return r ? notify(r.state, tr(p, 'hh_sold', { address: r.home.address, amount: money(r.amount) }), 'success') : p;
    });
    if (mine) freeHome(user, mine.id);
    audioEngine.playPurchaseSuccess();
    setSelling(false);
    setTab('sale');
  };

  return (
    <Screen title={<AppTitle id="home" size={26} />} onBack={pick !== null ? () => { setPick(null); setErr(null); } : ctx.back} backLabel={t(pick !== null ? 'hh_back' : 'phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="hoverhome-app">
        {pick === null && (
          <Segmented value={tab} onChange={(v) => { setTab(v); setErr(null); }} testId="hh-tabs"
            options={[{ id: 'sale', label: t('hh_tab_sale', lang) }, { id: 'mine', label: t('hh_tab_mine', lang) }]} />
        )}

        {/* a home for sale, in full */}
        {picked && (
          <div className="space-y-3" data-testid="hh-detail">
            <Gallery testId="hh-gallery" />
            <Card className="space-y-2">
              <div className="text-[15px] font-black text-white">{picked.address}</div>
              <Facts h={picked} />
              <div className="flex items-baseline justify-between">
                <span className="text-[20px] font-black text-amber-300" data-testid="hh-price">{money(picked.price)}</span>
                <span className="text-[11px] text-white/55">{t('hh_resale', lang, { amount: money(sellBackPrice(picked)) })}</span>
              </div>
              {err && <div className="rounded-xl px-3 py-2 text-[12px] font-semibold bg-rose-500/15 border border-rose-400/50 text-rose-100" role="status" data-testid="hh-err">{err}</div>}
              <div className="grid grid-cols-2 gap-2">
                <Btn variant="amber" onClick={() => buy(picked)} disabled={buying || taken.has(picked.id)} testId="hh-buy"><House className="w-4 h-4" />{t(buying ? 'hh_buying' : taken.has(picked.id) ? 'hh_taken' : 'hh_buy', lang)}</Btn>
                <Btn variant="ghost" onClick={() => go(picked)} testId="hh-go"><Navigation className="w-4 h-4" />{t('hh_go', lang)}</Btn>
              </div>
            </Card>
          </div>
        )}

        {/* the list */}
        {pick === null && tab === 'sale' && (
          <>
            <p className="text-[12px] text-white/65">{t('hh_intro', lang)}</p>
            <div className="text-[11px] uppercase tracking-wider text-white/45">{t('hh_count', lang, { n: list.length })}</div>
            {list.map((h) => (
              <Card key={h.id} onClick={() => { setPick(h.id); setErr(null); }} className="flex gap-3 items-center cursor-pointer" testId={`hh-home-${h.id}`}>
                <img src={HOME_PREVIEWS[0].src} alt="" className="w-20 h-14 rounded-lg object-cover shrink-0" draggable={false} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-white truncate">{h.address}</div>
                  <div className="text-[15px] font-black text-amber-300">{money(h.price)}</div>
                  <Facts h={h} />
                </div>
              </Card>
            ))}
          </>
        )}

        {/* my home */}
        {pick === null && tab === 'mine' && (mine ? (
          <div className="space-y-3" data-testid="hh-mine">
            <Gallery />
            <Card className="space-y-2">
              <div className="text-[15px] font-black text-white">{mine.address}</div>
              <Facts h={mine} />
              <div className="flex items-baseline justify-between text-[12px]">
                <span className="text-white/70">{t('hh_paid', lang, { amount: money(mine.price) })}</span>
                <span className="text-white/55">{t('hh_resale', lang, { amount: money(sellBackPrice(mine)) })}</span>
              </div>
              {!getLink(user) && <p className="rounded-xl px-3 py-2 text-[12px] font-semibold bg-amber-500/15 border border-amber-400/50 text-amber-100" data-testid="hh-unreserved">{t('hh_unreserved', lang)}</p>}
              <p className="text-[12px] text-white/65">{t('hh_owner_hint', lang)}</p>
              <div className="grid grid-cols-2 gap-2">
                <Btn onClick={() => go(mine)} testId="hh-go-home"><Navigation className="w-4 h-4" />{t('hh_go', lang)}</Btn>
                <Btn variant="danger" onClick={() => setSelling(true)} testId="hh-sell">{t('hh_sell', lang, { amount: money(sellBackPrice(mine)) })}</Btn>
              </div>
            </Card>
            <HomeControls />
          </div>
        ) : (
          <Card><p className="text-[13px] text-white/75" data-testid="hh-none">{t('hh_none', lang)}</p></Card>
        ))}
      </div>
      {selling && mine && (
        <ConfirmSheet title={t('hh_sell_confirm', lang, { address: mine.address, amount: money(sellBackPrice(mine)) })}
          confirm={t('hh_confirm', lang)} cancel={t('hh_cancel', lang)} danger onConfirm={sell} onCancel={() => setSelling(false)} />
      )}
    </Screen>
  );
};
