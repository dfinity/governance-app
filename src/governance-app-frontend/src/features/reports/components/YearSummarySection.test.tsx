import '@/i18n/config';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvent } from '@features/analytics/events';

import { MAIN } from '../utils/testUtils';
import { ReportTransactionType } from '../utils/transactionsCsv';
import { getYearPeriod, type YearSummary } from '../utils/yearSummary';
import { YearSummarySection } from './YearSummarySection';

const mocks = vi.hoisted(() => ({
  useYearSummary: vi.fn(),
  downloadCsv: vi.fn(),
  refetch: vi.fn(),
  event: vi.fn(),
}));

vi.mock('../hooks/useYearSummary', () => ({ useYearSummary: mocks.useYearSummary }));
vi.mock('../utils/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/csv')>()),
  downloadCsv: mocks.downloadCsv,
}));
vi.mock('@features/analytics/service', () => ({ analytics: { event: mocks.event } }));

const ICP = 100_000_000n;
const NOW = Date.UTC(2026, 10, 16);

const summary: YearSummary = {
  period: getYearPeriod(2025, NOW),
  rewards: [],
  rewardsTotalE8s: 0n,
  rewardsTotalHundredths: 0n,
  rewardsWithoutRate: 0,
  holdings: [{ entity: { kind: 'account', accountId: MAIN, name: 'Main' }, balanceE8s: 5n * ICP }],
  holdingsTotalE8s: 5n * ICP,
  holdingsRate: {
    dayMs: Date.UTC(2025, 11, 31),
    fiatDayMs: Date.UTC(2025, 11, 31),
    fiatIsFinal: true,
    icpToFiatE8s: 3n * ICP,
  },
  holdingsTotalHundredths: 1_500n,
  fiatRatesFinalAtMs: undefined,
  maturityE8s: undefined,
  receivedE8s: 5n * ICP,
  sentE8s: 0n,
  feesE8s: 0n,
  complete: true,
};

describe('YearSummarySection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts with the current year and loads a past year on a click', async () => {
    mocks.useYearSummary.mockReturnValue({ isPending: true });
    render(<YearSummarySection />);

    expect(mocks.useYearSummary).toHaveBeenLastCalledWith(2026);
    expect(screen.getByRole('radio', { name: '2026 to date' })).toBeTruthy();

    await userEvent.click(screen.getByRole('radio', { name: '2025' }));

    expect(mocks.useYearSummary).toHaveBeenLastCalledWith(2025);
  });

  it('shows the holdings at the end of a past year and downloads the CSV', async () => {
    mocks.useYearSummary.mockReturnValue({ isPending: false, isError: false, data: summary });
    render(<YearSummarySection />);

    expect(screen.getByTestId('year-summary-holdings').textContent).toContain(
      'Holdings on 31 Dec 2025',
    );
    expect(screen.getByText('No rewards in this period.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Download CSV Year summary' }));

    expect(mocks.downloadCsv).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: 'year-summary-2025.csv' }),
    );
    expect(mocks.event).toHaveBeenCalledWith(AnalyticsEvent.ReportDownload, {
      report: 'yearSummary',
      year: '2025',
    });
  });

  it('reports no new view when the summary reloads for another currency', () => {
    const loaded = { isPending: false, isError: false, data: summary };
    mocks.useYearSummary.mockReturnValue(loaded);
    const { rerender } = render(<YearSummarySection />);

    // A currency that fails to load, and then the first currency again.
    for (const state of [{ isPending: true }, { isPending: false, isError: true }, loaded]) {
      mocks.useYearSummary.mockReturnValue(state);
      rerender(<YearSummarySection />);
    }

    expect(mocks.event.mock.calls).toEqual([
      [AnalyticsEvent.ReportView, { report: 'yearSummary', year: '2026' }],
      [AnalyticsEvent.ReportViewError, { report: 'yearSummary', year: '2026' }],
    ]);
  });

  it('reports a view of a loaded year that the user selects again', async () => {
    mocks.useYearSummary.mockImplementation((year: number) =>
      year === 2025 ? { isPending: true } : { isPending: false, isError: false, data: summary },
    );
    render(<YearSummarySection />);

    await userEvent.click(screen.getByRole('radio', { name: '2025' }));
    await userEvent.click(screen.getByRole('radio', { name: '2026 to date' }));

    expect(mocks.event.mock.calls).toEqual([
      [AnalyticsEvent.ReportView, { report: 'yearSummary', year: '2026' }],
      [AnalyticsEvent.ReportView, { report: 'yearSummary', year: '2026' }],
    ]);
  });

  it('reports a view of each year that loads', async () => {
    mocks.useYearSummary.mockReturnValue({ isPending: true });
    const { rerender } = render(<YearSummarySection />);
    expect(mocks.event).not.toHaveBeenCalled();

    mocks.useYearSummary.mockReturnValue({ isPending: false, isError: false, data: summary });
    rerender(<YearSummarySection />);
    await userEvent.click(screen.getByRole('radio', { name: '2025' }));

    expect(mocks.event.mock.calls).toEqual([
      [AnalyticsEvent.ReportView, { report: 'yearSummary', year: '2026' }],
      [AnalyticsEvent.ReportView, { report: 'yearSummary', year: '2025' }],
    ]);
  });

  it('names the columns of the rewards table', () => {
    mocks.useYearSummary.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        ...summary,
        rewards: [
          {
            entity: { kind: 'account', accountId: MAIN, name: 'Main' },
            transaction: {
              id: 1n,
              timestampMs: Date.UTC(2025, 5, 1),
              type: ReportTransactionType.Reward,
              from: '',
              to: MAIN,
              amountE8s: ICP,
              feeE8s: undefined,
            },
            rate: undefined,
            valueHundredths: undefined,
          },
        ],
      },
    });
    render(<YearSummarySection />);

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Date (UTC)',
      'Account',
      'Amount (ICP)',
      'Value (USD)',
    ]);
  });

  it('says when the fiat values are final, as a UTC date', () => {
    mocks.useYearSummary.mockReturnValue({
      isPending: false,
      isError: false,
      data: { ...summary, fiatRatesFinalAtMs: Date.UTC(2026, 10, 19) },
    });
    render(<YearSummarySection />);

    expect(mocks.event).toHaveBeenCalledWith(AnalyticsEvent.ReportNonFinalNote, {
      report: 'yearSummary',
    });
    expect(screen.getByTestId('year-summary-non-final-note').textContent).toBe(
      'The USD values of the last days can still change. Download the report again after 00:00 UTC on Nov 19, 2026 at the earliest. In the new file, check the USD/USD rate date of the last days. If it is earlier than the date of the row, or if this note shows again, try again a few hours later.',
    );
  });

  it('reports the note once, when a successful load shows it', () => {
    const nonFinal = { ...summary, fiatRatesFinalAtMs: Date.UTC(2026, 10, 19) };
    mocks.useYearSummary.mockReturnValue({ isPending: false, isError: false, data: summary });
    const { rerender } = render(<YearSummarySection />);

    // A reload for another currency with non-final rates, a failed refetch, and a new load.
    for (const state of [
      { isPending: true },
      { isPending: false, isError: false, data: nonFinal },
      { isPending: false, isError: true, data: nonFinal },
      { isPending: false, isError: false, data: nonFinal },
    ]) {
      mocks.useYearSummary.mockReturnValue(state);
      rerender(<YearSummarySection />);
    }

    expect(
      mocks.event.mock.calls.filter(([name]) => name === AnalyticsEvent.ReportNonFinalNote),
    ).toEqual([[AnalyticsEvent.ReportNonFinalNote, { report: 'yearSummary' }]]);
  });

  it('reports no note when a failed refetch keeps data with non-final rates', () => {
    mocks.useYearSummary.mockReturnValue({
      isPending: false,
      isError: true,
      data: { ...summary, fiatRatesFinalAtMs: Date.UTC(2026, 10, 19) },
      refetch: mocks.refetch,
    });
    render(<YearSummarySection />);

    expect(mocks.event).not.toHaveBeenCalledWith(
      AnalyticsEvent.ReportNonFinalNote,
      expect.anything(),
    );
  });

  it('shows no note when the fiat values are final', () => {
    mocks.useYearSummary.mockReturnValue({ isPending: false, isError: false, data: summary });
    render(<YearSummarySection />);

    expect(screen.queryByTestId('year-summary-non-final-note')).toBeNull();
    expect(mocks.event).not.toHaveBeenCalledWith(
      AnalyticsEvent.ReportNonFinalNote,
      expect.anything(),
    );
  });

  it('shows no fiat reward income when a reward has no rate', () => {
    mocks.useYearSummary.mockReturnValue({
      isPending: false,
      isError: false,
      data: { ...summary, rewardsTotalE8s: 10n * ICP, rewardsWithoutRate: 1 },
    });
    render(<YearSummarySection />);

    const tile = screen.getByTestId('year-summary-rewards').textContent;
    expect(tile).toContain('-');
    expect(tile).toContain('10.00 ICP · 1 without a rate');
    expect(tile).not.toContain('€');
  });

  it('offers a retry after an error', async () => {
    mocks.useYearSummary.mockReturnValue({
      isPending: false,
      isError: true,
      refetch: mocks.refetch,
    });
    render(<YearSummarySection />);

    expect(mocks.event).toHaveBeenCalledWith(AnalyticsEvent.ReportViewError, {
      report: 'yearSummary',
      year: '2026',
    });

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
});
