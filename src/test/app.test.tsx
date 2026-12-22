import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../App';

async function renderExploreAt(path: string) {
  window.history.replaceState(null, '', path);
  render(<App />);
  await screen.findByRole('combobox', { name: /Search municipality|Search region/ });
}

describe('Explore view', () => {
  it('finds Kamnik by search and shows its top destination with exact count; changing year updates linked views', async () => {
    await renderExploreAt('/');
    const combo = await screen.findByRole('combobox', { name: 'Search municipality' });
    fireEvent.change(combo, { target: { value: 'Kamnik' } });
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByRole('option', { name: 'Kamnik' })).toBeInTheDocument();
    fireEvent.keyDown(combo, { key: 'ArrowDown' });
    fireEvent.keyDown(combo, { key: 'ArrowUp' });
    fireEvent.keyDown(combo, { key: 'Enter' });

    await screen.findByRole('heading', { name: 'Kamnik' });
    expect(window.location.search).toContain('focus=043');
    const outgoing = await screen.findByRole('region', { name: 'Top outgoing destinations' });
    await waitFor(() => {
      expect(within(outgoing).getByRole('button', { name: 'Ljubljana' })).toBeInTheDocument();
      expect(within(outgoing).getByText('4,389')).toBeInTheDocument();
    });
    expect(within(outgoing).getByText('51.2%')).toBeInTheDocument();

    // Change year and confirm linked lists and headline update together.
    const yearSelect = screen.getByLabelText('Year');
    fireEvent.change(yearSelect, { target: { value: '2019' } });
    await waitFor(() => {
      expect(window.location.search).toContain('year=2019');
      const updatedOutgoing = screen.getByRole('region', { name: 'Top outgoing destinations' });
      expect(within(updatedOutgoing).getByText('4,624')).toBeInTheDocument();
    });
    expect(within(document.querySelector('.headline-card') as HTMLElement).getByText('64.4')).toBeInTheDocument();
  });

  it('applies direction and threshold filters and shows an explicit empty state with a relax action', async () => {
    await renderExploreAt('/?focus=061&dir=in');
    await screen.findByRole('heading', { name: 'Ljubljana' });
    await waitFor(() => {
      expect(screen.getAllByTestId('flow-arc').length).toBeGreaterThan(0);
    });

    const minInput = screen.getByLabelText('Minimum count');
    fireEvent.change(minInput, { target: { value: '999999' } });
    expect(await screen.findByText('No links above this threshold.')).toBeInTheDocument();
    expect(screen.queryAllByTestId('flow-arc')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Relax filters' }));
    await waitFor(() => {
      expect(screen.getAllByTestId('flow-arc').length).toBeGreaterThan(0);
    });
    expect(window.location.search).not.toContain('min=');
  });

  it('shows unknown-residence workers as a distinct non-selectable incoming row', async () => {
    await renderExploreAt('/?focus=061&dir=in');
    await screen.findByRole('heading', { name: 'Ljubljana' });
    const incoming = await screen.findByRole('region', { name: 'Top incoming origins' });
    const cell = await within(incoming).findByText('Unknown municipality of residence');
    expect(cell.closest('button')).toBeNull();
    expect(within(incoming).getByText('3,143')).toBeInTheDocument();
    // Never drawn as an arc.
    const arcs = screen.getAllByTestId('flow-arc');
    expect(arcs.some((arc) => arc.getAttribute('data-origin') === '999')).toBe(false);
  });
});

describe('Compare view', () => {
  it('states the link-set rule and evaluates the same pairs in both years', async () => {
    await renderExploreAt('/compare?focus=043&dir=out&from=2019&to=2025');
    await screen.findByRole('heading', { name: 'Kamnik: 2019 vs 2025' });
    await waitFor(() => {
      expect(screen.getByText(/the same origin–destination pairs/i)).toBeInTheDocument();
    });
    const flowSection = await screen.findByRole('region', { name: 'Selected flows: 2019 vs 2025' });
    const row = await within(flowSection).findByRole('row', { name: /Kamnik → Ljubljana/ });
    expect(within(row).getByText('4,624')).toBeInTheDocument();
    expect(within(row).getByText('4,389')).toBeInTheDocument();
    expect(within(row).getByText('−235')).toBeInTheDocument();

    await waitFor(() => {
      const baselineArc = document.querySelector(
        '[data-testid="map-svg-compare-baseline"] [data-testid="flow-arc"][data-origin="043"][data-destination="061"]',
      );
      const comparisonArc = document.querySelector(
        '[data-testid="map-svg-compare-comparison"] [data-testid="flow-arc"][data-origin="043"][data-destination="061"]',
      );
      expect(baselineArc).not.toBeNull();
      expect(comparisonArc).not.toBeNull();
    });
  });
});
