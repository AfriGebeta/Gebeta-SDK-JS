let cheap: boolean | undefined;

/**
 * Is multisampling affordable? Phones and graphics cards do it almost for free; on Intel's shared
 * graphics it takes as long as drawing the map itself. Those get `SmoothEdgesLayer` instead.
 */
export function multisamplingIsCheap(): boolean {
  if (cheap !== undefined) return cheap;
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  // Without WebGL 2 there is no other way to smooth edges.
  cheap = !gl || !/intel/i.test(name) || /\barc\b/i.test(name);
  return cheap;
}
