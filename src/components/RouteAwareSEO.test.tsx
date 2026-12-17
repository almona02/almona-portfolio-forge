import { cleanup, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isOperationalPath, RouteAwareSEO } from './RouteAwareSEO';

const helmetProps: Record<string, unknown>[] = [];

vi.mock('./SEO', () => ({
  default: (props: Record<string, unknown>) => {
    helmetProps.push(props);
    return null;
  },
}));

afterEach(() => {
  cleanup();
  helmetProps.length = 0;
});

describe('RouteAwareSEO (W5-C)', () => {
  it('marks studio and login as operational (noindex)', () => {
    expect(isOperationalPath('/fabricator/studio/command')).toBe(true);
    expect(isOperationalPath('/login')).toBe(true);
    expect(isOperationalPath('/products')).toBe(false);
  });

  it('passes noindex for studio routes', () => {
    render(
      <MemoryRouter initialEntries={['/fabricator/studio/command']}>
        <Routes>
          <Route path="*" element={<RouteAwareSEO />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(helmetProps.at(-1)?.noindex).toBe(true);
  });

  it('indexes public products with override metadata', () => {
    render(
      <MemoryRouter initialEntries={['/products']}>
        <Routes>
          <Route path="*" element={<RouteAwareSEO />} />
        </Routes>
      </MemoryRouter>,
    );
    const last = helmetProps.at(-1);
    expect(last?.noindex).toBe(false);
    expect(String(last?.title)).toMatch(/YILMAZ/i);
  });
});
