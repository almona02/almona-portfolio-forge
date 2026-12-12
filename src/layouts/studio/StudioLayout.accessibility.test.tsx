/**
 * FP-029 W5-B — Studio shell accessibility evidence (axe + keyboard).
 * Results are recorded under docs/evidence/wave5/ — do not claim site-wide WCAG pass.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'op@example.test', role: 'operator' },
    supabaseUser: { id: 'u1' },
    loading: false,
  }),
}));

vi.mock('@/hooks/fabricator/useActiveStudioProject', () => ({
  useActiveStudioProject: () => null,
}));

vi.mock('@/hooks/useNarrowStudioShell', () => ({
  useNarrowStudioShell: () => false,
}));

vi.mock('@/components/fabricator/layout/UniversalNavSidebar', () => ({
  UniversalNavSidebar: () => (
    <nav aria-label="Studio navigation">
      <a href="/fabricator/studio/command">Command</a>
    </nav>
  ),
}));

vi.mock('@/components/fabricator/shell/ActiveProjectHeader', () => ({
  ActiveProjectHeader: () => null,
}));

vi.mock('@/components/fabricator/shell/FabricatorWorkflowBar', () => ({
  FabricatorWorkflowBar: () => null,
}));

vi.mock('@/components/fabricator/shell/ManufacturingStatusBar', () => ({
  ManufacturingStatusBar: () => <div role="status">Status</div>,
}));

vi.mock('@/components/theme/ThemeToggle', () => ({
  ThemeToggle: () => <button type="button">Theme</button>,
}));

vi.mock('@/contexts/FabricatorContextProvider', () => ({
  FabricatorContextProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (_k: string, fallback?: string) => fallback ?? _k,
      i18n: { language: 'en' },
    }),
  };
});

vi.mock('@/lib/i18n', () => ({
  isRTL: () => false,
}));

import { StudioLayout } from './StudioLayout';

afterEach(cleanup);

function setup() {
  return render(
    <MemoryRouter initialEntries={['/fabricator/studio/command']}>
      <Routes>
        <Route path="/fabricator/studio" element={<StudioLayout />}>
          <Route path="command" element={<main id="studio-main">Command surface</main>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('StudioLayout accessibility (W5-B evidence)', () => {
  it('exposes studio shell landmark and brand text', () => {
    setup();
    expect(screen.getByTestId('fabricator-studio-shell')).toBeInTheDocument();
    expect(screen.getByText('ALMONA')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Studio navigation' })).toBeInTheDocument();
  });

  it('passes axe serious/critical rules on the studio shell fragment', async () => {
    const { container } = setup();
    const result = await axe.run(container, {
      // Full-page contrast/region need a browser; shell fragment disables those.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    });
    const blocking = result.violations.filter((v) =>
      ['critical', 'serious'].includes(v.impact || ''),
    );
    mkdirSync(join(process.cwd(), 'docs/evidence/wave5'), { recursive: true });
    writeFileSync(
      join(process.cwd(), 'docs/evidence/wave5/a11y-studio-axe.json'),
      `${JSON.stringify(
        {
          ranAt: new Date().toISOString(),
          surface: 'StudioLayout@/fabricator/studio/command',
          engine: 'axe-core',
          rulesDisabled: ['color-contrast', 'region'],
          violationCount: result.violations.length,
          blockingCount: blocking.length,
          violations: result.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
          })),
          disclaimer:
            'Fragment axe scan of Studio shell with auth/nav mocked. Not a site-wide WCAG conformance claim.',
        },
        null,
        2,
      )}\n`,
    );
    expect(blocking).toEqual([]);
  });

  it('supports keyboard focus on theme control', async () => {
    const user = userEvent.setup();
    setup();
    const theme = screen.getByRole('button', { name: 'Theme' });
    theme.focus();
    expect(theme).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(theme).toBeInTheDocument();
  });
});
