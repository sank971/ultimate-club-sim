import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

function makePanelGeometry() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const normals: [number, number, number][] = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const positions: number[] = [];

  for (const [x, y, z] of normals) {
    const normal = new THREE.Vector3(x, y, z).normalize();
    const reference =
      Math.abs(normal.y) > 0.88 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3().crossVectors(reference, normal).normalize();
    const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    const corners = Array.from({ length: 5 }, (_, index) => {
      const angle = (index / 5) * Math.PI * 2;
      const direction = normal
        .clone()
        .multiplyScalar(Math.cos(0.27))
        .addScaledVector(tangent, Math.sin(0.27) * Math.cos(angle))
        .addScaledVector(bitangent, Math.sin(0.27) * Math.sin(angle))
        .multiplyScalar(1.012);
      return direction;
    });
    const center = normal.clone().multiplyScalar(1.012);

    for (let index = 0; index < corners.length; index += 1) {
      const current = corners[index]!;
      const next = corners[(index + 1) % corners.length]!;
      positions.push(
        center.x,
        center.y,
        center.z,
        current.x,
        current.y,
        current.z,
        next.x,
        next.y,
        next.z,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function ThreeMatchBall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the Three.js match ball.", error);
      setUnavailable(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(64, 64, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 10);
    camera.position.z = 4.4;

    scene.add(new THREE.HemisphereLight(0xeaf5ff, 0x30402b, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
    keyLight.position.set(-3, 4, 5);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x9bd5ff, 1.2);
    rimLight.position.set(3, -2, -3);
    scene.add(rimLight);

    const ball = new THREE.Group();
    const ballGeometry = new THREE.SphereGeometry(1, 32, 24);
    const ballMaterial = new THREE.MeshStandardMaterial({
      color: 0xf3f2e8,
      roughness: 0.48,
      metalness: 0.02,
    });
    ball.add(new THREE.Mesh(ballGeometry, ballMaterial));

    const panelGeometry = makePanelGeometry();
    const panelMaterial = new THREE.MeshStandardMaterial({
      color: 0x17231d,
      roughness: 0.58,
    });
    ball.add(new THREE.Mesh(panelGeometry, panelMaterial));
    scene.add(ball);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frameId: number | null = null;
    const renderFrame = (time: number) => {
      if (document.hidden) {
        frameId = null;
        return;
      }
      ball.rotation.x = time * 0.00038;
      ball.rotation.y = time * 0.00062;
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(renderFrame);
    };
    const startRendering = () => {
      if (!reducedMotion && !document.hidden && frameId === null) {
        frameId = requestAnimationFrame(renderFrame);
      }
    };
    const handleVisibility = () => {
      if (document.hidden && frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      } else {
        startRendering();
      }
    };

    if (reducedMotion) {
      renderer.render(scene, camera);
    } else {
      startRendering();
      document.addEventListener("visibilitychange", handleVisibility);
    }

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      document.removeEventListener("visibilitychange", handleVisibility);
      ballGeometry.dispose();
      panelGeometry.dispose();
      ballMaterial.dispose();
      panelMaterial.dispose();
      renderer.dispose();
    };
  }, []);

  return unavailable ? (
    <span className="matchday-live-ball-fallback" aria-hidden>
      ⚽
    </span>
  ) : (
    <canvas ref={canvasRef} className="matchday-live-ball-canvas" aria-hidden />
  );
}
