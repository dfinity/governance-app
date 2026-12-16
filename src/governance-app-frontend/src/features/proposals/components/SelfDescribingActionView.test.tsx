import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SelfDescribingActionView } from './SelfDescribingActionView';

describe('SelfDescribingActionView', () => {
  it('puts start before end, then the other keys in alphabetical order', () => {
    render(
      <SelfDescribingActionView
        action={{
          typeName: 'Range',
          typeDescription: undefined,
          value: {
            Map: [
              ['name', { Text: 'range' }],
              ['end', { Text: 'je4qa-5yaaa-aaaab-qb3oq-cai' }],
              ['start', { Text: 'eksib-hyaaa-aaaab-qaaea-cai' }],
            ],
          },
        }}
      />,
    );

    const keys = screen.getAllByRole('term').map((term) => term.textContent);
    expect(keys).toEqual(['start', 'end', 'name']);
  });
});
