/** The real decoder: Jest can't load its ES module, and its CommonJS one has no named export. */
export const MeshoptDecoder = jest.requireActual('meshoptimizer/decoder.cjs');
