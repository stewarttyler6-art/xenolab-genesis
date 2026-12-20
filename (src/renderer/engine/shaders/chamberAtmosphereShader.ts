import * as THREE from 'three';

export function createVolumetricConeMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 0.75 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vec3 viewDir = normalize(vViewPos);
        float edgeFade = pow(abs(dot(vNormalView, viewDir)), 1.7);
        float verticalFade = smoothstep(0.0, 0.85, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        float shimmer = 0.88 + 0.12 * sin(vUv.x * 24.0 + uTime * 1.4);
        float alpha = edgeFade * verticalFade * shimmer * uIntensity * 0.24;
        gl_FragColor = vec4(uColor * (1.2 + uIntensity * 0.6), alpha);
      }
    `,
  });
}
