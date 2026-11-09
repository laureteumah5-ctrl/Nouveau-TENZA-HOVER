// PitStop (the service station's garage) away from a station: the button of
// the HUD was greyed there; the app opens anyway to show the nearest station
// and set the route to it. At a station the garage opens straight away.
import React from 'react';
import { MapPin, Navigation, Wrench } from 'lucide-react';
import { t } from '../../utils/i18n';
import { notify, tr } from '../../systems/GameRules';
import { nearestServiceStation, repairQuote } from '../../systems/Repairs';
import { fmtMoney } from '../../utils/units';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, Screen } from './ui';
import { fmtMeters, useLivePos } from './hooks';

export const PitStopApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const pos = useLivePos();
  const near = nearestServiceStation(pos.x, pos.z);
  const quote = repairQuote(gs);
  const setRoute = () => {
    ctx.setGs((p) => notify({ ...p, pinnedWaypoint: { x: near.station.x, z: near.station.z, name: near.station.name } }, tr(p, 'pit_route_set', { name: near.station.name }), 'success'));
  };
  return (
    <Screen title={<AppTitle id="station" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="pitstop">
        {gs.isNearServiceStation ? (
          <Card className="text-center space-y-2">
            <Wrench className="w-8 h-8 mx-auto text-orange-300" />
            <Btn onClick={() => ctx.open({ kind: 'station' })} className="w-full">{t('pit_open', lang)}</Btn>
          </Card>
        ) : (
          <>
            <Card className="border-amber-400/40 bg-amber-500/10">
              <div className="font-black text-amber-200">{t('pit_far', lang)}</div>
              <div className="text-[12px] text-white/70 mt-1">{t('pit_far_text', lang)}</div>
            </Card>
            <Card className="space-y-2">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/55"><MapPin className="w-3.5 h-3.5" />{t('pit_nearest', lang)}</div>
              <div className="font-black text-white">{near.station.name}</div>
              <div className="text-[12px] text-white/65">{t('dist_crow', lang, { d: fmtMeters(near.dist) })}</div>
              <Btn onClick={setRoute} className="w-full" testId="pit-route"><Navigation className="w-4 h-4" />{t('pit_route', lang)}</Btn>
            </Card>
          </>
        )}
        {quote.needsRepair && (
          <Card>
            <div className="text-[11px] uppercase tracking-wider text-white/55">{t('tz_quote', lang)}</div>
            <div className="flex justify-between text-[13px] mt-1"><span className="text-white/75">{t('tz_quote_all', lang)}</span><span className="font-mono text-amber-300">{quote.total > 0 ? fmtMoney(quote.total) : t('tz_free', lang)}</span></div>
          </Card>
        )}
      </div>
    </Screen>
  );
};
