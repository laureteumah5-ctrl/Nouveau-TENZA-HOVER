import { NPCData } from './npcs';

export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night';

export function getTimeSlot(timeOfDay: number): TimeSlot {
  if (timeOfDay >= 5.0 && timeOfDay < 12.0) {
    return 'morning';
  } else if (timeOfDay >= 12.0 && timeOfDay < 18.0) {
    return 'afternoon';
  } else if (timeOfDay >= 18.0 && timeOfDay < 22.0) {
    return 'evening';
  } else {
    return 'night';
  }
}

export function getTimeSlotLabel(slot: TimeSlot): string {
  switch (slot) {
    case 'morning':
      return 'Matin';
    case 'afternoon':
      return 'Après-midi';
    case 'evening':
      return 'Soir (Crépuscule)';
    case 'night':
      return 'Nuit (Cyber-nocturne)';
  }
}

export const NPC_TIME_GREETINGS: Record<string, Record<TimeSlot, string[]>> = {
  kaelen: {
    morning: [
      "Bonjour rider ! Rien ne vaut l'odeur du plasma frais au petit matin chez TENZA. Prêt pour la révision du jour ?",
      "Debout là-dedans ! Le soleil se lève sur la ville, idéal pour vérifier la tension des cellules de ta batterie.",
      "Salut du matin ! Mes outils sont déjà chauds, qu'est-ce qu'on règle sur ton deck aujourd'hui ?"
    ],
    afternoon: [
      "Salut le rider ! La chaleur monte sur l'asphalte, parfait pour tester les limites de tes tuyères. Ça tourne bien ?",
      "Bonne après-midi ! L'atelier carbure à plein régime. Tu veux des conseils pour optimiser ton débit de puissance ?",
      "Salut ! On est en plein pic d'activité. Viens me montrer la santé de tes bobines magnétiques !"
    ],
    evening: [
      "Bonsoir ! Les lumières de TENZA Central s'allument. C'est l'heure idéale pour équiper des réacteurs fluorescents, non ?",
      "Rentrée du soir, rider ? Les réacteurs ont bien chauffé aujourd'hui. Faisons un petit check-up avant la nuit.",
      "Bonsoir ! Le crépuscule donne un look d'enfer aux lueurs sous ton châssis. Qu'est-ce que je peux ajuster ?"
    ],
    night: [
      "Session nocturne ? Attention à la surchauffe dans le noir ! Mes scanners sont encore opérationnels, besoin d'un réglage express ?",
      "Bienvenue noctambule ! C'est la nuit que les meilleurs modders travaillent en douce. Qu'est-ce qu'on bidouille ?",
      "Salut du soir ! Les néons de la ville brillent, et ton hoverboard a besoin de briller autant. De quoi as-tu besoin ?"
    ]
  },
  nova: {
    morning: [
      "Bon matin ! L'air frais du début de journée offre la meilleure densité d'air pour péter des records de vitesse !",
      "Déjà sur le deck ? J'adore cette énergie matinale. Viens t'échauffer sur la grande ligne droite de l'autoroute !",
      "Salut champion ! Le soleil se lève et la piste est déserte. C'est le moment idéal pour bosser tes trajectoires."
    ],
    afternoon: [
      "Hé toi ! Le soleil frappe la piste, les pneus virtuels collent au bitume. Tu penses pouvoir battre mon chrono cet après-midi ?",
      "Salut ! L'heure de pointe du circuit approche. Tu as ajusté tes ailerons de stabilisation ?",
      "Bon après-midi ! Je viens de boucler un tour en 42 secondes. Tu relèves le défi ?"
    ],
    evening: [
      "Bonsoir ! La piste s'illumine sous les néons roses. C'est mon moment préféré pour les courses nocturnes !",
      "Hé ! Le crépuscule sur le circuit, c'est purement magique. Tu viens comparer tes chronos avec les miens ?",
      "Bonsoir rider ! La température descend, l'adhérence change... Un vrai test de pilotage !"
    ],
    night: [
      "Course clandestine nocturne ? C'est là qu'on reconnaît les vrais pilotes street. Garde les yeux grands ouverts !",
      "Pleine nuit sur la piste... Seul le reflet de tes réacteurs guide ta route. Tu aimes l'adrénaline ?",
      "Salut noctambule ! Les chronos de nuit sont les plus exigeants. Tu es prêt à pousser à plus de 150 km/h ?"
    ]
  },
  lyra: {
    morning: [
      "Salutations matinales. L'aurore apporte une stabilité ionique remarquable pour mes calculs de lévitation magnétique.",
      "Bonjour, voyageur. Mes instruments de mesure du champ anti-gravité affichent une cohérence idéale à cette heure.",
      "Bon matin. Avez-vous remarqué comment le champ magnétique terrestre fluctue au lever du jour ?"
    ],
    afternoon: [
      "Salutations. En ce milieu de journée, les radiations solaires interfèrent légèrement avec les fréquences ioniques. Avez-vous des questions ?",
      "Bonne après-midi. Je finalisais justement une équation sur le rendement de la poussée supraconductrice.",
      "Bonjour. Les conditions atmosphériques actuelles offrent un excellent terrain pour étudier la lévitation à 40 cm."
    ],
    evening: [
      "Bonsoir, rider. Les harmoniques du crépuscule facilitent la résonance de vos réacteurs à plasma.",
      "Salutations du soir. La baisse des températures favorise la supraconductivité de votre châssis.",
      "Bonsoir. Le ciel de TENZA s'assombrit, mais la lumière du savoir quantique brille toujours !"
    ],
    night: [
      "Une visite nocturne au laboratoire ? Fascinant. L'absence de bruit thermique facilite la calibration du flux anti-gravité.",
      "Salutations nocturnes. La nuit est propice aux découvertes sur la théorie des trous de ver millimétriques.",
      "Bonsoir, voyageur de la nuit. Vos capteurs de bord émettent une signature quantique intrigante..."
    ]
  },
  sora: {
    morning: [
      "Pst... Déjà réveillé ? La milice change la garde à cette heure, c'est le moment idéal pour intercepter des données.",
      "Salut... Le réseau de la ville vient de redémarrer son scan matinal. Sois discret.",
      "Matin calme sur le réseau... Mais moi j'ai déjà téléchargé les fréquences secrètes de la journée."
    ],
    afternoon: [
      "Pst... L'heure de pointe sur la bande passante. Parfait pour se fondre dans le trafic de données sans se faire repérer.",
      "Salut toi. Tu cherches des raccourcis cachés dans TENZA City ? J'ai quelques cartes non officielles sous la main.",
      "Bon après-midi. Fais attention, les drones de surveillance tournent deux fois plus fort en journée."
    ],
    evening: [
      "Bonsoir... Les néons s'allument, les pare-feux de la ville faiblissent. Tu veux connaître les secrets du quartier ?",
      "Pst... Le crépuscule, c'est l'heure où le cyber-underground s'éveille. Qu'est-ce que tu cherches exactement ?",
      "Bonsoir. J'ai intercepté un signal intéressant près des recharges rapides. Intéressé ?"
    ],
    night: [
      "Pst... Rapproche-toi. La nuit appartient aux hackers et aux pilotes de l'ombre. Tu veux pirater ta vitesse ?",
      "Chuuut... Les patrouilles dorment, le réseau est à nous. Tu viens pour des infos confidentielles ?",
      "Bienvenue dans l'ombre. C'est à cette heure qu'on débloque les meilleurs leaks de TENZA..."
    ]
  },
  riku: {
    morning: [
      "Bienvenue au Stadium de bon matin ! Rien de tel qu'une séance de sauts au lever du soleil pour se dérouiller !",
      "Salut champion ! Le vent du matin est parfait pour s'entraîner aux figures aériennes. T'es chaud ?",
      "Bonjour ! Prêt à faire trembler les rampes du Stadium dès le réveil ?"
    ],
    afternoon: [
      "Bienvenue au Stadium ! Le public est chaud, le soleil brille, c'est l'heure de caler un backflip magistral !",
      "Salut l'artiste ! L'après-midi est idéale pour tester la stabilité de ton hoverboard sur des réceptions de 30 mètres !",
      "Bonne après-midi ! Viens me montrer ce que tu sais faire sur les méga-rampes !"
    ],
    evening: [
      "Bonsoir ! Les projecteurs du Stadium s'allument ! Le spectacle ne fait que commencer, prêt pour le grand saut ?",
      "Salut ! Les sauts au crépuscule avec le coucher de soleil derrière les gratte-ciels, c'est tout simplement grandiose !",
      "Bonsoir champion ! On termine la journée en beauté avec une série de cascades ?"
    ],
    night: [
      "Session stunt nocturne ? Les projecteurs de nuit donnent un style démentiel à chaque figure. Fais briller tes réacteurs !",
      "Salut le voltigeur de nuit ! Réceptionner un saut de 40 mètres dans le noir, c'est le test ultime du vrai stuntman !",
      "Bienvenue sous les étoiles du Stadium ! Prêt à défier la gravité tard dans la nuit ?"
    ]
  }
};

/**
 * Fetches a randomized daily greeting based on NPC ID and in-game time of day.
 */
export function getNpcTimeGreeting(npc: NPCData, timeOfDay: number): { greeting: string; timeSlot: TimeSlot } {
  const slot = getTimeSlot(timeOfDay);
  const npcGreetings = NPC_TIME_GREETINGS[npc.id];

  if (!npcGreetings || !npcGreetings[slot] || npcGreetings[slot].length === 0) {
    return {
      greeting: npc.greeting,
      timeSlot: slot
    };
  }

  const options = npcGreetings[slot];
  const randomIndex = Math.floor(Math.random() * options.length);
  return {
    greeting: options[randomIndex],
    timeSlot: slot
  };
}
