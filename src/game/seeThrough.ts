import * as THREE from 'three'

// Buildings (and the Shuto viaducts) get a see-through hole between the
// camera and the player, so they never hide you. Shared by World's
// buildings and hand-made landmarks such as ALMOND.

export interface SeeThroughUniforms {
  uPlayer: { value: THREE.Vector3 }
  uCam: { value: THREE.Vector3 }
  uCone: { value: number }
}

/** How big the hole is, 1 = as usual. Shared by every material: the
 *  over-the-shoulder chat camera (Player.tsx) shrinks it, since that camera
 *  sits right behind you and a big hole would eat the walls beside you. */
export const seeThroughCone = { value: 1 }

export const seeThroughUniforms = (): SeeThroughUniforms => ({
  uPlayer: { value: new THREE.Vector3() },
  uCam: { value: new THREE.Vector3() },
  uCone: seeThroughCone,
})

/**
 * GLSL for the fragment shader, after clipping. Needs `vWorld` (world
 * position), `vBase` (ground height under the wall) and the uniforms above
 * declared (SEE_THROUGH_UNIFORMS).
 *
 * `cone`: a hole shaped like a cone with its tip at the camera, so it stays
 * the same size on screen however far the wall is from the player.
 * `overhead`: also cut a cylinder this wide (meters) around the line of
 * sight through anything well above the player. That is for the Shuto
 * Expressway decks, which run just under the camera over Roppongi-dori and
 * would otherwise hide the whole pavement in front of ALMOND.
 */
export function seeThroughGlsl({ cone = 3.2, overhead = 0 } = {}) {
  return /* glsl */ `
  {
    vec3 pa = vWorld - uPlayer;
    vec3 ba = uCam - uPlayer;
    float t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float d = length(pa - ba * t);
    float r = ${cone.toFixed(2)} * uCone * (1.0 - t);
    float edge = smoothstep(r * 0.7, r, d);
    ${
      overhead > 0
        ? // A wide cut (the diorama's view of the Shuto) takes the piers in front too, not just the decks.
          `if ((${overhead >= 30 ? 'true' : 'false'} || vWorld.y > uPlayer.y + 3.0) && t > 0.05) edge = min(edge, smoothstep(${(overhead * 0.6).toFixed(2)} * uCone, ${overhead.toFixed(2)} * uCone, d));`
        : ''
    }
    float dither = fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25)) + 0.125);
    if (t > 0.03 && vWorld.y - vBase > 0.7 && edge < dither) discard;
  }`
}

/** The uniforms' GLSL declarations, for the fragment shader's top. */
export const SEE_THROUGH_UNIFORMS = 'uniform vec3 uPlayer; uniform vec3 uCam; uniform float uCone;'

/** While talking, over your shoulder: trees (whose crowns hang at about
 *  head height) open up along the line from the camera to the face you're
 *  looking at, so a branch never fills the shot. Set by Player.tsx. */
export const chatCut = {
  uCam: { value: new THREE.Vector3() },
  uAim: { value: new THREE.Vector3() },
  /** 0: off (the usual view from above), 1: fully open. */
  uCut: { value: 0 },
}

/** Adds the chat cut to a material (needs no attributes of its own). */
export function withChatCut<M extends THREE.Material>(m: M) {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, chatCut)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorld;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 cutW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cutW = instanceMatrix * cutW;
        #endif
        vCutWorld = (modelMatrix * cutW).xyz;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCam; uniform vec3 uAim; uniform float uCut; varying vec3 vCutWorld;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uCut > 0.01) {
          vec3 pa = vCutWorld - uCam;
          vec3 ba = uAim - uCam;
          float t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
          float d = length(pa - ba * t);
          // A tube to just short of their face, wider near the camera.
          float r = uCut * mix(1.6, 0.7, t) * step(t, 0.97);
          float dither = fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25)) + 0.125);
          if (smoothstep(r * 0.6, r, d) < dither) discard;
        }`,
      )
  }
  m.customProgramCacheKey = () => 'chat-cut'
  return m
}
