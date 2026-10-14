import { describe, it, expect } from 'vitest';
import { isSoftwareRendererName } from './init.js';

// Tâche C5 LOT 2C — détecteur de rendu logiciel (bandeau + qualité réduite).
describe('isSoftwareRendererName (C5 LOT 2C)', () => {
  it('détecte SwiftShader (ANGLE)', () => {
    expect(
      isSoftwareRendererName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) [Vulkan 1.3.0]))')
    ).toBe(true);
  });

  it('détecte llvmpipe (Mesa logiciel)', () => {
    expect(isSoftwareRendererName('llvmpipe (LLVM 15, 256 bits)')).toBe(true);
  });

  it('GPU réel non signalé', () => {
    expect(isSoftwareRendererName('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11)')).toBe(false);
    expect(isSoftwareRendererName('Apple M1')).toBe(false);
    expect(isSoftwareRendererName('')).toBe(false);
  });
});
