import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
  vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }
`;

export function createCarbonOrganismMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uUV: { value: 0.75 },
      uFlux: { value: 0.55 },
      uRad: { value: 0.3 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlux;
      uniform float uRad;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying float vDisp;
      ${NOISE_GLSL}

      float displace(vec3 p) {
        float t = uTime * (0.45 + uFlux * 0.9);
        float n1 = snoise(p * 1.9 + vec3(t * 0.3, -t * 0.2, t * 0.15));
        float n2 = snoise(p * 4.4 - vec3(t * 0.4)) * 0.35;
        float ridge = abs(snoise(p * 3.1 + t * 0.2)) * (0.3 + uRad * 0.4);
        return (n1 * 0.22 + n2 * 0.14 + ridge * 0.12);
      }

      void main() {
        vec3 n = normalize(position);
        float d = displace(n);
        vec3 displaced = position + n * d;

        // Finite-difference analytical normal for razor-sharp smooth shading
        float eps = 0.025;
        vec3 tangent = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
        vec3 bitangent = normalize(cross(n, tangent));
        vec3 p1 = normalize(n + tangent * eps);
        vec3 p2 = normalize(n + bitangent * eps);
        vec3 d1 = p1 * (length(position) + displace(p1)) - displaced;
        vec3 d2 = p2 * (length(position) + displace(p2)) - displaced;
        vec3 calcNormal = normalize(cross(d1, d2));
        if (dot(calcNormal, n) < 0.0) calcNormal = -calcNormal;

        vLocalPos = displaced;
        vDisp = d;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * calcNormal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uUV;
      uniform float uFlux;
      uniform float uRad;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      varying float vDisp;
      ${NOISE_GLSL}

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        vec3 L = normalize(vec3(0.2, 0.95, 0.4));
        vec3 H = normalize(L + V);

        // Micro cellular vein bump
        float vein = abs(snoise(vLocalPos * 9.5 + uTime * 0.25));
        float veinGlow = smoothstep(0.16, 0.0, vein);

        // Translucent Subsurface Scattering (SSS)
        float ndl = dot(N, L);
        float wrapSSS = pow(max(0.0, (ndl + 0.65) / 1.65), 1.8);
        float backLight = pow(max(0.0, dot(V, -L)), 3.0) * 0.8;
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
        float spec = pow(max(0.0, dot(N, H)), 72.0);

        vec3 deepTissue = vec3(0.03, 0.14, 0.12);
        vec3 subSurface = mix(vec3(0.06, 0.68, 0.45), vec3(0.35, 0.95, 0.35), uRad);
        vec3 biolumVein = mix(vec3(0.1, 1.6, 1.2), vec3(1.8, 0.5, 1.2), uRad);

        vec3 col = deepTissue * (0.25 + max(0.0, ndl) * 0.8);
        col += subSurface * (wrapSSS * 0.65 + backLight) * (0.5 + uUV * 0.7);
        col += biolumVein * veinGlow * (0.45 + uFlux * 0.9) * (0.6 + 0.4 * sin(uTime * 3.0 - vDisp * 12.0));
        col += vec3(0.7, 1.0, 0.95) * spec * 1.1; // wet mucus highlight
        col += vec3(0.15, 0.9, 0.75) * fresnel * (0.5 + uUV * 0.4);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createSilicaCrystalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uUV: { value: 0.75 },
      uFlux: { value: 0.55 },
      uRad: { value: 0.3 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlux;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        float pulse = 1.0 + sin(uTime * (1.2 + uFlux) + position.y * 4.0) * 0.025;
        vec3 p = position * pulse;
        vLocalPos = p;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uUV;
      uniform float uFlux;
      uniform float uRad;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      ${NOISE_GLSL}

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        vec3 L = normalize(vec3(-0.3, 0.95, 0.5));
        vec3 H = normalize(L + V);

        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.4);
        float spec = pow(max(0.0, dot(N, H)), 140.0);

        // Iridescent thin-film dispersion
        vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fresnel * 1.4 + vec3(0.0, 0.33, 0.67)) + uTime * 0.3);

        // Internal piezoelectric lightning lattice
        float lattice = abs(snoise(vLocalPos * 7.5 + vec3(0.0, uTime * 0.4, 0.0)));
        float piezoArc = smoothstep(0.045, 0.0, lattice) * (0.4 + uFlux * 1.5);

        vec3 baseQuartz = vec3(0.05, 0.12, 0.24);
        vec3 col = baseQuartz * (0.4 + max(0.0, dot(N, L)));
        col += irid * fresnel * (0.8 + uUV * 0.9);
        col += vec3(0.35, 1.4, 2.6) * piezoArc;
        col += vec3(1.5, 1.8, 2.2) * spec;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function createLightFormMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uUV: { value: 0.75 },
      uFlux: { value: 0.55 },
      uRad: { value: 0.3 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uUV;
      uniform float uFlux;
      uniform float uRad;
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      ${NOISE_GLSL}

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        float rim = 1.0 - abs(dot(N, V));

        float t = uTime * (0.8 + uFlux * 1.1);
        float n1 = snoise(vLocalPos * 2.8 + vec3(t, -t * 0.7, t * 0.4));
        float n2 = snoise(vLocalPos * 6.0 - vec3(t * 1.2, t * 0.5, 0.0));
        float ribbon = smoothstep(0.16, 0.0, abs(n1 + n2 * 0.45));

        vec3 coreCol = mix(vec3(0.4, 0.85, 2.5), vec3(2.2, 0.55, 2.4), uRad);
        vec3 hotWhite = vec3(2.4, 2.6, 3.0);

        float intensity = (ribbon * 1.45 + pow(rim, 2.2) * 0.9) * (0.55 + uUV * 0.75);
        vec3 col = mix(coreCol, hotWhite, ribbon * 0.65) * intensity;

        gl_FragColor = vec4(col, clamp(intensity * 0.85, 0.0, 1.0));
      }
    `,
  });
}

export function createSynthesisCrucibleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWeights: { value: new THREE.Vector4(0.4, 0.2, 0.2, 0.2) },
      uSpliceFlash: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uWeights;
      uniform float uSpliceFlash;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      ${NOISE_GLSL}

      float morphDisp(vec3 p) {
        float organic = snoise(p * 2.2 + uTime * 0.7) * 0.24 * uWeights.x;
        float crystal = floor(abs(snoise(p * 3.5)) * 4.0) * 0.07 * uWeights.y;
        float mech = step(0.1, sin(p.y * 14.0 + uTime * 2.0)) * 0.06 * uWeights.z;
        float photonic = sin(p.x * 8.0 + uTime * 4.0) * cos(p.z * 8.0 - uTime * 3.0) * 0.14 * uWeights.w;
        return organic + crystal + mech + photonic + snoise(p * 6.0 + uTime * 8.0) * 0.12 * uSpliceFlash;
      }

      void main() {
        vec3 n = normalize(position);
        float d = morphDisp(n);
        vec3 displaced = position + n * d;

        float eps = 0.025;
        vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
        vec3 b = normalize(cross(n, t));
        vec3 d1 = (normalize(n + t * eps) * (length(position) + morphDisp(normalize(n + t * eps)))) - displaced;
        vec3 d2 = (normalize(n + b * eps) * (length(position) + morphDisp(normalize(n + b * eps)))) - displaced;
        vec3 calcN = normalize(cross(d1, d2));
        if (dot(calcN, n) < 0.0) calcN = -calcN;

        vLocalPos = displaced;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * calcN);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uWeights;
      uniform float uSpliceFlash;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      ${NOISE_GLSL}

      void main() {
        vec3 N = normalize(vNormalView);
        vec3 V = normalize(vViewPos);
        vec3 L = normalize(vec3(0.3, 1.0, 0.6));
        vec3 H = normalize(L + V);

        float ndl = max(0.0, dot(N, L));
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 2.8);
        float spec = pow(max(0.0, dot(N, H)), 96.0);

        vec3 cCarbon = vec3(0.12, 1.15, 0.72);
        vec3 cSilica = vec3(0.25, 0.95, 2.10);
        vec3 cMech   = vec3(1.65, 0.65, 0.20);
        vec3 cLight  = vec3(1.55, 0.45, 2.40);

        vec3 domainCol =
          cCarbon * uWeights.x +
          cSilica * uWeights.y +
          cMech   * uWeights.z +
          cLight  * uWeights.w;

        float filament = smoothstep(0.12, 0.0, abs(snoise(vLocalPos * 6.0 - uTime * 1.1)));
        vec3 col = domainCol * (0.25 + ndl * 0.85);
        col += domainCol * fresnel * 1.3;
        col += domainCol * filament * 1.25;
        col += vec3(1.6) * spec;
        col += vec3(2.8, 3.2, 3.5) * uSpliceFlash;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
