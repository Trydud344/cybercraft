// Canvas rendering adapted from the original Cybercraft site's assets/js/main.js.
export function mountTextBackground(triangleField, canvas, sections) {
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) return;
  const controller = new AbortController();
  const { signal } = controller;
  let visible = false;

  let activePointerTap = null;
  let lastPointerTap = null;
  sections.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    activePointerTap = {
      pointerId: event.pointerId,
      startedAt: performance.now(),
      startX: event.clientX,
      startY: event.clientY,
      maxDistance: 0,
      target: event.target
    };
  }, { capture: true, signal });
  sections.addEventListener('pointermove', (event) => {
    if (!activePointerTap || event.pointerId !== activePointerTap.pointerId) return;
    activePointerTap.maxDistance = Math.max(
      activePointerTap.maxDistance,
      Math.hypot(event.clientX - activePointerTap.startX, event.clientY - activePointerTap.startY)
    );
  }, { capture: true, signal });
  sections.addEventListener('pointerup', (event) => {
    lastPointerTap = null;
    if (!activePointerTap || event.pointerId !== activePointerTap.pointerId) return;
    const pointer = activePointerTap;
    const duration = performance.now() - pointer.startedAt;
    lastPointerTap = {
      target: pointer.target,
      valid: pointer.maxDistance < 10 && duration < 350
    };
    activePointerTap = null;
  }, { capture: true, signal });
  sections.addEventListener('pointercancel', (event) => {
    if (activePointerTap && event.pointerId === activePointerTap.pointerId) {
      activePointerTap = null;
      lastPointerTap = null;
    }
  }, { capture: true, signal });

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const hoverQuery = window.matchMedia('(width > 768px) and (hover: hover) and (pointer: fine)');
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const saveData = !!(connection && connection.saveData);
  const mobile = window.innerWidth < 700;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 8;
  const lowPower = mobile || cores <= 4 || memory <= 4 || saveData;
  let shouldAnimate = !motionQuery.matches && !saveData;
  // One continuous field spans the Team, Projects and Contact sections.
  const preset = { seed: 399989, starDensity: 1, triangles: 280, clusters: 6, clusterX: 0.72, clusterY: 0.45, clusterAngle: 0.1, parallax: 0.8, shootingMin: 17000, shootingMax: 28000 };
  const createRandom = (seed) => {
    let state = seed >>> 0;
    return () => {
      let value = state += 0x6D2B79F5;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  };
  let nextRandom = createRandom(preset.seed);
  const random = () => nextRandom();
  const between = (min, max) => min + random() * (max - min);
  const palette = [
    {
      facets: ['rgba(29, 78, 216, 0.88)', 'rgba(0, 136, 255, 0.74)', 'rgba(9, 19, 38, 0.96)'],
      line: 'rgba(0, 240, 255, 0.58)'
    },
    {
      facets: ['rgba(0, 136, 255, 0.82)', 'rgba(0, 240, 255, 0.6)', 'rgba(29, 78, 216, 0.92)'],
      line: 'rgba(0, 240, 255, 0.72)'
    },
    {
      facets: ['rgba(9, 19, 38, 0.98)', 'rgba(29, 78, 216, 0.82)', 'rgba(0, 153, 255, 0.72)'],
      line: 'rgba(0, 153, 255, 0.66)'
    },
    {
      facets: ['rgba(0, 153, 255, 0.9)', 'rgba(29, 78, 216, 0.84)', 'rgba(0, 240, 255, 0.62)'],
      line: 'rgba(96, 165, 250, 0.72)'
    },
    {
      facets: ['rgba(15, 23, 42, 0.98)', 'rgba(0, 136, 255, 0.84)', 'rgba(0, 240, 255, 0.68)'],
      line: 'rgba(0, 240, 255, 0.78)'
    }
  ];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const wrap = (value, range) => ((value % range) + range) % range;
  const triangles = [];
  const distantStars = [];
  const galaxyClusters = [];
  const renderedStars = [];
  const renderedTriangles = [];
  const supernovas = [];
  const blackHoles = [];
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let originGlow = null;
  let pointerX = 0;
  let pointerY = 0;
  let targetPointerX = 0;
  let targetPointerY = 0;
  let frameId = 0;
  let lastFrameAt = 0;
  const shootingStars = [];
  let nextShootingStarAt = 0;

  const inTextArea = (x, y) => {
    if (width < 700) return y > height * 0.12 && y < height * 0.88;
    return x > width * 0.06 && x < width * 0.94 && y > height * 0.22 && y < height * 0.9;
  };

  const randomStarPosition = () => {
    let x = 0;
    let y = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      x = random() * width;
      y = random() * height;
      if (!inTextArea(x, y) || random() < 0.55) break;
    }
    return { x, y, muted: inTextArea(x, y) };
  };

  const backgroundTapBlockers = [
    'a', 'button', 'input', 'textarea', 'select', 'option', 'label', 'summary',
    'iframe', 'video', 'audio', 'form', 'header', 'nav', 'footer', 'aside',
    '[role]', '[tabindex]', '[contenteditable="true"]',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'span', 'li', 'img', 'svg',
    '.team-carousel-frame', 'canvas'
  ].join(',');
  const blocksBackgroundTap = (target) => {
    const element = target && target.nodeType === 3 ? target.parentElement : target;
    return !!(element && element.closest && element.closest(backgroundTapBlockers));
  };
  const isSafeBackgroundTap = (event) => {
    const tap = lastPointerTap;
    if (!tap?.valid || !sections.contains(event.target)) return false;
    if (blocksBackgroundTap(tap.target) || blocksBackgroundTap(event.target)) return false;

    const deadZone = 14;
    const nearbyPoints = [
      [-deadZone, 0], [deadZone, 0], [0, -deadZone], [0, deadZone],
      [-deadZone, -deadZone], [deadZone, -deadZone],
      [-deadZone, deadZone], [deadZone, deadZone]
    ];
    for (let i = 0; i < nearbyPoints.length; i++) {
      const nearby = document.elementFromPoint(
        event.clientX + nearbyPoints[i][0],
        event.clientY + nearbyPoints[i][1]
      );
      if (blocksBackgroundTap(nearby)) return false;
    }
    return true;
  };

  const pointInTriangle = (x, y, a, b, c) => {
    const sign = (px, py, p1, p2) => (px - p2[0]) * (p1[1] - p2[1]) - (p1[0] - p2[0]) * (py - p2[1]);
    const d1 = sign(x, y, a, b);
    const d2 = sign(x, y, b, c);
    const d3 = sign(x, y, c, a);
    const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNegative && hasPositive);
  };

  const createTriangles = () => {
    triangles.length = 0;
    const count = lowPower ? Math.round(preset.triangles * 0.58) : preset.triangles;
    for (let i = 0; i < count; i++) {
      const progress = Math.pow(random(), 1.7);
      const spread = 0.02 + progress * 0.38;
      triangles.push({
        x: progress * width * 0.92 + (random() - 0.5) * width * spread,
        y: progress * height * 0.92 + (random() - 0.5) * height * spread,
        progress: progress,
        size: (7 + random() * 32) * (1.16 - progress * 0.3),
        rotation: random() * Math.PI * 2,
        depth: 0.35 + random() * 0.9,
        opacity: (0.075 + random() * 0.12) * Math.pow(1 - progress, 1.35) + 0.006,
        phase: random() * Math.PI * 2,
        speed: 0.00009 + random() * 0.00013,
        color: palette[Math.floor(random() * palette.length)]
      });
    }
  };

  const createAtmosphere = () => {
    distantStars.length = 0;
    galaxyClusters.length = 0;
    const maxStars = lowPower ? 620 : 1500;
    const minStars = lowPower ? 180 : 420;
    const areaScale = lowPower ? 2800 : 2000;
    const starCount = clamp(
      Math.round((width * height * pixelRatio * pixelRatio / areaScale) * preset.starDensity),
      minStars,
      maxStars
    );
    const starColors = [
      'rgba(255, 255, 255, 0.94)',
      'rgba(226, 248, 255, 0.94)',
      'rgba(125, 211, 252, 0.92)',
      'rgba(56, 189, 248, 0.9)',
      'rgba(96, 165, 250, 0.88)',
      'rgba(167, 174, 255, 0.74)',
      'rgba(255, 224, 185, 0.68)'
    ];
    for (let i = 0; i < starCount; i++) {
      const position = randomStarPosition();
      const baseOpacity = 0.48 + random() * 0.42;
      distantStars.push({
        x: position.x,
        y: position.y,
        size: random() < 0.035 ? 1.15 + random() * 0.65 : 0.35 + random() * 0.78,
        baseOpacity: baseOpacity,
        opacity: baseOpacity * (position.muted ? 0.34 : 1),
        muted: position.muted,
        phase: random() * Math.PI * 2,
        speed: 0.00012 + random() * 0.00018,
        color: starColors[Math.floor(random() * starColors.length)]
      });
    }

    const clusterCount = lowPower ? Math.max(3, Math.round(preset.clusters * 0.65)) : preset.clusters;
    for (let i = 0; i < clusterCount; i++) {
      const pointCount = 18 + Math.floor(random() * 18);
      const radius = 15 + random() * 26;
      const points = [];
      for (let j = 0; j < pointCount; j++) {
        const arm = j % 3;
        points.push({
          angle: preset.clusterAngle + arm * (Math.PI * 2 / 3) + between(-0.45, 0.45),
          radius: Math.pow(random(), 0.72) * radius,
          size: 0.35 + random() * 0.6,
          opacity: 0.16 + random() * 0.28,
          phase: random() * Math.PI * 2,
          color: starColors[Math.floor(random() * starColors.length)]
        });
      }
      galaxyClusters.push({
        x: wrap(width * (preset.clusterX + (random() - 0.5) * 0.82), width),
        y: wrap(height * (preset.clusterY + (random() - 0.5) * 0.9), height),
        rotation: preset.clusterAngle + between(-0.3, 0.3),
        radius: radius,
        phase: random() * Math.PI * 2,
        speed: 0.000012 + random() * 0.00002,
        points: points
      });
    }

    shootingStars.length = 0;
    nextShootingStarAt = performance.now() + between(preset.shootingMin, preset.shootingMax);
  };

  const createShootingStar = (startAt, previousEdge) => {
    let edge = Math.floor(random() * 4);
    while (edge === previousEdge) edge = (edge + 1 + Math.floor(random() * 3)) % 4;

    let x;
    let y;
    let angle;
    if (edge === 0) {
      x = random() * width;
      y = -4;
      angle = (0.18 + random() * 0.64) * Math.PI;
    } else if (edge === 1) {
      x = width + 4;
      y = random() * height;
      angle = (0.68 + random() * 0.64) * Math.PI;
    } else if (edge === 2) {
      x = random() * width;
      y = height + 4;
      angle = (1.18 + random() * 0.64) * Math.PI;
    } else {
      x = -4;
      y = random() * height;
      angle = (-0.32 + random() * 0.64) * Math.PI;
    }

    const color = random() < 0.5
      ? { trail: 'rgba(0, 240, 255, 0.9)', glow: 'rgba(125, 211, 252, 0.42)' }
      : random() < 0.6
        ? { trail: 'rgba(96, 165, 250, 0.88)', glow: 'rgba(96, 165, 250, 0.4)' }
        : { trail: 'rgba(224, 216, 255, 0.82)', glow: 'rgba(167, 174, 255, 0.36)' };
    return {
      edge: edge,
      x: x,
      y: y,
      dx: Math.cos(angle),
      dy: Math.sin(angle),
      distance: Math.min(Math.hypot(width, height) * (0.4 + random() * 0.18), 1000),
      duration: 950 + random() * 650,
      tailLength: 100 + random() * 90,
      startAt: startAt,
      color: color
    };
  };

  const drawStars = (stars, time, pointerDepth) => {
    renderedStars.length = 0;
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      if (star.respawnAt) {
        if (time < star.respawnAt) continue;
        const position = randomStarPosition();
        star.x = position.x;
        star.y = position.y;
        star.muted = position.muted;
        star.opacity = star.baseOpacity * (position.muted ? 0.34 : 1);
        star.respawnAt = 0;
        star.fadeInAt = time;
      }
      const twinkle = shouldAnimate ? 0.76 + Math.sin(time * star.speed + star.phase) * 0.24 : 0.9;
      const x = wrap(star.x + pointerX * pointerDepth, width);
      const y = wrap(star.y + pointerY * pointerDepth, height);
      let fadeIn = 1;
      if (star.fadeInAt) {
        fadeIn = clamp((time - star.fadeInAt) / 650, 0, 1);
        if (fadeIn >= 1) star.fadeInAt = 0;
      }
      const opacity = star.opacity * twinkle * fadeIn;
      context.globalAlpha = opacity;
      context.fillStyle = star.color;
      context.beginPath();
      context.arc(x, y, star.size, 0, Math.PI * 2);
      context.fill();
      if (!star.muted && opacity > 0.14) renderedStars.push({ star: star, x: x, y: y });
    }
  };

  const drawGalaxyClusters = (time) => {
    for (let i = 0; i < galaxyClusters.length; i++) {
      const cluster = galaxyClusters[i];
      const drift = shouldAnimate ? Math.sin(time * cluster.speed + cluster.phase) * 0.035 : 0;
      const rotation = cluster.rotation + drift;
      const centerX = wrap(cluster.x + pointerX * 15 * preset.parallax, width);
      const centerY = wrap(cluster.y + pointerY * 12 * preset.parallax, height);
      for (let j = 0; j < cluster.points.length; j++) {
        const point = cluster.points[j];
        if (point.respawnAt) {
          if (time < point.respawnAt) continue;
          point.angle = preset.clusterAngle + (j % 3) * (Math.PI * 2 / 3) + between(-0.45, 0.45);
          point.radius = Math.pow(random(), 0.72) * cluster.radius;
          point.respawnAt = 0;
          point.fadeInAt = time;
        }
        const twinkle = shouldAnimate
          ? 0.82 + Math.sin(time * 0.00055 + point.phase) * 0.18
          : 0.92;
        let fadeIn = 1;
        if (point.fadeInAt) {
          fadeIn = clamp((time - point.fadeInAt) / 650, 0, 1);
          if (fadeIn >= 1) point.fadeInAt = 0;
        }
        const angle = point.angle + rotation;
        const x = centerX + Math.cos(angle) * point.radius;
        const y = centerY + Math.sin(angle) * point.radius * 0.72;
        const muted = inTextArea(centerX, centerY);
        const opacity = point.opacity * twinkle * fadeIn * (muted ? 0.38 : 1);
        context.globalAlpha = opacity;
        context.fillStyle = point.color;
        context.beginPath();
        context.arc(x, y, point.size, 0, Math.PI * 2);
        context.fill();
        if (!muted && opacity > 0.14) renderedStars.push({ star: point, x: x, y: y });
      }
    }
    context.globalAlpha = 1;
  };

  const drawOriginGlow = () => {
    if (!originGlow) return;
    context.globalAlpha = 1;
    context.fillStyle = originGlow;
    context.fillRect(0, 0, width, height);
  };

  const draw = (time) => {
    updateBlackHoleFeeding(time);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);
    renderedTriangles.length = 0;

    context.fillStyle = '#02040a';
    context.fillRect(0, 0, width, height);
    drawOriginGlow();
    drawStars(distantStars, time, 14 * preset.parallax);
    drawGalaxyClusters(time);

    if (shouldAnimate && time >= nextShootingStarAt) {
      const burstRoll = random();
      const burstCount = burstRoll < 0.1 ? 3 : burstRoll < 0.42 ? 2 : 1;
      let previousEdge = -1;
      for (let i = 0; i < burstCount; i++) {
        const star = createShootingStar(time + i * (120 + random() * 180), previousEdge);
        shootingStars.push(star);
        previousEdge = star.edge;
      }
      nextShootingStarAt = time + between(preset.shootingMin, preset.shootingMax);
    }
    if (shouldAnimate) {
      for (let i = shootingStars.length - 1; i >= 0; i--) {
        const star = shootingStars[i];
        const progress = (time - star.startAt) / star.duration;
        if (progress < 0) continue;
        if (progress >= 1) {
          shootingStars.splice(i, 1);
          continue;
        }

        const headX = star.x + star.dx * star.distance * progress + pointerX * 12;
        const headY = star.y + star.dy * star.distance * progress + pointerY * 8;
        const tailX = headX - star.dx * star.tailLength;
        const tailY = headY - star.dy * star.tailLength;
        const intensity = Math.sin(progress * Math.PI);
        const streak = context.createLinearGradient(tailX, tailY, headX, headY);
        streak.addColorStop(0, 'rgba(0, 240, 255, 0)');
        streak.addColorStop(1, star.color.trail);
        context.globalAlpha = intensity * 0.48;
        context.strokeStyle = streak;
        context.lineWidth = 1.2 + intensity * 0.5;
        context.beginPath();
        context.moveTo(tailX, tailY);
        context.lineTo(headX, headY);
        context.stroke();

        const glowRadius = 7 + intensity * 3;
        const headGlow = context.createRadialGradient(headX, headY, 0, headX, headY, glowRadius);
        headGlow.addColorStop(0, 'rgba(220, 248, 255, 0.8)');
        headGlow.addColorStop(0.35, star.color.glow);
        headGlow.addColorStop(1, 'rgba(125, 211, 252, 0)');
        context.globalAlpha = intensity * 0.7;
        context.fillStyle = headGlow;
        context.fillRect(headX - glowRadius, headY - glowRadius, glowRadius * 2, glowRadius * 2);
        context.fillStyle = '#eaf6ff';
        context.beginPath();
        context.arc(headX, headY, 1.5 + intensity * 0.6, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.globalAlpha = 1;

    for (let i = 0; i < triangles.length; i++) {
      const triangle = triangles[i];
      const wave = shouldAnimate ? Math.sin(time * triangle.speed + triangle.phase) : 0;
      let x = triangle.x + wave * 5 * triangle.depth + pointerX * 38 * triangle.depth;
      let y = triangle.y
        + Math.cos(time * triangle.speed + triangle.phase) * (shouldAnimate ? 5 * triangle.depth : 0)
        + pointerY * 38 * triangle.depth;
      let size = triangle.size;
      let rotation = triangle.rotation + wave * 0.055;
      let alpha = triangle.opacity;
      let collapseProgress = 0;
      if (triangle.collapse) {
        const collapse = triangle.collapse;
        collapseProgress = clamp((time - collapse.startedAt) / collapse.duration, 0, 1);
        if (collapseProgress >= 1) {
          if (!collapse.respawnAt) {
            collapse.respawnAt = time + 2500;
            if (collapse.hole && !collapse.absorbed) {
              collapse.absorbed = true;
              collapse.hole.pendingCount = Math.max(0, collapse.hole.pendingCount - 1);
              collapse.hole.absorbedCount++;
              collapse.hole.nextCaptureAt = time + 180;
            }
          }
          if (time < collapse.respawnAt) continue;
          triangle.collapse = null;
          triangle.progress = Math.pow(random(), 1.7);
          const spread = 0.02 + triangle.progress * 0.38;
          triangle.x = triangle.progress * width * 0.92 + (random() - 0.5) * width * spread;
          triangle.y = triangle.progress * height * 0.92 + (random() - 0.5) * height * spread;
          triangle.fadeInAt = time;
          continue;
        }
        const contraction = Math.pow(1 - collapseProgress, 1.2);
        const spin = collapseProgress * Math.PI * 4.5;
        const offsetX = x - collapse.x;
        const offsetY = y - collapse.y;
        x = collapse.x + (offsetX * Math.cos(spin) - offsetY * Math.sin(spin)) * contraction;
        y = collapse.y + (offsetX * Math.sin(spin) + offsetY * Math.cos(spin)) * contraction;
        size *= contraction;
        rotation += spin;
        alpha *= 1 - collapseProgress;
      }
      if (triangle.fadeInAt) {
        const fadeIn = clamp((time - triangle.fadeInAt) / 850, 0, 1);
        alpha *= fadeIn;
        if (fadeIn >= 1) triangle.fadeInAt = 0;
      }
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      const warp = Math.sin(collapseProgress * Math.PI);
      const sizeX = size * (1 + warp * 0.42);
      const sizeY = size * (1 - warp * 0.22);
      const point1X = -sizeX * 0.55;
      const point1Y = -sizeY * 0.42;
      const point2X = sizeX * 0.58;
      const point2Y = -sizeY * 0.36;
      const point3X = sizeX * (Math.sin(triangle.phase) * 0.16);
      const point3Y = sizeY * 0.62;

      context.globalAlpha = alpha;
      context.fillStyle = triangle.color.facets[0];
      context.beginPath();
      context.moveTo(x + point1X * cos - point1Y * sin, y + point1X * sin + point1Y * cos);
      context.lineTo(x + point2X * cos - point2Y * sin, y + point2X * sin + point2Y * cos);
      context.lineTo(x + point3X * cos - point3Y * sin, y + point3X * sin + point3Y * cos);
      context.closePath();
      context.fill();

      const point1ScreenX = x + point1X * cos - point1Y * sin;
      const point1ScreenY = y + point1X * sin + point1Y * cos;
      const point2ScreenX = x + point2X * cos - point2Y * sin;
      const point2ScreenY = y + point2X * sin + point2Y * cos;
      const point3ScreenX = x + point3X * cos - point3Y * sin;
      const point3ScreenY = y + point3X * sin + point3Y * cos;
      const centerX = (point1ScreenX + point2ScreenX + point3ScreenX) / 3;
      const centerY = (point1ScreenY + point2ScreenY + point3ScreenY) / 3;
      if (!triangle.collapse && alpha > 0.04) {
        renderedTriangles.push({
          triangle: triangle,
          a: [point1ScreenX, point1ScreenY],
          b: [point2ScreenX, point2ScreenY],
          c: [point3ScreenX, point3ScreenY],
          centerX: centerX,
          centerY: centerY,
          radius: Math.max(
            Math.hypot(centerX - point1ScreenX, centerY - point1ScreenY),
            Math.hypot(centerX - point2ScreenX, centerY - point2ScreenY),
            Math.hypot(centerX - point3ScreenX, centerY - point3ScreenY)
          )
        });
      }

      context.globalAlpha = alpha * 0.88;
      context.fillStyle = triangle.color.facets[1];
      context.beginPath();
      context.moveTo(point1ScreenX, point1ScreenY);
      context.lineTo(point2ScreenX, point2ScreenY);
      context.lineTo(centerX, centerY);
      context.closePath();
      context.fill();

      context.fillStyle = triangle.color.facets[2];
      context.beginPath();
      context.moveTo(point2ScreenX, point2ScreenY);
      context.lineTo(point3ScreenX, point3ScreenY);
      context.lineTo(centerX, centerY);
      context.closePath();
      context.fill();

      context.globalAlpha = alpha * 0.9;
      context.strokeStyle = triangle.color.line;
      context.lineWidth = 1.05;
      context.beginPath();
      context.moveTo(point1ScreenX, point1ScreenY);
      context.lineTo(point2ScreenX, point2ScreenY);
      context.lineTo(point3ScreenX, point3ScreenY);
      context.closePath();
      context.moveTo(point1ScreenX, point1ScreenY);
      context.lineTo(centerX, centerY);
      context.moveTo(point2ScreenX, point2ScreenY);
      context.lineTo(centerX, centerY);
      context.stroke();
    }
    context.globalAlpha = 1;
    drawInteractiveEffects(time);
  };

  const drawInteractiveEffects = (time) => {
    for (let i = supernovas.length - 1; i >= 0; i--) {
      const supernova = supernovas[i];
      const progress = (time - supernova.startedAt) / supernova.duration;
      if (progress >= 1) {
        supernovas.splice(i, 1);
        continue;
      }
      if (progress < 0) continue;

      const intensity = 1 - progress;
      const ringRadius = 5 + progress * (supernova.ringDistance || 62);
      context.globalAlpha = intensity * (supernova.ringOpacity || 0.62);
      context.strokeStyle = supernova.color;
      context.lineWidth = 1.8 * intensity + 0.3;
      context.beginPath();
      context.arc(supernova.x, supernova.y, ringRadius, 0, Math.PI * 2);
      context.stroke();

      const glowRadius = 6 + intensity * 15 * (supernova.glowScale || 1);
      const glow = context.createRadialGradient(supernova.x, supernova.y, 0, supernova.x, supernova.y, glowRadius);
      glow.addColorStop(0, supernova.color);
      glow.addColorStop(0.25, supernova.color);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      context.globalAlpha = intensity * 0.7;
      context.fillStyle = glow;
      context.fillRect(supernova.x - glowRadius, supernova.y - glowRadius, glowRadius * 2, glowRadius * 2);

      const elapsed = Math.max(0, time - supernova.startedAt) / 1000;
      for (let j = 0; j < supernova.particles.length; j++) {
        const particle = supernova.particles[j];
        const distance = particle.speed * elapsed;
        const x = supernova.x + Math.cos(particle.angle) * distance;
        const y = supernova.y + Math.sin(particle.angle) * distance;
        context.globalAlpha = intensity * particle.opacity;
        context.fillStyle = particle.color;
        context.beginPath();
        context.arc(x, y, particle.size * (0.65 + intensity * 0.35), 0, Math.PI * 2);
        context.fill();
      }
    }

    for (let i = blackHoles.length - 1; i >= 0; i--) {
      const hole = blackHoles[i];
      const exploding = hole.state === 'exploding';
      const fade = exploding ? 1 - clamp((time - hole.explodingAt) / 220, 0, 1) : 1;
      if (fade <= 0) continue;
      const mass = hole.absorbedCount + hole.pendingCount;
      const energy = clamp(mass / hole.maxAbsorbed, 0, 1);
      const pulse = 1 + Math.sin(time * 0.012) * (0.08 + energy * 0.05);
      const glowRadius = (28 + energy * 18) * pulse;
      const glow = context.createRadialGradient(hole.x, hole.y, 3, hole.x, hole.y, glowRadius);
      glow.addColorStop(0, 'rgba(0, 0, 0, 0.96)');
      glow.addColorStop(0.3, 'rgba(2, 4, 10, 0.94)');
      glow.addColorStop(0.58, 'rgba(0, 153, 255, ' + (0.14 + energy * 0.16) + ')');
      glow.addColorStop(1, 'rgba(0, 240, 255, 0)');
      context.globalAlpha = fade;
      context.fillStyle = glow;
      context.fillRect(hole.x - glowRadius, hole.y - glowRadius, glowRadius * 2, glowRadius * 2);
      context.fillStyle = 'rgba(0, 0, 0, 0.94)';
      context.beginPath();
      context.arc(hole.x, hole.y, (7.5 + energy * 3.5) * pulse, 0, Math.PI * 2);
      context.fill();
      for (let ring = 0; ring < 3; ring++) {
        const radius = 13 + ring * 8 + energy * 4 + Math.sin(time * 0.009 + ring) * 1.5;
        const start = time * (ring % 2 ? -0.003 : 0.004) + ring * Math.PI;
        context.globalAlpha = fade * (0.52 - ring * 0.12 + energy * 0.14);
        context.strokeStyle = ring === 2 ? 'rgba(56, 189, 248, 0.72)' : 'rgba(0, 240, 255, 0.68)';
        context.lineWidth = ring === 0 ? 1.35 : 1;
        context.beginPath();
        context.arc(hole.x, hole.y, radius, start, start + Math.PI * (ring === 2 ? 1.15 : 1.35));
        context.stroke();
      }
    }
    context.globalAlpha = 1;
  };

  const startBlackHoleSupernova = (hole, time) => {
    if (hole.state !== 'feeding') return;
    hole.state = 'exploding';
    hole.explodingAt = time;
    const colors = [
      'rgba(0, 240, 255, 0.98)',
      'rgba(56, 189, 248, 0.98)',
      'rgba(255, 255, 255, 0.98)',
      'rgba(251, 191, 36, 0.96)'
    ];
    const particleCount = lowPower ? 32 : 52;
    const particles = [];
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        angle: (Math.PI * 2 * i / particleCount) + between(-0.12, 0.12),
        speed: between(85, 310),
        size: between(0.9, 2.6),
        opacity: between(0.72, 1),
        color: colors[i % colors.length]
      });
    }
    supernovas.push({
      x: hole.x,
      y: hole.y,
      color: 'rgba(255, 255, 255, 0.98)',
      startedAt: time,
      duration: 1050,
      ringDistance: Math.min(Math.max(width, height) * 0.28, 280),
      ringOpacity: 0.92,
      glowScale: 2.4,
      particles: particles
    });
  };

  const updateBlackHoleFeeding = (time) => {
    for (let i = blackHoles.length - 1; i >= 0; i--) {
      const hole = blackHoles[i];
      if (hole.state === 'exploding') {
        if (time - hole.explodingAt >= 220) blackHoles.splice(i, 1);
        continue;
      }

      const elapsed = time - hole.startedAt;
      const reachedLimit = hole.absorbedCount + hole.pendingCount >= hole.maxAbsorbed;
      const feedExpired = elapsed >= hole.feedDuration;
      if (!hole.pendingCount && (reachedLimit || feedExpired)) {
        startBlackHoleSupernova(hole, time);
        continue;
      }
      if (hole.pendingCount || reachedLimit || feedExpired || time < hole.nextCaptureAt) continue;

      let nearest = null;
      let nearestDistance = hole.captureRadius;
      for (let j = renderedTriangles.length - 1; j >= 0; j--) {
        const entry = renderedTriangles[j];
        if (entry.triangle.collapse) continue;
        const distance = Math.hypot(entry.centerX - hole.x, entry.centerY - hole.y);
        if (distance < nearestDistance) {
          nearest = entry;
          nearestDistance = distance;
        }
      }
      if (!nearest) {
        hole.nextCaptureAt = time + 240;
        continue;
      }

      nearest.triangle.collapse = {
        x: hole.x,
        y: hole.y,
        startedAt: time,
        duration: 460,
        respawnAt: 0,
        hole: hole,
        absorbed: false
      };
      hole.pendingCount++;
    }
  };

  const handleBackgroundTap = (event) => {
    if (!shouldAnimate || !visible || !isSafeBackgroundTap(event)) return;
    const rect = triangleField.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    let selectedTriangle = null;
    let nearbyTriangle = null;
    let nearbyTriangleDistance = Infinity;
    for (let i = renderedTriangles.length - 1; i >= 0; i--) {
      const entry = renderedTriangles[i];
      if (pointInTriangle(x, y, entry.a, entry.b, entry.c)) {
        selectedTriangle = entry.triangle;
        break;
      }
      const distance = Math.hypot(x - entry.centerX, y - entry.centerY);
      if (distance <= entry.radius + 5 && distance < nearbyTriangleDistance) {
        nearbyTriangle = entry.triangle;
        nearbyTriangleDistance = distance;
      }
    }
    if (!selectedTriangle) selectedTriangle = nearbyTriangle;
    if (selectedTriangle) {
      const startedAt = performance.now();
      const hole = {
        x: x,
        y: y,
        startedAt: startedAt,
        state: 'feeding',
        feedDuration: lowPower ? 2600 : 3600,
        captureRadius: clamp(Math.min(width, height) * 0.32, 150, 260),
        maxAbsorbed: lowPower ? 4 : 6,
        absorbedCount: 0,
        pendingCount: 1,
        nextCaptureAt: startedAt + 460
      };
      selectedTriangle.collapse = {
        x: x,
        y: y,
        startedAt: startedAt,
        duration: 460,
        respawnAt: 0,
        hole: hole,
        absorbed: false
      };
      blackHoles.push(hole);
      return;
    }

    let nearest = null;
    let nearestDistance = Infinity;
    for (let i = 0; i < renderedStars.length; i++) {
      const point = renderedStars[i];
      const distance = Math.hypot(x - point.x, y - point.y);
      if (distance <= Math.max(10, Math.min(16, point.star.size + 9)) && distance < nearestDistance) {
        nearest = point;
        nearestDistance = distance;
      }
    }
    if (!nearest) {
      supernovas.push({
        x, y, color: 'rgba(125, 211, 252, 0.7)',
        startedAt: performance.now(), duration: 540,
        ringDistance: 86, ringOpacity: 0.55, particles: []
      });
      return;
    }

    const startedAt = performance.now();
    const star = nearest.star;
    star.respawnAt = startedAt + 900;
    const particles = [];
    const particleCount = lowPower ? 18 : 28;
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        angle: (Math.PI * 2 * i / particleCount) + between(-0.15, 0.15),
        speed: between(45, 205),
        size: between(0.7, 1.8),
        opacity: between(0.55, 1),
        color: star.color
      });
    }
    supernovas.push({
      x: nearest.x,
      y: nearest.y,
      color: star.color,
      startedAt: startedAt,
      duration: 780,
      particles: particles
    });
  };

  const resizeCanvas = () => {
    width = Math.max(1, triangleField.clientWidth);
    height = Math.max(1, triangleField.clientHeight);
    pixelRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 1.75 : 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    originGlow = context.createRadialGradient(0, 0, 0, 0, 0, Math.hypot(width, height) * 0.72);
    originGlow.addColorStop(0, 'rgba(0, 153, 255, 0.12)');
    originGlow.addColorStop(0.24, 'rgba(29, 78, 216, 0.055)');
    originGlow.addColorStop(1, 'rgba(2, 4, 10, 0)');
    nextRandom = createRandom(preset.seed);
    renderedStars.length = 0;
    renderedTriangles.length = 0;
    supernovas.length = 0;
    blackHoles.length = 0;
    createTriangles();
    createAtmosphere();
    draw(performance.now());
  };

  const animate = (time) => {
    frameId = 0;
    if (document.hidden || !visible || !shouldAnimate) return;
    if (time - lastFrameAt < 1000 / 60) {
      frameId = window.requestAnimationFrame(animate);
      return;
    }
    lastFrameAt = time;
    pointerX += (targetPointerX - pointerX) * 0.08;
    pointerY += (targetPointerY - pointerY) * 0.08;
    draw(time);
    frameId = window.requestAnimationFrame(animate);
  };

  const syncAnimation = () => {
    if (visible && !document.hidden && shouldAnimate) {
      if (!frameId) frameId = window.requestAnimationFrame(animate);
    } else if (frameId) {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
    }
  };

  const resetPointer = () => {
    targetPointerX = 0;
    targetPointerY = 0;
    triangleField.style.setProperty('--cursor-glow', '0');
  };

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) {
      if (!shouldAnimate) draw(performance.now());
    } else {
      resetPointer();
    }
    triangleField.dataset.visible = String(visible);
    syncAnimation();
  });
  observer.observe(sections);

  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(triangleField);
  resizeCanvas();
  triangleField.dataset.static = String(!shouldAnimate || lowPower);
  sections.addEventListener('pointerup', handleBackgroundTap, { signal });
  sections.addEventListener('pointermove', (event) => {
    if (!visible || !shouldAnimate) return;
    const rect = triangleField.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    targetPointerX = (x / width - 0.5) * 2;
    targetPointerY = (y / height - 0.5) * 2;
    if (hoverQuery.matches && event.pointerType !== 'touch') {
      triangleField.style.setProperty('--cursor-x', `${x}px`);
      triangleField.style.setProperty('--cursor-y', `${y}px`);
      triangleField.style.setProperty('--cursor-glow', '1');
    } else {
      triangleField.style.setProperty('--cursor-glow', '0');
    }
  }, { passive: true, signal });
  sections.addEventListener('pointerleave', resetPointer, { signal });
  hoverQuery.addEventListener('change', () => {
    triangleField.style.setProperty('--cursor-glow', '0');
  }, { signal });
  document.addEventListener('visibilitychange', syncAnimation, { signal });
  motionQuery.addEventListener('change', () => {
    shouldAnimate = !motionQuery.matches && !saveData;
    triangleField.dataset.static = String(!shouldAnimate || lowPower);
    resetPointer();
    pointerX = 0;
    pointerY = 0;
    resizeCanvas();
    syncAnimation();
  }, { signal });

  return () => {
    controller.abort();
    triangleField.dataset.visible = 'false';
    resetPointer();
    observer.disconnect();
    resizeObserver.disconnect();
    window.cancelAnimationFrame(frameId);
  };
}
