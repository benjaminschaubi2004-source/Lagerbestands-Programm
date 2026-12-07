"use client";

import React, { useEffect, useRef } from "react";

interface SpherePoint {
  // Basisposition auf der Einheitskugel (r = 1)
  bx: number;
  by: number;
  bz: number;
  // Individuelle organische Bewegungsparameter (damit die Punkte nicht starr wirken)
  phaseA: number;
  phaseB: number;
  speedA: number;
  speedB: number;
  radialSpread: number;
  lagFactor: number;
  // Aktuelle weiche Bildschirm-Position für individuelles Nachschweben
  curX: number;
  curY: number;
  initialized: boolean;
  colorIndex: number;
}

// Feine Antigravity-Farbpalette (Indigo, Blau, Cyan, Violett)
const LIGHT_COLORS: Array<[number, number, number]> = [
  [79, 70, 229],   // Indigo 600
  [37, 99, 235],   // Blue 600
  [6, 182, 212],   // Cyan 500
  [124, 58, 237],  // Violet 600
  [59, 130, 246],  // Blue 500
];

const DARK_COLORS: Array<[number, number, number]> = [
  [129, 140, 248], // Indigo 400
  [96, 165, 250],  // Blue 400
  [34, 211, 238],  // Cyan 400
  [167, 139, 250], // Violet 400
  [56, 189, 248],  // Sky 400
];

// Deterministischer Pseudo-Zufallswert (0..1) für organische, aber reproduzierbare Verteilung
function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Erzeugt eine große, luftige 3D-Kugel mit organisch verteilten, leicht
 * unabhängig schwebenden Punkten (kein starres Gitter).
 */
function createOrganicSpherePoints(count: number): SpherePoint[] {
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    // Fibonacci-Basis mit leichtem organischem Jitter, damit es nicht starr-geometrisch klebt
    const baseY = 1 - ((i + 0.5) / count) * 2;
    const jitterY = (hash01(i * 3.1) - 0.5) * 0.09;
    const y = Math.max(-0.98, Math.min(0.98, baseY + jitterY));
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (hash01(i * 7.3) - 0.5) * 0.28;

    // Leichte Schalentiefe (0.90 bis 1.12) → klar kugelförmig, aber luftig und räumlich
    const radialSpread = 0.9 + hash01(i * 11.7) * 0.22;

    points.push({
      bx: Math.cos(theta) * radiusAtY,
      by: y,
      bz: Math.sin(theta) * radiusAtY,
      phaseA: hash01(i * 17.3) * Math.PI * 2,
      phaseB: hash01(i * 23.9) * Math.PI * 2,
      speedA: 0.55 + hash01(i * 5.7) * 0.65,
      speedB: 0.4 + hash01(i * 13.1) * 0.55,
      radialSpread,
      // Jeder Punkt folgt der Maus mit leicht unterschiedlicher Trägheit (weicher Schwarm-Effekt)
      lagFactor: 0.065 + hash01(i * 19.3) * 0.095,
      curX: 0,
      curY: 0,
      initialized: false,
      colorIndex: i % LIGHT_COLORS.length,
    });
  }

  return points;
}

export function AmbientSphereBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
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

    // Luftigere Punktanzahl auf großer Kugel → mehr Abstand zwischen den einzelnen Punkten
    const sphereCount = width < 640 ? 220 : 360;
    const points = createOrganicSpherePoints(sphereCount);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    // Mauszeiger ist der Mittelpunkt der Sphäre
    const pointer = {
      active: false,
      targetX: width * 0.5,
      targetY: height * 0.38,
      centerX: width * 0.5,
      centerY: height * 0.38,
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointer.active = true;
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
    };

    const handleMouseLeave = () => {
      pointer.active = false;
      pointer.targetX = width * 0.5;
      pointer.targetY = height * 0.38;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        pointer.active = true;
        pointer.targetX = e.touches[0].clientX;
        pointer.targetY = e.touches[0].clientY;
      }
    };

    const handleTouchEnd = () => {
      pointer.active = false;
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

      // Wenn Maus im Fenster: Mauszeiger ist der Mittelpunkt der Sphäre
      const idleX = width * 0.5 + Math.sin(time * 0.28) * Math.min(width * 0.08, 90);
      const idleY = height * 0.38 + Math.cos(time * 0.22) * Math.min(height * 0.04, 40);

      const desiredX = pointer.active ? pointer.targetX : idleX;
      const desiredY = pointer.active ? pointer.targetY : idleY;

      const followSpeed = pointer.active ? 0.14 : 0.035;
      pointer.centerX += (desiredX - pointer.centerX) * followSpeed;
      pointer.centerY += (desiredY - pointer.centerY) * followSpeed;

      // Langsames, sanftes Pulsieren (Atemzyklus ~7 Sekunden)
      const pulseWave = Math.sin(time * 0.85);
      const pulseRadiusScale = 1 + pulseWave * 0.06;
      const pulseAlphaBoost = 0.9 + ((pulseWave + 1) * 0.5) * 0.24;

      // Deutlich größere Sphäre
      const baseRadius = Math.min(width, height) * (width < 640 ? 0.44 : 0.42);
      const radius = Math.max(190, Math.min(baseRadius, 410)) * pulseRadiusScale;
      const perspective = radius * 3.2;

      // Ruhige 3D-Kugelrotation
      const rotY = time * 0.19;
      const rotX = 0.26 + Math.sin(time * 0.14) * 0.18;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      const palette = isDark ? DARK_COLORS : LIGHT_COLORS;

      // Dezenter weicher Lichtschein in der Mitte der Kugel
      const glow = ctx.createRadialGradient(
        pointer.centerX,
        pointer.centerY,
        radius * 0.06,
        pointer.centerX,
        pointer.centerY,
        radius * 1.15
      );
      if (isDark) {
        glow.addColorStop(0, "rgba(99, 102, 241, 0.075)");
        glow.addColorStop(0.65, "rgba(56, 189, 248, 0.03)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        glow.addColorStop(0, "rgba(79, 70, 229, 0.05)");
        glow.addColorStop(0.65, "rgba(6, 182, 212, 0.02)");
        glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pointer.centerX, pointer.centerY, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();

      const projected: Array<{
        sx: number;
        sy: number;
        z: number;
        size: number;
        alpha: number;
        r: number;
        g: number;
        b: number;
      }> = [];

      for (let i = 0; i < points.length; i++) {
        const p = points[i];

        // Sanftes, unabhängiges Atmen & Driften jedes Punktes (nicht starr zusammengeschweißt)
        const driftR =
          p.radialSpread + Math.sin(time * p.speedA + p.phaseA) * 0.065;
        const driftTangential = Math.cos(time * p.speedB + p.phaseB) * 0.045;

        const px = (p.bx + -p.bz * driftTangential) * radius * driftR;
        const py = (p.by + Math.sin(time * p.speedB + p.phaseA) * 0.04) * radius * driftR;
        const pz = (p.bz + p.bx * driftTangential) * radius * driftR;

        // Rotation um Y-Achse
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;

        // Rotation um X-Achse
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        const scale = perspective / (perspective - z2);
        const targetSx = pointer.centerX + x1 * scale;
        const targetSy = pointer.centerY + y2 * scale;

        // Individuelles Nachschweben beim Bewegen der Maus → lebendiger Schwarm statt starrer Block
        if (!p.initialized || prefersReducedMotion) {
          p.curX = targetSx;
          p.curY = targetSy;
          p.initialized = true;
        } else {
          p.curX += (targetSx - p.curX) * p.lagFactor;
          p.curY += (targetSy - p.curY) * p.lagFactor;
        }

        // Plastische 3D-Kugel-Tiefenschattierung
        const zNorm = Math.max(0, Math.min(1, (z2 + radius * 1.15) / (radius * 2.3)));
        const easedDepth = Math.pow(zNorm, 1.3);

        // Feine, kleine Punkte (~0.7 px hinten bis ~1.7 px vorne)
        const dotSize = (0.7 + easedDepth * 0.98) * Math.min(scale, 1.2);
        const baseAlpha = isDark ? 0.1 + easedDepth * 0.52 : 0.08 + easedDepth * 0.44;
        const alpha = Math.min(0.76, baseAlpha * pulseAlphaBoost);

        const [r, g, b] = palette[p.colorIndex];
        projected.push({
          sx: p.curX,
          sy: p.curY,
          z: z2,
          size: dotSize,
          alpha,
          r,
          g,
          b,
        });
      }

      projected.sort((a, b) => a.z - b.z);

      for (let i = 0; i < projected.length; i++) {
        const pt = projected[i];
        ctx.fillStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${pt.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, pt.size, 0, Math.PI * 2);
        ctx.fill();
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
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none"
    />
  );
}
