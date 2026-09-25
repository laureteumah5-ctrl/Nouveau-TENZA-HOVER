import React, { useState, useEffect, useRef } from 'react';
import { GameState } from '../types';
import { X, ChevronRight, ChevronLeft, Sun, Mouse, RotateCcw, AlertTriangle, ShieldCheck, CloudRain, Lightbulb, DollarSign, Wrench, Zap, BatteryCharging, Mic, MicOff, Volume2, Sparkles, Radio, CheckCircle2 } from 'lucide-react';
import { audioEngine } from '../utils/audio';
import { TutorialVoiceCommander, VoiceCommandEvent, VoiceCommanderStatus, isSpeechRecognitionSupported } from '../utils/voiceCommander';
import { t } from '../utils/i18n';

interface TutorialModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
}

export const TutorialModal: React.FC<TutorialModalProps> = ({ gameState, setGameState, onClose }) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [isMicActive, setIsMicActive] = useState<boolean>(false);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [lastVoiceTrigger, setLastVoiceTrigger] = useState<{ text: string; action: string; time: number } | null>(null);
  const [micStatusMsg, setMicStatusMsg] = useState<string | null>(null);
  const [hasVoiceSupport, setHasVoiceSupport] = useState<boolean>(true);

  const voiceCommanderRef = useRef<TutorialVoiceCommander | null>(null);
  const currentStepRef = useRef<number>(0);
  currentStepRef.current = currentStep;

  const lang = (gameState.language as any) || 'fr';

  const steps = [
    {
      title: "01. MODE GYROSCOPE vs PILOTAGE MANUEL SOURIS",
      subtitle: "Basculez entre Stabilisation Automatique (ON) et Contrôle Manuel (OFF)",
      description: "Votre hoverboard dispose d'un bouton 'GYRO' dans la barre d'outils du HUD :",
      instruction: "• GYRO ON (Vert) : Auto-stabilisation activée (aucun risque de chute).\n• GYRO OFF (Orange) : Pilotage manuel avec gestion de l'équilibre au-dessus de 8 KM/H !",
      tip: "Utilisez le bouton 'Gyro' en haut du HUD pour basculer à tout moment.",
      actionKey: "BOUTON GYRO (ON / OFF)",
    },
    {
      title: "02. EQUILIBRE A PLUS DE 8 KM/H (MODE GYRO OFF)",
      subtitle: "Maintenez au moins un clic de souris au-dessus de 8 KM/H",
      description: "En mode Gyroscope OFF, vous devez garder au moins un bouton de la souris appuyé (Clic Gauche, Clic Droit ou les deux) pour garder l'équilibre.",
      instruction: "Si vous roulez à PLUS DE 8 KM/H et que vous relâchez tous les boutons de la souris, vous perdez l'équilibre et tomberez en RAGDOLL !",
      tip: "⚡ ASTUCE MOLETTE : Appuyez 2 fois rapidement sur la molette (ou double clic central) pour mettre les GAZ AU MAXIMUM (100%) !",
      actionKey: "BOUTONS SOURIS & DOUBLE MOLETTE",
    },
    {
      title: "03. PERTES D'ÉQUILIBRE (15 CHUTES) & USURE MATÉRIEL",
      subtitle: "15 chutes provoquent l'éjection du pilote et la dégradation de l'hoverboard",
      description: "Votre hoverboard enregistre vos pertes d'équilibre consécutives :",
      instruction: "• Si vous perdez l'équilibre 15 fois, le personnage descend automatiquement de l'hoverboard et la santé diminue.\n• La santé varie de 100% (Neuf) à 0% (Hors Service / Inutilisable).",
      tip: "Achetez l'amélioration 'Stabilisateur Anti-Chute' pour monter la limite à 25 chutes !",
      actionKey: "COMPTEUR DE CHUTES (15 / 15)",
    },
    {
      title: "04. MÉTÉO DYNAMIQUE & VISIÈRE CYBERNETIQUE",
      subtitle: "Sons ambiants immersifs, gouttes d'eau et filtres météo",
      description: "La météo évolue dynamiquement dans la ville (Ciel Dégagé, Pluie Cyber, Brouillard Épais) :",
      instruction: "• Effets Audio : Le son du vent, du brouillard et le crépitement de la pluie s'adaptent selon votre vitesse.\n• Visières HUD : Affichage automatique de condensation de gouttes de pluie et radars thermiques anti-brouillard.",
      tip: "Basculez les conditions météo ou le cycle jour/nuit dans le menu DevHub !",
      actionKey: "PLUIE & VISIÈRE HUD",
    },
    {
      title: "05. ÉCLAIRAGE NOCTURNE & LAMPADAIRES DE ROUTE",
      subtitle: "Poteaux d'éclairage interactifs avec collisions physiques",
      description: "Des lampadaires bordent l'ensemble du réseau routier pour éclairer la chaussée la nuit :",
      instruction: "• Éclairage Intelligent : S'allument automatiquement au crépuscule (18h) et par temps de pluie/brouillard.\n• Attention aux Collisions : Les poteaux métalliques sont des obstacles physiques réels ! Percuter un lampadaires à haute vitesse subit un impact sévère.",
      tip: "Guidez-vous grâce aux faisceaux d'éclairage dorés projetés au sol !",
      actionKey: "LAMPADAIRES & NIGHT DRIVE",
    },
    {
      title: "06. COMMENT GAGNER DE L'ARGENT ($)",
      subtitle: "Multipliez vos sources de revenus en explorant la ville",
      description: "Vous avez besoin d'argent pour acheter de nouveaux hoverboards et des améliorations high-tech :",
      instruction: "• Ramassage d'Orbes : Collectez les orbes et objets d'énergie éparpillés dans la ville (+50$ par objet).\n• Défis Quotidiens : Complétez les missions affichées dans le menu Défis pour remporter des primes en dollars.\n• Kilométrage : Chaque kilomètre parcouru contribue à votre progression financière.",
      tip: "Ouvrez le panneau 'Défis' pour suivre vos missions et réclamations !",
      actionKey: "ORBES & DÉFIS",
    },
    {
      title: "07. SANTE 0%, REPARATION 1000$ & HOVERBOARD GRATUIT",
      subtitle: "Panne totale à 0% de santé et solutions de rechange",
      description: "Quand la santé de l'hoverboard atteint 0%, il devient complètement inutilisable.",
      instruction: "• Réparation Complète : Coûte 1000$ à la station-service (ou 500$ avec le Nano-Kit).\n• En cas de faillite : Vous pouvez TOUJOURS équiper gratuitement l'hoverboard 'Tenza Début' ($0) dans la boutique !",
      tip: "Vous ne serez jamais bloqué à pied sans hoverboard !",
      actionKey: "RÉPARATION ATELIER (1000 $)",
    },
    {
      title: "08. AMÉLIORATIONS HIGH-TECH & BORNES DE RECHARGE",
      subtitle: "Stations-service, customisation et gestion d'énergie",
      description: "Visitez les bornes cyan (Station-Service) ou jaunes (Recharge Électrique) :",
      instruction: "• Châssis Renforcé Titanium ($300) : -50% de dégâts par chute.\n• Stabilisateur Anti-Chute ($450) : 25 chutes tolérées au lieu de 15.\n• Nano-Kit Réparation ($500) : Réparation globale à 500$ au lieu de 1000$.\n• Suralimentation Double-Molette ($350) : Boost ultime au double clic de molette.",
      tip: "Changer de mode de conduite (Touche C : ECO, STANDARD, SPORT) ajuste la consommation de batterie.",
      actionKey: "BORNES & ATELIER",
    },
    {
      title: "09. PHARES DE NUIT & TOUCHE [L]",
      subtitle: "Allumez et améliorez votre éclairage avant dans la boutique",
      description: "Appuyez sur la touche [L] de votre clavier à tout moment pour allumer ou éteindre le phare LED avant de votre hoverboard :",
      instruction: "• Touche [L] : Allumer / éteindre le phare directionnel.\n• Amélioration Boutique : Augmentez la portée et la puissance du phare (Niveaux 1 à 5) et personnalisez sa couleur.",
      tip: "Indispensable pour rouler de nuit (20h - 06h) ou par temps de brouillard et de pluie !",
      actionKey: "TOUCHE [L] • PHARES & COULEURS",
    },
    {
      title: "10. AUTOROUTE XXL (5000M) & BARRIÈRES HORS VILLE",
      subtitle: "Barrières de sécurité uniquement hors de la ville (Z ≥ 600m) & contrôle sans Ctrl",
      description: "Explorez l'autoroute géante de 5000 mètres dotée de 5 voies (-12m à +12m) et de 5 stations ultra-rapides :",
      instruction: "• Barrières Hors Ville : La ville (Z: -600m à +600m) est totalement libre de barrières de sécurité. Les barrières néon et pylônes apparaissent uniquement hors de la ville à partir de Z: 600m.\n• Touche Ctrl Isolée : La touche Ctrl sert uniquement au pivotement de la caméra (Ctrl + Clic Droit) et ne déplace plus le hoverboard.\n• Autopilot & Régulateur : Atteignez jusqu'à 550 km/h avec 5 stations hyper-chargeurs (Z: 1000m à 4900m).",
      tip: "En ville, circulez librement sans aucune barrière de sécurité pour passer des boulevards à l'autoroute !",
      actionKey: "BARRIÈRES HORS VILLE & AUTOROUTE",
    },
    {
      title: "11. SAUVEGARDE AUTOMATIQUE DES ACHATS & ÉVOLUTIONS",
      subtitle: "Chaque achat, amélioration et évolution est enregistré en temps réel",
      description: "Toutes vos acquisitions et progressions sont persistées de manière sécurisée :",
      instruction: "• Persistance Totale : L'achat de hoverboards, chargeurs, accessoires, options de customisation et améliorations high-tech est enregistré instantanément.\n• Sécurité Compte : Vos données restent sauvegardées même après fermeture ou rechargement de la page.",
      tip: "Retrouvez votre garage et vos équipements intacts à chaque connexion.",
      actionKey: "SAUVEGARDE & PERSISTANCE",
    }
  ];

  const handleNext = () => {
    audioEngine.playChime();
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      // Finish Tutorial
      setGameState((prev) => ({
        ...prev,
        tutorialCompleted: true,
        showTutorialModal: false,
        timeOfDay: 8.0, // Morning 8:00 AM start
      }));
      onClose();
    }
  };

  const handlePrev = () => {
    audioEngine.playChime();
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleFinish = () => {
    setGameState((prev) => ({ ...prev, tutorialCompleted: true, showTutorialModal: false }));
    onClose();
  };

  // Initialize Voice Commander
  useEffect(() => {
    const supported = isSpeechRecognitionSupported();
    setHasVoiceSupport(supported);

    const commander = new TutorialVoiceCommander(lang);
    voiceCommanderRef.current = commander;

    commander.onStatusChange((status: VoiceCommanderStatus) => {
      setIsMicActive(status.isListening);
      if (status.errorMessage) {
        setMicStatusMsg(status.errorMessage);
      }
    });

    commander.onAudioLevel((lvl: number) => {
      setAudioLevel(lvl);
    });

    commander.onCommand((evt: VoiceCommandEvent) => {
      if (evt.action === 'NEXT') {
        audioEngine.playVoiceCommandSuccess();
        setLastVoiceTrigger({
          text: evt.transcript || 'suivant',
          action: 'NEXT',
          time: Date.now(),
        });
        const step = currentStepRef.current;
        if (step < steps.length - 1) {
          setCurrentStep(step + 1);
        } else {
          setGameState((prev) => ({
            ...prev,
            tutorialCompleted: true,
            showTutorialModal: false,
            timeOfDay: 8.0,
          }));
          onClose();
        }
      } else if (evt.action === 'PREVIOUS') {
        audioEngine.playVoiceCommandSuccess();
        setLastVoiceTrigger({
          text: evt.transcript || 'précédent',
          action: 'PREVIOUS',
          time: Date.now(),
        });
        const step = currentStepRef.current;
        if (step > 0) {
          setCurrentStep(step - 1);
        }
      } else if (evt.action === 'SKIP') {
        audioEngine.playVoiceCommandSuccess();
        setLastVoiceTrigger({
          text: evt.transcript || 'passer',
          action: 'SKIP',
          time: Date.now(),
        });
        handleFinish();
      }
    });

    // Auto-start microphone listening for intuitive hands-free onboarding
    commander.start().then((started) => {
      if (started) {
        audioEngine.playVoiceListeningStart();
        setIsMicActive(true);
      }
    });

    return () => {
      commander.stop();
      voiceCommanderRef.current = null;
    };
  }, [lang]);

  // Toggle microphone listening
  const toggleMicrophone = async () => {
    if (!voiceCommanderRef.current) return;

    if (isMicActive) {
      voiceCommanderRef.current.stop();
      setIsMicActive(false);
      setAudioLevel(0);
      setMicStatusMsg(null);
    } else {
      audioEngine.playVoiceListeningStart();
      const started = await voiceCommanderRef.current.start();
      setIsMicActive(started);
      if (!started) {
        setMicStatusMsg("Impossible d'activer le microphone.");
      }
    }
  };

  const currentInfo = steps[currentStep];

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xl flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-300">
      <div className="bg-[#090b12] border border-amber-500/30 w-full max-w-3xl rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(245,158,11,0.25)] flex flex-col max-h-[95vh]">
        
        {/* Header Bar */}
        <div className="p-5 sm:p-6 border-b border-white/10 flex justify-between items-center bg-gradient-to-r from-amber-950/40 via-black to-amber-950/40">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.3)]">
              <Sun className="w-6 h-6 animate-spin-slow" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">08:00 AM • SESSIONS MATIN</span>
                <span className="text-[10px] font-mono font-bold text-amber-400">ÉTAPE {currentStep + 1} / {steps.length}</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white uppercase italic">Académie de Conduite TENZA</h2>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Microphone Voice Command Indicator & Toggle Button */}
            <button
              onClick={toggleMicrophone}
              className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold flex items-center space-x-2 transition-all cursor-pointer ${
                isMicActive
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)] animate-pulse'
                  : 'bg-white/5 border-white/15 text-white/50 hover:text-white hover:bg-white/10'
              }`}
              title={isMicActive ? t('tutorial_voice_disable', lang) : t('tutorial_voice_enable', lang)}
            >
              {isMicActive ? (
                <>
                  <Mic className="w-4 h-4 text-emerald-400 animate-bounce" />
                  <span className="hidden sm:inline">Micro ON</span>
                  {/* Visualizer Dots */}
                  <span className="flex items-center space-x-0.5">
                    <span className={`w-1 h-2.5 rounded-full bg-emerald-400 transition-all ${audioLevel > 15 ? 'h-4 bg-emerald-300' : 'h-1.5 opacity-40'}`} />
                    <span className={`w-1 h-3 rounded-full bg-emerald-400 transition-all ${audioLevel > 35 ? 'h-5 bg-emerald-200' : 'h-2 opacity-50'}`} />
                    <span className={`w-1 h-2 rounded-full bg-emerald-400 transition-all ${audioLevel > 60 ? 'h-4 bg-emerald-100' : 'h-1.5 opacity-40'}`} />
                  </span>
                </>
              ) : (
                <>
                  <MicOff className="w-4 h-4 text-white/40" />
                  <span className="hidden sm:inline">{t('tutorial_voice_enable', lang)}</span>
                </>
              )}
            </button>

            <button
              onClick={handleFinish}
              className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 text-amber-300 text-xs font-mono font-bold flex items-center space-x-1.5 transition-all cursor-pointer shadow-md"
              title="Passer le tutoriel"
            >
              <span>Passer ⏭</span>
            </button>
          </div>
        </div>

        {/* Voice Command Live Feedback Banner */}
        <div className="px-5 py-2.5 bg-gradient-to-r from-cyan-950/40 via-black to-blue-950/40 border-b border-cyan-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center space-x-2 text-cyan-300 font-mono">
            <Radio className={`w-3.5 h-3.5 ${isMicActive ? 'text-cyan-400 animate-pulse' : 'text-white/30'}`} />
            <span className="font-bold uppercase tracking-wider text-[11px]">Commandes Vocales :</span>
            <span className="text-white/80">
              Dites <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold">« Suivant »</span> pour avancer ou <span className="px-1.5 py-0.5 rounded bg-white/10 text-white/70">« Précédent »</span>
            </span>
          </div>

          {lastVoiceTrigger && Date.now() - lastVoiceTrigger.time < 3500 && (
            <div className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-mono text-[11px] animate-in fade-in zoom-in-95 duration-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Vocale reconnue : <strong>« {lastVoiceTrigger.text} »</strong></span>
            </div>
          )}

          {micStatusMsg && (
            <div className="text-[11px] text-amber-300/80 font-mono italic">
              {micStatusMsg}
            </div>
          )}
        </div>

        {/* Step Progress Dots */}
        <div className="flex border-b border-white/10 bg-black/40 p-3 space-x-2">
          {steps.map((st, idx) => (
            <button
              key={idx}
              onClick={() => setCurrentStep(idx)}
              className={`flex-1 h-2.5 rounded-full transition-all cursor-pointer ${
                idx === currentStep
                  ? 'bg-amber-400 shadow-[0_0_12px_#f59e0b]'
                  : idx < currentStep
                  ? 'bg-amber-600/50'
                  : 'bg-white/10'
              }`}
            />
          ))}
        </div>

        {/* Step Content */}
        <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between space-y-6 overflow-y-auto">
          
          <div>
            <div className="text-amber-400 font-mono text-xs font-bold tracking-widest mb-1">{currentInfo.title}</div>
            <h3 className="text-xl sm:text-2xl font-bold text-white mb-2">{currentInfo.subtitle}</h3>
            <p className="text-white/70 text-sm leading-relaxed mb-4">{currentInfo.description}</p>

            {/* Visual Instruction Card */}
            <div className="bg-black/60 border border-amber-500/20 rounded-2xl p-5 flex items-start space-x-4 shadow-xl">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 flex-shrink-0">
                {currentStep === 0 && <Mouse className="w-6 h-6" />}
                {currentStep === 1 && <RotateCcw className="w-6 h-6" />}
                {currentStep === 2 && <AlertTriangle className="w-6 h-6 text-amber-400" />}
                {currentStep === 3 && <CloudRain className="w-6 h-6 text-cyan-400" />}
                {currentStep === 4 && <Lightbulb className="w-6 h-6 text-amber-300 animate-pulse" />}
                {currentStep === 5 && <DollarSign className="w-6 h-6 text-emerald-400" />}
                {currentStep === 6 && <ShieldCheck className="w-6 h-6 text-rose-400" />}
                {currentStep === 7 && <Wrench className="w-6 h-6 text-cyan-400" />}
                {currentStep >= 8 && <Zap className="w-6 h-6 text-amber-400" />}
              </div>
              <div className="flex-1">
                <div className="text-[10px] uppercase font-mono tracking-widest text-amber-400 mb-1 font-bold">Consigne Pratique</div>
                <div className="text-white font-bold text-base mb-2 whitespace-pre-line">{currentInfo.instruction}</div>
                <div className="text-white/50 text-xs italic">{currentInfo.tip}</div>
              </div>
            </div>
          </div>

          {/* Interactive Mouse / Foot Sensor Visualizer */}
          <div className="bg-black/40 border border-white/5 p-4 rounded-2xl flex justify-around items-center">
            <div className="flex items-center space-x-3">
              <div className={`w-8 h-12 border-2 rounded-lg flex flex-col justify-between p-1 transition-all ${
                gameState.mouseState?.leftDown ? 'border-amber-400 bg-amber-500/30 shadow-[0_0_10px_#f59e0b]' : 'border-white/20 bg-white/5'
              }`}>
                <div className={`h-1/2 rounded-sm ${gameState.mouseState?.leftDown ? 'bg-amber-400' : 'bg-white/20'}`} />
              </div>
              <span className="text-xs font-mono text-white/70">Pied Gauche (Clic G.)</span>
            </div>

            <div className="text-amber-400/40 text-sm font-mono font-bold">+</div>

            <div className="flex items-center space-x-3">
              <div className={`w-8 h-12 border-2 rounded-lg flex flex-col justify-between p-1 transition-all ${
                gameState.mouseState?.rightDown ? 'border-amber-400 bg-amber-500/30 shadow-[0_0_10px_#f59e0b]' : 'border-white/20 bg-white/5'
              }`}>
                <div className={`h-1/2 rounded-sm ${gameState.mouseState?.rightDown ? 'bg-amber-400' : 'bg-white/20'}`} />
              </div>
              <span className="text-xs font-mono text-white/70">Pied Droit (Clic D.)</span>
            </div>
          </div>

          {/* Footer Controls */}
          <div className="flex justify-between items-center pt-3 border-t border-white/10">
            <div className="flex items-center space-x-2">
              <button
                onClick={handlePrev}
                disabled={currentStep === 0}
                className={`px-4 py-2.5 rounded-xl border font-mono text-xs font-bold uppercase transition-all flex items-center space-x-1.5 ${
                  currentStep === 0
                    ? 'border-white/5 text-white/20 cursor-not-allowed'
                    : 'border-white/20 bg-white/5 hover:bg-white/10 text-white cursor-pointer'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Précédent</span>
              </button>

              <button
                onClick={handleFinish}
                className="text-xs text-white/40 hover:text-white/80 font-mono transition-colors px-2 py-1"
              >
                Passer le tutoriel
              </button>
            </div>

            <button
              onClick={handleNext}
              className="px-6 py-3.5 bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-black font-bold text-xs uppercase tracking-widest rounded-xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.4)] flex items-center space-x-2 cursor-pointer hover:scale-105 active:scale-95"
            >
              <span>{currentStep === steps.length - 1 ? "Commencer à Jouer" : "Étape Suivante"}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

        </div>

      </div>
    </div>
  );
};

