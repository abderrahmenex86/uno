import { fireEvent, render, screen } from '@testing-library/react-native';
import type { RulesConfig } from '@uno/protocol';

import { RulesPanel, type RulesPanelProps } from '@/components/RulesPanel';
import { OFFICIAL_RULES, RULE_TOGGLES } from '@/game/rules';

function makeSettings(overrides: Partial<RulesConfig> = {}): RulesConfig {
  return { ...OFFICIAL_RULES, ...overrides };
}

function makeProps(overrides: Partial<RulesPanelProps> = {}): RulesPanelProps {
  return {
    settings: makeSettings(),
    isHost: true,
    onChange: jest.fn(),
    onReset: jest.fn(),
    ...overrides,
  };
}

async function renderPanel(overrides: Partial<RulesPanelProps> = {}) {
  const props = makeProps(overrides);
  const result = await render(<RulesPanel {...props} />);
  return { props, ...result };
}

describe('RulesPanel', () => {
  it('renders the header, match length segments, and all nine toggle rows', async () => {
    await renderPanel();

    expect(screen.getByText('Rules')).toBeOnTheScreen();

    const single = screen.getByRole('button', { name: 'Single round' });
    const to500 = screen.getByRole('button', { name: 'First to 500' });
    expect(single.props.accessibilityState).toMatchObject({ selected: true });
    expect(to500.props.accessibilityState).toMatchObject({ selected: false });

    for (const toggle of RULE_TOGGLES) {
      const row = screen.getByRole('switch', { name: toggle.label });
      expect(row).toBeOnTheScreen();
      expect(screen.getByText(toggle.label)).toBeOnTheScreen();
      expect(screen.getByText(toggle.description)).toBeOnTheScreen();
    }
  });

  it('toggles a rule off/on from its current value', async () => {
    const { props } = await renderPanel();

    await fireEvent.press(
      screen.getByRole('switch', { name: 'Stack +2 on +2' }),
    );
    expect(props.onChange).toHaveBeenCalledWith({ stackDraw2: true });
    expect(props.onChange).toHaveBeenCalledTimes(1);

    await fireEvent.press(
      screen.getByRole('switch', { name: 'Wild Draw Four challenge' }),
    );
    expect(props.onChange).toHaveBeenCalledWith({ challengeWild4: false });
    expect(props.onChange).toHaveBeenCalledTimes(2);
  });

  it('changes match length only when selecting a different mode', async () => {
    const { props, rerender } = await renderPanel();

    await fireEvent.press(screen.getByRole('button', { name: 'Single round' }));
    expect(props.onChange).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole('button', { name: 'First to 500' }),
    );
    expect(props.onChange).toHaveBeenCalledWith({ matchMode: 'to500' });
    expect(props.onChange).toHaveBeenCalledTimes(1);

    await rerender(
      <RulesPanel
        {...props}
        settings={{ ...props.settings, matchMode: 'to500' }}
      />,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'First to 500' }),
    );
    expect(props.onChange).toHaveBeenCalledTimes(1);
  });

  it('disables all controls for non-hosts and shows the host-only hint', async () => {
    const { props } = await renderPanel({ isHost: false });

    for (const toggle of RULE_TOGGLES) {
      const row = screen.getByRole('switch', { name: toggle.label });
      expect(row.props.accessibilityState).toMatchObject({ disabled: true });
      expect(row).toBeDisabled();
    }

    expect(
      screen.getByRole('button', { name: 'Single round' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true, disabled: true });
    expect(
      screen.getByRole('button', { name: 'First to 500' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false, disabled: true });

    await fireEvent.press(
      screen.getByRole('switch', { name: 'Stack +2 on +2' }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'First to 500' }),
    );
    expect(props.onChange).not.toHaveBeenCalled();

    expect(
      screen.getByText('Only the host can change the rules'),
    ).toBeOnTheScreen();
  });

  it('shows the Official rules indicator exactly when the nine switches are official', async () => {
    const official = await renderPanel({
      settings: makeSettings({ matchMode: 'to500' }),
    });
    expect(screen.getByText('Official rules')).toBeOnTheScreen();
    await official.unmount();

    await renderPanel({ settings: makeSettings({ sevenZero: true }) });
    expect(screen.queryByText('Official rules')).toBeNull();
  });

  it('offers Reset to official only to a host with non-official rules', async () => {
    const official = await renderPanel();
    expect(screen.queryByText('Reset to official')).toBeNull();
    await official.unmount();

    const nonOfficial = await renderPanel({
      settings: makeSettings({ sevenZero: true }),
    });
    const reset = screen.getByRole('button', { name: 'Reset to official' });
    expect(reset).toBeOnTheScreen();
    await fireEvent.press(reset);
    expect(nonOfficial.props.onReset).toHaveBeenCalledTimes(1);
    await nonOfficial.unmount();

    const nonHost = await renderPanel({
      isHost: false,
      settings: makeSettings({ sevenZero: true }),
    });
    expect(screen.queryByText('Reset to official')).toBeNull();
    expect(nonHost.props.onReset).not.toHaveBeenCalled();
    await nonHost.unmount();

    await renderPanel({ isHost: false });
    expect(screen.queryByText('Reset to official')).toBeNull();
  });
});
