import { describe, expect, it } from 'vitest';
import { workspaceAppearance, workspaceDefaults } from '@dineflow/contracts';

describe('workspace appearance templates', () => {
  it('accepts previously stored appearance settings and the built-in template', () => {
    expect(workspaceAppearance.parse(workspaceDefaults)).toEqual(
      workspaceDefaults,
    );
    expect(
      workspaceAppearance.parse({
        ...workspaceDefaults,
        template: 'street-market',
      }).template,
    ).toBe('street-market');
  });
  it('rejects arbitrary template IDs or runtime code', () => {
    expect(
      workspaceAppearance.safeParse({
        ...workspaceDefaults,
        template: 'unknown',
      }).success,
    ).toBe(false);
    expect(
      workspaceAppearance.safeParse({
        ...workspaceDefaults,
        template: '<script>',
      }).success,
    ).toBe(false);
  });
});
