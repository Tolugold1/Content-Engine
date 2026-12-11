"use client";

import { useEffect } from "react";

const SIZE = 64;
const FPS = 12;
const TURN_SECONDS = 3;

/** Draws one frame of the gold coin at `angle` radians around its vertical axis. */
function drawCoin(ctx: CanvasRenderingContext2D, angle: number) {
  const radius = SIZE / 2 - 2;
  const squash = Math.max(0.12, Math.abs(Math.cos(angle)));
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.scale(squash, 1);

  const face = ctx.createRadialGradient(-radius * 0.3, -radius * 0.4, 2, 0, 0, radius);
  face.addColorStop(0, "#fbeab0");
  face.addColorStop(0.45, "#d4af37");
  face.addColorStop(1, "#7a5c18");
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = face;
  ctx.fill();
  ctx.lineWidth = 3 / squash;
  ctx.strokeStyle = "#8c6b1f";
  ctx.stroke();

  // The G faces the viewer on both sides, so it never reads mirrored.
  ctx.fillStyle = "#2a1f06";
  ctx.font = "800 40px 'Mulish Variable', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("G", 0, 14);
  ctx.restore();
}

function setFavicon(href: string) {
  let links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
  if (links.length === 0) {
    const link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
    links = [link];
  }
  for (const link of links) {
    link.type = "image/png";
    link.removeAttribute("sizes");
    link.href = href;
  }
}

/** Spins the gold G coin in the browser tab. Static if the visitor prefers reduced motion; paused while the tab is hidden. */
export function SpinningFavicon() {
  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const render = (angle: number) => {
      drawCoin(ctx, angle);
      setFavicon(canvas.toDataURL("image/png"));
    };

    render(0);
    if (reducedMotion) return;

    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const seconds = (performance.now() - startedAt) / 1000;
      render((seconds / TURN_SECONDS) * Math.PI * 2);
    }, 1000 / FPS);
    return () => window.clearInterval(timer);
  }, []);

  return null;
}
