import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { PaperBackground } from '@/theme/PaperBackground';

describe('PaperBackground', () => {
  it('renders the dotted paper layer behind its children', async () => {
    await render(
      <PaperBackground>
        <Text>Hello table</Text>
      </PaperBackground>,
    );

    expect(screen.getByTestId('paper-dots')).toBeOnTheScreen();
    expect(screen.getByText('Hello table')).toBeOnTheScreen();
  });
});
