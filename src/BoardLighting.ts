import type { BoardModel } from './BoardModel';

export type LightingEffect = 'glow' | 'pulse' | 'rainbow';

export interface LightingState {
  intensity: number; // 0-1
  effect: LightingEffect;
}

export class BoardLighting {
  private holes = new Map<number, LightingState>();
  private zones = new Map<number, LightingState>();

  /**
   * Set lighting for holes of a specific point value
   * @param points Hole point value (1, 3, 5)
   * @param intensity Light intensity (0-1, 0 = off)
   * @param effect Lighting effect type
   */
  setHoleLighting(points: number, intensity: number = 0, effect: LightingEffect = 'glow') {
    if (intensity <= 0) {
      this.holes.delete(points);
    } else {
      this.holes.set(points, { intensity: Math.max(0, Math.min(1, intensity)), effect });
    }
  }

  /**
   * Set lighting for score zones (chevrons)
   * @param points Zone point value (1, 3, 5)
   * @param intensity Light intensity (0-1, 0 = off)
   * @param effect Lighting effect type
   */
  setZoneLighting(points: number, intensity: number = 0, effect: LightingEffect = 'glow') {
    if (intensity <= 0) {
      this.zones.delete(points);
    } else {
      this.zones.set(points, { intensity: Math.max(0, Math.min(1, intensity)), effect });
    }
  }

  /**
   * Clear all lighting
   */
  clearAll() {
    this.holes.clear();
    this.zones.clear();
  }

  /**
   * Draw a hole with lighting effects
   */
  drawHoleWithLighting(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, pts: number) {
    const lighting = this.holes.get(pts);

    // Draw outer ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#140f0b';
    ctx.fill();

    // Draw lighting glow if active
    if (lighting && lighting.intensity > 0) {
      ctx.save();
      const alpha = lighting.intensity;
      const now = performance.now();

      let glowColor = '#ffffff';
      let pulseIntensity = 1;

      if (lighting.effect === 'pulse') {
        pulseIntensity = 0.7 + 0.3 * Math.sin(now * 0.008);
      } else if (lighting.effect === 'rainbow') {
        // For marquee effect, cycle the brightness based on hole position
        const marqueeSpeed = 0.002; // Slower for smoother effect
        const phaseOffset = pts === 1 ? 0 : pts === 3 ? 2.1 : 4.2; // Stagger the phases
        const marqueeCycle = (now * marqueeSpeed + phaseOffset) % (Math.PI * 2);

        // Use sine wave to create the traveling light effect
        const marqueeIntensity = 0.3 + 0.7 * Math.max(0, Math.sin(marqueeCycle));

        const hue = (now * 0.3) % 360;
        glowColor = `hsl(${hue}, 100%, 70%)`;
        pulseIntensity = marqueeIntensity;
      }

      // Create radial gradient for glow
      const gradient = ctx.createRadialGradient(cx, cy, r, cx, cy, r + 15);
      if (lighting.effect === 'rainbow') {
        // For rainbow effect, use the colored gradient - just use the HSL color directly
        gradient.addColorStop(0, glowColor.replace('hsl', 'hsla').replace(')', `, ${alpha * pulseIntensity * 0.8})`));
        gradient.addColorStop(0.5, glowColor.replace('hsl', 'hsla').replace(')', `, ${alpha * pulseIntensity * 0.3})`));
        gradient.addColorStop(1, glowColor.replace('hsl', 'hsla').replace(')', `, 0)`));
      } else {
        // White glow for normal effects
        const baseIntensity = alpha * pulseIntensity;
        gradient.addColorStop(0, `rgba(255, 255, 255, ${baseIntensity * 0.9})`);
        gradient.addColorStop(0.5, `rgba(255, 255, 255, ${baseIntensity * 0.4})`);
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }

      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 15, 0, Math.PI * 2);
      ctx.fill();

      // For high intensity glow (double hits), fill the hole interior with bright white
      if (lighting.effect === 'glow' && lighting.intensity >= 1.0) {
        ctx.fillStyle = `rgba(255, 255, 255, 0.6)`;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); // Slightly smaller to leave black rim
        ctx.fill();
      }

      // Draw bright rim
      ctx.strokeStyle = lighting.effect === 'rainbow' ? glowColor : '#ffffff';
      ctx.lineWidth = 2;
      ctx.globalAlpha = alpha * pulseIntensity;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }

    // Draw hole interior
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
  }

  /**
   * Draw a chevron with lighting effects
   */
  drawChevronWithLighting(ctx: CanvasRenderingContext2D, slab: any, ny: number, leftEdge: number, rightEdge: number, apexDepth: number, points: number) {
    const y = slab.y + ny * slab.h;
    const lighting = this.zones.get(points);

    // Draw lighting glow behind chevron if active
    if (lighting && lighting.intensity > 0) {
      ctx.save();
      const alpha = lighting.intensity;
      const now = performance.now();

      let glowColor = '#ffffff';
      let pulseIntensity = 1;

      if (lighting.effect === 'pulse') {
        pulseIntensity = 0.7 + 0.3 * Math.sin(now * 0.008);
      } else if (lighting.effect === 'rainbow') {
        // For marquee effect, cycle the brightness based on zone position
        const marqueeSpeed = 0.002; // Same speed as holes
        const phaseOffset = points === 1 ? 0 : points === 3 ? 2.1 : 4.2; // Same stagger
        const marqueeCycle = (now * marqueeSpeed + phaseOffset) % (Math.PI * 2);

        // Use sine wave to create the traveling light effect
        const marqueeIntensity = 0.3 + 0.7 * Math.max(0, Math.sin(marqueeCycle));

        const hue = (now * 0.3) % 360;
        glowColor = `hsl(${hue}, 100%, 70%)`;
        pulseIntensity = marqueeIntensity;
      }

      // Create chevron path for glow
      ctx.beginPath();
      ctx.moveTo(slab.x + slab.w * leftEdge, y);
      ctx.lineTo(slab.x + slab.w * 0.50, y + slab.h * apexDepth);
      ctx.lineTo(slab.x + slab.w * rightEdge, y);

      // Draw glowing stroke
      ctx.strokeStyle = lighting.effect === 'rainbow' ? glowColor : '#ffffff';
      ctx.lineWidth = 8;
      ctx.globalAlpha = alpha * pulseIntensity * 0.6;
      ctx.stroke();

      // Draw inner bright line
      ctx.strokeStyle = lighting.effect === 'rainbow' ? glowColor : '#ffffff';
      ctx.lineWidth = 3;
      ctx.globalAlpha = alpha * pulseIntensity;
      ctx.stroke();

      ctx.restore();
    }

    // Draw regular chevron
    ctx.beginPath();
    ctx.moveTo(slab.x + slab.w * leftEdge, y);
    ctx.lineTo(slab.x + slab.w * 0.50, y + slab.h * apexDepth);
    ctx.lineTo(slab.x + slab.w * rightEdge, y);
    ctx.stroke();
  }
}