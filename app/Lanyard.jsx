'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { mobileQuery } from './mobile';
import './Lanyard.css';

// Adapted from the supplied React Bits Lanyard. The badge faces use canvas
// textures so the team can add photos without changing the Three.js scene.
/**
 * @param {{
 *   frontImage?: string,
 *   backImage?: string,
 *   cardColor?: string,
 *   strapColor?: string,
 *   imageFit?: 'cover' | 'contain',
 *   className?: string,
 *   style?: import('react').CSSProperties
 * }} props
 */
export default function Lanyard({
  frontImage,
  backImage = frontImage,
  cardColor = '#ffffff',
  strapColor = '#111111',
  imageFit = 'cover',
  className = '',
  style
}) {
  const root = useRef(null);

  useEffect(() => {
    const container = root.current;
    let renderer;
    try {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
      if (!context) return;
      renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    } catch {
      return;
    }

    const canvas = renderer.domElement;
    canvas.className = 'lanyard-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 50);
    camera.position.z = 10;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const badge = new THREE.Group();
    scene.add(badge);

    const width = 1.6;
    const height = 2.25;
    const radius = 0.12;
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const outline = new THREE.Shape();
    outline.moveTo(-halfWidth + radius, -halfHeight);
    outline.lineTo(halfWidth - radius, -halfHeight);
    outline.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
    outline.lineTo(halfWidth, halfHeight - radius);
    outline.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
    outline.lineTo(-halfWidth + radius, halfHeight);
    outline.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
    outline.lineTo(-halfWidth, -halfHeight + radius);
    outline.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);
    const faceGeometry = new THREE.ShapeGeometry(outline);
    const positions = faceGeometry.getAttribute('position');
    const uv = faceGeometry.getAttribute('uv');
    for (let index = 0; index < positions.count; index++) {
      uv.setXY(index, positions.getX(index) / width + 0.5, positions.getY(index) / height + 0.5);
    }

    const edgeGeometry = new THREE.ExtrudeGeometry(outline, { depth: 0.035, bevelEnabled: false });
    edgeGeometry.translate(0, 0, -0.0175);
    badge.add(new THREE.Mesh(edgeGeometry, new THREE.MeshStandardMaterial({ color: cardColor })));

    let disposed = false;
    const pendingImages = [];
    function addFace(url, back) {
      const surface = document.createElement('canvas');
      surface.width = 512;
      surface.height = 720;
      const context = surface.getContext('2d');
      context.fillStyle = cardColor;
      context.fillRect(0, 0, surface.width, surface.height);
      const texture = new THREE.CanvasTexture(surface);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.44 });
      const face = new THREE.Mesh(faceGeometry, material);
      face.position.z = back ? -0.018 : 0.018;
      face.rotation.y = back ? Math.PI : 0;
      badge.add(face);
      if (!url) return;
      const image = new Image();
      pendingImages.push(image);
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        if (disposed) return;
        const fit = imageFit === 'contain' ? Math.min : Math.max;
        const scale = fit(surface.width / image.naturalWidth, surface.height / image.naturalHeight);
        const imageWidth = image.naturalWidth * scale;
        const imageHeight = image.naturalHeight * scale;
        context.drawImage(image, (surface.width - imageWidth) / 2, (surface.height - imageHeight) / 2,
          imageWidth, imageHeight);
        texture.needsUpdate = true;
        start();
      };
      image.src = url;
    }

    addFace(frontImage, false);
    addFace(backImage, true);

    const hardware = new THREE.MeshStandardMaterial({ color: '#b8c5d6', metalness: 0.45, roughness: 0.24 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.022, 12, 32), hardware);
    ring.position.y = halfHeight + 0.04;
    badge.add(ring);

    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.15, 0.08), hardware);
    clip.position.y = halfHeight + 0.18;
    badge.add(clip);

    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 32), new THREE.MeshStandardMaterial({
      color: strapColor,
      side: THREE.DoubleSide,
      roughness: 0.94
    }));
    band.frustumCulled = false;
    const ribbon = band.geometry.getAttribute('position');
    scene.add(band, new THREE.HemisphereLight('#f0f6ff', '#65748f', 2));
    const key = new THREE.DirectionalLight('#ffffff', 1.6);
    key.position.set(-3, 5, 6);
    scene.add(key);

    const handle = document.createElement('div');
    handle.className = 'lanyard-handle';
    const track = container.closest('.team-carousel') || container;
    let expanded = false;
    let scale = 1;
    const rest = new THREE.Vector2(0, -0.41);
    const position = rest.clone();
    const velocity = new THREE.Vector2();
    const target = rest.clone();
    const attachment = new THREE.Vector3();
    const worldPointer = new THREE.Vector2();
    const grabOffset = new THREE.Vector2();
    let turn = 0;
    let pointer = null;
    let frame = 0;
    let previousTime = 0;
    let visible = false;

    function start() {
      if (!frame && visible && !disposed) frame = requestAnimationFrame(tick);
    }

    function draw() {
      badge.position.set(position.x, position.y, 0);
      badge.rotation.z = Math.atan2(position.x, camera.top - position.y) * 1.1;
      // Match the projected badge so transparent canvas areas never intercept a neighbor.
      handle.style.transform = `translate(-50%, -50%) translate(${position.x * scale}px, ${-position.y * scale}px) rotate(${-badge.rotation.z}rad) scaleX(${Math.abs(Math.cos(badge.rotation.y))})`;
      attachment.set(0, halfHeight + 0.22, 0).applyEuler(badge.rotation).add(badge.position);
      for (let row = 0; row <= 32; row++) {
        const progress = row / 32;
        const x = attachment.x * progress ** 1.32;
        const y = THREE.MathUtils.lerp(camera.top + 0.05, attachment.y, progress);
        const z = THREE.MathUtils.lerp(0, attachment.z, progress);
        const angle = badge.rotation.y * progress;
        const tilt = Math.atan2(1.32 * attachment.x * progress ** 0.32, camera.top + 0.05 - attachment.y);
        const dx = Math.cos(angle) * Math.cos(tilt) * 0.109;
        const dy = Math.cos(angle) * Math.sin(tilt) * 0.109;
        const dz = -Math.sin(angle) * 0.109;
        ribbon.setXYZ(row * 2, x - dx, y - dy, z - dz);
        ribbon.setXYZ(row * 2 + 1, x + dx, y + dy, z + dz);
      }
      ribbon.needsUpdate = true;
      band.geometry.computeVertexNormals();
      renderer.render(scene, camera);
    }

    function tick(now) {
      frame = 0;
      if (!visible || disposed) return;
      const dt = Math.min(1 / 30, (now - (previousTime || now - 16)) / 1000);
      previousTime = now;
      const goal = pointer ? target : rest;
      velocity.x += (goal.x - position.x) * 38 * dt;
      velocity.y += (goal.y - position.y) * 38 * dt;
      velocity.multiplyScalar(Math.exp(-(pointer ? 11 : 4.5) * dt));
      position.addScaledVector(velocity, dt);
      badge.rotation.y = THREE.MathUtils.damp(badge.rotation.y, turn, 10, dt);
      if (reducedMotion || pointer?.dragged) {
        position.copy(goal);
        velocity.set(0, 0);
        if (reducedMotion) badge.rotation.y = turn;
      }
      const moving = position.distanceToSquared(goal) + velocity.lengthSq() > 0.00001 ||
        Math.abs(badge.rotation.y - turn) > 0.001;
      if (expanded && !pointer && !moving) {
        expanded = false;
        container.removeAttribute('data-raised');
        resizeCanvas();
      }
      draw();
      if (moving) start();
    }

    function pointAt(event) {
      const rect = container.getBoundingClientRect();
      worldPointer.set((event.clientX - rect.left - rect.width / 2) / scale,
        (rect.top + rect.height / 2 - event.clientY) / scale);
    }

    function down(event) {
      if (event.button !== 0 || pointer) return;
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
      pointer.canDrag = event.pointerType !== 'touch' && !matchMedia(mobileQuery).matches;
      if (!pointer.canDrag) return;
      // The carousel can be swinging. Grab the projected center before
      // switching from the rotated slot to the full-width drag canvas.
      const bounds = handle.getBoundingClientRect();
      grabOffset.set((bounds.left + bounds.width / 2 - event.clientX) / scale,
        (event.clientY - bounds.top - bounds.height / 2) / scale);
      velocity.set(0, 0);
      target.copy(position);
      handle.setPointerCapture(event.pointerId);
    }

    function move(event) {
      if (event.pointerId !== pointer?.id) return;
      pointer.dragged ||= Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 6;
      if (!pointer.dragged || !pointer.canDrag) return;
      if (!expanded) {
        expanded = true;
        container.setAttribute('data-raised', '');
        resizeCanvas();
      }
      pointAt(event);
      target.copy(worldPointer).add(grabOffset);
      target.y = THREE.MathUtils.clamp(target.y, -camera.top + 0.8, camera.top - 1.7);
      start();
    }

    function release(event) {
      if (event.pointerId !== pointer?.id) return;
      if (!pointer.dragged && event.type === 'pointerup') turn = turn === 0 ? Math.PI : 0;
      if (pointer.canDrag && pointer.dragged) position.copy(target);
      pointer = null;
      start();
    }

    const listeners = { pointerdown: down, pointermove: move, pointerup: release,
      pointercancel: release, lostpointercapture: release };
    for (const [type, handler] of Object.entries(listeners)) handle.addEventListener(type, handler);

    // Expand only the moving badge's drawing surface. Keep its origin and
    // pixels per world unit fixed as the camera takes in the adjacent slots.
    function resizeCanvas() {
      // Measure the unrotated layout even when resizing mid-swing.
      const rect = expanded ? container.getBoundingClientRect() :
        { width: container.clientWidth, height: container.clientHeight, left: 0 };
      if (!rect.width || !rect.height) return;
      const bounds = expanded ? track.getBoundingClientRect() : rect;
      const left = bounds.left - rect.left;
      scale = rect.height / 3.5;
      camera.top = 1.75;
      camera.bottom = camera.top - bounds.height / scale;
      camera.left = (left - rect.width / 2) / scale;
      camera.right = camera.left + bounds.width / scale;
      camera.updateProjectionMatrix();
      canvas.style.left = `${left}px`;
      canvas.style.width = `${bounds.width}px`;
      canvas.style.height = `${bounds.height}px`;
      handle.style.width = `${width * scale}px`;
      handle.style.height = `${height * scale}px`;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(bounds.width, bounds.height, false);
    }

    const resize = new ResizeObserver(() => {
      resizeCanvas();
      // Resizing clears the canvas. Paint even when Team is still offscreen.
      draw();
    });

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      previousTime = 0;
      if (visible) start();
    });

    container.append(canvas, handle);
    resize.observe(container);
    resize.observe(track);
    intersection.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      for (const [type, handler] of Object.entries(listeners)) handle.removeEventListener(type, handler);
      for (const image of pendingImages) image.onload = null;
      const geometries = new Set();
      const materials = new Set();
      scene.traverse(object => {
        if (!object.isMesh) return;
        geometries.add(object.geometry);
        materials.add(object.material);
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => {
        material.map?.dispose();
        material.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      handle.remove();
      container.removeAttribute('data-raised');
      canvas.remove();
    };
  }, [frontImage, backImage, cardColor, strapColor, imageFit]);

  return <div ref={root} className={`lanyard ${className}`.trim()} style={style} aria-hidden="true">
    <div className="lanyard-fallback" onClick={event=>event.currentTarget.classList.toggle('is-flipped')} style={{ '--badge-color': cardColor, '--strap-color': strapColor }} />
  </div>;
}
