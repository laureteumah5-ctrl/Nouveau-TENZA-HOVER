// Story NPCs. The original list was empty although the dialogue data
// (npcDialogueMapper.ts) and the 3D "press E to talk" system existed:
// the five characters referenced by the dialogues are restored here.
// Conversations are fully local (no network / AI service).
import { NPC_SPOTS } from './stations';

export interface NPCData {
  id: string;
  name: string;
  title: string;
  role: string;
  personality: string;
  greeting: string;
  avatarColor: string;
  position: { x: number; y: number; z: number };
  badge: string;
  quickPrompts: string[];
  /** Local answer for each quick prompt (same index). */
  replies?: string[];
}

const spot = (id: string) => {
  const s = NPC_SPOTS.find((p) => p.id === id) || { x: 0, z: 0 };
  return { x: s.x, y: 0.3, z: s.z };
};

export const NPCS_LIST: NPCData[] = [
  {
    id: 'kaelen',
    name: 'Kaelen',
    title: 'Mécanicien en chef TENZA',
    role: 'mechanic',
    personality: 'Bourru mais bienveillant, passionné de réacteurs.',
    greeting: "Salut rider ! Un souci de tuyère ? Passe me voir quand tu veux.",
    avatarColor: '#f59e0b',
    position: spot('kaelen'),
    badge: 'Atelier',
    quickPrompts: ['Comment réparer mon board ?', 'Mes pièces s’usent vite…', 'Une astuce ?'],
    replies: [
      "Éteins ton board [F] dans une station-service et ouvre l'atelier avec [E]. Le Nano-Kit divise les coûts par deux.",
      "Les tuyères s'usent avec la distance, la lévitation avec les chocs. Évite les murs à pleine vitesse : c'est l'angle de l'impact qui compte.",
      "Le Châssis Titanium réduit de moitié les dégâts. Rentable dès la première grosse chute.",
    ],
  },
  {
    id: 'nova',
    name: 'Nova',
    title: 'Pilote de course urbaine',
    role: 'racer',
    personality: 'Compétitive, rapide, toujours à fond.',
    greeting: "Tu roules ou tu flânes ? Montre-moi ce que ton board a dans le ventre !",
    avatarColor: '#ec4899',
    position: spot('nova'),
    badge: 'Course',
    quickPrompts: ['Comment aller plus vite ?', 'Le mode Sport ?', "Et l'Overdrive ?"],
    replies: [
      "Achète un meilleur board, puis passe en mode SPORT [V]. Les motifs et tuyères de la boutique ajoutent quelques % de vitesse.",
      "SPORT = accélération +45%, vitesse +15%, mais +30% de consommation. ECO fait l'inverse.",
      "Maintiens [MAJ] : +35% de vitesse de pointe tant que la jauge OVERDRIVE n'est pas vide. Elle se recharge seule.",
    ],
  },
  {
    id: 'lyra',
    name: 'Lyra',
    title: 'Ingénieure en lévitation',
    role: 'scientist',
    personality: 'Calme, analytique, parle en équations.',
    greeting: "Les champs magnétiques sont stables aujourd'hui. Idéal pour mesurer ton autonomie.",
    avatarColor: '#22d3ee',
    position: spot('lyra'),
    badge: 'Science',
    quickPrompts: ['Pourquoi ma batterie baisse ?', 'La pluie change quoi ?', 'Et le brouillard ?'],
    replies: [
      "La consommation dépend de la vitesse, de l'accélération, du boost, du mode de conduite, de l'état du coupleur et de la météo.",
      "Sous la pluie l'adhérence baisse d'environ 25% : freine plus tôt et évite les virages brusques. La consommation augmente un peu.",
      "Le brouillard réduit la visibilité. Allume les phares [L] et fie-toi à la mini-carte.",
    ],
  },
  {
    id: 'sora',
    name: 'Sora',
    title: 'Informatrice de la ville',
    role: 'hacker',
    personality: 'Mystérieuse, parle à voix basse.',
    greeting: "Pst… Tu veux des infos ? Les orbes d'énergie réapparaissent toujours sur les routes.",
    avatarColor: '#a855f7',
    position: spot('sora'),
    badge: 'Infos',
    quickPrompts: ['Où trouver des orbes ?', "Comment gagner de l'argent ?", "L'autopilote ?"],
    replies: [
      "Les orbes flottent au-dessus des avenues et de l'autoroute. Chacun vaut 50 $ et deux autres réapparaissent quelques secondes après.",
      "Rouler rapporte de l'argent tous les 100 m (plus tu vas vite, plus ça paie), plus les orbes, les défis quotidiens et le bonus de connexion.",
      "Achète un module dans la boutique, pose un repère sur la carte [M] et active [P]. Il suit les voies et prend les bretelles tout seul.",
    ],
  },
  {
    id: 'riku',
    name: 'Riku',
    title: 'Coach de freestyle',
    role: 'coach',
    personality: 'Énergique, enthousiaste, adore les sauts.',
    greeting: "Bienvenue au Stadium ! Prêt pour une séance de sauts ?",
    avatarColor: '#10b981',
    position: spot('riku'),
    badge: 'Freestyle',
    quickPrompts: ['Comment sauter ?', "J'ai chuté, que faire ?", 'Le gyroscope ?'],
    replies: [
      "[ESPACE] pour sauter. Les boards haut de gamme sautent bien plus haut. Atterris droit : un atterrissage penché déséquilibre.",
      "Pas de panique : tu te relèves tout seul en 2-3 s. Si tu restes coincé, [Échap] puis « Réinitialiser la position ».",
      "Le gyroscope stabilise l'équilibre. Désactivé, c'est à toi de compenser avec A/D : plus technique, mais plus nerveux.",
    ],
  },
];

/** The TENZA Stores' advisor (in every store, by the door): texts from i18n (adv_*), the budget answer worked out by the game. */
export const STORE_ADVISOR_ID = 'tenza_advisor';
export const STORE_ADVISOR: NPCData = {
  id: STORE_ADVISOR_ID,
  name: 'Maya',
  title: 'adv_title',
  role: 'advisor',
  personality: 'Souriante, précise, connaît chaque planche par cœur.',
  greeting: 'adv_hello',
  avatarColor: '#22d3ee',
  position: { x: 0, y: 0.3, z: 0 },
  badge: 'adv_badge',
  quickPrompts: ['adv_q1', 'adv_q2', 'adv_q3'],
};

/** A story NPC or the stores' advisor. */
export function getNpc(id: string | null | undefined): NPCData | undefined {
  if (id === STORE_ADVISOR_ID) return STORE_ADVISOR;
  return NPCS_LIST.find((n) => n.id === id);
}
