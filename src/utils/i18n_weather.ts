// The « Météo » phone app, the temperature and the cold on the HUD.
const fr = {
  app_d_weather: 'Météo en cours, température, état des routes et prévisions', app_o_weather: 'Température',
  wx_now: 'En cours', wx_felt: 'Ressenti {t}', wx_wind: 'Vent', wx_road: 'Route', wx_pond: 'Étangs', wx_you: 'Toi',
  wx_road_dry: 'Sèche', wx_road_wet: 'Mouillée', wx_road_snow: 'Enneigée', wx_road_ice: 'Verglacée', wx_pond_ice: 'Gelés, on peut rouler dessus', wx_pond_water: 'Pas gelés',
  wx_you_ok: 'Tu as chaud', wx_you_shiver: 'Tu grelottes', wx_you_hurt: 'Le froid te fait mal',
  wx_next: 'Ensuite : {w} vers {h}', wx_steady: 'Pas de changement prévu aujourd’hui', wx_hours: 'Prochaines heures', wx_days: 'Prochains jours', wx_today: 'Aujourd’hui', wx_day: 'Jour {n}', wx_nowish: 'Maint.',
  wx_note: 'Une heure du jeu dure 50 secondes. La température va de {min} à {max}.', wx_manual: 'La météo dynamique est coupée dans les réglages : le ciel reste comme il est.',
  wx_board: 'Ton hoverboard', wx_board_stuck: 'Pris dans la glace : casse-la pour démarrer', wx_board_icy: 'De la glace dessus ({p} %)',
  wx_tip_freezing: 'Pluie verglaçante : ne laisse pas ton hoverboard dehors, il gèle en quelques dizaines de secondes. Gare-le sous un toit.',
  wx_tip_ice: 'Verglas : freine tôt, tourne doucement. Plus tu lévites haut, moins tu glisses.',
  wx_tip_cold: 'Grand froid : plus tu vas vite, plus tu as froid. Mets des gants et une visière, ou entre te réchauffer.',
  wx_tip_blizzard: 'Blizzard : on ne voit presque rien. Reste à l’abri si tu peux.', wx_tip_snow: 'Neige : la route colle et glisse, laisse de la distance.',
  wx_tip_rain: 'Pluie : la route glisse un peu, freine plus tôt.', wx_tip_fog: 'Brouillard : allume tes phares et ralentis.', wx_tip_clear: 'Beau temps : profites-en pour rouler !',
};
const en: typeof fr = {
  app_d_weather: 'Current weather, temperature, state of the roads and forecast', app_o_weather: 'Temperature',
  wx_now: 'Right now', wx_felt: 'Feels like {t}', wx_wind: 'Wind', wx_road: 'Road', wx_pond: 'Ponds', wx_you: 'You',
  wx_road_dry: 'Dry', wx_road_wet: 'Wet', wx_road_snow: 'Snowy', wx_road_ice: 'Icy', wx_pond_ice: 'Frozen, you can ride on them', wx_pond_water: 'Not frozen',
  wx_you_ok: 'You are warm', wx_you_shiver: 'You are shivering', wx_you_hurt: 'The cold hurts you',
  wx_next: 'Then: {w} around {h}', wx_steady: 'No change expected today', wx_hours: 'Coming hours', wx_days: 'Coming days', wx_today: 'Today', wx_day: 'Day {n}', wx_nowish: 'Now',
  wx_note: 'An hour of the game lasts 50 seconds. The temperature goes from {min} to {max}.', wx_manual: 'Dynamic weather is off in the settings: the sky stays as it is.',
  wx_board: 'Your hoverboard', wx_board_stuck: 'Stuck in the ice: break it to start', wx_board_icy: 'Ice on it ({p}%)',
  wx_tip_freezing: 'Freezing rain: do not leave your hoverboard outside, it freezes in a few tens of seconds. Park it under a roof.',
  wx_tip_ice: 'Ice: brake early, turn gently. The higher you hover, the less you slide.',
  wx_tip_cold: 'Bitter cold: the faster you go, the colder you get. Wear gloves and a visor, or go inside to warm up.',
  wx_tip_blizzard: 'Blizzard: you can hardly see. Stay inside if you can.', wx_tip_snow: 'Snow: the road drags and slides, keep your distance.',
  wx_tip_rain: 'Rain: the road is a little slippery, brake earlier.', wx_tip_fog: 'Fog: switch your lights on and slow down.', wx_tip_clear: 'Fine weather: go for a ride!',
};
const es: typeof fr = {
  app_d_weather: 'Tiempo actual, temperatura, estado de las carreteras y previsión', app_o_weather: 'Temperatura',
  wx_now: 'Ahora mismo', wx_felt: 'Sensación {t}', wx_wind: 'Viento', wx_road: 'Carretera', wx_pond: 'Estanques', wx_you: 'Tú',
  wx_road_dry: 'Seca', wx_road_wet: 'Mojada', wx_road_snow: 'Nevada', wx_road_ice: 'Helada', wx_pond_ice: 'Helados, se puede rodar encima', wx_pond_water: 'Sin hielo',
  wx_you_ok: 'Tienes calor', wx_you_shiver: 'Estás tiritando', wx_you_hurt: 'El frío te hace daño',
  wx_next: 'Después: {w} hacia las {h}', wx_steady: 'Sin cambios previstos hoy', wx_hours: 'Próximas horas', wx_days: 'Próximos días', wx_today: 'Hoy', wx_day: 'Día {n}', wx_nowish: 'Ahora',
  wx_note: 'Una hora del juego dura 50 segundos. La temperatura va de {min} a {max}.', wx_manual: 'El tiempo dinámico está desactivado en los ajustes: el cielo se queda como está.',
  wx_board: 'Tu hoverboard', wx_board_stuck: 'Atrapado en el hielo: rómpelo para arrancar', wx_board_icy: 'Tiene hielo ({p} %)',
  wx_tip_freezing: 'Lluvia helada: no dejes tu hoverboard fuera, se congela en unas decenas de segundos. Apárcalo bajo techo.',
  wx_tip_ice: 'Hielo: frena pronto y gira con suavidad. Cuanto más alto levitas, menos resbalas.',
  wx_tip_cold: 'Mucho frío: cuanto más rápido vas, más frío tienes. Ponte guantes y visera, o entra a calentarte.',
  wx_tip_blizzard: 'Ventisca: casi no se ve nada. Quédate a cubierto si puedes.', wx_tip_snow: 'Nieve: la carretera frena y resbala, guarda la distancia.',
  wx_tip_rain: 'Lluvia: la carretera resbala un poco, frena antes.', wx_tip_fog: 'Niebla: enciende los faros y reduce la velocidad.', wx_tip_clear: 'Buen tiempo: ¡aprovecha para rodar!',
};
export const WEATHER_TRANSLATIONS = { fr, en, es, de: en, ja: en };
