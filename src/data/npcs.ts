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
}

export const NPCS_LIST: NPCData[] = [];
