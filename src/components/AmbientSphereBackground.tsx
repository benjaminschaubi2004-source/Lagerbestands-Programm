"use client";

import React, { useEffect, useRef } from "react";

interface SpherePoint {
  // Normalisierte Fibonacci-Position auf der Einheitskugel
  bx: number;
  by: number;
  bz: number;
  phase: number;
  sizeFactor: number;
  colorIndex: number;
  isHalo: boolean;
}

// Antigravity-inspirierte Farbpalette (Indigo, Blau, Cyan, Violett, Akzent-Rose)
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

function createFibonacciSpherePoints(sphereCount: number, haloCount: number): SpherePoint[] {
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < sphereCount; i++) {
    const y = 1 - (i / (sphereCount - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;

    points.push({
      bx: Math.cos(theta) * radiusAtY,
      by: y,
      bz: Math.sin(theta) * radiusAtY,
      phase: (i * 0.37) % (Math.PI * 2),
      sizeFactor: 0.75 + ((i * 19) % 10) * 0.05,
      colorIndex: i % LIGHT_COLORS.length,
      isHalo: false,
    });
  }

  // Sanfter äußerer Partikel-Halo um die Sphäre
  for (let i = 0; i < haloCount; i++) {
    const y = (Math.sin(i * 1.7) * 0.85);
    const radiusAtY = Math.sqrt(Math.max(0.05, 1 - y * y));
    const theta = goldenAngle * (i + sphereCount) * 1.3;
    const dist = 1.18 + ((i * 13) % 10) * 0.045;

    points.push({
      bx: Math.cos(theta) * radiusAtY * dist,
      by: y * dist,
      bz: Math.sin(theta) * radiusAtY * dist,
      phase: (i * 0.61) % (Math.PI * 2),
      sizeFactor: 0.55 + ((i * 7) % 10) * 0.04,
      colorIndex: (i + 2) % LIGHT_COLORS.length,
      isHalo: true,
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

    const sphereCount = width < 640 ? 210 : 340;
    const haloCount = width < 640 ? 45 : 85;
    const points = createFibonacciSpherePoints(sphereCount, haloCount);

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

    // Maus-Zustand (sanft interpoliert, startet oben-mittig)
    const pointer = {
      active: false,
      targetX: width * 0.5,
      targetY: height * 0.28,
      x: width * 0.5,
      y: height * 0.28,
      centerX: width * 0.5,
      centerY: height * 0.3,
      vx: 0,
      vy: 0,
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointer.active = true;
      pointer.targetX = e.clientX;
      pointer.targetY = e.clientY;
    };

    const handleMouseLeave = () => {
      pointer.active = false;
      pointer.targetX = width * 0.5;
      pointer.targetY = height * 0.28;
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

      // Sanftes Folgen der Maus + ruhiges Eigen-Schweben wenn inaktiv
      const idleX = width * 0.5 + Math.sin(time * 0.35) * Math.min(width * 0.12, 120);
      const idleY = height * 0.3 + Math.cos(time * 0.28) * Math.min(height * 0.06, 50);

      const desiredPointerX = pointer.active ? pointer.targetX : idleX;
      const desiredPointerY = pointer.active ? pointer.targetY : idleY;

      pointer.x += (desiredPointerX - pointer.x) * 0.09;
      pointer.y += (desiredPointerY - pointer.y) * 0.09;

      // Sphären-Zentrum folgt der Maus sanft wie ein magnetisches Antigravity-Feld
      const desiredCenterX = pointer.active
        ? width * 0.5 + (pointer.x - width * 0.5) * 0.52
        : idleX;
      const desiredCenterY = pointer.active
        ? height * 0.32 + (pointer.y - height * 0.32) * 0.45
        : idleY;

      pointer.centerX += (desiredCenterX - pointer.centerX) * 0.055;
      pointer.centerY += (desiredCenterY - pointer.centerY) * 0.055;

      const baseRadius = Math.min(width, height) * (width < 640 ? 0.36 : 0.33);
      const radius = Math.max(150, Math.min(baseRadius, 310));
      const perspective = radius * 3.1;

      // Sanfte 3D-Rotation (reagiert zusätzlich subtil auf Mausposition)
      const tiltY = ((pointer.x - width * 0.5) / Math.max(width, 1)) * 0.65;
      const tiltX = ((pointer.y - height * 0.5) / Math.max(height, 1)) * 0.45;
      const rotY = time * 0.22 + tiltY;
      const rotX = Math.sin(time * 0.18) * 0.25 - tiltX;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      const palette = isDark ? DARK_COLORS : LIGHT_COLORS;
      const interactionRadius = radius * 0.85;

      // Sehr subtiler weicher Lichtschimmer hinter der Sphäre
      const glow = ctx.createRadialGradient(
        pointer.centerX,
        pointer.centerY,
        radius * 0.05,
        pointer.centerX,
        pointer.centerY,
        radius * 1.35
      );
      if (isDark) {
        glow.addColorStop(0, "rgba(99, 102, 241, 0.09)");
        glow.addColorStop(0.55, "rgba(56, 189, 248, 0.04)");
        glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        glow.addColorStop(0, "rgba(79, 70, 229, 0.06)");
        glow.addColorStop(0.55, "rgba(6, 182, 212, 0.03)");
        glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Punkte in 3D transformieren, sortieren (hinten -> vorne) & zeichnen
      const projected: Array<{
        sx: number;
        sy: number;
        z: number;
        size: number;
        alpha: number;
        r: number;
        g: number;
        b: number;
        stretch: number;
        angle: number;
      }> = [];

      for (let i = 0; i < points.length; i++) {
        const p = points[i];

        // Organisches Atmen / Wellenbewegung auf der Kugeloberfläche
        const wave = 1 + Math.sin(time * 1.45 + p.phase + p.by * 2.5) * 0.045;
        const px = p.bx * radius * wave;
        const py = p.by * radius * wave;
        const pz = p.bz * radius * wave;

        // Rotation um Y-Achse
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;

        // Rotation um X-Achse
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        const scale = perspective / (perspective - z2);
        let sx = pointer.centerX + x1 * scale;
        let sy = pointer.centerY + y2 * scale;

        // Maus-Kraftfeld: Punkte nahe der Maus wölben sich weich auf und richten sich aus
        let boost = 0;
        let angle = 0;
        if (pointer.active) {
          const dx = sx - pointer.x;
          const dy = sy - pointer.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < interactionRadius && dist > 0.001) {
            const norm = 1 - dist / interactionRadius;
            boost = norm * norm;
            const push = boost * 22 * scale;
            sx += (dx / dist) * push;
            sy += (dy / dist) * push;
            angle = Math.atan2(dy, dx);
          }
        }

        // Tiefenabhängige Helligkeit & Größe
        const depthNorm = (z2 + radius * 1.3) / (radius * 2.6);
        const clampedDepth = Math.max(0.08, Math.min(1, depthNorm));
        const baseAlpha = p.isHalo ? 0.14 : isDark ? 0.42 : 0.36;
        const alpha = Math.min(0.85, baseAlpha * clampedDepth + boost * (isDark ? 0.42 : 0.34));
        const dotSize = (p.sizeFactor * (1.2 + clampedDepth * 1.65) + boost * 1.5) * Math.min(scale, 1.35);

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
          stretch: 1 + boost * 1.35,
          angle,
        });
      }

      projected.sort((a, b) => a.z - b.z);

      for (let i = 0; i < projected.length; i++) {
        const pt = projected[i];
        ctx.fillStyle = `rgba(${pt.r}, ${pt.g}, ${pt.b}, ${pt.alpha.toFixed(3)})`;

        if (pt.stretch > 1.08) {
          // Leicht länglicher Antigravity-Partikelstrich bei Maus-Interaktion
          ctx.save();
          ctx.translate(pt.sx, pt.sy);
          ctx.rotate(pt.angle);
          ctx.beginPath();
          ctx.ellipse(0, 0, pt.size * pt.stretch, pt.size * 0.78, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, pt.size, 0, Math.PI * 2);
          ctx.fill();
        }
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
