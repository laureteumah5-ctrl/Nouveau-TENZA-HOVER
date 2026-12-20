// React wrapper around the GameEngine. The engine is created once; React
// state reaches it through a ref, and it reports back through callbacks.
import React, { useEffect, useRef } from 'react';
import type { GameState } from '../types';
import { GameEngine, EngineEvent, SimTick } from './engine/GameEngine';
import type { GameAction } from './engine/InputManager';
import { HomeTvScreenLayer } from './HomeTvScreenLayer';

interface Game3DProps {
  gameState: GameState;
  isPaused: boolean;
  /** The phone is out (the cursor is freed for it, the rider holds it). */
  phoneOpen?: boolean;
  /** A sheet over the game needs the cursor (TENZA Store). */
  uiOpen?: boolean;
  onTick: (t: SimTick) => void;
  onEvent: (e: EngineEvent) => void;
  onAction: (a: GameAction) => void;
  onReady?: (engine: GameEngine | null) => void;
}

export const Game3D: React.FC<Game3DProps> = ({ gameState, isPaused, phoneOpen = false, uiOpen = false, onTick, onEvent, onAction, onReady }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const cbRef = useRef({ onTick, onEvent, onAction, onReady });
  cbRef.current = { onTick, onEvent, onAction, onReady };
  const [error, setError] = React.useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let engine: GameEngine | null = null;
    try {
      engine = new GameEngine(containerRef.current, {
        getState: () => stateRef.current,
        onTick: (t) => cbRef.current.onTick(t),
        onEvent: (e) => cbRef.current.onEvent(e),
        onAction: (a) => cbRef.current.onAction(a),
      });
      engineRef.current = engine;
      cbRef.current.onReady?.(engine);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      cbRef.current.onReady?.(null);
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setPaused(isPaused);
  }, [isPaused]);

  useEffect(() => {
    engineRef.current?.setPhoneOpen(phoneOpen);
  }, [phoneOpen]);
  useEffect(() => {
    engineRef.current?.setUiOpen(uiOpen);
  }, [uiOpen]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {/* (the home TV's YouTube player, seen through the canvas on the 3D screen) */}
      <HomeTvScreenLayer />
      <div ref={containerRef} className="relative w-full h-full" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/90 text-center p-8">
          <div className="max-w-md">
            <h2 className="text-xl font-bold text-rose-400 mb-2">WebGL indisponible</h2>
            <p className="text-sm text-white/70">Le moteur 3D n'a pas pu démarrer : {error}. Activez l'accélération matérielle de votre navigateur puis rechargez la page.</p>
          </div>
        </div>
      )}
    </div>
  );
};
