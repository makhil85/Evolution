// The walk camera looks at the centre of the explorer. Clear a soft-edged
// window only through geometry in front of her, including merged trees and roofs.
// Work in view space so neither pixel density nor screen rotation changes it.
export function createWalkView(scene, camera, player) {
  const depth = { value: 0 };
  const defaultFov = camera.fov;
  const prepared = new WeakSet();
  const actor = new Set();
  const materials = mesh => Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  function prepare() {
    player.traverse(o => { if (o.isMesh) for (const m of materials(o)) actor.add(m); });
    scene.traverse(o => {
      // Townspeople already step out of the camera line as whole characters.
      if (!o.isMesh || o.parent?.name === 'townspeople') return;
      for (const mat of materials(o)) {
        if (!mat || actor.has(mat) || prepared.has(mat) || mat.isShaderMaterial) continue;
        prepared.add(mat);
        const compile = mat.onBeforeCompile;
        const key = mat.customProgramCacheKey();
        mat.customProgramCacheKey = () => key + ':walk-window';
        mat.onBeforeCompile = function (shader, renderer) {
          compile.call(this, shader, renderer);
          if (!shader.vertexShader.includes('#include <project_vertex>')) return;
          shader.uniforms.walkDepth = depth;
          shader.vertexShader = 'varying vec3 walkViewPos;\n' + shader.vertexShader.replace(
            '#include <project_vertex>', '#include <project_vertex>\nwalkViewPos = mvPosition.xyz;');
          shader.fragmentShader = 'varying vec3 walkViewPos;\nuniform float walkDepth;\n' +
            shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
              #include <clipping_planes_fragment>
              float front = -walkViewPos.z;
              // Ground and the explorer's shadow stay solid at her feet.
              vec3 fromTarget = walkViewPos + vec3(0.0, 0.0, walkDepth);
              float aboveFeet = 1.1 + dot(fromTarget, viewMatrix[1].xyz);
              if (walkDepth > 0.0 && aboveFeet > 0.10 && front < walkDepth - 0.12) {
                vec2 p = walkViewPos.xy * (walkDepth / max(front, 0.01));
                p.y -= clamp(p.y, -0.52, 0.72);
                // When the lens enters a canopy or roof, leave enough view to navigate.
                // Fade the entire foreground at arm's length, tapering to the silhouette.
                float nearLens = 1.0 - smoothstep(0.8, 3.8, front);
                float radius = length(p) * (1.0 - nearLens * nearLens);
                if (radius < 1.30) {
                  float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
                  if (radius < 0.84 + 0.46 * noise) discard;
                }
              }`);
        };
        mat.needsUpdate = true;
      }
    });
  }
  return {
    prepare,
    update(walking) {
      const fov = walking ? (camera.aspect < 0.85 ? 70 : 64) : defaultFov;
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      const p = player.position, c = camera.position;
      depth.value = walking ? Math.hypot(c.x - p.x, c.y - p.y - 1.1, c.z - p.z) : 0;
    },
  };
}
