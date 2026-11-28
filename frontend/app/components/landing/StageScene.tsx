"use client";

import { useEffect, useRef } from "react";
import type * as THREE_NS from "three";

/**
 * The guarded-pipeline 3D scene: five stage cores joined by one conduit, with
 * data particles flowing stage-to-stage and a gentle pointer parallax. Client
 * only; three.js is imported lazily so the main bundle never carries it.
 */
export default function StageScene({ className = "" }: { className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    void (async () => {
      const THREE = await import("three");
      if (disposed || !hostRef.current) return;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
      camera.position.set(0, 0.9, 5.8);

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      host.appendChild(renderer.domElement);

      scene.add(new THREE.AmbientLight(0xffffff, 0.9));
      const pointLight1 = new THREE.PointLight(0x6366f1, 2.5, 30);
      pointLight1.position.set(4, 5, 5);
      scene.add(pointLight1);
      const pointLight2 = new THREE.PointLight(0x22d3ee, 2.2, 30);
      pointLight2.position.set(-5, -2, 4);
      scene.add(pointLight2);

      const mainGroup = new THREE.Group();
      scene.add(mainGroup);

      const colors = [0x818cf8, 0xa78bfa, 0x22d3ee, 0x38bdf8, 0x34d399];
      const disposables: { dispose?: () => void }[] = [];
      const stageCores: {
        group: InstanceType<typeof THREE.Group>;
        core: InstanceType<typeof THREE.Mesh>;
        ring: InstanceType<typeof THREE.Mesh>;
        shield: InstanceType<typeof THREE.Mesh>;
        speed: number;
        baseY: number;
      }[] = [];

      for (let i = 0; i < 5; i++) {
        const nodeGroup = new THREE.Group();
        nodeGroup.position.x = (i - 2) * 1.55;

        const ringGeo = new THREE.TorusGeometry(0.55, 0.025, 16, 64);
        const ringMat = new THREE.MeshStandardMaterial({
          color: colors[i],
          emissive: colors[i],
          emissiveIntensity: 0.6,
          roughness: 0.2,
          metalness: 0.8,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 3;
        nodeGroup.add(ring);

        const coreGeo = new THREE.OctahedronGeometry(0.28, 0);
        const coreMat = new THREE.MeshPhongMaterial({
          color: colors[i],
          emissive: 0x051424,
          specular: 0xffffff,
          shininess: 90,
          transparent: true,
          opacity: 0.9,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        nodeGroup.add(core);

        const shieldGeo = new THREE.RingGeometry(0.68, 0.72, 32);
        const shieldMat = new THREE.MeshBasicMaterial({
          color: colors[i],
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.4,
        });
        const shield = new THREE.Mesh(shieldGeo, shieldMat);
        shield.rotation.y = Math.PI / 4;
        nodeGroup.add(shield);

        mainGroup.add(nodeGroup);
        disposables.push(ringGeo, ringMat, coreGeo, coreMat, shieldGeo, shieldMat);
        stageCores.push({ group: nodeGroup, core, ring, shield, speed: 0.015 + i * 0.004, baseY: 0 });
      }

      const tubeCurve = new THREE.LineCurve3(
        new THREE.Vector3(-3.5, 0, 0),
        new THREE.Vector3(3.5, 0, 0),
      );
      const tubeGeo = new THREE.TubeGeometry(tubeCurve, 64, 0.04, 12, false);
      const tubeMat = new THREE.MeshBasicMaterial({ color: 0x818cf8, transparent: true, opacity: 0.6 });
      mainGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
      disposables.push(tubeGeo, tubeMat);

      // Data particles streaming through the conduit.
      const particleCount = 180;
      const particleGeo = new THREE.BufferGeometry();
      const positions = new Float32Array(particleCount * 3);
      const speeds = new Float32Array(particleCount);
      for (let p = 0; p < particleCount; p++) {
        positions[p * 3] = (Math.random() - 0.5) * 8.5;
        positions[p * 3 + 1] = (Math.random() - 0.5) * 1.8;
        positions[p * 3 + 2] = (Math.random() - 0.5) * 2.5;
        speeds[p] = 0.02 + Math.random() * 0.03;
      }
      particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const particleMat = new THREE.PointsMaterial({
        color: 0x67e8f9,
        size: 0.07,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
      });
      mainGroup.add(new THREE.Points(particleGeo, particleMat));
      disposables.push(particleGeo, particleMat);

      // Pointer parallax (scoped to the scene host — never hijacks scroll).
      let mouseX = 0;
      let mouseY = 0;
      let targetX = 0;
      let targetY = 0;
      const onPointerMove = (e: PointerEvent) => {
        const rect = host.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        targetX = (((e.clientX - rect.left) / rect.width) * 2 - 1) * 0.45;
        targetY = (-(((e.clientY - rect.top) / rect.height) * 2 - 1)) * 0.3;
      };
      const resetPointer = () => {
        targetX = 0;
        targetY = 0;
      };
      host.addEventListener("pointermove", onPointerMove);
      host.addEventListener("pointerleave", resetPointer);

      const measure = () => {
        const w = Math.max(host.clientWidth, 320);
        const h = Math.max(host.clientHeight, 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(host);

      let reqId = 0;
      function animate(time: number) {
        if (disposed) return;
        reqId = requestAnimationFrame(animate);
        mouseX += (targetX - mouseX) * 0.05;
        mouseY += (targetY - mouseY) * 0.05;
        mainGroup.rotation.y = mouseX + Math.sin(time * 0.0006) * 0.1;
        mainGroup.rotation.x = -mouseY + Math.cos(time * 0.0007) * 0.06;
        for (const [idx, item] of stageCores.entries()) {
          item.core.rotation.x += item.speed;
          item.core.rotation.y += item.speed * 1.3;
          item.ring.rotation.z += item.speed * 0.7;
          item.shield.rotation.x += item.speed * 0.5;
          item.shield.rotation.y += item.speed * 0.8;
          item.group.position.y = Math.sin(time * 0.002 + idx * 1.1) * 0.12;
        }
        const posAttr = particleGeo.getAttribute(
          "position",
        ) as THREE_NS.BufferAttribute;
        const positions = posAttr.array as Float32Array;
        for (let p = 0; p < particleCount; p++) {
          positions[p * 3] += speeds[p];
          if (positions[p * 3] > 4.2) positions[p * 3] = -4.2;
        }
        posAttr.needsUpdate = true;
        renderer.render(scene, camera);
      }
      reqId = requestAnimationFrame(animate);

      cleanup = () => {
        cancelAnimationFrame(reqId);
        observer.disconnect();
        host.removeEventListener("pointermove", onPointerMove);
        host.removeEventListener("pointerleave", resetPointer);
        for (const d of disposables) d.dispose?.();
        renderer.dispose();
        host.removeChild(renderer.domElement);
      };
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  return <div ref={hostRef} className={`h-full w-full ${className}`} aria-hidden />;
}
