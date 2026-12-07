"use client";

import React, { useEffect, useRef } from "react";

interface SpherePoint {
  // Exakte Position auf der Einheitskugel (r = 1)
  bx: number;
  by: number;
  bz: number;
  phase: number;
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

/**
 * Erzeugt eine gleichmäßig verteilte, reine Fibonacci-Kugeloberfläche (r = 1)
 * für eine klar erkennbare, geometrisch saubere 3D-Kugelform.
 */
function createPureSpherePoints(count: number): SpherePoint[] {
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    // Gleichmäßige Verteilung von Pol zu Pol
    const y = 1 - ((i + 0.5) / count) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;

    points.push({
      bx: Math.cos(theta) * radiusAtY,
      by: y,
      bz: Math.sin(theta) * radiusAtY,
      phase: (i * 0.29) % (Math.PI * 2),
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

    // Dichtere, feine Punkte für eine sehr klare Kugel-Silhouette
    const sphereCount = width < 640 ? 280 : 480;
    const points = createPureSpherePoints(sphereCount);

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

    // Mittelpunkt folgt direkt dem Mauszeiger (sanft geglättet)
    const pointer = {
      active: false,
      targetX: width * 0.5,
      targetY: height * 0.32,
      centerX: width * 0.5,
      centerY: height * 0.32,
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointer.active = true;
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
    };

    const handleMouseLeave = () => {
      pointer.active = false;
      pointer.targetX = width * 0.5;
      pointer.targetY = height * 0.32;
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

      // Wenn Maus im Fenster: Mauszeiger ist direkt der Mittelpunkt der Kugel
      const idleX = width * 0.5 + Math.sin(time * 0.3) * Math.min(width * 0.08, 80);
      const idleY = height * 0.32 + Math.cos(time * 0.24) * Math.min(height * 0.04, 35);

      const desiredX = pointer.active ? pointer.targetX : idleX;
      const desiredY = pointer.active ? pointer.targetY : idleY;

      // Direktes, aber seidenweiches Folgen zum Mauszeiger als Zentrum
      const followSpeed = pointer.active ? 0.16 : 0.04;
      pointer.centerX += (desiredX - pointer.centerX) * followSpeed;
      pointer.centerY += (desiredY - pointer.centerY) * followSpeed;

      // Langsames, sanftes Pulsieren (Atemzyklus ca. 7 Sekunden)
      const pulseWave = Math.sin(time * 0.9);
      const pulseRadiusScale = 1 + pulseWave * 0.055;
      const pulseAlphaBoost = 0.92 + ((pulseWave + 1) * 0.5) * 0.22;

      const baseRadius = Math.min(width, height) * (width < 640 ? 0.3 : 0.25);
      const radius = Math.max(125, Math.min(baseRadius, 240)) * pulseRadiusScale;
      const perspective = radius * 3.4;

      // Ruhige, gleichmäßige 3D-Kugelrotation
      const rotY = time * 0.22;
      const rotX = 0.28 + Math.sin(time * 0.16) * 0.18;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      const palette = isDark ? DARK_COLORS : LIGHT_COLORS;

      // Sehr dezenter kugelförmiger Lichtschein im Zentrum der Sphäre
      const glow = ctx.createRadialGradient(
        pointer.centerX,
        pointer.centerY,
        radius * 0.08,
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
        glow.addColorStop(0.65, "rgba(6, 182, 212, 0.022)");
        glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pointer.centerX, pointer.centerY, radius * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Alle Punkte streng auf der 3D-Kugeloberfläche projizieren & nach Tiefe sortieren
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

        // Minimales individuelles Mikropulsieren (hält die Kugelform perfekt rund)
        const microScale = 1 + Math.sin(time * 1.1 + p.phase) * 0.012;
        const px = p.bx * radius * microScale;
        const py = p.by * radius * microScale;
        const pz = p.bz * radius * microScale;

        // Rotation um Y-Achse
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;

        // Rotation um X-Achse
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        const scale = perspective / (perspective - z2);
        const sx = pointer.centerX + x1 * scale;
        const sy = pointer.centerY + y2 * scale;

        // Plastische 3D-Kugel-Tiefenschattierung: vorne klarer, hinten sanfter
        // zNorm: 0 = ganz hinten (-radius), 1 = ganz vorne (+radius)
        const zNorm = Math.max(0, Math.min(1, (z2 + radius) / (radius * 2)));
        const easedDepth = Math.pow(zNorm, 1.35);

        // Kleine, feine Punkte (~0.65 px hinten bis ~1.65 px vorne)
        const dotSize = (0.65 + easedDepth * 0.95) * Math.min(scale, 1.2);
        const baseAlpha = isDark ? 0.1 + easedDepth * 0.52 : 0.08 + easedDepth * 0.44;
        const alpha = Math.min(0.75, baseAlpha * pulseAlphaBoost);

        const [r, g, b] = palette[p.colorIndex];
        projected.push({
          sx,
          sy,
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
