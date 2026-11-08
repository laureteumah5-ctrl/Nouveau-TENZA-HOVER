// Settings app (filled in by its own commit).
import React from 'react';
import { t } from '../../../utils/i18n';
import { usePhoneCtx } from '../PhoneContext';
import { AppTitle } from '../AppIcon';
import { Screen } from '../ui';

export const SettingsApp: React.FC = () => {
  const ctx = usePhoneCtx();
  return <Screen title={<AppTitle id="settings" size={26} />} onBack={ctx.back} backLabel={t('phone_back', ctx.lang)}><div className="p-4" /></Screen>;
};
