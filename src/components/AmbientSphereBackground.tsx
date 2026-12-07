"use client";

import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";

const STORAGE_KEY = "lagerliste_ambient_sphere_enabled";
const STORAGE_EVENT = "lagerliste-ambient-sphere-change";

function subscribeSphereSetting(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function getSphereClientSnapshot(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function getSphereServerSnapshot(): boolean {
  return true;
}

function subscribeHydrated() {
  return () => {};
}

interface FieldParticle {
  // Basisposition (0..1 normalisiert auf Viewport, damit Resize sauber bleibt)
  nx: number;
  ny: number;
  // Aktuelle sanfte Drift-Offsets
  phaseX: number;
  phaseY: number;
  speedX: number;
  speedY: number;
  ampX: number;
  ampY: number;
  // Individuelle Partikel-Variation
  sizeScale: number;
  angleJitter: number;
  hueJitter: number;
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Erzeugt ein gleichmäßig-organisches Partikelfeld über den gesamten Bildschirm
 * (Jittered Grid, damit keine unnatürlichen Klumpen oder Lücken entstehen).
 */
function createParticleField(width: number, height: number): FieldParticle[] {
  const isMobile = width < 640;
  // Ziel-Abstand zwischen Partikeln (dichter und satter wie auf antigravity.google)
  const spacing = isMobile ? 34 : 34;
  const cols = Math.ceil(width / spacing) + 2;
  const rows = Math.ceil(height / spacing) + 2;

  const particles: FieldParticle[] = [];
  let idx = 1;

  for (let r = -1; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      idx++;
      const jx = (hash01(idx * 3.17) - 0.5) * 0.88;
      const jy = (hash01(idx * 5.41) - 0.5) * 0.88;
      const nx = (c + 0.5 + jx) / cols;
      const ny = (r + 0.5 + jy) / rows;

      particles.push({
        nx,
        ny,
        phaseX: hash01(idx * 7.13) * Math.PI * 2,
        phaseY: hash01(idx * 11.29) * Math.PI * 2,
        speedX: 0.25 + hash01(idx * 13.7) * 0.45,
        speedY: 0.22 + hash01(idx * 17.9) * 0.42,
        ampX: 6 + hash01(idx * 19.3) * 14,
        ampY: 6 + hash01(idx * 23.1) * 14,
        sizeScale: 0.72 + hash01(idx * 29.3) * 0.58,
        angleJitter: (hash01(idx * 31.7) - 0.5) * 0.16,
        hueJitter: (hash01(idx * 37.1) - 0.5) * 18,
      });
    }
  }

  return particles;
}

/**
 * Farbverlauf rund um den Antigravity-Orb je nach Winkel:
 * - Oben-links / oben: Koralle, Rot-Orange, warmes Gold
 * - Links-unten: Magenta / Violett
 * - Rechts / unten: Google-Blau, Indigo, Königsblau
 */
function getOrbColor(angleRad: number, hueJitter: number, isDark: boolean): [number, number, number] {
  // Winkel in 0..1 umrechnen (oben-links ~ -2.35 rad)
  // Wir mappen gezielt: oben-links warm (Rot/Orange/Gelb), rechts/unten kühl (Blau/Indigo/Violett)
  const cosA = Math.cos(angleRad + 0.65); // -1 links-oben, +1 rechts-unten
  const sinA = Math.sin(angleRad + 0.65);

  // 0 = warm oben-links, 1 = blau rechts-unten
  const t = Math.max(0, Math.min(1, (cosA + 1) * 0.5 + hueJitter * 0.004));

  // Farb-Stops exakt angelehnt an die Antigravity-Website
  // Stop 0 (oben-links): Rot-Koralle (#e8453c) / Orange (#f2994a)
  // Stop 0.35 (oben / links-mitte): Violett-Magenta (#a855f7) oder Gold (#eab308)
  // Stop 0.7..1.0 (rechts / unten): Kräftiges Blau (#2563eb) & Indigo (#4338ca)
  let r: number;
  let g: number;
  let b: number;

  if (t < 0.32) {
    // Warmes Rot-Koralle -> Orange-Gold (oben-links)
    const k = t / 0.32;
    const isTop = sinA < 0;
    if (isTop) {
      // Koralle -> warmes Orange/Gold
      r = 232 + (240 - 232) * k;
      g = 68 + (152 - 68) * k;
      b = 62 + (46 - 62) * k;
    } else {
      // Koralle -> Rosa/Magenta-Violett
      r = 228 + (158 - 228) * k;
      g = 64 + (72 - 64) * k;
      b = 88 + (214 - 88) * k;
    }
  } else if (t < 0.65) {
    // Übergang zu Indigo / Violett-Blau
    const k = (t - 0.32) / 0.33;
    r = 148 + (66 - 148) * k;
    g = 86 + (110 - 86) * k;
    b = 224 + (244 - 224) * k;
  } else {
    // Tiefes Antigravity-Blau & Indigo (rechts & unten)
    const k = (t - 0.65) / 0.35;
    r = 66 + (45 - 66) * k;
    g = 110 + (82 - 110) * k;
    b = 244 + (228 - 244) * k;
  }

  if (isDark) {
    // Im Dark Mode leicht heller für gute Sichtbarkeit
    r = Math.min(255, r + 32);
    g = Math.min(255, g + 34);
    b = Math.min(255, b + 28);
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}

export function AmbientSphereBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const enabled = useSyncExternalStore(
    subscribeSphereSetting,
    getSphereClientSnapshot,
    getSphereServerSnapshot
  );
  const hydrated = useSyncExternalStore(
    subscribeHydrated,
    () => true,
    () => false
  );

  const handleToggle = () => {
    const next = !enabled;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
      window.dispatchEvent(new Event(STORAGE_EVENT));
    } catch {}
  };

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let particles = createParticleField(width, height);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = createParticleField(width, height);
    };

    resize();

    // Mauszeiger = Mittelpunkt des Orbs (weich nachgeführt)
    const orb = {
      active: false,
      targetX: width * 0.5,
      targetY: height * 0.44,
      x: width * 0.5,
      y: height * 0.44,
    };

    const handleMouseMove = (e: MouseEvent) => {
      orb.active = true;
      orb.targetX = e.clientX;
      orb.targetY = e.clientY;
    };

    const handleMouseLeave = () => {
      orb.active = false;
      orb.targetX = width * 0.5;
      orb.targetY = height * 0.44;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        orb.active = true;
        orb.targetX = e.touches[0].clientX;
        orb.targetY = e.touches[0].clientY;
      }
    };

    const handleTouchEnd = () => {
      orb.active = false;
    };

    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    document.addEventListener("mouseleave", handleMouseLeave);
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });

    let isDark = false;
    const updateTheme = () => {
      const htmlHasDark = document.documentElement.classList.contains("dark");
      const mediaDark =
        window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      isDark = htmlHasDark || mediaDark;
    };
    updateTheme();

    const darkMedia = window.matchMedia("(prefers-color-scheme: dark)");
    darkMedia.addEventListener?.("change", updateTheme);

    let rafId = 0;
    let time = 0;
    let lastTimestamp = performance.now();

    const renderFrame = (now: number) => {
      if (document.hidden) {
        lastTimestamp = now;
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
      lastTimestamp = now;
      if (!prefersReducedMotion) {
        time += dt;
      }

      ctx.clearRect(0, 0, width, height);

      // Ruhiges Schweben wenn Maus nicht aktiv, sonst direkt am Mauszeiger zentriert
      const idleX = width * 0.5 + Math.sin(time * 0.25) * Math.min(width * 0.12, 130);
      const idleY = height * 0.44 + Math.cos(time * 0.2) * Math.min(height * 0.06, 55);

      const desiredX = orb.active ? orb.targetX : idleX;
      const desiredY = orb.active ? orb.targetY : idleY;

      const lerp = orb.active ? 0.12 : 0.03;
      orb.x += (desiredX - orb.x) * lerp;
      orb.y += (desiredY - orb.y) * lerp;

      // Spürbares, lebendiges Pulsieren des gesamten Orbs (~4,3 Sekunden Zyklus)
      const pulse = 1 + Math.sin(time * 1.45) * 0.13;

      // Großer, eindrucksvoller Orb-Radius (wie auf antigravity.google)
      const baseMaxRadius = Math.min(width, height) * (width < 640 ? 0.62 : 0.58);
      const outerRadius = Math.max(240, Math.min(baseMaxRadius, 540)) * pulse;
      const innerClearRadius = outerRadius * 0.22;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        // Sanftes, unabhängiges Schweben jedes einzelnen Partikels
        const px = p.nx * width + Math.sin(time * p.speedX + p.phaseX) * p.ampX;
        const py = p.ny * height + Math.cos(time * p.speedY + p.phaseY) * p.ampY;

        const dx = px - orb.x;
        const dy = py - orb.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist >= outerRadius) {
          // Außerhalb des Orbs: nur winziger, extrem dezenter Hintergrund-Staubpunkt
          ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.11)";
          ctx.beginPath();
          ctx.arc(px, py, 0.85 * p.sizeScale, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        // Normalisierte Entfernung im Orb (0 = Maus-Zentrum, 1 = äußerer Rand)
        const norm = dist / outerRadius;

        // Weiches Kugel-/Ring-Intensitätsprofil:
        // Ganz im Zentrum leicht luftiger (so wie um den Text/Cursor), in der breiten Sphäre am kräftigsten,
        // zum äußeren Rand hin sanft ausblendend
        const outerFade = Math.pow(1 - norm, 1.15);
        const innerSoft =
          dist < innerClearRadius
            ? 0.28 + 0.72 * (dist / Math.max(innerClearRadius, 1))
            : 1;
        const intensity = Math.max(0, Math.min(1, outerFade * innerSoft));

        // Sanfte radiale Ausdehnung (Kugel-Wölbung um den Mauszeiger, pulsiert leicht mit)
        const angle = Math.atan2(dy, dx);
        const bulge = Math.sin(norm * Math.PI) * 24 * pulse;
        const drawX = px + Math.cos(angle) * bulge;
        const drawY = py + Math.sin(angle) * bulge;

        // Farbe je nach Position im Orb (warm oben-links, blau/indigo rechts-unten)
        const [r, g, b] = getOrbColor(angle, p.hueJitter, isDark);

        // Feine, kleine längliche Partikel-Striche radial nach außen ausgerichtet (wie im Screenshot!)
        const length = (1.6 + intensity * 6.8) * p.sizeScale;
        const thickness = (0.95 + intensity * 1.05) * p.sizeScale;
        const alpha = (isDark ? 0.16 : 0.12) + intensity * (isDark ? 0.72 : 0.76);

        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.rotate(angle + p.angleJitter);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;

        // Abgerundete kleine Partikel-Kapsel / Strich (mit sicherem Fallback für ältere Android WebViews)
        const halfL = length * 0.5;
        const halfT = thickness * 0.5;
        if (typeof ctx.roundRect === "function") {
          ctx.beginPath();
          ctx.roundRect(-halfL, -halfT, length, thickness, halfT);
          ctx.fill();
        } else {
          ctx.fillRect(-halfL, -halfT, length, thickness);
        }
        ctx.restore();
      }

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseleave", handleMouseLeave);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      darkMedia.removeEventListener?.("change", updateTheme);
    };
  }, [enabled]);

  return (
    <>
      {enabled && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none select-none"
        />
      )}

      {/* Kleiner, unauffälliger Ein/Aus-Knopf unten rechts für alle Benutzer */}
      {hydrated && (
        <button
          type="button"
          onClick={handleToggle}
          aria-pressed={enabled}
          title={
            enabled
              ? "Hintergrund-Sphäre ausschalten"
              : "Hintergrund-Sphäre einschalten"
          }
          className={`fixed bottom-3 right-3 z-40 h-7 px-2 rounded-full border text-[10px] font-medium flex items-center gap-1.5 backdrop-blur-xs transition-all cursor-pointer select-none ${
            enabled
              ? "bg-white/60 dark:bg-zinc-900/60 border-zinc-200/80 dark:border-zinc-800/80 text-zinc-500 dark:text-zinc-400 opacity-45 hover:opacity-100 hover:text-indigo-600 dark:hover:text-indigo-300 shadow-2xs"
              : "bg-zinc-100/70 dark:bg-zinc-900/70 border-zinc-200/70 dark:border-zinc-800/70 text-zinc-400 dark:text-zinc-500 opacity-40 hover:opacity-100"
          }`}
        >
          <Sparkles
            className={`w-3 h-3 shrink-0 ${
              enabled ? "text-indigo-500/80 dark:text-indigo-400/80" : "opacity-50"
            }`}
          />
          <span className="hidden sm:inline">{enabled ? "Effekt an" : "Effekt aus"}</span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              enabled ? "bg-indigo-500/80" : "bg-zinc-400/60"
            }`}
          />
        </button>
      )}
    </>
  );
}
