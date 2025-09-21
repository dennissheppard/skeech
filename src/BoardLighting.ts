import type { BoardModel } from './BoardModel';

export type LightingEffect = 'glow' | 'pulse' | 'rainbow';

export interface LightingState {
  intensity: number; // 0-1 (brightness level)
  effect: LightingEffect;
}

/**
 * BoardLighting - Controls all pinball-style lighting effects
 *
 * CUSTOMIZATION GUIDE:
 *
 * 🌈 HOLE RAINBOW EFFECTS (lines ~109-117):
 *   - marqueeSpeed: Controls how fast colors travel (0.2 = slower, 0.5 = faster)
 *   - phaseOffset: Staggers timing between 1pt, 3pt, 5pt holes
 *   - hue speed: (now * 0.3) - higher = faster color cycling
 *
 * 🎪 PERIMETER CHASER (lines ~235-245):
 *   - chaserSpeed: How fast lights chase around (0.003 = slow, 0.01 = fast)
 *   - lightSpacing: Distance between lights (25 = normal, 15 = dense, 40 = sparse)
 *   - lightSize: Radius of each light (4 = normal, 2 = small, 8 = large)
 *   - Color cycling: (now * 0.2 + i * 30) - adjust speed and spacing
 *
 * ✨ PULSE EFFECTS (line ~106):
 *   - Pulse speed: Math.sin(now * 0.008) - higher = faster pulsing
 *   - Pulse range: 0.7 + 0.3 * - adjusts min/max brightness
 *
 * 💡 GLOW INTENSITY (lines ~63-124):
 *   - Base intensity: Set via setHoleLighting(points, intensity, effect)
 *   - Rim brightness: globalAlpha controls outer glow strength
 */
export class BoardLighting {
  private holes = new Map<number, LightingState>();
  private zones = new Map<number, LightingState>();
  private showInProgress = false;
  private showStartTime = 0;
  private chaserEnabled = false;

  // 📝 PINBALL TEXT MESSAGING SYSTEM
  private messageQueue: Array<{
    text: string;
    x: number;
    y: number;
    intensity: number;
    color: string;
    fontSize: number;
    startTime: number;
    duration: number;
    effect: 'glow' | 'pulse' | 'fade';
  }> = [];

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
   * 🎪 START PINBALL LIGHT SHOW
   *
   * CUSTOMIZATION: Adjust the intensity values and effects here
   * - Hole intensity: 0.8 = bright, 0.5 = medium, 1.0 = maximum
   * - Zone intensity: Usually 0.6-0.8 (slightly dimmer than holes)
   * - Effect types: 'rainbow' | 'pulse' | 'glow'
   */
  startPinballShow() {
    this.showInProgress = true;
    this.chaserEnabled = true;
    this.showStartTime = performance.now();

    // 🍺 GRUNGY BAR PINBALL LIGHTING: Subdued intensities for authentic feel
    // Grungy values: 0.3-0.5 = dim bar lighting, 0.6-0.8 = normal, 0.9+ = arcade bright
    [1, 3, 5].forEach(points => {
      this.setHoleLighting(points, 0.4, 'rainbow');  // 0.4 = dim grungy glow
      this.setZoneLighting(points, 0.3, 'rainbow');  // 0.3 = very subtle chevrons
    });
  }

  /**
   * Stop the light show (called when player starts rolling)
   */
  stopPinballShow() {
    this.showInProgress = false;
    this.chaserEnabled = false;
    this.clearAll();
  }

  /**
   * Check if light show is active
   */
  isShowActive(): boolean {
    return this.showInProgress;
  }

  /**
   * 💬 SHOW PINBALL MESSAGE - Display glowing text on the board
   *
   * @param text Message to display
   * @param x X position (0-1 as fraction of board width, or absolute pixels)
   * @param y Y position (0-1 as fraction of board height, or absolute pixels)
   * @param options Customization options
   */
  showMessage(text: string, x: number, y: number, options: {
    duration?: number;        // How long to show (ms), default 2000
    fontSize?: number;        // Text size, default 24
    color?: string;          // 'amber' | 'red' | 'blue' | 'green' | 'white' | hsl() string
    effect?: 'glow' | 'pulse' | 'fade';  // Animation effect
    intensity?: number;       // Glow brightness (0-1)
  } = {}) {
    const {
      duration = 2000,
      fontSize = 24,
      color = 'amber',
      effect = 'glow',
      intensity = 0.8
    } = options;

    // Convert color names to HSL
    const colorMap = {
      amber: 'hsl(35, 80%, 60%)',
      red: 'hsl(0, 80%, 60%)',
      blue: 'hsl(200, 80%, 60%)',
      green: 'hsl(120, 80%, 60%)',
      white: 'hsl(0, 0%, 90%)',
      orange: 'hsl(25, 80%, 60%)'
    };

    const finalColor = colorMap[color as keyof typeof colorMap] || color;

    this.messageQueue.push({
      text,
      x,
      y,
      intensity,
      color: finalColor,
      fontSize,
      startTime: performance.now(),
      duration,
      effect
    });
  }

  /**
   * 🔤 CLEAR ALL MESSAGES
   */
  clearMessages() {
    this.messageQueue = [];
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
        // 🔵 PULSE EFFECT CUSTOMIZATION
        // Speed: 0.008 = slow pulse, 0.02 = fast pulse
        // Range: 0.7 to 1.0 brightness (0.7 + 0.3 * sin)
        pulseIntensity = 0.7 + 0.3 * Math.sin(now * 0.008);
      } else if (lighting.effect === 'rainbow') {
        // 🌈 RAINBOW MARQUEE EFFECT CUSTOMIZATION

        // Marquee travel speed: how fast the "wave" of brightness moves
        // 0.05 = very slow, 0.2 = normal, 0.5 = fast, 1.0 = very fast
        const marqueeSpeed = 0.2;

        // Phase offsets create staggered timing between hole types
        // Adjust these to change the wave pattern (0 to 6.28)
        const phaseOffset = pts === 1 ? 0 : pts === 3 ? 2.1 : 4.2;
        const marqueeCycle = (now * marqueeSpeed + phaseOffset) % (Math.PI * 2);

        // Brightness wave: 0.3 minimum + 0.7 maximum intensity
        // Adjust these ranges: (0.1 + 0.9) = higher contrast, (0.5 + 0.5) = subtle
        const marqueeIntensity = 0.3 + 0.7 * Math.max(0, Math.sin(marqueeCycle));

        // 🍺 HOLE COLOR CUSTOMIZATION - GRUNGY BAR AESTHETIC

        // STYLE OPTIONS:
        // Option 1 - Grungy amber holes (like old bar machines)
        const hue = 35;          // 35 = amber, 45 = orange, 25 = red-orange
        const saturation = 50;   // 50% = muted, 80% = more vivid
        const lightness = 45;    // 45% = dim, 60% = brighter

        // Option 2 - Slow rainbow (uncomment to use instead)
        // const hue = (now * 0.1) % 360;  // Very slow color change
        // const saturation = 40;   // Muted colors
        // const lightness = 35;    // Dim

        glowColor = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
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

  /**
   * 🎪 PERIMETER CHASER LIGHTS - Fixed bulbs that blink ON/OFF in sequence
   *
   * CUSTOMIZATION PARAMETERS:
   * - chaserSpeed: How fast the ON/OFF pattern travels
   * - lightsPerSide: Number of bulbs per side (width/4, height/4)
   * - lightSize: Size of each bulb
   * - chaserLength: How many consecutive bulbs are lit at once
   */
  drawPerimeterChaser(ctx: CanvasRenderingContext2D, boardRect: { x: number; y: number; w: number; h: number }) {
    if (!this.chaserEnabled) return;

    const now = performance.now();

    // 🏎️ CHASER SPEED: How fast the ON/OFF pattern travels
    // 0.00005 = very slow, 0.0002 = normal, 0.001 = fast
    const chaserSpeed = 0.001;

    // 💡 BULB DENSITY: Number of fixed bulbs per side
    // Use frame dimensions divided by this factor
    const lightsPerSide = {
      horizontal: Math.floor(boardRect.w / 25), // 30px spacing = denser, 50px = sparser
      vertical: Math.floor(boardRect.h / 40)     // 40px spacing
    };

    // 🔵 LIGHT SIZE: Radius of each bulb
    // 2 = tiny, 3 = normal, 5 = large
    const lightSize = 5;

    // 🔥 CHASER PATTERN: How many consecutive bulbs are lit
    // 1 = single dot, 3 = small group, 5 = longer trail
    const chaserLength = 5;

    // 🌈 BULB COLOR - Grungy bar aesthetic
    const hue = 35;           // Amber
    const saturation = 50;    // Muted
    const lightness = 45;     // Dim

    // Create fixed bulb positions
    const bulbs: Array<{ x: number; y: number; index: number }> = [];

    // Top edge bulbs
    for (let i = 0; i < lightsPerSide.horizontal; i++) {
      const x = boardRect.x + (i / (lightsPerSide.horizontal - 1)) * boardRect.w;
      bulbs.push({ x, y: boardRect.y, index: bulbs.length });
    }

    // Right edge bulbs (skip corner to avoid duplicate)
    for (let i = 1; i < lightsPerSide.vertical; i++) {
      const y = boardRect.y + (i / (lightsPerSide.vertical - 1)) * boardRect.h;
      bulbs.push({ x: boardRect.x + boardRect.w, y, index: bulbs.length });
    }

    // Bottom edge bulbs (right to left, skip corner)
    for (let i = lightsPerSide.horizontal - 2; i >= 0; i--) {
      const x = boardRect.x + (i / (lightsPerSide.horizontal - 1)) * boardRect.w;
      bulbs.push({ x, y: boardRect.y + boardRect.h, index: bulbs.length });
    }

    // Left edge bulbs (bottom to top, skip both corners)
    for (let i = lightsPerSide.vertical - 2; i > 0; i--) {
      const y = boardRect.y + (i / (lightsPerSide.vertical - 1)) * boardRect.h;
      bulbs.push({ x: boardRect.x, y, index: bulbs.length });
    }

    const totalBulbs = bulbs.length;

    // Calculate which bulbs should be ON
    const chaserPosition = (now * chaserSpeed) % 1;
    const currentBulbIndex = Math.floor(chaserPosition * totalBulbs);

    ctx.save();

    bulbs.forEach((bulb, i) => {
      // Determine if this bulb should be ON
      let isOn = false;
      for (let j = 0; j < chaserLength; j++) {
        const activeIndex = (currentBulbIndex + j) % totalBulbs;
        if (i === activeIndex) {
          isOn = true;
          break;
        }
      }

      if (isOn) {
        // 💡 DRAW LIT BULB with glow
        const color = `hsl(${hue}, ${saturation}%, ${lightness}%)`;

        // Outer glow
        const gradient = ctx.createRadialGradient(bulb.x, bulb.y, 0, bulb.x, bulb.y, lightSize * 2.5);
        gradient.addColorStop(0, color.replace('hsl', 'hsla').replace(')', ', 0.8)'));
        gradient.addColorStop(0.6, color.replace('hsl', 'hsla').replace(')', ', 0.3)'));
        gradient.addColorStop(1, color.replace('hsl', 'hsla').replace(')', ', 0)'));

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(bulb.x, bulb.y, lightSize * 2.5, 0, Math.PI * 2);
        ctx.fill();

        // Bright center
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(bulb.x, bulb.y, lightSize, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // 🔘 DRAW DARK BULB (optional - shows bulb positions when off)
        // Uncomment to see bulb positions:
        // ctx.fillStyle = 'rgba(100, 80, 60, 0.1)';
        // ctx.beginPath();
        // ctx.arc(bulb.x, bulb.y, lightSize * 0.5, 0, Math.PI * 2);
        // ctx.fill();
      }
    });

    ctx.restore();
  }

  /**
   * 🔤 DRAW PINBALL MESSAGES - Render all active text with glow effects
   */
  drawMessages(ctx: CanvasRenderingContext2D, boardRect: { x: number; y: number; w: number; h: number }) {
    const now = performance.now();

    // Clean up expired messages
    this.messageQueue = this.messageQueue.filter(msg =>
      now - msg.startTime < msg.duration
    );

    this.messageQueue.forEach(msg => {
      const elapsed = now - msg.startTime;
      const progress = elapsed / msg.duration;

      // Calculate position (support both fractional 0-1 and absolute pixel coordinates)
      const x = msg.x <= 1 ? boardRect.x + msg.x * boardRect.w : msg.x;
      const y = msg.y <= 1 ? boardRect.y + msg.y * boardRect.h : msg.y;

      // Calculate alpha based on effect
      let alpha = msg.intensity;
      if (msg.effect === 'fade') {
        alpha = msg.intensity * (1 - progress); // Fade out over time
      } else if (msg.effect === 'pulse') {
        alpha = msg.intensity * (0.6 + 0.4 * Math.sin(elapsed * 0.01)); // Pulse effect
      }

      ctx.save();

      // Set up font
      ctx.font = `bold ${msg.fontSize}px 'Arial Black', Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 🌟 GLOW EFFECT - Multiple layers for authentic pinball glow

      // Outer glow (largest, most transparent)
      ctx.shadowColor = msg.color;
      ctx.shadowBlur = 20;
      ctx.fillStyle = msg.color.replace('hsl', 'hsla').replace(')', `, ${alpha * 0.3})`);
      ctx.fillText(msg.text, x, y);

      // Middle glow
      ctx.shadowBlur = 10;
      ctx.fillStyle = msg.color.replace('hsl', 'hsla').replace(')', `, ${alpha * 0.6})`);
      ctx.fillText(msg.text, x, y);

      // Inner bright core
      ctx.shadowBlur = 5;
      ctx.fillStyle = msg.color.replace('hsl', 'hsla').replace(')', `, ${alpha})`);
      ctx.fillText(msg.text, x, y);

      // Bright center (no shadow)
      ctx.shadowBlur = 0;
      ctx.fillStyle = msg.color.replace('hsl', 'hsla').replace(')', `, ${alpha})`);
      ctx.fillText(msg.text, x, y);

      ctx.restore();
    });
  }
}