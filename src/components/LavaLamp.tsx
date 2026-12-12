import { useEffect, useRef, useState } from 'react';
import { startLavaLamp } from '../lib/lavaLamp.ts';
import { startLavaLamp as startFocusedLavaLamp } from '../lib/lavaLampFocused.ts';
import { useLava } from '../lib/lavaSettings.ts';
import { player } from '../lib/player.ts';
import { createSoundTap } from '../lib/soundTap.ts';

// The lava lamp behind the slideshow (spec feat-lava-lamp): on every device the app runs on, but never with
// reduced motion (LL-R5); a device without WebGL2 float textures just keeps the black stage.
function useLampWanted(): boolean {
  const wanted = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [on, setOn] = useState(wanted);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const check = () => setOn(wanted());
    motion.addEventListener('change', check);
    return () => motion.removeEventListener('change', check);
  }, []);
  return on;
}

export function LavaLamp() {
  const lava = useLava();
  const on = useLampWanted() && lava.on;
  const canvas = useRef<HTMLCanvasElement>(null);
  // Bumped when a lost WebGL context comes back: the lamp starts again on a fresh canvas (audit 2026-12-12 L4).
  const [restarts, setRestarts] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!on || !el) return;
    const restored = () => setRestarts(n => n + 1);
    el.addEventListener('webglcontextrestored', restored);
    const tap = createSoundTap(player.soundElement);
    const start = lava.style === 'focused' ? startFocusedLavaLamp : startLavaLamp;
    const stop = start(el, tap);
    if (!stop) { tap.close(); return () => el.removeEventListener('webglcontextrestored', restored); } // no WebGL2 float textures: black, as before
    return () => { el.removeEventListener('webglcontextrestored', restored); stop(); tap.close(); };
  }, [on, lava.style, restarts]);
  // A fresh canvas per style (and per restart): the two lamps compile different shaders and should not share a
  // live WebGL context.
  return on ? <canvas key={`${lava.style}:${restarts}`} ref={canvas} className="lava-lamp" aria-hidden="true" /> : null;
}
